import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The last times over ao5 and ao12 on a phone (DESIGN.md sections 4 and 8, *Past solves*):
// three cards in a row, newest first. The row is one control that opens into the whole
// session: a tap anywhere on it, or a pull up that it follows, and folds back the same way.
// No half stop, and nothing on the timer moves.

async function phone(
  context: BrowserContext,
  url: string,
): Promise<{ page: Page; main: Locator }> {
  await context.addInitScript(() => {
    localStorage.setItem("cubehaus.welcome", "seen");
  });
  const page = await context.newPage();
  // A page of its own: `PW_THROTTLE` slows it as the fixture slows its page (fixtures.ts).
  const rate = Number(process.env.PW_THROTTLE ?? 1);
  if (rate > 1 && context.browser()?.browserType().name() === "chromium")
    await (await context.newCDPSession(page)).send(
      "Emulation.setCPUThrottlingRate",
      { rate },
    );
  await page.goto(url);
  const main = page.locator("main[data-touch-phone]");
  await expect(main).toHaveAttribute("data-phase", /idle|stopped/);
  await expect(page.locator('[data-part="stats-now"]')).toBeVisible();
  await page.waitForTimeout(300);
  return { page, main };
}

/** A finger down on `x, y`, moved by `dy` in steps, held for `ms` in all, then lifted. */
/**
 * A finger down at (x, y), moved `dy` in six steps and lifted, over `ms`. Each touch
 * carries its own time on that timeline (CDP's `timestamp`, which becomes the event's
 * `timeStamp`): a round trip to the browser alone takes 50–70 ms, and a loaded machine
 * stretched the gap before the lift past the 80 ms after which the app reads a finger
 * that stopped (feel/history-grab.ts), so a flick down settled at half instead of
 * putting the sheet away. The app reads speed from the events' own times, as it does
 * from a real screen's.
 */
async function finger(page: Page, x: number, y: number, dy = 0, ms = 120) {
  const cdp = await page.context().newCDPSession(page);
  const at = (step: number) => [{ x, y: y + step, id: 1 }];
  const steps = dy === 0 ? 0 : 6;
  const began = Date.now() / 1000;
  const when = (step: number) => began + (step * ms) / (steps + 1) / 1000;
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: at(0),
    timestamp: when(0),
  });
  for (let step = 1; step <= steps; step++) {
    await page.waitForTimeout(ms / (steps + 1));
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: at((dy * step) / steps),
      timestamp: when(step),
    });
  }
  await page.waitForTimeout(steps ? ms / (steps + 1) : ms);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
    timestamp: when(steps + 1),
  });
}

