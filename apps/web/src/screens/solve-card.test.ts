import type { Solve } from "@cubehaus/core";
import { describe, expect, test } from "vitest";
import type { SolveRow } from "../app-state";
import { cardText, paceOf, toneOf } from "./solve-card";

const solve = (timeMs: number, more: Partial<Solve> = {}): Solve => ({
  id: String(timeMs),
  sessionId: "main",
  event: "333",
  startedAt: 0,
  timeMs,
  plus2: 0,
  dnf: false,
  scramble: "R U",
  inspectionMs: null,
  comment: null,
  input: "touch",
  ...more,
});
const rows = (solves: readonly Solve[]): SolveRow[] =>
  solves.map((one, no) => ({ solve: one, no, ao5: NaN, ao12: NaN }));

describe("the scale of a session", () => {
  const times = Array.from({ length: 21 }, (_, i) => solve(10_000 + i * 500));

  test("runs from its fastest tenth to its slowest, plain in the middle", () => {
    const pace = paceOf(rows(times), 2);
    expect(pace).toEqual({ fast: 11_000, slow: 19_000 });
    expect(toneOf(solve(9_000), pace, 2)).toBe(-4);
    expect(toneOf(solve(15_000), pace, 2)).toBe(0);
    expect(toneOf(solve(17_000), pace, 2)).toBe(2);
    expect(toneOf(solve(60_000), pace, 2)).toBe(4);
  });

  test("a lost solve or a DNF does not move it", () => {
    const plain = paceOf(rows(times), 2);
    const lost = paceOf(
      rows([...times, solve(90_000), solve(12_000, { dnf: true })]),
      2,
    );
    expect(Math.abs((lost?.slow ?? 0) - (plain?.slow ?? 0))).toBeLessThan(600);
  });

  test("there is none under five valid solves, and none where all are equal", () => {
    expect(paceOf(rows(times.slice(0, 4)), 2)).toBeNull();
    expect(toneOf(solve(9_000), null, 2)).toBe(0);
    const equal = paceOf(
      rows(Array.from({ length: 9 }, () => solve(9_000))),
      2,
    );
    expect(toneOf(solve(9_000), equal, 2)).toBe(0);
  });

  test("a penalty has its own colour, not a place on the scale", () => {
    const pace = paceOf(rows(times), 2);
    expect(toneOf(solve(9_000, { plus2: 1 }), pace, 2)).toBe(0);
    expect(toneOf(solve(9_000, { dnf: true }), pace, 2)).toBe(0);
  });
});

test("a card says the result, and what a penalty did to it", () => {
  expect(cardText(solve(62_450), 2)).toEqual({ main: "1:02.45", note: null });
  expect(cardText(solve(10_860, { plus2: 1 }), 2)).toEqual({
    main: "12.86",
    note: "+2",
  });
  expect(cardText(solve(15_950, { dnf: true }), 2)).toEqual({
    main: "DNF",
    note: "15.95",
  });
  const multi = { event: "333mbf", cubesSolved: 1, cubesAttempted: 3 } as const;
  expect(cardText(solve(1_200_000, { ...multi, dnf: true }), 2)).toEqual({
    main: "DNF",
    note: "1/3 20:00",
  });
  expect(cardText(solve(1_200_000, { ...multi, cubesSolved: 3 }), 2)).toEqual({
    main: "3/3",
    note: "20:00",
  });
});
