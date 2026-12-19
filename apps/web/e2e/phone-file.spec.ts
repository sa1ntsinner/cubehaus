import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The last times over ao5 and ao12 on a phone (DESIGN.md section 4; owner, 2026-12-12:
// "only three are visible; it is not even clear one can scroll up"). With more than three
// solves the list shows three whole lines and the lower part of a fourth, fading into the
// ground at its top. The whole session rises from them as a sheet (owner, 2026-12-14: "I
// expected to drag it"): a pull up on the times takes it with the finger to half the
// screen or the whole of it, a tap over them raises it to half.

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

    test("three complete solves and a visible shortcut to the session", async ({
      context,
    }) => {
      const { page, main } = await phone(
        context,
        "/?state=event-333&rows=40&lang=en",
      );
      const file = page.locator('main > [data-part="file"]');
      const list = file.locator('[data-part="solves"]');
      const opener = file.locator('[data-action="solves-history"]');
      await expect(opener).toBeVisible();
      // All three results are readable, with the shortcut in reach.
      const { height, row, mask } = await list.evaluate((element) => {
        const line = element.querySelector("li[data-solve-id]");
        return {
          height: element.getBoundingClientRect().height,
          row: line?.getBoundingClientRect().height ?? 0,
          mask: getComputedStyle(element).maskImage,
        };
      });
      expect(Math.abs(height - 3 * row)).toBeLessThan(1);
      expect(mask).toBe("none");
      // The shortcut sits above the times or beside them in a tight layout.
      const [grab, column] = await Promise.all([
        opener.boundingBox(),
        list.boundingBox(),
      ]);
      if (!grab || !column) throw new Error("no box");
      expect(grab.height).toBeGreaterThanOrEqual(44);
      expect(grab.width).toBeGreaterThanOrEqual(44);
      expect(grab.x).toBeGreaterThanOrEqual(0);
      expect(grab.x + grab.width).toBeLessThanOrEqual(viewport.width);
      if (await file.evaluate((el) => el.hasAttribute("data-tight"))) {
        const gap =
          viewport.width > viewport.height
            ? grab.x - column.x - column.width
            : column.x - grab.x - grab.width;
        expect(gap).toBeGreaterThanOrEqual(-1);
        expect(Math.abs(grab.y - column.y)).toBeLessThanOrEqual(2);
      } else {
        expect(Math.abs(grab.y + grab.height - column.y)).toBeLessThanOrEqual(
          2,
        );
        expect(grab.x).toBeLessThanOrEqual(column.x + 1);
        expect(grab.x + grab.width).toBeGreaterThanOrEqual(
          column.x + column.width - 1,
        );
      }
      await expect(opener).toHaveAccessibleName("All solves");
      await expect(opener).toHaveText("All");
      await expect(opener.locator("svg")).toBeVisible();
      // A tap on it raises the whole session to half; leaving goes back to the timer.
      const at = await centre(opener);
      await finger(page, at.x, at.y);
      const history = page.locator('dialog[data-part="solve-history"]');
      await expect(history).toBeVisible();
      await expect(history).toHaveAttribute("data-stop", "half");
      await expect(main).not.toHaveAttribute("data-inspecting", /.*/);
      await page.keyboard.press("Escape");
      await expect(history).toHaveCount(0);
      await page.waitForTimeout(400);
      // A short slow pull up on the times, held as long as a hold to start, opens it at
      // half too and starts nothing.
      const times = await centre(list);
      await finger(page, times.x, times.y, -60, 700);
      await expect(history).toHaveAttribute("data-stop", "half");
      await expect(main).toHaveAttribute("data-phase", /idle|stopped/);
      await expect(main).not.toHaveAttribute("data-inspecting", /.*/);
      await page.keyboard.press("Escape");
      await expect(history).toHaveCount(0);
      await page.waitForTimeout(400);
      // A tap on a whole line still opens that solve.
      const newest = list.locator("li[data-newest] [data-action='solve-show']");
      const line = await centre(newest);
      await finger(page, line.x, line.y);
      await expect(
        page.locator('dialog[data-part="solve-window"]'),
      ).toBeVisible();
    });

    test("the sheet follows the finger: up to the top, a tap on its handle, down and away", async ({
      context,
    }) => {
      test.skip(viewport.width > viewport.height, "a portrait sheet");
      const { page, main } = await phone(
        context,
        "/?state=event-333&rows=40&lang=en",
      );
      const list = page.locator(
        'main > [data-part="file"] > [data-part="solves"]',
      );
      const history = page.locator('dialog[data-part="solve-history"]');
      const top = () =>
        history.evaluate((element) =>
          Number.parseFloat(
            getComputedStyle(element).getPropertyValue("--top"),
          ),
        );
      // Under the finger the sheet's edge follows it.
      const cdp = await page.context().newCDPSession(page);
      const from = await centre(list);
      const touch = (
        type: "touchStart" | "touchMove" | "touchEnd",
        y: number,
      ) =>
        cdp.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: type === "touchEnd" ? [] : [{ x: from.x, y, id: 1 }],
        });
      await touch("touchStart", from.y);
      for (let y = from.y - 12; y >= from.y - 240; y -= 12) {
        await touch("touchMove", y);
        await page.waitForTimeout(16);
      }
      await expect(history).toBeVisible();
      await page.waitForTimeout(100);
      expect(Math.abs((await top()) - (from.y - 240 - 20))).toBeLessThan(4);
      // Held still and let go: it settles at the nearest stop, half the screen.
      await page.waitForTimeout(120);
      await touch("touchEnd", 0);
      await expect(history).toHaveAttribute("data-stop", "half");
      await expect.poll(top).toBeCloseTo(viewport.height / 2, 0);
      // A tap on the handle takes it to the top, and the lines scroll there.
      const handle = history.locator('[data-part="history-handle"]');
      const grip = await centre(handle);
      await finger(page, grip.x, grip.y);
      await expect(history).toHaveAttribute("data-stop", "full");
      await expect.poll(top).toBeLessThan(4);
      // A flick down on the handle puts it away, back to the timer at rest.
      const down = await centre(handle);
      await finger(page, down.x, down.y, 500, 90);
      await expect(history).toHaveCount(0);
      await expect(main).toHaveAttribute("data-phase", /idle|stopped/);
    });

    test("with less motion asked for, it stands at its stops at once", async ({
      context,
    }) => {
      test.skip(viewport.width > viewport.height, "a portrait sheet");
      const { page } = await phone(
        context,
        "/?state=event-333&rows=40&lang=en",
      );
      await page.emulateMedia({ reducedMotion: "reduce" });
      const opener = page.locator(
        'main > [data-part="file"] > [data-action="solves-history"]',
      );
      const at = await centre(opener);
      await finger(page, at.x, at.y);
      const history = page.locator('dialog[data-part="solve-history"]');
      await expect(history).toHaveAttribute("data-stop", "half");
      expect(
        await history.evaluate((element) =>
          getComputedStyle(element).getPropertyValue("--top"),
        ),
      ).toBe(`${viewport.height / 2}px`);
      // A tap on the dimmed timer puts it away.
      await finger(page, viewport.width / 2, 40);
      await expect(history).toHaveCount(0);
    });

    test("three solves or fewer: no fade and no sheet", async ({ context }) => {
      const { page } = await phone(context, "/?state=event-333&rows=3&lang=en");
      const file = page.locator('main > [data-part="file"]');
      await expect(file.locator("li[data-solve-id]")).toHaveCount(3);
      await expect(file.locator('[data-action="solves-history"]')).toHaveCount(
        0,
      );
      expect(
        await file
          .locator('[data-part="solves"]')
          .evaluate((element) => getComputedStyle(element).maskImage),
      ).toBe("none");
    });
  });

