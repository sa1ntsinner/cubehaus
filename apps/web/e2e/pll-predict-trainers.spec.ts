import type { Page } from "@playwright/test";
import { test as base, expect } from "./fixtures";
import { enableAlgorithms } from "./helpers";

// PLL prediction (DESIGN.md section 14c): an OLL with its edges up, drawn at the angle
// the person's own algorithm for it starts, and what the corners show after it, answered
// with three plates or 1 2 3. The reveal puts the last layer after it beside the first.
const test = base.extend({
  page: async ({ page }, use) => {
    await enableAlgorithms(page);
    await use(page);
  },
});

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const task = (page: Page) =>
  page.locator('[data-part="tr-task"][data-trainer="predict"]');
const KEY = { solved: "1", lights: "2", none: "3" } as const;
type Answer = keyof typeof KEY;

async function open(page: Page) {
  await page.evaluate(() => {
    location.hash = "#/trainers/pll/practice/predict";
  });
  await expect(task(page)).toHaveAttribute("data-phase", "ask");
}
const answerOf = async (page: Page) =>
  (await task(page).getAttribute("data-test-answer")) as Answer;

test("predicts the corners from the keys: right, wrong, and kept", async ({
  page,
}) => {
  await open(page);
  await expect(
    page.locator('[data-action="tr-way"][data-way="predict"]'),
  ).toHaveAttribute("aria-checked", "true");
  await expect(part(page, "tr-said")).toHaveText("After it, the corners?");
  await expect(part(page, "tr-keys")).toHaveText(
    "1 solved · 2 headlights · 3 no lights",
  );
  await expect(part(page, "tr-predict-case")).toHaveText(/^OLL 2[1-7]$/);
  await expect(part(page, "tr-predict-moves")).not.toBeEmpty();
  await expect(task(page).locator('[data-part="side-view"]')).toHaveCount(1);
  await page.locator("h1").click();

  const right = await answerOf(page);
  await page.keyboard.press(KEY[right]);
  await expect(task(page)).toHaveAttribute("data-phase", "right");
  await expect(part(page, "tr-said")).toHaveText(/^Right: [A-Z][a-z]?, .+\.$/);
  // The last layer after the algorithm stands beside the one before it.
  await expect(task(page).locator('[data-part="side-view"]')).toHaveCount(2);
  await expect(part(page, "tr-keys")).toHaveCount(0);
  await expect(page.locator('[data-action="tr-next"]')).toBeFocused();
  // Marked as Recognise marks its plates: the right one, and no wrong one.
  await expect(
    page.locator('[data-action="tr-predict"][data-right]'),
  ).toHaveAttribute("data-value", right);
  await expect(
    page.locator('[data-action="tr-predict"][data-wrong]'),
  ).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect(task(page)).toHaveAttribute("data-phase", "ask");

  const next = await answerOf(page);
  await page.keyboard.press(KEY[next === "solved" ? "none" : "solved"]);
  await expect(task(page)).toHaveAttribute("data-phase", "wrong");
  await expect(
    page.locator('[data-action="tr-predict"][data-wrong]'),
  ).toHaveAttribute("data-value", next === "solved" ? "none" : "solved");
  await expect(
    page.locator('[data-action="tr-predict"][data-right]'),
  ).toHaveAttribute("data-value", next);
  await expect(part(page, "tr-said")).toHaveText(
    /^After it: [A-Z][a-z]?, .+\.$/,
  );
  await expect(part(page, "tr-progress")).toContainText("Last 2: 50% right");

  // Kept: opened again, the figures are the same.
  await page.reload();
  await expect(task(page)).toHaveAttribute("data-phase", "ask");
  await expect(part(page, "tr-progress")).toContainText("Last 2: 50% right");
});

test("the plates answer as the keys do; OLL has no prediction", async ({
  page,
}) => {
  await open(page);
  const right = await answerOf(page);
  await page
    .locator(`[data-action="tr-predict"][data-value="${right}"]`)
    .click();
  await expect(task(page)).toHaveAttribute("data-phase", "right");
  await page.locator('[data-action="tr-next"]').click();
  await expect(task(page)).toHaveAttribute("data-phase", "ask");
  await page.evaluate(() => {
    location.hash = "#/trainers/oll/practice";
  });
  await expect(page.locator('[data-action="tr-way"]')).toHaveCount(3);
  await expect(
    page.locator('[data-action="tr-way"][data-way="predict"]'),
  ).toHaveCount(0);
});

test.describe("on a small phone in Russian", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true });

  test("the four ways stand two to a line; the two pictures stand side by side", async ({
    page,
  }) => {
    await page.goto(
      "/?state=train-learn&lang=ru#/trainers/pll/practice/predict",
    );
    await expect(task(page)).toHaveAttribute("data-phase", "ask");
    // Four ways do not fit one row at 320 px in Russian: two to a line, every one
    // inside the screen, not a row that hides the first under the edge (aw-52). On the
    // cube too, where the foot once grew to the row's words.
    const ways = page.locator('[data-action="tr-way"]');
    const placed = () =>
      ways.evaluateAll((all) =>
        all.map((way) => {
          const box = way.getBoundingClientRect();
          return [
            Math.round(box.left),
            Math.round(box.right),
            Math.round(box.top),
          ];
        }),
      );
    await expect(ways).toHaveCount(4);
    await expect(page.locator('[data-action="tr-way-menu"]')).toHaveCount(0);
    for (const hash of ["", "#/trainers/pll/practice/cube"]) {
      if (hash)
        await page.evaluate((hash) => {
          location.hash = hash;
        }, hash);
      await expect(ways).toHaveCount(4);
      await expect(ways.filter({ hasText: "Прогноз" })).toHaveCount(1);
      const boxes = await placed();
      expect(new Set(boxes.map(([, , top]) => top)).size, hash).toBe(2);
      for (const [left, right] of boxes) {
        expect(left, hash).toBeGreaterThanOrEqual(0);
        expect(right, hash).toBeLessThanOrEqual(320);
      }
    }
    await page.evaluate(() => {
      location.hash = "#/trainers/pll/practice/predict";
    });
    await expect(task(page)).toHaveAttribute("data-phase", "ask");
    const right = await answerOf(page);
    await page
      .locator(`[data-action="tr-predict"][data-value="${right}"]`)
      .tap();
    await expect(task(page)).toHaveAttribute("data-phase", "right");
    const boxes = await task(page)
      .locator('[data-part="side-view"]')
      .evaluateAll((views) =>
        views.map((view) => {
          const box = view.getBoundingClientRect();
          return { left: box.left, right: box.right, top: box.top };
        }),
      );
    expect(boxes).toHaveLength(2);
    const [a, b] = boxes as [(typeof boxes)[0], (typeof boxes)[0]];
    expect(Math.abs(a.top - b.top)).toBeLessThan(1);
    expect(a.right).toBeLessThanOrEqual(b.left);
    expect(a.left).toBeGreaterThanOrEqual(0);
    expect(b.right).toBeLessThanOrEqual(320);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
    // Each way, on either line, leads there.
    await ways.filter({ hasText: "Узнавание" }).tap();
    await expect(page).toHaveURL(/#\/trainers\/pll\/practice\/recognise/);
  });
});
