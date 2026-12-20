import { expect, test } from "./fixtures";
import {
  choose,
  chooseDataFile,
  sessionButton,
  setResultEntry,
  switchSession,
} from "./helpers";

test("progress compares stored solves and shows DNF-only days", {
  tag: "@smoke",
}, async ({ page }) => {
  await page.goto("/");
  const dates = await page.evaluate(() => ({
    now: new Date(2026, 3, 1, 9).getTime(),
    baseline: new Date(2026, 2, 2, 18).getTime() / 1000,
    improved: new Date(2026, 2, 3, 18).getTime() / 1000,
    dnf: new Date(2026, 2, 4, 18).getTime() / 1000,
  }));
  await page.clock.setFixedTime(dates.now);

  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/settings/data");
  const input = page.locator('[data-action="import-file"] input');
  await expect(input).toBeEnabled();
  await chooseDataFile(page, {
    name: "progress.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        session1: [
          ...Array.from({ length: 12 }, (_, i) => [
            [0, 12000],
            "R U",
            "",
            dates.baseline + i,
          ]),
          ...Array.from({ length: 4 }, (_, i) => [
            [0, 6000],
            "R U",
            "",
            dates.improved + i,
          ]),
        ],
        session2: [[[-1, 15000], "R U", "", dates.dnf]],
        properties: {
          sessionData: {
            1: { name: "Practice", scrType: "333" },
            2: { name: "DNF practice", scrType: "222so" },
          },
        },
      }),
    ),
  });
  await expect(
    page.locator('[data-part="data-result"][data-from="import"]'),
  ).toHaveText(/^Added 17 solves/);
  await page.goto("/#/");
  await switchSession(page, "Practice");
  const solves = page.locator('[data-part="solves"] [data-solve-id]');
  await expect(solves).toHaveCount(16);
  await page.locator('[data-action="progress"]').click();

  const part = (name: string) => page.locator(`[data-part="progress-${name}"]`);
  await expect(page).toHaveURL(/#\/progress$/);
  await expect(
    page.locator('main[data-no-timer][data-part="progress"]'),
  ).toBeVisible();

  const events = part("event");
  await expect(events).toHaveCount(2);
  await expect(part("event-name")).toHaveText(["Practice", "DNF practice"]);
  await expect(events.first()).toHaveAttribute("aria-pressed", "true");
  await expect(
    events.first().locator('[data-part="progress-event-count"]'),
  ).toHaveText("16");
  // The average on show is the one lit in its segmented choice.
  await expect(
    page.locator('[data-action="progress-stat"][aria-checked="true"]'),
  ).toHaveText("ao12");
  await expect(part("average")).toHaveText("10.20");
  const delta = (key: string) => part("deltas").locator(`[data-key="${key}"]`);
  await page.locator('[data-action="progress-details"]').click();
  await expect(delta("30")).toHaveAttribute("data-sign", "faster");
  await expect(delta("30").locator("dd")).toHaveText("−1.80");
  await expect(delta("365")).toHaveCount(0);
  await expect(delta("best")).toHaveAttribute("data-sign", "same");
  await expect(delta("best").locator("dd")).toHaveText("±0.00");

  for (const [name, value] of [
    ["single", "6.00"],
    ["ao12", "10.20"],
  ] as const) {
    const best = part("pbs").locator(`[data-name="${name}"]`);
    await expect(best.locator("data")).toHaveText(value);
    await expect(best.locator("time")).toHaveText("3 Mar 2026");
    await expect(best.locator("time")).toHaveAttribute(
      "datetime",
      "2026-03-03",
    );
  }
  const practice = (key: string) =>
    part("practice-numbers").locator(`[data-key="${key}"] dd`);
  await expect(practice("days")).toHaveText("2");
  // The run still going (G3): the last solves were weeks before "now", so none.
  await expect(practice("run")).toHaveText("0");
  await expect(
    part("calendar").locator('rect:not([data-level="0"])'),
  ).toHaveCount(2);
  await expect(practice("today")).toHaveText("0");

  // A click on a day says what it held; the arrow keys walk the days.
  const day = part("day");
  await part("calendar").locator('rect[data-day="2026-03-03"]').click();
  await expect(day.locator("span").first()).toHaveText("3 Mar 2026");
  await expect(day.locator('[data-key="count"]')).toHaveText("4 solves");
  await expect(day.locator('[data-key="mean"]')).toHaveText("6.00 mean");
  await expect(day.locator('[data-key="dnf"]')).toHaveCount(0);
  await expect(
    part("calendar").locator('rect[data-day="2026-03-03"]'),
  ).toHaveAttribute("data-picked", "true");
  await part("calendar").press("ArrowUp");
  await expect(day).toHaveAttribute("data-day", "2026-03-02");
  await expect(day.locator('[data-key="count"]')).toHaveText("12 solves");
  await expect(day.locator('[data-key="mean"]')).toHaveText("12.00 mean");
  // A week back is a day before the first solve: the calendar still has it.
  await part("calendar").press("ArrowLeft");
  await expect(day).toHaveAttribute("data-day", "2026-02-23");
  await expect(day.locator("span").nth(1)).toHaveText("no solves");
  await part("calendar").press("ArrowRight");
  await part("calendar").press("ArrowRight");
  await expect(day).toHaveAttribute("data-day", "2026-03-09");
  await expect(day.locator("span").nth(1)).toHaveText("no solves");
  await part("calendar").press("Escape");
  await expect(day).toHaveCount(0);
  await expect(page).toHaveURL(/#\/progress$/);

  // A day under the pointer is read without a click, and the picked one comes back.
  await part("calendar").locator('rect[data-day="2026-03-03"]').click();
  await part("calendar").locator('rect[data-day="2026-03-02"]').hover();
  await expect(day).toHaveAttribute("data-day", "2026-03-02");
  await expect(day.locator('[data-key="best"]')).toHaveText("12.00 best");
  await page.mouse.move(0, 0);
  await expect(day).toHaveAttribute("data-day", "2026-03-03");
  await part("calendar").press("Escape");
  await expect(day).toHaveCount(0);

  // The spread is on the page: whole seconds from 6 to 12, the 12s tallest, the median
  // drawn through them and named.
  const bars = part("distribution").locator("rect[data-count]");
  await expect(bars).toHaveCount(7);
  await expect(bars.first()).toHaveAttribute("data-count", "4");
  await expect(bars.last()).toHaveAttribute("data-count", "12");
  await expect(part("marker-label")).toHaveText("12.00 median");
  await expect(part("distribution-dnf")).toHaveCount(0);
  // A bar under the pointer says its range, its solves and their share on a plate by it;
  // the header keeps the chart's own numbers.
  const spread = page.locator('[data-chart="spread"]');
  const tip = spread.locator('[data-part="progress-tip"] > span');
  const facts = await spread.locator("[data-fact]").allTextContents();
  await part("distribution").locator("svg").scrollIntoViewIfNeeded();
  const plot = await part("distribution").locator("svg").boundingBox();
  if (!plot) throw new Error("Missing spread bounds");
  await page.mouse.move(plot.x + plot.width - 20, plot.y + plot.height / 2);
  await expect(tip).toHaveText(["12.00–13.00", "12 solves 75%"]);
  await expect(spread.locator("[data-fact]")).toHaveText(facts);
  // The arrow keys walk the bars.
  await part("distribution").press("Home");
  await expect(tip.first()).toHaveText("6.00–7.00");
  await page.mouse.move(0, 0);

  const trend = part("trend");
  // The figure carries the chart's name; the drawing itself is hidden from readers.
  await expect(trend).toHaveAttribute("aria-label", /trend, from .+, best /);
  const svg = trend.locator("svg");
  await expect(part("line")).toBeAttached();
  await svg.scrollIntoViewIfNeeded();
  const bounds = await svg.boundingBox();
  if (!bounds) throw new Error("Missing trend bounds");
  await page.mouse.move(bounds.x + bounds.width - 14, bounds.y + 20);
  await expect(part("readout-value")).toHaveText("ao12 10.20");
  await expect(part("readout-solve")).toHaveText("Solve 16 · 3 Mar 2026");

  await trend.press("Home");
  await expect(part("readout-solve")).toHaveText("Solve 12 · 2 Mar 2026");
  await trend.press("ArrowRight");
  await expect(part("readout-solve")).toHaveText("Solve 13 · 3 Mar 2026");
  await trend.press("End");
  await expect(part("readout-solve")).toHaveText("Solve 16 · 3 Mar 2026");
  await trend.press("Escape");
  await expect(page).toHaveURL(/#\/$/);
  await page.locator('[data-action="progress"]').click();

  await events.nth(1).click();
  await page.locator('[data-action="progress-details"]').click();
  await expect(events.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(part("needs")).toHaveText("An average needs 5 solves.");
  await expect(part("line")).toHaveCount(0);
  await expect(part("pbs").locator("[data-name]")).toHaveCount(0);
  await expect(practice("days")).toHaveText("1");
  await part("calendar").locator('rect[data-day="2026-03-04"]').click();
  await expect(day.locator('[data-key="count"]')).toHaveText("1 solve");
  await expect(day.locator('[data-key="mean"]')).toHaveCount(0);
  await expect(day.locator('[data-key="dnf"]')).toHaveText("1 DNF");
  // One DNF is no spread to draw.
  await expect(part("distribution")).toHaveCount(0);
  await page.keyboard.press("KeyT");
  await expect(page).toHaveURL(/#\/$/);
  await expect(sessionButton(page)).toHaveText("Practice");
});

test("folder and selected sessions combine one puzzle in chronological order", async ({
  page,
}) => {
  await page.goto("/?state=progress-scopes#/progress");
  const part = (name: string) => page.locator(`[data-part="progress-${name}"]`);
  const action = (name: string) =>
    page.locator(`[data-action="progress-${name}"]`);
  await expect(part("event-name")).toHaveText(["A", "B", "C"]);
  // What is counted and which average are words on the page, one click each.
  const scopeWord = (name: string) =>
    page.locator(`[data-action="progress-scope"][data-value="${name}"]`);
  const stat = (name: string) =>
    page.locator(`[data-action="progress-stat"][data-value="${name}"]`);
  await expect(scopeWord("session")).toHaveAttribute("aria-checked", "true");
  await scopeWord("folder").focus();
  await page.keyboard.press("Enter");
  await expect(scopeWord("folder")).toHaveAttribute("aria-checked", "true");
  await expect(part("scope-count")).toHaveText("105 solves");
  await expect(stat("ao100")).toHaveAttribute("aria-checked", "true");
  // The folder's day holds both sessions' solves.
  await expect(part("form")).toContainText("Last 50");
  await expect(part("calendar")).toHaveCount(0);
  await page.locator('[data-action="progress-details"]').click();
  await part("calendar").locator('rect[data-day="2026-11-01"]').click();
  await expect(part("day").locator('[data-key="count"]')).toHaveText(
    "105 solves",
  );

  for (const name of ["ao5", "ao12", "ao100"]) {
    await stat(name).click();
    await expect(stat(name)).toHaveAttribute("aria-checked", "true");
    await expect(part("best")).toBeAttached();
  }
  await stat("ao5").click();
  await expect(part("average")).toHaveText("12.00");
  await expect(part("target")).toHaveCount(1);
  await choose(action("puzzle"), "333fm");
  await expect(part("scope-count")).toHaveText("3 solves");
  await expect(part("average-name")).toHaveText("mo3");
  // Fewest Moves has no target: a target is a time.
  await expect(part("target")).toHaveCount(0);
  await expect(part("average")).toHaveText("22.00");
  await expect(part("pbs").locator('[data-name="single"] data')).toHaveText(
    "21",
  );

  // Several sessions: the names themselves are the ticks.
  await scopeWord("selection").click();
  await expect(part("scope-count")).toHaveText("53 solves");
  const b = part("event").filter({
    has: page.getByText("B", { exact: true }),
  });
  await expect(b).toHaveAttribute("aria-pressed", "false");
  await b.focus();
  await page.keyboard.press("Space");
  await expect(b).toHaveAttribute("aria-pressed", "true");
  await expect(part("scope-count")).toHaveText("105 solves");

  await page.keyboard.press("Escape");
  // The timer waits under Progress, so its session word is there before Progress goes.
  await expect(page.locator('main[data-part="progress"]')).toHaveCount(0);
  await expect(sessionButton(page)).toHaveText("A");
  await page.keyboard.press("ArrowUp");
  await expect(page.locator('[data-part="time"]')).toHaveText("12.00");
  await page.keyboard.press("KeyD");
  await expect(page.locator('[data-part="time"]')).toHaveText("DNF");
  await page.keyboard.press("KeyT");
  await expect(part("event-name")).toHaveText(["A", "B", "C"]);
  await scopeWord("folder").click();
  await expect(part("scope-count")).toHaveText("105 solves");
  await stat("ao5").click();
  await expect(part("average")).toHaveText("12.67");
});

test("on a phone the days are read by a tap, and today counts in the file", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const times = await page.evaluate(() => ({
    now: new Date(2026, 3, 1, 21).getTime(),
    march: new Date(2026, 2, 2, 18).getTime() / 1000,
    late: new Date(2026, 2, 31, 23, 30).getTime() / 1000,
    today: new Date(2026, 3, 1, 0, 15).getTime() / 1000,
  }));
  await page.clock.setFixedTime(times.now);
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/settings/data");
  const input = page.locator('[data-action="import-file"] input');
  await expect(input).toBeEnabled();
  await chooseDataFile(page, {
    name: "phone.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        session1: [
          ...Array.from({ length: 3 }, (_, i) => [
            [0, 10000],
            "R U",
            "",
            times.march + i,
          ]),
          [[0, 11000], "R U", "", times.late],
          [[0, 9000], "R U", "", times.today],
          [[-1, 9000], "R U", "", times.today + 1],
        ],
        properties: { sessionData: { 1: { name: "Phone", scrType: "333" } } },
      }),
    ),
  });
  await expect(
    page.locator('[data-part="data-result"][data-from="import"]'),
  ).toHaveText(/^Added 6 solves/);
  await page
    .locator('[data-part="settings-sections"] [data-section="look"]')
    .click();
  await choose(page.locator("#setting-today"), "on");
  await page.goto("/#/");
  await switchSession(page, "Phone");
  // 23:30 the day before stays out; a DNF after midnight counts.
  await expect(page.locator('[data-stat="today"]')).toHaveText("2");

  await page.goto("/#/progress");
  const part = (name: string) => page.locator(`[data-part="progress-${name}"]`);
  await page.locator('[data-action="progress-details"]').click();
  await expect(part("calendar")).toHaveAttribute("data-shape", "weeks");
  await expect(
    part("practice-numbers").locator('[data-key="today"] dd'),
  ).toHaveText("2");
  // Nothing runs off the side of a phone.
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBe(0);
  await part("calendar").locator('rect[data-day="2026-03-31"]').click();
  const day = part("day");
  await expect(day).toHaveAttribute("data-day", "2026-03-31");
  await expect(day.locator('[data-key="mean"]')).toHaveText("11.00 mean");
  await part("calendar").press("ArrowUp");
  await expect(day).toHaveAttribute("data-day", "2026-03-30");
  await expect(day.locator("span").nth(1)).toHaveText("no solves");
});

