import { expect, test } from "vitest";
import {
  type ActivitySection,
  type ActivityStretch,
  activeMinutes,
  activeStreak,
  activityDays,
  activityTotals,
  createActivity,
  INSPECTION_CAP_MS,
  MERGE_GAP_MS,
  PREP_CAP_MS,
  READ_IDLE_MS,
  ROUND_CAP_MS,
  RUN_CAP_MS,
} from "./activity";

const t0 = Date.UTC(2026, 11, 7, 12);
const s = 1000;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const nextDay = (ms: number) => Date.parse(day(ms)) + 86_400_000;

function start(section: ActivitySection = "timer", at = t0) {
  let n = 0;
  const a = createActivity(() => `r${++n}`, day, nextDay);
  a.context(at, section, "333", true);
  return a;
}

function all(a: ReturnType<typeof start>, at: number) {
  const { closed, open } = a.checkpoint(at, true);
  return open ? [...closed, open] : closed;
}

const active = (rows: ActivityStretch[]) =>
  rows.reduce((sum, row) => sum + row.activeMs, 0);

test("a solve earns its inspection, its run and the preparation before it", () => {
  const a = start();
  a.timing(t0 + 40 * s, "inspecting");
  a.timing(t0 + 52 * s, "running");
  a.timing(t0 + 62 * s, null);
  a.note(t0 + 62 * s, { solves: 1 });
  // 40 s of scrambling (all of it, under the cap), 12 s inspection, 10 s solve.
  expect(all(a, t0 + 100 * s)).toMatchObject([
    {
      activeMs: 62 * s,
      counts: { solves: 1 },
      startedAt: t0,
      endedAt: t0 + 62 * s,
    },
  ]);
});

test("time after the last solve counts for nothing", () => {
  const a = start();
  a.timing(t0, "running");
  a.timing(t0 + 10 * s, null);
  a.note(t0 + 10 * s, { solves: 1 });
  expect(active(all(a, t0 + 30 * 60 * s))).toBe(10 * s);
});

test("a gap between solves counts up to the preparation cap and no further", () => {
  const a = start();
  a.timing(t0, "running");
  a.timing(t0 + 10 * s, null);
  a.timing(t0 + 10 * s + 5 * 60 * s, "running");
  a.timing(t0 + 20 * s + 5 * 60 * s, null);
  expect(active(all(a, t0 + 20 * 60 * s))).toBe(20 * s + PREP_CAP_MS);
});

test("inspection and runs stop counting at their caps", () => {
  const a = start();
  a.timing(t0, "inspecting");
  expect(a.checkpoint(t0 + 10 * 60 * s).open?.activeMs).toBe(INSPECTION_CAP_MS);
  a.timing(t0 + 10 * 60 * s, "running");
  const rows = all(a, t0 + 10 * 60 * s + 3 * RUN_CAP_MS);
  // A run straight out of inspection has no preparation of its own.
  expect(active(rows)).toBe(INSPECTION_CAP_MS + RUN_CAP_MS);
});

test("idle input on the timer screen earns nothing", () => {
  const a = start();
  for (let i = 0; i < 20; i++) a.input(t0 + i * 10 * s);
  expect(all(a, t0 + 400 * s)).toEqual([]);
});

test("trainer rounds earn the time between them, capped, and the first one since entry", () => {
  const a = start("pll", t0);
  a.attempt(t0 + 20 * s, ROUND_CAP_MS, { right: 1 });
  a.attempt(t0 + 25 * s, ROUND_CAP_MS, { wrong: 1 });
  a.attempt(t0 + 25 * s + 10 * 60 * s, ROUND_CAP_MS, { right: 1 });
  expect(all(a, t0 + 20 * 60 * s)).toMatchObject([
    { activeMs: 25 * s + ROUND_CAP_MS, counts: { right: 2, wrong: 1 } },
  ]);
});

test("sitting in a trainer without answering earns nothing", () => {
  const a = start("slow");
  for (let i = 0; i < 10; i++) a.input(t0 + i * 30 * s);
  const b = start("oll");
  b.input(t0 + 5 * s);
  expect([...all(a, t0 + 600 * s), ...all(b, t0 + 600 * s)]).toEqual([]);
});

