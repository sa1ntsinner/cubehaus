import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The drill's count and its results (DESIGN.md section 14a, *Enough for today*).
const at = (state: string, language = "en") =>
  `/?state=${state}&lang=${language}&theme=dark&now=2026-11-22T12:00#/trainers/pll/practice/cube`;
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`).first();
const action = (page: Page, name: string) =>
  page.locator(`[data-action="${name}"]`).first();
const row = (page: Page, label: string) =>
  page.locator('[data-part="results-table"] tbody tr[data-verdict]').filter({
    has: page.locator(`[data-action="results-open"]`, { hasText: label }),
  });

/** Give every drill attempt the same recognition, hold and execution times. */
async function attempt(page: Page) {
  const drill = part(page, "train-drill");
  const space = (type: "keydown" | "keyup") =>
    page.evaluate((type) => {
      const event = new KeyboardEvent(type, {
        code: "Space",
        key: " ",
        bubbles: true,
        cancelable: true,
      });
      // Browser events take the platform clock. The drill reads the event stamp.
      Object.defineProperty(event, "timeStamp", { value: performance.now() });
      window.dispatchEvent(event);
    }, type);
  await expect(drill).toHaveAttribute("data-phase", "shown");
  await expect(part(page, "train-picture").locator("svg")).toBeVisible();
  await page.clock.runFor(500);
  await space("keydown");
  await expect(drill).toHaveAttribute("data-phase", "holding");
  await page.clock.runFor(400);
  await space("keyup");
  await expect(drill).toHaveAttribute("data-phase", "running");
  await page.clock.runFor(600);
  await space("keydown");
  await expect(drill).toHaveAttribute("data-phase", "stopped");
}

test("the results say of each case where it stands and why", async ({
  page,
}) => {
  await page.goto(at("train-mastery"));
  await expect(part(page, "train-picture").locator("svg")).toBeVisible();
  // The results stand in the drill's panel; R is their key.
  await page.keyboard.press("KeyR");
  const table = part(page, "results-table");
  await expect(table).toBeVisible();

  // First the slowest of those still asked for, then what was never drilled, then the done.
  const names = await table
    .locator('tbody tr[data-verdict] [data-part="results-name"]')
    .allTextContents();
  expect(names).toEqual(["Y", "Aa", "Jb", "H", "Ua", "T"]);
  await expect(part(page, "results-head").locator("h2")).toHaveText(
    // So few tries say of no case that it is slow: none is named.
    "Results",
  );
  await expect(part(page, "results-summary")).toHaveText("2/6");
  await expect(row(page, "T")).toContainText("Solid");
  await expect(row(page, "Ua")).toContainText("Done today");
  await expect(
    row(page, "Aa").locator('[data-part="results-count"]'),
  ).toHaveText("2/6");

  // The reason, on demand, in words.
  const why = row(page, "Aa").locator('[data-action="results-why"]');
  await expect(why).toHaveAttribute("aria-expanded", "false");
  await why.click();
  await expect(why).toHaveAttribute("aria-expanded", "true");
  await expect(part(page, "results-detail")).toContainText("clean attempts");

  // Another column sorts by its own figure.
  const medianHeader = table.locator('thead th[data-column="median"]');
  const medianSort = medianHeader.getByRole("button");
  const medianValues = async () =>
    (
      await table
        .locator('tbody tr[data-verdict] td[data-column="median"]')
        .allTextContents()
    )
      .map(Number)
      .filter(Number.isFinite);
  await medianSort.click();
  const known = await medianValues();
  expect(known).toEqual([...known].sort((a, b) => b - a));
  await expect(medianHeader).toHaveAttribute("aria-sort", "descending");
  await medianSort.press("Space");
  await expect(medianHeader).toHaveAttribute("aria-sort", "ascending");
  expect(await medianValues()).toEqual([...known].reverse());

  // Space is no drill key while the results are open, and Escape closes them.
  await page.keyboard.press("Escape");
  await expect(table).toBeHidden();
  await expect(part(page, "train-drill")).toHaveAttribute(
    "data-phase",
    "shown",
  );

  // A row opens its case in Learn.
  await page.keyboard.press("KeyR");
  await row(page, "T").locator('[data-action="results-open"]').click();
  await expect(page).toHaveURL(/#\/train\/pll\/learn/);
  await expect(part(page, "train-case").locator("h2")).toContainText("T");
});

test("the drill asks only for what is not done, and says when the pool is", async ({
  page,
}) => {
  await openDatedDrill(page, "train-mastery-last");
  // A slow first draw keeps the preparation line for its reading frames.
  // Freeze the attempt clock only once the drill has taken its place.
  const drill = part(page, "train-drill");
  await expect(drill).toHaveAttribute("data-phase", "shown");
  await page.clock.pauseAt(new Date(2026, 10, 22, 12, 1));
  const shown = drill.and(page.locator('[data-phase="shown"]'));
  const end = page.locator('[data-part="train-empty"][data-done]');
  // Only H is left; the drill asks for nothing else until it has had its count.
  for (let i = 0; i < 12; i++) {
    await attempt(page);
    await page.keyboard.press("Space");
    await expect(shown.or(end)).toBeVisible();
    if (await end.isVisible()) break;
  }
  await expect(end).toContainText("Every case is done for today");

  await end.locator('[data-action="train-results"]').click();
  await expect(row(page, "H")).toHaveAttribute("data-verdict", "today");
  // Nothing but H was asked for: the others stand where they stood.
  for (const label of ["Ua", "Aa", "Jb", "Y"])
    await expect(
      row(page, label).locator('td[data-column="attempts"]'),
    ).toHaveText(/^8 \/ /);
  await expect(row(page, "T").locator('td[data-column="attempts"]')).toHaveText(
    /^0 \/ /,
  );
  await page.keyboard.press("Escape");

  // Keep drilling goes on past the count.
  await end.locator('[data-action="train-keep"]').click();
  await expect(drill).toHaveAttribute("data-phase", "shown");
});

async function openResults(page: Page) {
  await action(page, "tr-setup").click();
  await page
    .locator('[data-part="tr-setup-panel"] [data-action="train-results"]')
    .click();
}

async function openDatedDrill(page: Page, state: string) {
  // Open the seeded database before replacing the page's clock.
  await page.goto(at(state).replace(/#.*/, "#/train/pll/learn"));
  await expect(part(page, "train-case-list").first()).toBeVisible();
  await page.clock.install({ time: new Date(2026, 10, 22, 12) });
  await page.evaluate(() => {
    location.hash = "#/trainers/pll/practice/cube";
  });
}

test("results update at local midnight without leaving the drill", async ({
  page,
}) => {
  await openDatedDrill(page, "train-mastery");
  await openResults(page);
  const attempts = row(page, "Aa").locator('td[data-column="attempts"]');
  await expect(attempts).toHaveText("2 / 6");
  await page.clock.fastForward(13 * 60 * 60 * 1000);
  await expect(attempts).toHaveText("0 / 6");
});

test("a finished pool offers cases again after local midnight", async ({
  page,
}) => {
  await openDatedDrill(page, "train-mastery-done");
  await expect(
    page.locator('[data-part="train-empty"][data-done]'),
  ).toBeVisible();
  await page.clock.fastForward(13 * 60 * 60 * 1000);
  await expect(part(page, "train-drill")).toHaveAttribute(
    "data-phase",
    "shown",
  );
});

// A finger on the drill, as the phone app sees it (2026-12-05, the owner on the iPhone).
const PHONES = [
  { width: 375, height: 667 },
  { width: 393, height: 852 },
  { width: 852, height: 393 },
] as const;

/** Held past the hold time and let go: the clock starts. */
async function holdAndLift(page: Page) {
  await page.keyboard.down("Space");
  await page.waitForTimeout(400);
  await page.keyboard.up("Space");
  await expect(part(page, "train-drill")).toHaveAttribute(
    "data-phase",
    "running",
  );
}

/** A finger from `x`, `y` moved by `dx` over `ms` and lifted, as pointer events. */
async function stroke(
  page: Page,
  from: { x: number; y: number },
  dx: number,
  ms: number,
) {
  await page.evaluate(
    async ({ x, y, dx, ms }) => {
      const target = document.elementFromPoint(x, y);
      if (!target) throw new Error("nothing under the finger");
      const fire = (type: string, px: number) =>
        target.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: 52,
            pointerType: "touch",
            isPrimary: true,
            button: type === "pointermove" ? -1 : 0,
            buttons: type === "pointerup" ? 0 : 1,
            clientX: px,
            clientY: y,
          }),
        );
      const wait = (time: number) =>
        new Promise((done) => setTimeout(done, time));
      fire("pointerdown", x);
      for (let step = 1; step <= 12; step++) {
        await wait(ms / 12);
        fire("pointermove", x + (dx * step) / 12);
      }
      fire("pointerup", x + dx);
    },
    { ...from, dx, ms },
  );
}

test.describe("on a phone", () => {
  test.use({ hasTouch: true });

  for (const size of PHONES)
    test(`a tap while the clock runs stops it wherever it lands, and opens nothing (${size.width}×${size.height})`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto(at("train-mastery"));
      await expect(part(page, "train-picture").locator("svg")).toBeVisible();
      const drill = part(page, "train-drill");
      await expect(drill).toHaveAttribute("data-phase", "shown");
      await holdAndLift(page);
      // The stop plate, any control the stage holds, an empty point of the stage and one
      // where the head's controls stood a moment ago.
      const points = await page.evaluate(() => {
        const stage = document.querySelector('[data-part="train-drill"]');
        if (!stage) return [];
        const middle = (element: Element) => {
          const box = element.getBoundingClientRect();
          return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        };
        return [
          ...[...stage.querySelectorAll('button, [data-part="tr-press"]')]
            .filter((each) => each.getBoundingClientRect().width > 2)
            .map(middle),
          middle(stage),
          { x: innerWidth - 40, y: stage.getBoundingClientRect().y + 24 },
        ].filter(({ y }) => y > 0 && y < innerHeight);
      });
      expect(points.length).toBeGreaterThan(2);
      for (const [index, point] of points.entries()) {
        if (index > 0) {
          await page.waitForTimeout(800);
          await page.keyboard.press("Space");
          await expect(drill).toHaveAttribute("data-phase", "shown");
          await holdAndLift(page);
        }
        await page.waitForTimeout(150);
        await page.touchscreen.tap(point.x, point.y);
        await expect(drill, `tap at ${point.x},${point.y}`).toHaveAttribute(
          "data-phase",
          "stopped",
        );
        await page.waitForTimeout(400);
        await expect(
          page.locator('dialog[data-part="train-results"]'),
        ).toHaveCount(0);
        await expect(action(page, "train-missed")).toHaveAttribute(
          "aria-pressed",
          "false",
        );
      }
    });

  for (const size of PHONES)
    test(`the results go back with a swipe from the left edge, as a screen does (${size.width}×${size.height})`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto(at("train-mastery"));
      await expect(part(page, "train-picture").locator("svg")).toBeVisible();
      const results = page.locator('dialog[data-part="train-results"]');
      await openResults(page);
      await expect(results).toBeVisible();
      await page.waitForTimeout(500);
      const y = size.height / 2;
      // A short, slow pull springs back: the results stay.
      await stroke(page, { x: 6, y }, 60, 400);
      await page.waitForTimeout(600);
      await expect(results).toBeVisible();
      expect(
        await results.evaluate((element) => element.getBoundingClientRect().x),
      ).toBe(0);
      // A pull past half the width takes them off; the drill stands as it was.
      await stroke(page, { x: 6, y }, size.width * 0.7, 240);
      await expect(results).toHaveCount(0);
      await expect(part(page, "train-drill")).toHaveAttribute(
        "data-phase",
        "shown",
      );
      // The way back does the same.
      await openResults(page);
      await expect(results).toBeVisible();
      await results.locator('[data-action="dialog-close"]').tap();
      await expect(results).toHaveCount(0);
      await expect(page).toHaveURL(/#\/trainers\/pll\/practice\/cube/);
    });

  for (const size of PHONES)
    test(`the results' title stands clear of the way back, and every line fits (${size.width}×${size.height})`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto(at("train-mastery", "ru"));
      await expect(part(page, "train-picture").locator("svg")).toBeVisible();
      await openResults(page);
      const results = page.locator('dialog[data-part="train-results"]');
      await expect(results).toBeVisible();
      await page.waitForTimeout(600);
      // It opens at its top, with the focus on the window itself: on iOS a focused box
      // inside it was scrolled up under the status bar, past the way back and the title.
      expect(await results.evaluate((box) => box.scrollTop)).toBe(0);
      expect(
        await results.evaluate((box) => document.activeElement === box),
      ).toBe(true);
      const back = await results
        .locator('[data-action="dialog-close"]')
        .boundingBox();
      const title = await results.locator("h2").boundingBox();
      if (!back || !title) throw new Error("no way back or no title");
      expect(back.height).toBeGreaterThanOrEqual(44);
      expect(back.width).toBeGreaterThanOrEqual(44);
      expect(title.y - (back.y + back.height)).toBeGreaterThanOrEqual(12);
      // Nothing runs past the screen's edge, and each verdict is a whole target.
      expect(
        await results.evaluate((box) => box.scrollWidth - box.clientWidth),
      ).toBeLessThanOrEqual(0);
      const lines = results.locator("tbody tr[data-verdict]");
      await expect(lines).toHaveCount(6);
      const edges = new Set<number>();
      for (const line of await lines.all()) {
        const why = await line
          .locator('[data-action="results-why"]')
          .boundingBox();
        expect(why?.height).toBeGreaterThanOrEqual(44);
        expect((why?.x ?? 0) + (why?.width ?? 0)).toBeLessThanOrEqual(
          size.width,
        );
        edges.add(Math.round((why?.x ?? 0) + (why?.width ?? 0)));
      }
      // The verdicts end on one line.
      expect(edges.size).toBe(1);
      // A verdict opens its reason under its line, and the figures with no column.
      await lines.first().locator('[data-action="results-why"]').tap();
      await expect(part(page, "results-detail")).toBeVisible();
    });

  for (const size of [
    { width: 852, height: 393 },
    { width: 667, height: 375 },
    { width: 320, height: 568 },
  ])
    test(`the whole drill and its choices are on the screen (${size.width}×${size.height})`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto(at("train-mastery", "ru"));
      await expect(part(page, "train-picture").locator("svg")).toBeVisible();
      await expect(part(page, "train-drill")).toHaveAttribute(
        "data-phase",
        "shown",
      );
      expect(
        await page.evaluate(
          () => document.documentElement.scrollHeight - innerHeight,
        ),
      ).toBeLessThanOrEqual(0);
      for (const button of await part(page, "train-show")
        .locator("button")
        .all()) {
        const box = await button.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
          size.height,
        );
      }
    });
});
