import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Weak spots (DESIGN.md section 14f): one list across the trainers and the marks, the
// weakest first, over 7 or 30 days; each line opens the exercise on exactly that. The
// seeded month (testing/weak-seed.ts) ends on Sunday 2026-12-13.

const NOW = "2026-12-13T18:00";
const page$ = (page: Page) => page.locator('main[data-part="weak"]');
const line = (page: Page, key: string) =>
  page.locator(`li[data-part="spot"][data-key="${key}"] button`);
const keys = (page: Page) =>
  page
    .locator('li[data-part="spot"]')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-key")));

async function openWeak(page: Page, state = "weak-full", extra = "") {
  await page.goto(`/?state=${state}&now=${NOW}${extra}#/weak`);
  await expect(page$(page)).not.toHaveAttribute("data-state", "loading");
  await expect(
    page.locator('[data-part="screen-layer"][data-moving]'),
  ).toHaveCount(0);
}

test("the address opens the page cold, the weakest first", async ({ page }) => {
  await openWeak(page);
  await expect(page$(page)).toHaveAttribute("data-state", "spots");
  const order = await keys(page);
  // The two slow F2L cases (every attempt slow) first, then the eights of the cross.
  expect(order[0]).toMatch(/^f2l:f2l:/);
  expect(order[1]).toMatch(/^f2l:f2l-left:/);
  expect(order[2]).toBe("cross:8");
  expect(order).toContain("mark:f2l");
  expect(order).toContain("cross:7");
  expect(order).not.toContain("cross:6");
  // A pair seen once is no spot, nor a step marked in a few solves only.
  expect(order.some((key) => key?.includes("pll-") && key.endsWith("ja"))).toBe(
    false,
  );
  expect(order).not.toContain("mark:lockup");
  await expect(line(page, "cross:8")).toContainText("Cross of 8 moves");
  await expect(line(page, "cross:8")).toContainText("plan too long 6 of 10");
  await expect(line(page, "mark:f2l")).toContainText("F2L cost time");
  await expect(line(page, "mark:f2l")).toContainText("in 21 solves");
  await expect(
    page.locator('li[data-kind="look"] button', { hasText: "Ga taken for Gc" }),
  ).toContainText("6 times");
  await expect(
    page.locator('li[data-kind="look"] button', {
      hasText: "OLL 33 taken for OLL 45",
    }),
  ).toContainText("5 times");
});

test("the window: 30 days brings back what faded from the week", async ({
  page,
}) => {
  await openWeak(page);
  await expect(line(page, "cross:6")).toHaveCount(0);
  await page.locator('[data-part="weak-window"] [data-days="30"]').click();
  await expect(page$(page)).toHaveAttribute("data-days", "30");
  await expect(line(page, "cross:6")).toContainText("plan too long 9 of 25");
  await expect(line(page, "cross:7")).toContainText("10 of 22");
  // The keys choose back.
  await page.keyboard.press("ArrowLeft");
  await expect(page$(page)).toHaveAttribute("data-days", "7");
  await expect(line(page, "cross:6")).toHaveCount(0);
});

test("from the keys: ↓ walks the lines, Enter opens one, Escape leads to Practice", async ({
  page,
}) => {
  await openWeak(page);
  await page.locator("h1").click();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(":focus")).toHaveAttribute(
    "data-action",
    "weak-open",
  );
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(":focus")).toContainText("Cross of 8 moves");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/trainers\/cross\/practice$/);
  await expect(
    page.locator('[data-action="tr-level"][data-level="eight"]'),
  ).toHaveAttribute("aria-checked", "true");
  // One screen at a time: the list it was opened from, then Practice.
  await page.keyboard.press("Escape");
  await expect(page$(page)).toHaveAttribute("data-state", "spots");
  await page.locator("h1").click();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/trainers$/);
});