// The compact shortcut beside the results remains tappable at 320px.
for (const viewport of [{ width: 320, height: 568 }])
  test(`a phone at ${viewport.width}×${viewport.height}: three lines and a shortcut clear of the timer`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport,
      hasTouch: true,
      isMobile: true,
    });
    const { page } = await phone(context, "/?state=event-333&rows=40&lang=en");
    const file = page.locator('main > [data-part="file"]');
    await expect(file).toHaveAttribute("data-more", "");
    const button = file.locator('[data-action="solves-history"]');
    await expect(button).toBeVisible();
    const rect = await button.boundingBox();
    expect(rect?.width).toBeGreaterThanOrEqual(44);
    expect(rect?.height).toBeGreaterThanOrEqual(44);
    const { height, row, mask } = await file
      .locator('[data-part="solves"]')
      .evaluate((element) => ({
        height: element.getBoundingClientRect().height,
        row:
          element.querySelector("li[data-solve-id]")?.getBoundingClientRect()
            .height ?? 0,
        mask: getComputedStyle(element).maskImage,
      }));
    expect(Math.abs(height - 3 * row)).toBeLessThan(1);
    expect(mask).toBe("none");
    await button.tap();
    await expect(
      page.locator('dialog[data-part="solve-history"]'),
    ).toBeVisible();
    await context.close();
  });