test("reading earns up to a minute after each input, cut by the next input", () => {
  const a = start("algorithms");
  a.input(t0 + 10 * s);
  a.input(t0 + 30 * s); // 20 s
  a.input(t0 + 5 * 60 * s); // 60 s from the previous, then a gap
  expect(active(all(a, t0 + 20 * 60 * s))).toBe(
    20 * s + READ_IDLE_MS + READ_IDLE_MS,
  );
});

test("a hidden page earns nothing, and nothing earned later reaches back into it", () => {
  const a = start("settings");
  a.input(t0);
  a.context(t0 + 20 * s, "settings", "333", false);
  a.input(t0 + 30 * s); // hidden: ignored
  a.context(t0 + 50 * s, "settings", "333", true);
  expect(active(all(a, t0 + 60 * 60 * s))).toBe(20 * s);

  const b = start("timer");
  b.timing(t0, "running");
  b.timing(t0 + 10 * s, null);
  b.context(t0 + 15 * s, "timer", "333", false);
  b.context(t0 + 60 * s, "timer", "333", true);
  b.timing(t0 + 70 * s, "running"); // preparation only from the return
  b.timing(t0 + 80 * s, null);
  expect(active(all(b, t0 + 200 * s))).toBe(10 * s + 10 * s + 10 * s);
});

test("a run in progress while the page is hidden counts only the visible part", () => {
  const a = start("timer");
  a.timing(t0, "running");
  a.context(t0 + 10 * s, "timer", "333", false);
  a.context(t0 + 40 * s, "timer", "333", true);
  a.timing(t0 + 45 * s, null);
  expect(active(all(a, t0 + 100 * s))).toBe(15 * s);
});

test("a clock set back neither adds nor repeats time", () => {
  const a = start("settings");
  a.input(t0);
  a.checkpoint(t0 + 2 * s);
  a.input(t0 - 6 * s);
  a.input(t0 - 3 * 60 * 60 * s);
  expect(a.checkpoint(t0 + 3 * s).open?.activeMs).toBe(3 * s);
  // The inputs from the past are read as happening at t0 + 2 s.
  expect(active(all(a, t0 + 10 * 60 * s))).toBe(2 * s + READ_IDLE_MS);
});

test("midnight splits a stretch into the two days", () => {
  const midnight = nextDay(t0);
  const a = start("timer", midnight - 60 * s);
  a.timing(midnight - 2 * s, "running");
  a.timing(midnight + 3 * s, null);
  a.note(midnight + 3 * s, { solves: 1 });
  const rows = all(a, midnight + 10 * s);
  expect(rows.map((row) => [row.day, row.activeMs, row.counts])).toEqual([
    ["2026-12-07", 60 * s, {}],
    ["2026-12-08", 3 * s, { solves: 1 }],
  ]);
  expect(rows[0]?.endedAt).toBe(midnight);
  expect(rows[1]?.startedAt).toBe(midnight);
});

test("a return to the same section within the merge gap continues the row", () => {
  const a = start("pll");
  a.attempt(t0 + 5 * s, ROUND_CAP_MS, { right: 1 });
  a.context(t0 + 10 * s, "settings", null, true); // no input there: no row
  a.context(t0 + 20 * s, "pll", "333", true);
  a.attempt(t0 + 25 * s, ROUND_CAP_MS, { right: 1 });
  a.context(t0 + 30 * s, "pll", "333", false);
  a.context(t0 + 20 * s + MERGE_GAP_MS, "pll", "333", true);
  a.attempt(t0 + 22 * s + MERGE_GAP_MS, ROUND_CAP_MS, { right: 1 });
  const rows = all(a, t0 + 2 * MERGE_GAP_MS);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    activeMs: 5 * s + 5 * s + 2 * s,
    counts: { right: 3 },
  });
});

test("a long break, another section or another puzzle starts a new row", () => {
  const a = start("pll");
  a.attempt(t0 + 5 * s, ROUND_CAP_MS, { right: 1 });
  a.attempt(t0 + 6 * s + MERGE_GAP_MS + ROUND_CAP_MS, ROUND_CAP_MS, {
    right: 1,
  });
  a.context(t0 + 2 * MERGE_GAP_MS, "settings", null, true);
  a.input(t0 + 2 * MERGE_GAP_MS + s);
  a.context(t0 + 2 * MERGE_GAP_MS + 2 * s, "timer", "222", true);
  a.note(t0 + 2 * MERGE_GAP_MS + 3 * s, { solves: 1 });
  a.context(t0 + 2 * MERGE_GAP_MS + 4 * s, "timer", "333", true);
  a.note(t0 + 2 * MERGE_GAP_MS + 5 * s, { solves: 1 });
  const rows = all(a, t0 + 3 * MERGE_GAP_MS);
  expect(rows.map((row) => [row.id, row.section, row.event])).toEqual([
    ["r1", "pll", "333"],
    ["r2", "pll", "333"],
    ["r3", "settings", null],
    ["r4", "timer", "222"],
    ["r5", "timer", "333"],
  ]);
});