test("an F2L case opens its slot's drill with that case first", async ({
  page,
}) => {
  await openWeak(page);
  const key = (await keys(page))[1] as string;
  const [, set, caseId] = key.split(":");
  await line(page, key).click();
  await expect(page).toHaveURL(new RegExp(`#/trainers/${set}/practice$`));
  await expect(page.locator('[data-part="train-drill"]')).toHaveAttribute(
    "data-case-id",
    caseId as string,
  );
});

test("a confused pair opens Recognise on it: the group that holds both, else All with look-alikes", async ({
  page,
}) => {
  await openWeak(page);
  const aa = page.locator('li[data-kind="look"] button', {
    hasText: "Aa taken for Ab",
  });
  await aa.click();
  await expect(page).toHaveURL(/#\/trainers\/pll\/practice\/recognise\/bars$/);
  await expect(page.locator('[data-part="tr-task"]')).toHaveAttribute(
    "data-group",
    "bars",
  );

  await openWeak(page);
  await page
    .locator('li[data-kind="look"] button', { hasText: "Ga taken for Gc" })
    .click();
  await expect(page).toHaveURL(/#\/trainers\/pll\/practice\/recognise$/);
  await expect(page.locator('[data-part="tr-task"]')).toHaveAttribute(
    "data-group",
    "all",
  );
  const task = page.locator('[data-part="tr-task"]');
  const choices = task.locator('[data-action="rec-pick"]');
  await expect(choices).toHaveCount(2);
  for (let turn = 1; turn <= 6; turn++) {
    await expect(task).toHaveAttribute("data-phase", "ask");
    await expect(task.locator('[data-part="tr-progress"]')).toHaveText(
      `${turn} / 6`,
    );
    const answer = await task.getAttribute("data-test-answer");
    expect(["Ga", "Gc"]).toContain(answer);
    await task
      .locator(`[data-action="rec-pick"][data-case="${answer}"]`)
      .click();
  }
  await expect(task.locator('[data-part="tr-progress"]')).toHaveText(
    "6 of 6 correct",
  );
  await task.locator('a[href="#/weak"]').click();
  await expect(page).toHaveURL(/#\/weak$/);

  await page
    .locator('li[data-kind="look"] button', { hasText: "OLL 33" })
    .click();
  await expect(page).toHaveURL(/#\/trainers\/oll\/practice\/recognise$/);
  await expect(choices).toHaveCount(2);
  await expect(task.locator('[data-part="tr-progress"]')).toHaveText("1 / 6");
});

test("a mark opens the trainer of its step", async ({ page }) => {
  await openWeak(page);
  await line(page, "mark:f2l").click();
  // The slot with cases in Mine, on Mine.
  await expect(page).toHaveURL(/#\/trainers\/f2l\/practice$/);
  await expect(page.locator('[data-part="train-drill"]')).toBeVisible();
  await openWeak(page);
  await line(page, "mark:cross").click();
  await expect(page).toHaveURL(/#\/trainers\/cross\/practice$/);
});

test("too little, and nothing at all, are said in a line", async ({ page }) => {
  await openWeak(page, "weak-thin");
  await expect(page$(page)).toHaveAttribute("data-state", "thin");
  await expect(page.locator('[data-part="weak-note"]')).toContainText(
    "five tries of one case",
  );
  await openWeak(page, "weak-empty", "&lang=ru");
  await expect(page$(page)).toHaveAttribute("data-state", "empty");
  await expect(page.locator('[data-part="weak-note"]')).toContainText(
    "Слабые места появятся после нескольких тренировок",
  );
  await expect(page.locator('li[data-part="spot"]')).toHaveCount(0);
});

test("Today leads here", async ({ page }) => {
  await page.goto(`/?state=goals-marks&now=${NOW}#/today`);
  await page.locator('[data-action="today-weak"]').click();
  await expect(page).toHaveURL(/#\/weak$/);
  await expect(page$(page)).not.toHaveAttribute("data-state", "loading");
  await page.locator("a[data-back]").click();
  await expect(page).toHaveURL(/#\/today$/);
});