test("a target time gets a rough day, or says why it cannot", async ({
  page,
}) => {
  await page.goto("/");
  const times = await page.evaluate(() => ({
    now: new Date(2026, 2, 7, 21).getTime(),
    first: new Date(2026, 2, 1, 18).getTime() / 1000,
  }));
  await page.clock.setFixedTime(times.now);
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/settings/data");
  const input = page.locator('[data-action="import-file"] input');
  await expect(input).toBeEnabled();
  // Seven days, five solves a day, medians from 16.00 down to 10.00; then a flat
  // session and a sparse one.
  const day = 86_400;
  const daily = (medians: number[], from: number) =>
    medians.flatMap((median, index) =>
      Array.from({ length: 5 }, (_, i) => [
        [0, median],
        "R U",
        "",
        from + index * day + i * 60,
      ]),
    );
  await chooseDataFile(page, {
    name: "target.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        session1: daily(
          [16000, 15000, 14000, 13000, 12000, 11000, 10000],
          times.first,
        ),
        session2: daily(
          [12000, 12000, 12000, 12000, 12000, 12000, 12000],
          times.first,
        ),
        session3: daily([12000, 11000, 10000], times.first + 4 * day),
        properties: {
          sessionData: {
            1: { name: "Falling", scrType: "333" },
            2: { name: "Flat", scrType: "333" },
            3: { name: "Sparse", scrType: "333" },
          },
        },
      }),
    ),
  });
  await expect(
    page.locator('[data-part="data-result"][data-from="import"]'),
  ).toHaveText(/^Added 85 solves/);
  await page.goto("/#/");
  await switchSession(page, "Falling");
  await page.locator('[data-action="progress"]').click();
  const part = (name: string) => page.locator(`[data-part="progress-${name}"]`);
  await page.locator('[data-action="progress-details"]').click();
  const target = part("target");
  const answer = part("target-answer").filter({ visible: true });
  // The target is on the page: a field, and no answer until a time is set.
  const field = page.locator('[data-action="progress-target"]');
  await expect(field).toBeVisible();
  await expect(answer).toHaveCount(0);
  // The days' medians are drawn before a target is set, with no level across them.
  await expect(
    part("target-chart").locator('[data-part="progress-rule"]'),
  ).toHaveCount(0);
  await field.fill("9");
  await field.press("Enter");
  await expect(target).toBeVisible();
  // Set, the days' medians are drawn with the target as a level across them.
  await expect(
    part("target-chart").locator('[data-part="progress-rule"]'),
  ).toBeAttached();
  // 9.00 is met on 8 March; 9 March is the first day under it.
  await expect(answer).toHaveText("about 9 Mar 2026");
  await expect(answer).toHaveAttribute("data-reason", "estimate");
  await expect(part("target-slope")).toHaveText("−1.00 a day");
  await expect(part("target-basis")).toContainText(
    "estimated from 7 days, 35 solves",
  );
  // T typed in the field stays in the field.
  await field.press("KeyT");
  await expect(page).toHaveURL(/#\/progress$/);
  await field.fill("9");
  await field.press("Enter");

  await part("event").filter({ hasText: "Flat" }).click();
  await expect(answer).toHaveText("no change lately");
  await part("event").filter({ hasText: "Sparse" }).click();
  await expect(answer).toHaveText("needs 7 days of 5 solves in the last 90");
  await expect(part("target-slope")).toHaveCount(0);

  // The target is the event's: it is back after a reload.
  await page.reload();
  await page.locator('[data-action="progress-details"]').click();
  await part("event").filter({ hasText: "Falling" }).click();
  await expect(field).toHaveValue("9.00");
  await expect(answer).toHaveText("about 9 Mar 2026");

  // Three decimal places reach the target too, as every other figure on Progress.
  await page.goto("/#/settings/timer");
  await choose(page.locator("#setting-precision"), "3");
  await page.goto("/#/progress");
  await page.locator('[data-action="progress-details"]').click();
  await part("event").filter({ hasText: "Falling" }).click();
  await expect(field).toHaveValue("9.000");
});

