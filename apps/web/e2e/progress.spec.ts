import { performanceSeedKey } from "../src/testing/performance-data";
import { expect, test } from "./fixtures";
import {
  choose,
  chooseDataFile,
  readTimerCards,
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
  const cards = await readTimerCards(page, 16);
  expect(cards.map(({ time }) => time)).toEqual(
    Array.from({ length: 16 }, (_, i) => (i < 4 ? "6.00" : "12.00")),
  );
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
  // The average on show is the one lit in its segmented choice.
  await expect(
    page.locator('[data-action="progress-stat"][aria-checked="true"]'),
  ).toHaveText("ao12");
  await expect(part("average")).toHaveText("10.20");
  const delta = (key: string) => part("deltas").locator(`[data-key="${key}"]`);
  await expect(delta("30")).toHaveAttribute("data-sign", "faster");
  await expect(delta("30").locator("dd")).toHaveText("−1.80");
  await expect(delta("365")).toHaveCount(0);
  // Level with the best: no difference to say.
  await expect(delta("best")).toHaveCount(0);

  for (const [name, value] of [
    ["single", "6.00"],
    ["ao12", "10.20"],
  ] as const) {
    const best = part("pbs").locator(`[data-name="${name}"]`);
    await expect(best.locator("data")).toHaveText(value);
    // The year only when it is another one.
    await expect(best.locator("time")).toHaveText(/^3 Mar( 2026)?$/);
    await expect(best.locator("time")).toHaveAttribute(
      "datetime",
      "2026-03-03",
    );
  }
  // The days are a section of their own; the days in a row are the flame's to say.
  await page
    .locator('[data-part="progress-tabs"] [data-section="days"]')
    .click();
  await expect(
    part("calendar").locator('rect:not([data-level="0"])'),
  ).toHaveCount(2);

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
  await expect(page).toHaveURL(/#\/progress\/days$/);

  // A day under the pointer is read without a click, and the picked one comes back.
  await part("calendar").locator('rect[data-day="2026-03-03"]').click();
  await part("calendar").locator('rect[data-day="2026-03-02"]').hover();
  await expect(day).toHaveAttribute("data-day", "2026-03-02");
  await expect(day.locator('[data-key="best"]')).toHaveText("12.00 best");
  await page.mouse.move(0, 0);
  await expect(day).toHaveAttribute("data-day", "2026-03-03");
  await part("calendar").press("Escape");
  await expect(day).toHaveCount(0);

  await page
    .locator('[data-part="progress-tabs"] [data-section="overview"]')
    .click();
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
  await expect(events.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(part("needs")).toHaveText("An average needs 5 solves.");
  await expect(part("line")).toHaveCount(0);
  await expect(part("pbs").locator("[data-name]")).toHaveCount(0);
  await page
    .locator('[data-part="progress-tabs"] [data-section="days"]')
    .click();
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
  await expect(part("top")).toHaveAttribute("data-count", "105");
  // 105 solves, and no session of a hundred: no ao100, as among the bests.
  await expect(stat("ao12")).toHaveAttribute("aria-checked", "true");
  await expect(stat("ao100")).toHaveAttribute("aria-disabled", "true");
  await expect(stat("ao100")).toHaveAttribute(
    "title",
    "ao100 · needs 100 solves in one session",
  );
  // The folder's day holds both sessions' solves.
  await page
    .locator('[data-part="progress-tabs"] [data-section="days"]')
    .click();
  await part("calendar").locator('rect[data-day="2026-11-01"]').click();
  await expect(part("day").locator('[data-key="count"]')).toHaveText(
    "105 solves",
  );
  await page
    .locator('[data-part="progress-tabs"] [data-section="overview"]')
    .click();

  for (const name of ["ao5", "ao12"]) {
    await stat(name).click();
    await expect(stat(name)).toHaveAttribute("aria-checked", "true");
    await expect(part("best")).toBeAttached();
  }
  await stat("ao5").click();
  // The last solve is A's, and so are the five of its average.
  await expect(part("average")).toHaveText("13.67");
  await expect(part("target")).toHaveCount(1);
  await choose(action("puzzle"), "333fm");
  await expect(part("top")).toHaveAttribute("data-count", "3");
  await expect(part("average-name")).toHaveText("mo3");
  // Fewest Moves has no target: a target is a time.
  await expect(part("target")).toHaveCount(0);
  await expect(part("average")).toHaveText("22.00");
  await expect(part("pbs").locator('[data-name="single"] data')).toHaveText(
    "21",
  );

  // Several sessions: the names themselves are the ticks.
  await scopeWord("selection").click();
  await expect(part("top")).toHaveAttribute("data-count", "53");
  const b = part("event").filter({
    has: page.getByText("B", { exact: true }),
  });
  await expect(b).toHaveAttribute("aria-pressed", "false");
  await b.focus();
  await page.keyboard.press("Space");
  await expect(b).toHaveAttribute("aria-pressed", "true");
  await expect(part("top")).toHaveAttribute("data-count", "105");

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
  await expect(part("top")).toHaveAttribute("data-count", "105");
  await stat("ao5").click();
  await expect(part("average")).toHaveText("14.73");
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
  await page.goto("/#/settings/look/shown");
  await choose(page.locator("#setting-today"), "on");
  await page.goto("/#/");
  await switchSession(page, "Phone");
  // 23:30 the day before stays out; a DNF after midnight counts.
  await expect(page.locator('[data-stat="today"]')).toHaveText("2");

  await page.goto("/#/progress");
  const part = (name: string) => page.locator(`[data-part="progress-${name}"]`);
  await page
    .locator('[data-part="progress-tabs"] [data-section="days"]')
    .click();
  await expect(part("calendar")).toHaveAttribute("data-shape", "weeks");
  const today = part("calendar").locator("rect[data-day]").last();
  await expect(today).toHaveAttribute("data-count", "2");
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
  const target = part("target");
  const answer = part("target-answer").filter({ visible: true });
  // The target is on the page: a field, and no answer until a time is set.
  const field = page.locator('[data-action="progress-target"]');
  await expect(field).toBeVisible();
  await expect(answer).toHaveCount(0);
  // The trend stands before a target is set, with no level across it.
  await expect(part("goal")).toHaveCount(0);
  await field.fill("9");
  await field.press("Enter");
  await expect(target).toBeVisible();
  // Set, the trend itself reaches down to the target and draws it as a level.
  await expect(part("goal-label")).toHaveText("target 9.00");
  // 9.00 is met on 8 March; 9 March is the first day under it.
  await expect(answer).toHaveText("about 9 Mar 2026");
  await expect(answer).toHaveAttribute("data-reason", "estimate");
  await expect(part("target-left")).toHaveText(/^\d+\.\d\d to go$/);
  // T typed in the field stays in the field.
  await field.press("KeyT");
  await expect(page).toHaveURL(/#\/progress$/);
  await field.fill("9");
  await field.press("Enter");

  await part("event").filter({ hasText: "Flat" }).click();
  await expect(answer).toHaveText("no change lately");
  await part("event").filter({ hasText: "Sparse" }).click();
  await expect(answer).toHaveText("needs 7 days of 5 solves in the last 90");

  // The target is the event's: it is back after a reload.
  await page.reload();
  await part("event").filter({ hasText: "Falling" }).click();
  await expect(field).toHaveValue("9.00");
  await expect(answer).toHaveText("about 9 Mar 2026");

  // Three decimal places reach the target too, as every other figure on Progress.
  await page.goto("/#/settings/timer");
  await choose(page.locator("#setting-precision"), "3");
  await page.goto("/#/progress");
  await part("event").filter({ hasText: "Falling" }).click();
  await expect(field).toHaveValue("9.000");
});

test("Z4: the first click on a scope word counts while the page is still loading", async ({
  page,
}) => {
  // Writing the 20,000 solves into the page's own database is the fixture: it gets its own
  // wait. The page is then opened again with them there, as a person with them opens it.
  test.setTimeout(120_000);
  const address = "/?seed=20000&history=grouped#/progress";
  await page.goto(address);
  await expect
    .poll(
      () =>
        page.evaluate(
          (key) => sessionStorage.getItem(key),
          performanceSeedKey(20_000, "grouped"),
        ),
      { timeout: 90_000, intervals: [250] },
    )
    .toBe("ready");
  await page.goto("about:blank");
  // Pressed in the first frame that has the word, whatever is still to come after it.
  await page.addInitScript(() => {
    const press = () => {
      const word = document.querySelector<HTMLElement>(
        '[data-action="progress-scope"][data-value="selection"]',
      );
      if (!word) return requestAnimationFrame(press);
      Object.assign(window, { pressedEarly: true });
      word.click();
    };
    press();
  });
  await page.goto(address);
  const several = page.locator(
    '[data-action="progress-scope"][data-value="selection"]',
  );
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { pressedEarly?: boolean }).pressedEarly,
      ),
    )
    .toBe(true);
  await expect(several).toHaveAttribute("aria-checked", "true");
  await expect(page.locator('[data-part="progress-loading"]')).toHaveCount(0);
  await expect(
    page.locator('[data-part="progress-event"]').first(),
  ).toBeVisible();
  // Whatever loads after it, the choice stands.
  await page.waitForTimeout(2500);
  await expect(several).toHaveAttribute("aria-checked", "true");
});

