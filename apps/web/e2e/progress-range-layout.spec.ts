import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { choose, chooseDataFile, switchSession } from "./helpers";

// The range of the trend on Progress, and a picked point's solves. Named to end in
// `layout.spec.ts`, so WebKit runs it too (playwright.config.ts).

const range = (page: Page) =>
  page.locator('button[data-action="progress-range"]');
const trend = (page: Page) => page.locator('[data-part="progress-trend"]');
const averageWindow = (page: Page) =>
  page.locator('dialog[data-part="average-window"]');
const lines = (page: Page) =>
  averageWindow(page).locator('[data-part="average-window-lines"] > li');
/** 8,060 solves, the newest more than 30 days ago (seed.ts). */
const big = (lang: string) =>
  `/?state=progress&bulk=8000&lang=${lang}#/progress`;

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const width of [390, 320])
    test(`ru, ${width} px: a long history opens on its last 100, the choice stays, a tapped point opens its solves`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(big("ru"));
      await expect(range(page)).toHaveAttribute("data-value", "last100");
      await expect(range(page)).toContainText("100 сборок");
      // Nothing in the last 30 days: that one cannot be chosen.
      await range(page).tap();
      await expect(
        page.locator('[role="option"]').filter({ hasText: "30 дней" }),
      ).toHaveAttribute("aria-disabled", "true");
      await range(page).press("Escape");
      const plate = await range(page).boundingBox();
      expect(plate && plate.x + plate.width).toBeLessThanOrEqual(width);

      // A tap on the line picks a point; its readout opens that average's solves.
      const svg = trend(page).locator("svg");
      await svg.scrollIntoViewIfNeeded();
      const box = await svg.boundingBox();
      if (!box) throw new Error("no plot");
      await page.touchscreen.tap(
        box.x + box.width * 0.6,
        box.y + box.height / 2,
      );
      const point = page.locator('[data-action="progress-point"]');
      await expect(point).toBeVisible();
      const value = (
        await point
          .locator('[data-part="progress-readout-value"]')
          .textContent()
      )?.replace("ao100 ", "");
      expect((await point.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
        44,
      );
      await point.tap();
      const win = averageWindow(page);
      await expect(win).toBeVisible();
      await expect(win.locator('[data-part="solve-window-time"]')).toHaveText(
        value ?? "",
      );
      await expect(lines(page)).not.toHaveCount(0);
      await win.evaluate((element) =>
        Promise.all(element.getAnimations().map(({ finished }) => finished)),
      );
      await win.locator('[data-action="dialog-close"]').tap();
      await expect(win).toHaveCount(0);
      // Back on Progress with the same point picked.
      await expect(point).toBeVisible();
      await expect(
        point.locator('[data-part="progress-readout-value"]'),
      ).toHaveText(`ao100 ${value}`);

      await expect(point).toBeFocused();
      await expect(point).toHaveCSS("outline-style", "none");

      // All of it, kept on this device.
      await choose(range(page), "all");
      await expect(range(page)).toHaveAttribute("data-value", "all");
      await page.reload();
      await expect(range(page)).toHaveAttribute("data-value", "all");
    });
});

test("a short history opens whole, with no range to choose; the keys pick a point and open its solves", async ({
  page,
}) => {
  await page.goto("/?state=progress&lang=en#/progress");
  await expect(trend(page)).toBeVisible();
  // Last 100 and 30 days would draw the same solves as All: no choice of one.
  await expect(page.locator('[data-part="progress-range"]')).toHaveCount(0);
  await trend(page).focus();
  await page.keyboard.press("ArrowLeft");
  const point = page.locator('[data-action="progress-point"]');
  await expect(point).toBeVisible();
  const value = (
    await point.locator('[data-part="progress-readout-value"]').textContent()
  )?.split(" ")[1];
  await page.keyboard.press("Enter");
  const win = averageWindow(page);
  await expect(win).toBeVisible();
  await expect(win.locator('[data-part="solve-window-time"]')).toHaveText(
    value ?? "",
  );
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  await expect(point).toBeFocused();
});

