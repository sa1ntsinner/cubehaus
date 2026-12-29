import type { Page } from "@playwright/test";
import { test as base, expect } from "./fixtures";
import { chooseExercise, enableAlgorithms, letGo } from "./helpers";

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
  await expect(page.locator('[data-part="trainers-head"] > h1')).toHaveText(
    "PLL · Predict",
  );
  await expect(part(page, "tr-said")).toHaveText(
    "Do this OLL in your head. The corners will be:",
  );
  await expect(part(page, "tr-keys")).toHaveText(
    "1 solved, 2 headlights, 3 no headlights",
  );
  await expect(part(page, "tr-predict-case")).toHaveText(/^OLL 2[1-7]$/);
  await expect(part(page, "tr-predict-moves")).not.toBeEmpty();
  await expect(task(page).locator('[data-part="side-view"]')).toHaveCount(1);
  await letGo(page);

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
  await expect(part(page, "tr-progress")).toHaveAttribute("data-tries", "2");

  // Kept: opened again, the figures are the same.
  await page.reload();
  await expect(task(page)).toHaveAttribute("data-phase", "ask");
  await expect(part(page, "tr-progress")).toHaveAttribute("data-tries", "2");
});

test("on a phone the round plate comes with the first figures, never with an empty panel", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const plate = page.locator('[data-action="tr-setup"]');
  await expect(plate).toHaveCount(0);
  const right = await answerOf(page);
  await page
    .locator(`[data-action="tr-predict"][data-value="${right}"]`)
    .click();
  await plate.click();
  await expect(
    page.locator('[data-part="tr-setup-panel"] [data-part="tr-progress"]'),
  ).toHaveAttribute("data-tries", "1");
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
    location.hash = "#/trainers/review/oll";
  });
  await expect(page.locator('[data-exercise="cube"]')).toBeVisible();
  await expect(page.locator('[data-exercise="predict"]')).toHaveCount(0);
});

test.describe("on a small phone in Russian", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true });

  test("the exercise's name fits; the two pictures stand side by side", async ({
    page,
  }) => {
    await page.goto(
      "/?state=train-learn&lang=ru#/trainers/pll/practice/predict",
    );
    await expect(task(page)).toHaveAttribute("data-phase", "ask");
    const plate = page.locator('[data-part="trainers-head"] > h1');
    await expect(plate).toHaveText("PLL · Предсказать");
    const box = await plate.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(320);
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
    await chooseExercise(page, "recognise");
    await expect(page).toHaveURL(/#\/trainers\/pll\/practice\/recognise/);
  });
});

test("prediction starts with the pasted favourite after a reload", async ({
  page,
}) => {
  const moves = "L L' R U R' U R U2 R'";
  await page.goto("/#/train/oll/learn");
  await page.locator('[data-action="train-paste"]').click();
  const field = page.getByLabel("Algorithms, one per line");
  await field.fill(moves);
  await field.press("ControlOrMeta+Enter");
  await page
    .locator('[data-set="oll"] [data-action="paste-main"]')
    .first()
    .click();
  await page.locator('[data-action="paste-keep"]').click();
  await expect(part(page, "paste-status")).toBeVisible();

  // The first seeded prediction is OLL 27. No other algorithm should
  // flash in its place while the personal choices load.
  await page.goto("/?test-seed=4#/trainers/pll/practice/predict");
  await expect(part(page, "tr-predict-case")).toHaveText("OLL 27");
  await expect(part(page, "tr-predict-moves")).toHaveText(moves);
});
