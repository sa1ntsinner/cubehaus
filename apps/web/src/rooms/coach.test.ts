import { algorithmMetrics, analyze, type Trace } from "@cubehaus/coach/rhythm";
import { expect, it } from "vitest";

const moves = "R U F D B L R U F D B L".split(" ");
function trace(
  gaps: number[],
  tokens = moves.slice(0, gaps.length + 1),
): Trace {
  const offsets = [0];
  for (const gap of gaps) offsets.push((offsets.at(-1) ?? 0) + gap);
  const scramble = [...tokens]
    .reverse()
    .map((t) => (t.endsWith("'") ? t[0] : t.endsWith("2") ? t : `${t}'`))
    .join(" ");
  return { moves: tokens, offsets, ms: offsets.at(-1) ?? 0, scramble };
}
const even = (gap: number) => trace(Array(11).fill(gap));

it("reports pauses, fast runs and reversals by zero-based turn index", () => {
  const item = trace(
    [200, 200, 200, 100, 100, 100, 200, 800, 200, 200, 200],
    "R U F D B L R R' F D B L".split(" "),
  );
  const report = analyze([item]);
  expect(report.last).toMatchObject({
    ms: 2500,
    moveCount: 12,
    medianMs: 200,
    madMs: 0,
    pauses: [{ index: 8, ms: 800 }],
    bursts: [{ index: 4, count: 3, ms: 300 }],
    reversals: [7],
    batched: [],
  });
  expect(report.last?.anomalies).toContainEqual({ index: 8, ms: 800 });
  expect(report.last?.stages.flatMap((stage) => stage.moves)).toEqual(
    item.moves,
  );
  expect(report.trends).toEqual([]);
  expect(report.sequences).toEqual([]);
  expect(JSON.parse(JSON.stringify(report))).toEqual(report);
});

it("rejects malformed, incomplete or unsolved traces and never substitutes an older solve", () => {
  const good = even(150);
  const invalid = [
    null,
    { ...good, ms: 0 },
    { ...good, offsets: [0, 1] },
    { ...good, ms: good.ms - 1 },
    { ...good, scramble: "R" },
    { ...good, scramble: "R test" },
    { ...good, moves: ["", ...good.moves.slice(1)] },
    trace([200, 200, -10, 200, 200]),
    trace([200, NaN]),
  ];
  for (const bad of invalid)
    expect(analyze([good, bad as Trace])).toMatchObject({
      valid: 1,
      rejected: 1,
      last: null,
    });
  expect(analyze([])).toMatchObject({ last: null, valid: 0, rejected: 0 });
});

it("excludes packet clusters and their neighbours, leaving sparse timing unscored", () => {
  const sample = trace([200, 800, 0, 10, 700, 200, 200, 200, 200]);
  expect(analyze([sample]).last).toMatchObject({
    batched: [3, 4],
    medianMs: 200,
    madMs: 0,
    pauses: [],
    anomalies: [],
    bursts: [],
    tps: null,
  });
  expect(analyze([trace([100, 100, 100, 800])]).last).toMatchObject({
    medianMs: null,
    madMs: null,
    pauses: [],
  });
  expect(
    algorithmMetrics([sample, sample, sample]).every(
      (s) => !s.moves.includes("D B"),
    ),
  ).toBe(true);
});

it("compares adjacent equal samples and does not invent changes in steady or sparse data", () => {
  const early = Array.from({ length: 5 }, () => even(200));
  const recent = Array.from({ length: 5 }, () => even(150));
  const report = analyze([...early, ...recent]);
  expect(report.strengths).toContainEqual({
    metric: "ms",
    count: 10,
    previous: 2200,
    recent: 1650,
    delta: -550,
  });
  expect(report.weaknesses).toEqual([]);
  expect(
    analyze([...recent, ...early]).weaknesses.some(
      (t) => t.metric === "medianMs",
    ),
  ).toBe(true);
  expect(analyze([...early, ...early]).strengths).toEqual([]);
  expect(analyze([...early, ...recent.slice(1)]).trends).toEqual([]);
});

it("counts a sequence once per solve, measuring first to last turn with median and MAD", () => {
  const sample = [even(100), even(150), even(200)];
  expect(algorithmMetrics(sample.slice(1))).toEqual([]);
  expect(analyze(sample).sequences).toContainEqual({
    moves: "R U F D B L R U",
    count: 3,
    medianMs: 1050,
    madMs: 350,
  });
  expect(algorithmMetrics(sample).every((row) => row.count === 3)).toBe(true);
});

it("limits comparisons to the last twenty clean solves in a full history", () => {
  const tokens = Array.from(
    { length: 60 },
    (_, i) => moves[i % moves.length] ?? "R",
  );
  const history = Array.from({ length: 100 }, (_, i) =>
    trace(Array(59).fill(i < 80 ? 400 : i < 90 ? 200 : 150), tokens),
  );
  const report = analyze(history);
  const again = analyze(history);
  expect(report.valid).toBe(100);
  expect(report.trends.find((t) => t.metric === "ms")).toMatchObject({
    previous: 11800,
    recent: 8850,
    count: 20,
  });
  expect(again).toEqual(report);
});
it("cannot reuse timings after correcting a trace or editing an exported report", () => {
  const item = even(150);
  const a = analyze([item]);
  a.last?.pauses.push({ index: 1, ms: 1234 });
  expect(analyze([item]).last?.pauses).toEqual([]);
  item.ms++;
  expect(analyze([item]).last).toBeNull();
});