test("the habits follow the period, and the page is not put back to loading for it", async ({
  page,
}) => {
  await page.goto("/?state=progress-day&now=2026-11-22T12:00#/progress");
  const part = (name: string) => page.locator(`[data-part="progress-${name}"]`);
  const period = page.locator('button[data-action="progress-period"]');
  await expect(
    part("distribution").locator("rect[data-count]").first(),
  ).toBeAttached();
  await expect(period).toHaveAttribute("data-value", "all");
  const all = await page
    .locator('[data-chart="spread"] [data-part="progress-marker-label"]')
    .textContent();
  await choose(period, "30");
  await expect(period).toHaveAttribute("data-value", "30");
  await expect(
    page.locator('[data-chart="spread"] [data-part="progress-marker-label"]'),
  ).not.toHaveText(all ?? "");
  // The warm-up, the hours and the weekdays share one place, chosen on a plate as the
  // period is; the plate keeps the keyboard.
  const when = page.locator('button[data-action="progress-when"]');
  await expect(when).toHaveAttribute("data-value", "warm");
  await expect(page.locator('[data-chart="warm"]')).toBeVisible();
  await choose(when, "hours");
  // Every evening at one hour: nothing to compare it with, so bars alone and no best.
  await expect(
    page.locator('[data-chart="hours"] rect[data-count]').first(),
  ).toBeAttached();
  await expect(
    page.locator('[data-chart="hours"] [data-part="progress-ring"]'),
  ).toHaveCount(0);
  await expect(page.locator('[data-chart="warm"]')).toHaveCount(0);
  await choose(when, "weekdays");
  await expect(
    page.locator('[data-chart="weekdays"] rect[data-count]').first(),
  ).toBeAttached();
  await expect(when).toBeFocused();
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

test("Patterns gives a figure and a clause a line, opens its chart, and says when there is too little", async ({
  page,
}) => {
  // Months of made-up practice with evenings faster, a warm-up and a falling level.
  await page.goto("/?state=progress-coach#/progress");
  const coach = page.locator('[data-part="progress-coach"]');
  await expect(coach.locator("h2")).toHaveText("Patterns");
  const lines = coach.locator("li");
  await expect(lines).toHaveCount(3);
  // A figure and what it is of; the whole sentence is the line's name and its tip.
  const warm = coach.locator('li[data-kind="warm"]');
  await expect(warm).toHaveText(/^\+\d\.\d\d first solve of a sitting$/);
  await expect(warm.locator("button")).toHaveAccessibleName(
    /You reach your pace after about \d+ solves/,
  );
  // A finding's chart is one click away, with the keyboard on it.
  await warm.locator('[data-action="coach-chart"]').click();
  await expect(page.locator('[data-chart="warm"] figure')).toBeFocused();
  await expect(page.locator('[data-chart="warm"]')).toBeInViewport();

  // The same amount of practice with nothing planted: no finding is made up.
  await page.goto("/?state=progress-coach-quiet#/progress");
  await expect(
    page.locator('[data-part="progress-coach"] li:not([data-kind="plateau"])'),
  ).toHaveCount(0);

  // Sixty solves are too few, and the page says so in one line.
  await page.goto("/?state=progress&lang=ru#/progress");
  await expect(
    page.locator('[data-part="progress-coach"][data-state="few"]'),
  ).toContainText("Для закономерностей нужно 100 сборок без DNF.");
});

test("the line about too few solves never ends in a figure alone on its line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const lang of ["en", "ru"]) {
    await page.goto("about:blank");
    await page.goto(
      `/?state=progress-bests&now=2026-11-22T12:00&lang=${lang}#/progress`,
    );
    const line = page.locator('[data-part="progress-coach-none"]');
    await expect(line).toBeVisible();
    // The last two words, whatever the width: on one line.
    const tops = await line.evaluate((element) => {
      const node = element.firstChild as Text;
      const words = [...node.data.matchAll(/\S+/g)].slice(-2);
      return words.map((word) => {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        return Math.round(range.getBoundingClientRect().top);
      });
    });
    expect(new Set(tops).size, `${lang}: ${tops}`).toBe(1);
  }
});