test("Z4: the first click on a scope word counts while the page is still loading", async ({
  page,
}) => {
  await page.goto("/?seed=20000&history=grouped#/progress");
  const several = page.locator(
    '[data-action="progress-scope"][data-value="selection"]',
  );
  // At once, before the chart has come.
  await several.evaluate((word) => (word as HTMLElement).click());
  await expect(several).toHaveAttribute("aria-checked", "true");
  await expect(page.locator('[data-part="progress-loading"]')).toHaveCount(0);
  await expect(
    page.locator('[data-part="progress-event-count"]').first(),
  ).toBeVisible();
  // Whatever loads after it, the choice stands.
  await page.waitForTimeout(2500);
  await expect(several).toHaveAttribute("aria-checked", "true");
});

test("the habits follow the period, and the page is not put back to loading for it", async ({
  page,
}) => {
  await page.goto("/?state=progress-day&now=2026-11-22T12:00#/progress");
  await page.locator('[data-action="progress-details"]').click();
  const part = (name: string) => page.locator(`[data-part="progress-${name}"]`);
  const period = (name: string) =>
    page.locator(`[data-action="progress-period"][data-value="${name}"]`);
  await expect(
    part("distribution").locator("rect[data-count]").first(),
  ).toBeAttached();
  await expect(period("all")).toHaveAttribute("aria-checked", "true");
  const all = await page
    .locator('[data-chart="spread"] [data-part="progress-marker-label"]')
    .textContent();
  await period("30").click();
  await expect(period("30")).toHaveAttribute("aria-checked", "true");
  await expect(
    page.locator('[data-chart="spread"] [data-part="progress-marker-label"]'),
  ).not.toHaveText(all ?? "");
  // The warm-up, the hours and the weekdays share one panel behind its tabs, each with
  // its fastest named; the arrows walk the tabs.
  const when = (name: string) =>
    page.locator(`[data-action="progress-when"][data-value="${name}"]`);
  await expect(when("warm")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('[data-chart="warm"]')).toBeVisible();
  await when("hours").click();
  await expect(
    page.locator('[data-chart="hours"] [data-part="progress-ring"]'),
  ).toBeAttached();
  await expect(page.locator('[data-chart="warm"]')).toHaveCount(0);
  await when("hours").press("ArrowRight");
  await expect(when("weekdays")).toBeFocused();
  await expect(
    page.locator('[data-chart="weekdays"] [data-part="progress-ring"]'),
  ).toBeAttached();
  // Only the explanation of recent form folds away. The charts stay on the page.
  const explanation = part("form").locator("details");
  await expect(page.locator('[data-part="progress"] details')).toHaveCount(1);
  const summary = explanation.locator("summary");
  await expect(summary).toHaveText("How it’s calculated");
  const paragraphs = explanation.locator("p");
  await expect(paragraphs.first()).toBeHidden();
  await summary.click();
  await expect(paragraphs.first()).toBeVisible();
  await expect(paragraphs).toHaveText([
    "The median uses up to 50 recent attempts with at least 12 finishes. DNF counts as a miss for your target.",
    "After 100 attempts we compare consecutive groups of 50. We hide the change if DNFs increased.",
  ]);
  await summary.click();
  await expect(paragraphs.first()).toBeHidden();
  await expect(when("weekdays")).toHaveAttribute("aria-selected", "true");
});

