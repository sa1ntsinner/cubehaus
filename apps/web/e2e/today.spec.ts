import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  enableAlgorithms,
  inspectionOff,
  keyboardSolve,
  letGo,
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
  await page.keyboard.press("KeyG");
  await expect(part(page, "today-left")).toHaveText("3 solves left");

  // The cross goal opens the cross trainer in the cross mode, its count in the header;
  // one round made counts there at once.
  await goal(page, "cross").locator('[data-action="goal-open"]').click();
  await expect(page).toHaveURL(/#\/trainers\/cross\/practice$/);
  const back = page.locator('[data-part="train-goal"]');
  await expect(back).toHaveText("0/10");
  const section = page.locator('[data-part="tr-task"][data-trainer="cross"]');
  await expect(section).toHaveAttribute("data-phase", "ready");
  await letGo(page);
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

test("a rest day is kept", async ({ page }) => {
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
  await page.keyboard.press("KeyG");
  await expect(page.locator('main[data-part="today"]')).toHaveAttribute(
    "data-state",
    "rest",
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
  // The one reached stays in the list, after the rest: nothing is folded.
  await expect(
    page.locator('[data-part="today-list"] li[data-part="goal"][data-done]'),
  ).toHaveCount(1);
  await expect(page.locator("details, summary")).toHaveCount(0);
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

test("a day under way: one goal leads, the reached stay in the list after it", async ({
  page,
}) => {
  await page.goto("/?state=goals-mid&algorithms=1&lang=ru#/today");
  await expect(part(page, "today-left")).toHaveText("Осталось 36 сборок");
  await expect(page.locator('[data-action="today-start"]')).toHaveText(
    "Продолжить 3×3",
  );
  await expect(page.locator('[data-weight="primary"]')).toHaveCount(1);
  const reached = page.locator(
    '[data-part="today-list"] li[data-part="goal"][data-done]',
  );
  await expect(reached).toHaveCount(2);
  await expect(reached.first()).toBeVisible();
  // After every goal still open.
  const order = await page
    .locator('[data-part="today-list"] li[data-part="goal"]')
    .evaluateAll((rows) => rows.map((row) => row.hasAttribute("data-done")));
  expect(order.indexOf(true)).toBe(order.length - 2);
  // A drill opened from its goal holds the goal's count in its way back to Today; the
  // drill's own tally is named for what it counts.
  await goal(page, "drill")
    .filter({ hasText: "PLL" })
    .locator('[data-action="goal-open"]')
    .click();
  await expect(page).toHaveURL(/#\/trainers\/pll\/practice\/cube$/);
  const back = page.locator('[data-part="train-goal"]');
  await expect(back).toHaveText("37/100");
  await back.click();
  await expect(page).toHaveURL(/#\/today$/);
  // Another trainer is no goal's: its header holds no count.
  await page.evaluate(() => {
    location.hash = "#/trainers/oll/practice/cube";
  });
  await expect(page.locator('[data-part="trainers-head"]')).toBeVisible();
  await expect(page.locator('[data-part="train-goal"]')).toHaveCount(0);
});

// 2026-12-15: a goal in the plan is one row; its grip moves it, by a drag or by ↑ ↓.
test("a goal in the plan is moved by its grip, dragged or from the keys, and removed from its row", async ({
  page,
}) => {
  await page.goto("/?state=goals-history&now=2026-12-08T18:00#/today");
  await page.locator('[data-action="today-edit"]').click();
  const rows = page.locator('[data-part="today-plan"] > li[data-goal-id]');
  const names = () => rows.locator('[data-part="goal-name"]').allTextContents();
  const before = await names();
  expect(before.length).toBeGreaterThan(3);
  // One line a goal: grip, name, target and removal side by side.
  const first = rows.first();
  const [grip, target, bin] = await Promise.all([
    first.locator('[data-action="goal-grip"]').boundingBox(),
    first.locator('[data-part="goal-target-edit"]').boundingBox(),
    first.locator('[data-action="goal-remove"]').boundingBox(),
  ]);
  if (!grip || !target || !bin) throw new Error("a part of the row is missing");
  expect(
    Math.abs(grip.y + grip.height / 2 - (bin.y + bin.height / 2)),
  ).toBeLessThan(4);
  expect(
    Math.abs(target.y + target.height / 2 - (bin.y + bin.height / 2)),
  ).toBeLessThan(4);
  // Dragged from the third place to the top.
  const third = rows.nth(2).locator('[data-action="goal-grip"]');
  const box = await third.boundingBox();
  if (!box) throw new Error("no grip");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 12; step++)
    await page.mouse.move(x, y - step * 25);
  await page.mouse.up();
  await expect
    .poll(names)
    .toEqual([before[2], before[0], before[1], ...before.slice(3)]);
  // From the keys: ↓ on the grip moves it one place and keeps the focus on it.
  await rows.first().locator('[data-action="goal-grip"]').focus();
  await page.keyboard.press("ArrowDown");
  await expect
    .poll(names)
    .toEqual([before[0], before[2], before[1], ...before.slice(3)]);
  await expect(rows.nth(1).locator('[data-action="goal-grip"]')).toBeFocused();
  // Removed from its row's end.
  await rows.last().locator('[data-action="goal-remove"]').click();
  await expect(rows).toHaveCount(before.length - 1);
});

test("at 320 px in Russian a goal in the plan keeps one row and whole words", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?state=goals-history&lang=ru&now=2026-12-08T18:00#/today");
  await page.locator('[data-action="today-edit"]').click();
  const rows = page.locator('[data-part="today-plan"] > li[data-goal-id]');
  await expect(rows.first()).toBeVisible();
  const report = await rows.evaluateAll((all) =>
    all.flatMap((row) => {
      const bin = row.querySelector('[data-action="goal-remove"]');
      const name = row.querySelector('[data-part="goal-name"]');
      if (!bin || !name) return ["missing"];
      const out: string[] = [];
      if (bin.getBoundingClientRect().right > innerWidth)
        out.push("past the edge");
      // A word cut at the line's end reads as two words: each line ends where a word does.
      const range = document.createRange();
      range.selectNodeContents(name);
      const lines = [...range.getClientRects()].length;
      const words = (name.textContent ?? "").split(/\s+/).length;
      if (lines > words) out.push(`${name.textContent} cut`);
      return out;
    }),
  );
  expect(report).toEqual([]);
});

// 2026-12-15: a goal may count its screen's minutes from the activity record.
test("a goal in minutes counts its screen's time, is named by it, and is set from its options", async ({
  page,
}) => {
  await page.goto("/?state=goals-minutes&now=2026-12-15T18:00#/today");
  const row = (id: string) =>
    page.locator(`li[data-part="goal"][data-goal-id="${id}"]`).first();
  // Seeded: 18 min of slow turning, 15 of PLL recognition (reached), 41 on the 3×3 timer.
  await expect(row("min-slow").locator('[data-part="goal-name"]')).toHaveText(
    "Metronome",
  );
  await expect(row("min-slow")).toContainText("18 / 30 min");
  await expect(page.locator('[data-part="today-left"]')).toHaveText(
    "19 min left",
  );
  await page.locator('[data-action="today-edit"]').click();
  const editing = (id: string) =>
    page.locator(`li[data-editing][data-goal-id="${id}"]`);
  await editing("min-slow").locator('[data-action="goal-days"]').click();
  // The unit is in the stepper: `30 min`.
  await expect(
    editing("min-slow").locator('[data-part="goal-target-edit"]'),
  ).toContainText("min");
  const toggle = editing("min-slow").locator('[data-action="goal-minutes"]');
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  // Back to a count: the target is its runs, with no unit.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(
    editing("min-slow").locator('[data-part="goal-name"]'),
  ).toHaveText("Metronome");
  await expect(editing("min-slow").locator("input")).toHaveValue("20");
  // Out of Edit, the plan as read back from the store: a count again.
  await page.locator('[data-action="today-edit"]').click();
  await expect(row("min-slow")).toContainText("Metronome");
  await expect(row("min-slow")).not.toContainText("min");
  await expect(row("min-pll")).toContainText("PLL recognition");
});

test("the Continue plate keeps its type when reading text grows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(
    "/?state=goals-plan&type=1.3&now=2026-12-08T18:00&lang=ru#/today",
  );
  const plate = page.locator('[data-action="today-start"]');
  await expect(plate).toHaveCSS("font-size", "15px");
  await expect(plate).toHaveCSS("white-space", "normal");
});

test("both Today actions stay centred on the title after rotation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=goals-plan&now=2026-12-08T18:00&lang=ru#/today");
  const icons = part(page, "today-actions").locator("svg");
  await expect(icons).toHaveCount(2);
  await page.setViewportSize({ width: 844, height: 390 });
  const offsets = await icons.evaluateAll((nodes) => {
    const middle = (el: Element) => {
      const box = el.getBoundingClientRect();
      return box.y + box.height / 2;
    };
    const title = document.querySelector("main h1");
    if (!title) throw Error("Missing heading");
    return nodes.map((icon) => Math.abs(middle(icon) - middle(title)));
  });
  expect(Math.max(...offsets)).toBeLessThan(1);
});