test("on a phone nothing on Progress is wider than the screen", async ({
  page,
}) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    // Reusing the same hash URL keeps the previous screen.
    await page.goto("about:blank");
    await page.goto("/?state=progress-coach&now=2026-11-22T12:00#/progress");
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
  const spread = page.locator('[data-chart="spread"]');
  const figure = spread.locator("figure");
  await expect(figure).toBeAttached();
  await figure.focus();
  await page.keyboard.press("End");
  const tip = spread.locator('[data-part="progress-tip"]');
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("solve");
  await expect(spread.locator("[data-heard][role=status]")).not.toBeEmpty();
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

test("Progress answers four questions, and the days wait behind its last line", async ({
  page,
}) => {
  await page.goto(
    "/?state=progress-day&lang=en&now=2026-11-22T12:00#/progress",
  );
  await expect(page.locator('[data-part="progress-trend"]')).toBeVisible();
  await expect(page.locator('[data-part="progress-pbs"]')).toBeVisible();
  // One chart of how the solves spread, one of when they are fast.
  await expect(page.locator("[data-chart]")).toHaveCount(2);
  const section = (name: string) =>
    page.locator(`[data-part="progress-tabs"] [data-section="${name}"]`);
  await expect(section("overview")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('[data-part="progress-practice"]')).toHaveCount(0);
  await section("days").click();
  await expect(page).toHaveURL(/#\/progress\/days$/);
  await expect(section("days")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('[data-part="progress-trend"]')).toHaveCount(0);
  await expect(page.locator('[data-part="progress-calendar"]')).toBeVisible();
  // Nothing is said under the days until one is read.
  const says = page.locator('[data-part="progress-days-says"]');
  await expect(says).toHaveText("");
  await page
    .locator('[data-part="progress-calendar"] rect[data-day]')
    .last()
    .click();
  await expect(says).not.toHaveText("");
  await section("overview").click();
  await expect(page.locator('[data-part="progress-practice"]')).toHaveCount(0);
  await expect(page.locator('[data-part="progress-trend"]')).toBeVisible();
});

test("the line of an empty Progress leaves no word alone", async ({ page }) => {
  for (const width of [320, 390, 820])
    for (const lang of ["en", "ru"]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/?state=empty&lang=${lang}#/progress`);
      const line = page.locator('[data-part="progress-empty"]');
      await expect(line).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const widths = await line.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return [...range.getClientRects()].map((rect) => rect.width);
      });
      // Balanced: the last line is at least half as long as the longest.
      expect(
        (widths.at(-1) as number) / Math.max(...widths),
        `${width} ${lang}`,
      ).toBeGreaterThan(0.5);
    }
});