test("keyboard review skips missing singles at the edge and inside the range", async ({
  page,
}) => {
  await page.goto(
    "/?state=progress-day&lang=en&now=2026-11-22T12:00#/progress",
  );
  await page
    .locator('[data-action="progress-stat"][data-value="single"]')
    .click();
  const chart = trend(page);
  await expect(chart).toHaveAttribute("data-stat", "single");
  const step = async (key: string, n: number) => {
    await chart.press(key);
    await expect(
      chart.locator('[data-part="progress-readout-solve"]'),
    ).toContainText(String(n));
  };
  await step("End", 442);
  await step("ArrowLeft", 441);
  await step("Home", 344);
  for (let i = 345; i <= 355; i++) await step("ArrowRight", i);
  await step("ArrowRight", 357);
  await step("ArrowLeft", 355);
});

for (const width of [320, 360, 390])
  test(`ru, ${width} px: the best hour and the best day stand clear of the choice beside them`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    // Eight weeks of mornings and evenings, the evenings faster and Sundays too: a best
    // hour and a best day are named only where the solves show them.
    await page.goto("/?lang=ru#/settings/data");
    const rows = await page.evaluate(() =>
      Array.from({ length: 56 * 20 }, (_, i) => {
        const evening = i % 20 >= 10;
        const at = new Date(
          2026,
          8,
          27 + Math.floor(i / 20),
          evening ? 19 : 10,
          i % 10,
        );
        const time =
          13_000 +
          ((i * 37) % 100) * 20 -
          (evening ? 1000 : 0) -
          (at.getDay() === 0 ? 1500 : 0);
        return [[0, time], "R U", "", at.getTime() / 1000];
      }),
    );
    await chooseDataFile(page, {
      name: "habits.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          session1: rows,
          properties: {
            sessionData: { 1: { name: "Habits", scrType: "333" } },
          },
        }),
      ),
    });
    await expect(
      page.locator('[data-part="data-result"][data-from="import"]'),
    ).toBeVisible();
    await page.goto("/?lang=ru#/");
    await switchSession(page, "Habits");
    await page.goto("/?lang=ru#/progress");
    const when = page.locator('button[data-action="progress-when"]');
    const fact = page.locator(
      '[data-part="progress-panel"][data-chosen] [data-fact]',
    );
    for (const view of ["hours", "weekdays"]) {
      await choose(when, view);
      await expect(fact).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const choice = await when.boundingBox();
      const words = await fact.evaluate((element) =>
        Math.min(
          ...[...element.children].map(
            (part) => part.getBoundingClientRect().left,
          ),
        ),
      );
      expect(words, view).toBeGreaterThanOrEqual(
        (choice?.x ?? Number.POSITIVE_INFINITY) + (choice?.width ?? 0),
      );
    }
  });

test("session focus clears both fades after the window widens", async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?state=switch-groups&lang=ru&theme=dark#/progress");
  const row = page.locator('[data-part="progress-events"]');
  const buttons = row.locator("button");
  const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
  await buttons.first().focus();
  for (let i = 1; i <= 7; i++) await page.keyboard.press(tab);
  await expect(buttons.nth(7)).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  await buttons.first().focus();
  for (const step of [1, -1]) {
    for (let i = 1; i <= 7; i++) {
      await page.keyboard.press(step === 1 ? tab : `Shift+${tab}`);
      const session = buttons.nth(step === 1 ? i : 7 - i);
      await expect(session).toBeFocused();
      await expect
        .poll(() =>
          session.evaluate((button) => {
            const bar = button.parentElement;
            if (!bar) throw Error("Missing session row");
            const a = bar.getBoundingClientRect();
            const b = button.getBoundingClientRect();
            return Math.min(
              b.left - a.left - (bar.scrollLeft > 1 ? 24 : 0),
              a.right -
                b.right -
                (bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1
                  ? 24
                  : 0),
            );
          }),
        )
        .toBeGreaterThanOrEqual(4);
    }
  }
});