test("Z7: with one average to draw, Progress says when the trend line starts", async ({
  page,
}) => {
  await page.goto("/");
  await setResultEntry(page, "typing");
  const add = async (time: string) => {
    await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
    );
    const input = page.locator('[data-part="entry-input"]');
    await input.fill(time);
    await input.press("Enter");
    await expect(page.locator('[data-part="solve-time"]').first()).toHaveText(
      time,
    );
  };
  for (const time of ["12.10", "11.20", "13.30", "12.40", "11.50"])
    await add(time);
  await page.goto("/#/progress");
  await expect(page.locator('[data-part="progress-average"]')).toBeVisible();
  await expect(page.locator('[data-part="progress-needs"]')).toHaveText(
    "The trend line needs 6 solves.",
  );
  await expect(page.locator('[data-part="progress-trend"]')).toHaveCount(0);

  await page.goto("/#/");
  await add("12.60");
  await page.goto("/#/progress");
  await expect(page.locator('[data-part="progress-trend"]')).toBeVisible();
  await expect(page.locator('[data-part="progress-needs"]')).toHaveCount(0);
});

test("Patterns says what the solves show, links to its chart, and says when there is too little", async ({
  page,
}) => {
  // Months of made-up practice with evenings faster, a warm-up and a falling level.
  await page.goto("/?state=progress-coach#/progress");
  await page.locator('[data-action="progress-details"]').click();
  const coach = page.locator('[data-part="progress-coach"]');
  await expect(coach.locator("h2")).toHaveText("Patterns");
  const lines = coach.locator("li");
  await expect(lines).toHaveCount(3);
  // The rest is one plate away (All, no count), and goes back.
  const more = coach.locator('[data-action="coach-more"]');
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(more).toHaveText("All");
  await more.click();
  await expect(more).toHaveText("Fewer");
  expect(await lines.count()).toBeGreaterThan(3);
  const warm = coach.locator('li[data-kind="warm"]');
  await expect(warm).toContainText(
    /You reach your pace after about \d+ solves/,
  );
  await expect(coach.locator('li[data-kind="hours"]')).toContainText(
    "Evenings (17:00–22:00) are your fastest hours",
  );
  // A finding's chart is one click away, with the keyboard on it.
  await warm.locator('[data-action="coach-chart"]').click();
  await expect(page.locator('[data-chart="warm"] figure')).toBeFocused();
  await expect(page.locator('[data-chart="warm"]')).toBeInViewport();

  // The same amount of practice with nothing planted: no finding is made up.
  await page.goto("/?state=progress-coach-quiet#/progress");
  await page.locator('[data-action="progress-details"]').click();
  await expect(
    page.locator('[data-part="progress-coach"] li:not([data-kind="plateau"])'),
  ).toHaveCount(0);

  // Sixty solves are too few, and the page says so in one line.
  await page.goto("/?state=progress&lang=ru#/progress");
  await page.locator('[data-action="progress-details"]').click();
  await expect(
    page.locator('[data-part="progress-coach"][data-state="few"]'),
  ).toContainText("Для закономерностей нужно 100 сборок.");
});