test("ready plans have plates and whole goals without trailing dots", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=goals-empty&lang=ru#/today");
  await page.locator('[data-action="today-plans"]').click();
  const plans = page.locator('[data-action="today-starter"]');
  await expect(plans.first()).toBeVisible();
  for (const plan of await plans.all()) {
    await expect(plan).toHaveAttribute("data-look", "plate", { timeout: 1500 });
    const goals = plan.locator('[data-part="starter-goals"]');
    await expect(goals).not.toContainText("·");
    expect(
      await goals
        .locator(":scope > span")
        .evaluateAll(
          (items) =>
            items.length > 0 &&
            items.every(
              (e) =>
                e.getClientRects().length === 1 &&
                e.scrollWidth <= e.clientWidth + 1,
            ),
        ),
    ).toBe(true);
  }
});

test("a held ready plan lights the whole row without shrinking", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=goals-empty&lang=ru#/today");
  await page.locator('[data-action="today-plans"]').click();
  const plan = page.locator('[data-action="today-starter"]').first();
  await plan.hover();
  const width = await plan.evaluate((e) => e.getBoundingClientRect().width);
  const ground = await plan.evaluate((e) => {
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--row-press)";
    e.append(probe);
    const pressed = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return pressed;
  });
  await page.mouse.down();
  await plan.evaluate(async (e) => {
    await Promise.all(e.getAnimations().map((a) => a.finished));
  });
  expect
    .soft(await plan.evaluate((e) => e.getBoundingClientRect().width))
    .toBe(width);
  await expect(plan).toHaveCSS("background-color", ground);
  await page.mouse.up();
});

test("the name of a ready plan ends with its last goal", async ({ page }) => {
  await page.goto("/?state=goals-empty&lang=en#/today");
  await page.locator('[data-action="today-plans"]').click();
  const plans = page.locator('[data-action="today-starter"]');
  await plans.first().waitFor();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const plan of await plans.all()) {
      const last = await plan
        .locator('[data-part="starter-goals"] > span')
        .last()
        .textContent();
      await expect(plan).toHaveAccessibleName(
        new RegExp(`${last?.trim().replaceAll(/\s+/g, "\\s+")}$`),
      );
    }
  }
});

test("larger text scales the ready plan name with its goals", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=goals-empty&lang=ru&type=1.3#/today");
  await page.locator('[data-action="today-plans"]').click();
  const plan = page.locator('[data-action="today-starter"]').first();
  await expect(plan.locator('[data-part="starter-goals"]')).toHaveCSS(
    "font-size",
    "19.5px",
  );
  const name = plan.locator('[data-part="starter-name"]');
  const size = await name.evaluate((el) =>
    parseFloat(getComputedStyle(el).fontSize),
  );
  expect(size).toBeCloseTo(20.8);
  await expect(name).toHaveCSS("font-weight", "500");
});