test("a typed solve earns its time and its preparation", () => {
  const a = start("timer");
  a.attempt(t0 + 5 * 60 * s, 12 * s + PREP_CAP_MS, { solves: 1 });
  expect(all(a, t0 + 6 * 60 * s)).toMatchObject([
    { activeMs: 12 * s + PREP_CAP_MS, counts: { solves: 1 } },
  ]);
});

test("a discarded open row is not returned again", () => {
  const a = start("pll");
  a.attempt(t0 + 5 * s, ROUND_CAP_MS, { right: 1 });
  const first = a.checkpoint(t0 + 6 * s).open;
  a.discard(first?.id ?? "");
  a.attempt(t0 + 10 * s, ROUND_CAP_MS, { right: 1 });
  expect(all(a, t0 + 20 * s)).toMatchObject([{ id: "r2", activeMs: 5 * s }]);
});

const rows: ActivityStretch[] = [
  {
    id: "a",
    section: "timer",
    event: "333",
    day: "2026-12-05",
    startedAt: 0,
    endedAt: 1,
    activeMs: 120_000,
    counts: { solves: 5 },
  },
  {
    id: "b",
    section: "pll",
    event: "333",
    day: "2026-12-06",
    startedAt: 0,
    endedAt: 1,
    activeMs: 30_000,
    counts: { right: 3 },
  },
  {
    id: "c",
    section: "timer",
    event: "333",
    day: "2026-12-07",
    startedAt: 0,
    endedAt: 1,
    activeMs: 600_000,
    counts: { solves: 20 },
  },
  {
    id: "d",
    section: "timer",
    event: "222",
    day: "2026-12-07",
    startedAt: 0,
    endedAt: 1,
    activeMs: 60_000,
    counts: { solves: 4 },
  },
  {
    id: "e",
    section: "slow",
    event: "333",
    day: "2026-12-08",
    startedAt: 0,
    endedAt: 1,
    activeMs: 90_000,
    counts: { slowRuns: 2, slowTicks: 120 },
  },
];

test("totals per section per day and per week", () => {
  expect(activityTotals(rows, "day")).toEqual([
    {
      day: "2026-12-05",
      section: "timer",
      activeMs: 120_000,
      counts: { solves: 5 },
    },
    {
      day: "2026-12-06",
      section: "pll",
      activeMs: 30_000,
      counts: { right: 3 },
    },
    {
      day: "2026-12-07",
      section: "timer",
      activeMs: 660_000,
      counts: { solves: 24 },
    },
    {
      day: "2026-12-08",
      section: "slow",
      activeMs: 90_000,
      counts: { slowRuns: 2, slowTicks: 120 },
    },
  ]);
  // 2026-12-05 is a Saturday: its week starts on 30 November.
  expect(
    activityTotals(rows, "week").map((row) => [
      row.day,
      row.section,
      row.activeMs,
    ]),
  ).toEqual([
    ["2026-11-30", "pll", 30_000],
    ["2026-11-30", "timer", 120_000],
    ["2026-12-07", "slow", 90_000],
    ["2026-12-07", "timer", 660_000],
  ]);
});

test("days, solves per day, minutes and streaks", () => {
  expect(
    activityDays(rows).map((d) => [d.day, activeMinutes(d.activeMs), d.solves]),
  ).toEqual([
    ["2026-12-05", 2, 5],
    ["2026-12-06", 0, 0],
    ["2026-12-07", 11, 24],
    ["2026-12-08", 1, 0],
  ]);
  // 30 s on the 6th is less than the minute a day needs.
  expect(activeStreak(rows, "2026-12-08")).toBe(2);
  expect(activeStreak(rows, "2026-12-08", 1)).toBe(4);
  expect(activeStreak(rows, "2026-12-09")).toBe(0);
});
