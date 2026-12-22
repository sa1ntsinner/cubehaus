import { expect, it } from "vitest";
import { caseMetrics } from "./case-metrics";
import type { Trace } from "./rhythm";

const oll = "F U R U' R' F'";
const pll = "R B' R F2 R' B R F2 R2";
function solution(algorithm: string): Trace {
  const moves = algorithm.split(" ");
  const scramble = [...moves]
    .reverse()
    .map((t) => (t.endsWith("'") ? t[0] : t.endsWith("2") ? t : `${t}'`))
    .join(" ");
  return {
    moves,
    scramble,
    offsets: moves.map((_, i) => i * 120),
    ms: 120 * (moves.length - 1),
  };
}
it("recognises exact OLL and PLL executions in context, excluding setup and final U turns", () => {
  expect(caseMetrics(solution(oll))).toEqual([
    { caseId: "oll-00110012", algorithm: oll, start: 0, end: 6, ms: 600 },
  ]);
  expect(caseMetrics(solution(`D ${oll} U ${pll} U2`))).toEqual([
    { caseId: "oll-00110012", algorithm: oll, start: 1, end: 7, ms: 600 },
    { caseId: "pll-01230231", algorithm: pll, start: 8, end: 17, ms: 960 },
  ]);
});
it("does not label the same moves outside a completed last layer", () => {
  for (const word of [`${pll} D`, `${oll} R`, `${oll} D ${pll}`]) {
    const rows = caseMetrics(solution(word));
    expect(rows.some((row) => row.start === 0)).toBe(false);
  }
  expect(caseMetrics({ ...solution(pll), scramble: "R" })).toEqual([]);
  expect(caseMetrics(solution(`${pll} U U'`))).toEqual([]);
});
it("does not count missing or batched timing as a fast execution", () => {
  const trace = solution(oll);
  for (const offsets of [
    [0],
    [0, 120, 110, 360, 480, 600],
    [0, 120, 120, 360, 480, 600],
    [0, 120, 124, 360, 480, 600],
  ])
    expect(caseMetrics({ ...trace, offsets })).toEqual([]);
  expect(caseMetrics({ ...trace, ms: 100 })).toEqual([]);
});
