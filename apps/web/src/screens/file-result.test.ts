import type { Solve } from "@cubehaus/core";
import { expect, test } from "vitest";
import { textFor } from "../text";
import { solveTip, spokenResult } from "./file-result";

const solve: Solve = {
  id: "a",
  sessionId: "s",
  event: "333",
  timeMs: 11_284,
  plus2: 0,
  dnf: false,
  scramble: "R",
  startedAt: 0,
  inspectionMs: null,
  comment: null,
  input: "keyboard",
};

test("a result is said with its penalty in words a screen reader reads plainly", () => {
  expect(spokenResult(solve)).toBe("11.28");
  expect(spokenResult({ ...solve, plus2: 1 })).toBe("13.28, +2");
  expect(spokenResult({ ...solve, plus2: 2 })).toBe("15.28, +4");
  expect(spokenResult({ ...solve, dnf: true })).toBe("DNF, 11.28");
  expect(spokenResult({ ...solve, plus2: 1, dnf: true })).toBe("DNF, 11.28");
  expect(spokenResult({ ...solve, event: "333fm", moves: 27 })).toBe("27");
});

test("a line's tip writes an older Russian day as the solve's window does", () => {
  const at = new Date(2025, 10, 3, 8, 5).getTime();
  expect(solveTip({ ...solve, startedAt: at }, textFor("ru"))).toBe(
    "3 нояб. 2025, 08:05",
  );
});

test("a line's tip says what its + or bracket stands for", () => {
  const words = textFor("en");
  const at = new Date(new Date().getFullYear(), 2, 3, 8, 5).getTime();
  const line = (fields: Partial<Solve>) =>
    solveTip({ ...solve, startedAt: at, ...fields }, words).split("\n");
  expect(line({})).toEqual(["3 Mar, 08:05"]);
  expect(line({ plus2: 1, inspectionMs: 15_804 })).toEqual([
    "3 Mar, 08:05",
    "+2: 11.28 + 2 = 13.28",
    "+2: inspection ran 15.80 s",
  ]);
  expect(line({ plus2: 1 })).toEqual([
    "3 Mar, 08:05",
    "+2: 11.28 + 2 = 13.28",
    "+2 set by hand",
  ]);
  expect(line({ dnf: true })).toEqual([
    "3 Mar, 08:05",
    "DNF. Stopped at 11.28",
  ]);
});