test("on a phone nothing on Progress is wider than the screen", async ({
  page,
}) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    // Reusing the same hash URL keeps the previous screen and its open details.
    await page.goto("about:blank");
    await page.goto("/?state=progress-coach&now=2026-11-22T12:00#/progress");
    await page.locator('[data-action="progress-details"]').click();
    await expect(
      page.locator('[data-action="progress-details"]'),
    ).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator('[data-part="progress-line"]')).toBeAttached();
    await expect(page.locator('[data-part="progress-coach"]')).toBeAttached({
      timeout: 15_000,
    });
    const wide = await page.evaluate(() => {
      const screen = document.documentElement.clientWidth;
      // A row that scrolls sideways inside its own track (the sessions, a segmented
      // choice) may hold more than the screen; nothing else may.
      return [
        ...document.querySelectorAll('main[data-part="progress"] *'),
      ].flatMap((element) => {
        if (
          element.closest(
            '[data-part="progress-events"], [data-look="segmented"], [data-heard]',
          )
        )
          return [];
        const box = element.getBoundingClientRect();
        return box.width > 0 && (box.left < -1 || box.right > screen + 1)
          ? [`${element.tagName} ${element.getAttribute("data-part") ?? ""}`]
          : [];
      });
    });
    expect(wide, `${width} px`).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
});

