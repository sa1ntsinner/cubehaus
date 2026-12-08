import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  enableAlgorithms,
  inspectionOff,
  keyboardSolve,
  sessionButton,
} from "./helpers";

// Today, the daily goals (DESIGN.md section 14d): a plan set up from the keys alone,
// counts that move with the work itself, and a goal that leads straight into its work.

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const goal = (page: Page, kind: string) =>
  page.locator(`li[data-part="goal"][data-kind="${kind}"]`);
const count = (page: Page, kind: string) =>
  goal(page, kind).locator('[data-part="goal-count"]');

/** Walks the kinds with the arrows to one, types its number and adds it with Enter. */
async function addByKeys(page: Page, kind: string, target: string) {
  await page.keyboard.press("Home");
  for (let step = 0; step < 16; step++) {
    const on = await page.evaluate(() =>
      document.activeElement?.getAttribute("data-value"),
    );
    if (on === kind) break;
    await page.keyboard.press("ArrowRight");
  }
  await expect(page.locator(":focus")).toHaveAttribute("data-value", kind);
  await page.keyboard.type(target);
  await page.keyboard.press("Enter");
  await expect(
    page.locator(`[data-part="goal-kind"][data-value="${kind}"]`),
  ).toHaveAttribute("aria-disabled", "true");
}

test("the owner's six goals are set up from the keys alone", async ({
  page,
}) => {
  await enableAlgorithms(page);
  await expect(sessionButton(page)).toBeEnabled();
  await page.keyboard.press("KeyG");
  await expect(page).toHaveURL(/#\/today$/);
  await expect(part(page, "today-first")).toBeVisible();
  // The first kind is where Tab lands in the add row: one Tab from the last plan.
  await page
    .locator('[data-part="goal-kind"][aria-checked="true"]')
    .first()
    .focus();
  await page.keyboard.press("Enter");
  // The first goal leads into the plan with the kinds still in hand.
  await expect(page.locator('main[data-part="today"]')).toHaveAttribute(
    "data-mode",
    "edit",
  );
  await expect(page.locator(":focus")).toHaveAttribute(
    "data-part",
    "goal-kind",
  );
  await addByKeys(page, "cross-pair", "20");
  await addByKeys(page, "slow", "50");
  await addByKeys(page, "drill-oll", "100");
  await addByKeys(page, "drill-pll", "100");
  await addByKeys(page, "drill-coll", "100");
  await expect(
    page.locator('[data-part="today-plan"] > li[data-goal-id]'),
  ).toHaveCount(6);
  await page.keyboard.press("Escape");
  await expect(page.locator('main[data-part="today"]')).toHaveAttribute(
    "data-mode",
    "view",
  );
  await expect(goal(page, "solves")).toHaveAttribute("data-next", "true");
  await expect(count(page, "solves")).toHaveText(/^0\s*\/\s*100\b/);
  await expect(count(page, "cross-pair")).toHaveText(/^0\s*\/\s*20\b/);
  await expect(count(page, "drill")).toHaveCount(3);
  // The plan is kept: a reload shows the same six.
  await page.reload();
  await expect(page.locator('li[data-part="goal"]')).toHaveCount(6);
});

test("a solve and a trainer round move the counts, and a goal opens its work", async ({
  page,
}) => {
  await enableAlgorithms(page);
  await inspectionOff(page);
  await keyboardSolve(page);
  await page.waitForTimeout(250);
  await page.keyboard.press("KeyG");
  await page
    .locator('[data-part="goal-kind"][aria-checked="true"]')
    .first()
    .focus();
  await page.keyboard.type("5");
  await page.keyboard.press("Enter");
  await addByKeys(page, "cross", "10");
  await page.keyboard.press("Escape");
  // The solve made before the goal existed counts: the day is the day.
  await expect(count(page, "solves")).toHaveText(/^1\s*\/\s*5\b/);
  await expect(count(page, "cross")).toHaveText(/^0\s*\/\s*10\b/);

  // Enter starts the first open goal: Solves, on the timer.
  await page.locator("h1").click();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-timer-surface]")).toBeVisible();
  await keyboardSolve(page);
  await page.waitForTimeout(250);
  await expect(page.locator('[data-action="today"]')).toHaveAttribute(
    "data-all",
    "2",
  );
  await page.keyboard.press("KeyG");
  await expect(count(page, "solves")).toHaveText(/^2\s*\/\s*5\b/);

  // The cross goal opens the cross trainer in the cross mode; one round made counts.
  await goal(page, "cross").locator('[data-action="goal-open"]').click();
  await expect(page).toHaveURL(/#\/trainers\/cross\/practice$/);
  const section = page.locator('[data-part="tr-task"][data-trainer="cross"]');
  await expect(section).toHaveAttribute("data-phase", "ready");
  await page.locator("h1").click();
  await page.keyboard.press("Space");
  await expect(section).toHaveAttribute("data-phase", "inspect");
  await page.keyboard.press("Space");
  await expect(section).toHaveAttribute("data-phase", "execute");
  await page.keyboard.press("Space");
  await expect(section).toHaveAttribute("data-phase", "answer");
  await page.keyboard.press("y");
  await expect(section).toHaveAttribute("data-phase", "revealed");
  await page.evaluate(() => {
    location.hash = "#/today";
  });
  await expect(count(page, "cross")).toHaveText(/^1\s*\/\s*10\b/);
});

test("a rest day is kept, and the timer's ring says nothing is asked", async ({
  page,
}) => {
  await page.goto("/#/today");
  await expect(part(page, "today-first")).toBeVisible();
  await page.locator('[data-action="today-starter"]').first().click();
  await expect(page.locator('li[data-part="goal"]')).toHaveCount(3);
  await page.locator('[data-action="today-rest"]').click();
  await expect(page.locator('main[data-part="today"]')).toHaveAttribute(
    "data-state",
    "rest",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-action="today"] svg')).toHaveAttribute(
    "data-today",
    "none",
  );
});