async function centre(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("no box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 393, height: 852 },
  { width: 844, height: 390 },
])
  test.describe(`a phone at ${viewport.width}×${viewport.height}`, () => {
    test.skip(
      ({ browserName }) => browserName !== "chromium",
      "real touches are sent over CDP",
    );
    test.use({ viewport, hasTouch: true, isMobile: true });

    const share = (page: Page) =>
      page
        .locator('dialog[data-part="solve-history"]')
        .evaluate((element) =>
          Number(element.style.getPropertyValue("--p") || Number.NaN),
        );

    test("the row shows three whole cards and opens at a tap, a pull and nowhere half way", async ({
      context,
    }) => {
      const { page, main } = await phone(
        context,
        "/?state=event-333&rows=40&lang=en",
      );
      const file = page.locator('main > [data-part="file"]');
      const list = file.locator('[data-part="solves"]');
      const opener = file.locator('[data-action="solves-history"]');
      await expect(opener).toHaveAccessibleName("All solves");
      // Three, in one row, each with its whole time.
      const cards = await list.locator("li[data-solve-id]").evaluateAll((all) =>
        all.map((card) => {
          const box = card.getBoundingClientRect();
          const text = card.querySelector('[data-part="solve-time"]');
          const time = text?.getBoundingClientRect() ?? new DOMRect();
          return {
            top: box.top,
            whole:
              time.width > 0 &&
              time.left >= box.left + 1 &&
              time.right <= box.right - 1 &&
              (text?.textContent ?? "").length > 0,
          };
        }),
      );
      expect(cards).toHaveLength(3);
      expect(cards.every(({ top }) => top === cards[0]?.top)).toBe(true);
      expect(cards.every(({ whole }) => whole)).toBe(true);
      const card = await file.boundingBox();
      if (!card) throw new Error("no card");
      expect(card.height).toBeGreaterThanOrEqual(44);
      expect(card.x + card.width).toBeLessThanOrEqual(viewport.width);

      const history = page.locator('dialog[data-part="solve-history"]');
      const time = main.locator('> [data-part="time"]');
      const before = await time.boundingBox();
      const lines = await centre(list);
      await finger(page, lines.x, lines.y);
      await expect(history).toBeVisible();
      await expect.poll(() => share(page)).toBe(1);
      await expect(main).not.toHaveAttribute("data-inspecting", /.*/);
      expect(await time.boundingBox()).toEqual(before);
      await page.keyboard.press("Escape");
      await expect(history).toHaveCount(0);
      expect(await file.boundingBox()).toEqual(card);
      await page.waitForTimeout(400);
      // A short slow pull, held as long as a hold to start, opens it too, starts nothing.
      await finger(page, lines.x, lines.y, -60, 700);
      await expect.poll(() => share(page)).toBe(1);
      await expect(main).toHaveAttribute("data-phase", /idle|stopped/);
      await expect(main).not.toHaveAttribute("data-inspecting", /.*/);
    });

    test("it follows the finger, turns round half way, and folds back on a pull down", async ({
      context,
    }) => {
      const { page, main } = await phone(
        context,
        "/?state=event-333&rows=40&lang=en",
      );
      const file = page.locator('main > [data-part="file"]');
      const history = page.locator('dialog[data-part="solve-history"]');
      const card = await file.boundingBox();
      if (!card) throw new Error("no card");
      const cdp = await page.context().newCDPSession(page);
      const x = card.x + card.width / 2;
      const from = card.y + 24;
      const touch = (type: "touchStart" | "touchMove" | "touchEnd", y = 0) =>
        cdp.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }],
        });
      await touch("touchStart", from);
      const resting = await file.locator("li[data-newest]").boundingBox();
      if (!resting) throw new Error("no newest card");
      const pulled = Math.round(card.y / 2);
      for (let y = 12; y <= pulled; y += 12) {
        await touch("touchMove", from - y);
        await page.waitForTimeout(12);
      }
      await touch("touchMove", from - pulled);
      await expect(history).toBeVisible();
      await expect.poll(() => share(page)).toBeGreaterThan(0.4);
      // Its first card moved exactly as far as the finger.
      const first = await history.locator('li[data-index="0"]').boundingBox();
      expect(Math.abs((first?.y ?? 0) - (resting.y - pulled))).toBeLessThan(2);
      // Back down to where it began and let go: it folds, the timer as it was.
      for (let y = pulled; y >= 0; y -= 12) {
        await touch("touchMove", from - y);
        await page.waitForTimeout(12);
      }
      await page.waitForTimeout(120);
      await touch("touchEnd");
      await expect(history).toHaveCount(0);
      await expect(main).toHaveAttribute("data-phase", /idle|stopped/);

      // Open, a pull down from the newest line folds it; the list itself scrolls.
      await page.waitForTimeout(400);
      await finger(page, x, from);
      await expect.poll(() => share(page)).toBe(1);
      const row = history.locator("li[data-solve-id]").first();
      const at = await centre(row);
      await finger(page, at.x, at.y, 180, 160);
      await expect(history).toHaveCount(0);
      expect(await file.boundingBox()).toEqual(card);
    });

    test("folded from far down the list it still ends on the newest times", async ({
      context,
    }) => {
      const { page } = await phone(
        context,
        "/?state=event-333&rows=40&lang=en",
      );
      const file = page.locator('main > [data-part="file"]');
      const history = page.locator('dialog[data-part="solve-history"]');
      const at = await centre(file);
      await finger(page, at.x, at.y);
      await expect.poll(() => share(page)).toBe(1);
      const scroller = history.locator('[data-part="history-scroll"]');
      await scroller.evaluate((element) => {
        element.scrollTop = 900;
      });
      const shut = history.locator('[data-action="dialog-close"]');
      const mark = await centre(shut);
      await finger(page, mark.x, mark.y);
      await expect(history).toHaveCount(0);
      await expect(file.locator("li[data-newest]")).toBeInViewport();
    });

    test("with less motion asked for it is open and folded at once", async ({
      context,
    }) => {
      const { page } = await phone(
        context,
        "/?state=event-333&rows=40&lang=en",
      );
      await page.emulateMedia({ reducedMotion: "reduce" });
      const at = await centre(page.locator('main > [data-part="file"]'));
      await finger(page, at.x, at.y);
      const history = page.locator('dialog[data-part="solve-history"]');
      await expect(history).toBeVisible();
      expect(await share(page)).toBe(1);
      const mark = await centre(
        history.locator('[data-action="dialog-close"]'),
      );
      await finger(page, mark.x, mark.y);
      await expect(history).toHaveCount(0);
    });

    test("a short session has the same card, whole", async ({ context }) => {
      const { page } = await phone(context, "/?state=event-333&rows=2&lang=en");
      const file = page.locator('main > [data-part="file"]');
      await expect(file.locator("li[data-solve-id]")).toHaveCount(2);
      await expect(file.locator('[data-action="solves-history"]')).toHaveCount(
        1,
      );
      expect(
        await file
          .locator('[data-part="solves"]')
          .evaluate((element) => getComputedStyle(element).maskImage),
      ).toBe("none");
    });
  });

// The smallest phone keeps the card clear of the timer.
for (const viewport of [{ width: 320, height: 568 }])
  test(`a phone at ${viewport.width}×${viewport.height}: the card is whole, clear of the timer, and opens`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport,
      hasTouch: true,
      isMobile: true,
    });
    const { page } = await phone(context, "/?state=event-333&rows=40&lang=en");
    const file = page.locator('main > [data-part="file"]');
    await expect(file.locator("li[data-solve-id]")).toHaveCount(3);
    const button = file.locator('[data-action="solves-history"]');
    const rect = await file.boundingBox();
    const time = await page.locator('main > [data-part="time"]').boundingBox();
    expect(rect?.width).toBeGreaterThanOrEqual(44);
    expect(rect?.height).toBeGreaterThanOrEqual(44);
    expect(rect?.y ?? 0).toBeGreaterThanOrEqual(
      (time?.y ?? 0) + (time?.height ?? 0) - 1,
    );
    await button.tap({ position: { x: 75, y: 9 } });
    await expect(
      page.locator('dialog[data-part="solve-history"]'),
    ).toBeVisible();
    await context.close();
  });
