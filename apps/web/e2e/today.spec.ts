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
  for (let step = 0; step < 20; step++) {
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
  // An empty plan holds 25 solves ready; an exercise of one's own is a press away, and
  // the kinds then have the keys.
  await expect(page.locator('[data-part="goal-target-edit"]')).toHaveAttribute(
    "data-value",
    "25",
  );
  await page.locator('[data-action="today-choose"]').focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(":focus")).toHaveAttribute(
    "data-part",
    "goal-kind",
  );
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
  // The first goal leads, with what is left of it; the other five stand under it.
  await expect(part(page, "today-left")).toHaveText("100 solves left");
  await expect(page.locator('[data-action="today-start"]')).toHaveText(
    "Continue 3×3",
  );
  await expect(count(page, "cross-pair")).toHaveText(/^0\s*\/\s*20\b/);
  await expect(count(page, "drill")).toHaveCount(3);
  // The plan is kept: a reload shows the same six.
  await page.reload();
  await expect(part(page, "today-left")).toHaveText("100 solves left");
  await expect(page.locator('li[data-part="goal"]')).toHaveCount(5);
});

test("a solve and a trainer round move the counts, and a goal opens its work", async ({
  page,
}) => {
  await enableAlgorithms(page);
  await inspectionOff(page);
  await keyboardSolve(page);
  await page.waitForTimeout(250);
  await page.keyboard.press("KeyG");
  await page.locator('[data-action="today-choose"]').click();
  await page
    .locator('[data-part="goal-kind"][aria-checked="true"]')
    .first()
    .focus();
  await page.keyboard.type("5");
  await page.keyboard.press("Enter");
  await addByKeys(page, "cross", "10");
  await page.keyboard.press("Escape");
  // The solve made before the goal existed counts: the day is the day.
  await expect(part(page, "today-left")).toHaveText("4 solves left");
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
  await expect(part(page, "today-left")).toHaveText("3 solves left");

  // The cross goal opens the cross trainer in the cross mode, its count in the header;
  // one round made counts there at once.
  await goal(page, "cross").locator('[data-action="goal-open"]').click();
  await expect(page).toHaveURL(/#\/trainers\/cross\/practice$/);
  const back = page.locator('[data-action="train-goal"]');
  await expect(back).toHaveText("0/10");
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
  await expect(back).toHaveText("1/10");
  await back.click();
  await expect(page).toHaveURL(/#\/today$/);
  await expect(count(page, "cross")).toHaveText(/^1\s*\/\s*10\b/);
});

test("a rest day is kept, and the timer's ring says nothing is asked", async ({
  page,
}) => {
  await page.goto("/#/today");
  await page.locator('[data-action="today-plans"]').click();
  await page.locator('[data-action="today-starter"]').first().click();
  await expect(page.locator('[data-action="today-start"]')).toBeVisible();
  await expect(page.locator('li[data-part="goal"]')).toHaveCount(2);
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

test("a ceiling and the inspection goal read the right way round", async ({
  page,
}) => {
  // The owner's day: 112 solves today under a ceiling of 100, inspection lengths kept.
  await page.goto("/?state=goals-plan&now=2026-12-08T18:00#/today");
  const most = page.locator('li[data-part="goal"][data-bound="max"]');
  await expect(most).toHaveAttribute("data-limit", "over");
  await expect(most).not.toHaveAttribute("data-done", /.*/);
  await expect(most.locator('[data-part="goal-count"]')).toHaveText(
    /^112\s*\/\s*100\b/,
  );
  // Never the next thing to start, never counted among the goals of the day.
  await expect(most).not.toHaveAttribute("data-next", /.*/);
  await expect(page.locator('[data-action="today-done"]')).toHaveText("1 done");
  // Inspection: the day's median over the target, then the share kept.
  await expect(count(page, "inspection")).toHaveText(
    /^\d+\.\d\s*\/\s*8 s · \d+ %/,
  );
  await expect(count(page, "inspection")).toHaveAttribute("data-share", /\d+/);
  // Over its ceiling the day is not all done even when the work is.
  await page.locator('[data-action="today-edit"]').click();
  const rules = page.locator('[data-part="goal-rules"]');
  await expect(rules.locator('[data-action="goal-night"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // The ao12 threshold steps by tenths and is typed with a comma too.
  const limit = rules.locator('[data-part="goal-ao12-edit"]');
  await expect(limit).toHaveAttribute("data-value", "12000");
  await limit.locator('[data-step="down"]').click();
  await expect(limit).toHaveAttribute("data-value", "11900");
  await limit.locator("input").fill("11,5");
  await limit.locator("input").press("Enter");
  await expect(limit).toHaveAttribute("data-value", "11500");
  // Off and on: the rules are the ceiling's, changed and taken off in the plan.
  await rules.locator('[data-action="goal-night"]').click();
  await expect(rules.locator('[data-action="goal-night"]')).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await rules.locator('[data-action="goal-ao12"]').click();
  await expect(limit).toHaveCount(0);
  // Kept in the plan: out of editing and back, the rules stand as left.
  await page.locator('[data-action="today-edit"]').click();
  await page.locator('[data-action="today-edit"]').click();
  await expect(
    page.locator('[data-part="goal-rules"] [data-action="goal-night"]'),
  ).toHaveAttribute("aria-pressed", "false");
  await expect(
    page.locator('[data-part="goal-rules"] [data-action="goal-ao12"]'),
  ).toHaveAttribute("aria-pressed", "false");
});

test("a ceiling and the inspection goal are added from the keys; with inspection off Today says so", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.keyboard.press("KeyG");
  await page.locator('[data-action="today-choose"]').click();
  await page
    .locator('[data-part="goal-kind"][aria-checked="true"]')
    .first()
    .focus();
  await page.keyboard.press("Enter");
  await addByKeys(page, "solves-max", "80");
  await addByKeys(page, "inspection", "8");
  await page.keyboard.press("Escape");
  // A minimum and a ceiling of the same solves: the minimum leads, the ceiling is a row.
  await expect(part(page, "today-left")).toHaveText("100 solves left");
  await expect(count(page, "solves")).toHaveCount(1);
  await expect(
    page.locator(
      'li[data-part="goal"][data-bound="max"] [data-part="goal-name"]',
    ),
  ).toHaveText("Solves, at most");
  await expect(count(page, "inspection")).toHaveText(/^–\s*\/\s*8 s/);
  // Inspection off on the timer: the goal cannot measure, and says so in its place.
  await page.keyboard.press("Escape");
  await expect(page.locator('main[data-part="today"]')).toHaveCount(0);
  await inspectionOff(page);
  await page.keyboard.press("KeyG");
  await expect(
    goal(page, "inspection").locator('[data-part="goal-off"]'),
  ).toHaveText("Inspection is off");
  await expect(goal(page, "inspection")).toHaveAttribute("data-off", "true");
});

test("the targeted day is set up in one press, with its weekdays, and then edited as any plan", async ({
  page,
}) => {
  // Sunday: PLL recognition and the competition are asked for, OLL recognition is not.
  await page.goto("/?now=2026-12-13T18:00#/today");
  await page.locator('[data-action="today-plans"]').click();
  await page
    .locator('[data-action="today-starter"][data-starter="targeted"]')
    .click();
  // The cross leads; the other eight asked for today stand under it.
  await expect(page.locator('[data-action="today-start"]')).toHaveText(
    "Continue Cross",
  );
  const today = page.locator('[data-part="today-list"] > li[data-goal-id]');
  await expect(today).toHaveCount(8);
  for (const kind of [
    "cross-plan",
    "cross-pair",
    "slow",
    "look-pll",
    "drill",
    "inspection",
    "competition",
  ])
    await expect(goal(page, kind)).toHaveCount(1);
  await expect(page.locator('li[data-bound="max"]')).toHaveCount(1);
  await expect(count(page, "cross-plan")).toHaveText(/^0\s*\/\s*80\s*%/);
  const later = page.locator('[data-part="today-later-list"] > li');
  await expect(later).toHaveCount(1);
  await expect(later).toContainText("OLL recognition");
  await expect(later).toContainText("Tue, Thu, Sat");

  // Ordinary goals now: the competition's days and a target are changed in the plan.
  await page.locator('[data-action="today-edit"]').click();
  const plan = page.locator('[data-part="today-plan"] > li[data-goal-id]');
  await expect(plan).toHaveCount(10);
  await expect(
    page.locator('[data-part="today-plan"] > li[data-kind="look-pll"]'),
  ).toContainText("Mon, Wed, Fri, Sun");
  const competition = page.locator(
    '[data-part="today-plan"] > li[data-kind="competition"]',
  );
  await expect(competition).toContainText("Sun");
  await competition.locator('[data-action="goal-days"]').click();
  await competition
    .locator('[data-action="goal-weekday"][data-day="4"]')
    .click();
  await expect(competition).toContainText("Fri, Sun");
  const crossPlan = page.locator(
    '[data-part="today-plan"] > li[data-kind="cross-plan"]',
  );
  await crossPlan.locator('[data-step="up"]').click();
  await expect(
    crossPlan.locator('[data-part="goal-target-edit"]'),
  ).toHaveAttribute("data-value", "85");
  // The plan is kept as edited.
  await page.reload();
  await page.locator('[data-action="today-edit"]').click();
  await expect(
    page.locator('[data-part="today-plan"] > li[data-kind="competition"]'),
  ).toContainText("Fri, Sun");
  await expect(
    page.locator(
      '[data-part="today-plan"] > li[data-kind="cross-plan"] [data-part="goal-target-edit"]',
    ),
  ).toHaveAttribute("data-value", "85");
  // Pressed again, the ready plan adds nothing it already holds.
  await expect(
    page.locator('[data-action="today-starter"][data-starter="targeted"]'),
  ).toBeDisabled();
});

test("an empty plan starts with the 25 solves it holds, changed in place", async ({
  page,
}) => {
  await page.goto("/#/today");
  const first = page.locator('[data-part="goal-target-edit"]');
  await first.locator('[data-step="up"]').click();
  await expect(first).toHaveAttribute("data-value", "30");
  // Nothing is kept until it starts: then the plan holds it and the timer is in view.
  await page.locator('[data-action="today-first-start"]').click();
  await expect(page.locator("[data-timer-surface]")).toBeVisible();
  await page.keyboard.press("KeyG");
  await expect(part(page, "today-left")).toHaveText("30 solves left");
});

test("a day under way: one goal leads, the reached fold into one line", async ({
  page,
}) => {
  await page.goto("/?state=goals-mid&algorithms=1&lang=ru#/today");
  await expect(part(page, "today-left")).toHaveText("Осталось 36 сборок");
  await expect(page.locator('[data-action="today-start"]')).toHaveText(
    "Продолжить 3×3",
  );
  await expect(page.locator('[data-weight="primary"]')).toHaveCount(1);
  const reached = page.locator('[data-action="today-done"]');
  await expect(reached).toHaveText("2 выполнено");
  await expect(
    page.locator('[data-part="today-done"] li[data-part="goal"]').first(),
  ).toBeHidden();
  await reached.click();
  await expect(
    page.locator('[data-part="today-done"] li[data-part="goal"]'),
  ).toHaveCount(2);
  // A drill opened from its goal holds the goal's count, a press back to Today; the
  // drill's own tally is named for what it counts.
  await goal(page, "drill")
    .filter({ hasText: "PLL" })
    .locator('[data-action="goal-open"]')
    .click();
  await expect(page).toHaveURL(/#\/trainers\/pll\/practice\/cube$/);
  const back = page.locator('[data-action="train-goal"]');
  await expect(back).toHaveText("37/100");
  await expect(page.locator('[data-action="train-results"]')).toHaveText(
    /^Случаи на сегодня: \d+ из \d+$/,
  );
  await back.click();
  await expect(page).toHaveURL(/#\/today$/);
  // Another trainer is no goal's: its header holds no count.
  await page.evaluate(() => {
    location.hash = "#/trainers/oll/practice/cube";
  });
  await expect(page.locator('[data-part="trainers-head"]')).toBeVisible();
  await expect(page.locator('[data-action="train-goal"]')).toHaveCount(0);
});