test("a chart's values are read from the keyboard, on a plate and aloud", async ({
  page,
}) => {
  await page.goto("/?state=progress-coach&now=2026-11-22T12:00#/progress");
  await page.locator('[data-action="progress-details"]').click();
  const steady = page.locator('[data-chart="steady"]');
  const figure = steady.locator("figure");
  await expect(figure).toBeAttached();
  await figure.focus();
  await page.keyboard.press("End");
  const tip = steady.locator('[data-part="progress-tip"]');
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("σ");
  await expect(steady.locator("[data-heard][role=status]")).not.toBeEmpty();
  await page.keyboard.press("ArrowLeft");
  await expect(tip).toBeVisible();
  // Leaving the chart puts the plate away.
  await page.keyboard.press("Tab");
  await expect(tip).toHaveCount(0);
});

test("Escape in the target field leaves the kept target as it was", async ({
  page,
}) => {
  await page.goto("/?state=progress&lang=en#/progress");
  await page.locator('[data-action="progress-details"]').click();
  const field = page.locator('[data-action="progress-target"]');
  await expect(field).toBeVisible();
  await field.fill("9");
  await field.press("Enter");
  await expect(field).toHaveValue("9.00");
  await field.fill("12");
  await field.press("Escape");
  await expect(field).not.toBeFocused();
  await expect(field).toHaveValue("9.00");
  // Back in the field and out again: 9.00 is still what is kept.
  await field.focus();
  await field.blur();
  await expect(field).toHaveValue("9.00");
});

test("progress starts with interactive trend, volume, consistency and distribution", async ({
  page,
}) => {
  await page.goto(
    "/?state=progress-day&lang=en&now=2026-11-22T12:00#/progress",
  );
  const chart = (name: string) => page.locator(`[data-chart="${name}"]`);
  await expect(page.locator('[data-part="progress-trend"]')).toBeVisible();
  for (const kind of ["steady", "spread", "volume"])
    await expect(chart(kind)).toBeVisible();
  const volume = chart("volume");
  const bars = volume.locator("rect[data-count]");
  await expect(bars).toHaveCount(28);
  const total = await bars.evaluateAll((els) =>
    els.reduce((s, e) => s + Number(e.getAttribute("data-count")), 0),
  );
  await expect(volume.locator("[data-fact] b").first()).toHaveText(
    total.toLocaleString("en-GB"),
  );
  await volume.locator("figure").press("End");
  await expect(volume.locator('[data-part="progress-tip"]')).toContainText(
    (await bars.last().getAttribute("data-count")) ?? "missing",
  );
  await volume.locator("figure").press("Home");
  await expect(volume.locator('[data-part="progress-tip"]')).toContainText(
    (await bars.first().getAttribute("data-count")) ?? "missing",
  );
  await page.locator('[data-action="progress-details"]').click();
  await expect(page.locator('[data-part="progress-practice"]')).toBeVisible();
  await expect(chart("spread")).toBeVisible();
});
