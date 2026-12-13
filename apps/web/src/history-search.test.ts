import type { Solve } from "@cubehaus/core";
import { expect, test } from "vitest";
import { dayInFigures, findSolves, readQuery } from "./history-search";

type Found = { no: number; solve: Solve };
const at = (year: number, month: number, day: number, hour = 12) =>
  new Date(year, month - 1, day, hour).getTime();
const row = (no: number, solve: Partial<Solve> = {}): Found => ({
  no,
  solve: {
    id: `s${no}`,
    sessionId: "a",
    event: "333",
    timeMs: 10_000,
    scramble: "",
    inspectionMs: null,
    input: "keyboard",
    startedAt: at(2026, 11, 1),
    plus2: 0,
    dnf: false,
    comment: null,
    ...solve,
  },
});
const nos = (rows: readonly Found[], query: string, precision?: 2 | 3) =>
  findSolves(rows, query, precision)?.map(({ no }) => no) ?? null;

test("no words, or only spaces: no search, the whole list", () => {
  expect(readQuery("")).toBeNull();
  expect(readQuery("   ")).toBeNull();
  expect(nos([row(1)], " ")).toBeNull();
});

test("an empty session finds nothing; one solve finds itself", () => {
  expect(nos([], "12")).toEqual([]);
  expect(nos([row(1, { comment: "Lucky" })], "luck")).toEqual([1]);
});

test("a comment matches its words in any case; the order of the list stays", () => {
  const rows = [
    row(3, { comment: "Lucky PLL skip" }),
    row(2, { comment: "slow cross" }),
    row(1, { comment: "lucky" }),
  ];
  expect(nos(rows, "LUCKY")).toEqual([3, 1]);
  // Every word must match, together.
  expect(nos(rows, "lucky skip")).toEqual([3]);
  expect(nos(rows, "lucky slow")).toEqual([]);
  // Russian, with ё typed as е.
  expect(nos([row(1, { comment: "Ёлка" })], "елк")).toEqual([1]);
});

test("a whole number is the solve with that number, or a comment holding it", () => {
  const rows = [
    row(12, { comment: null }),
    row(4, { comment: "lap 12" }),
    row(1),
  ];
  expect(nos(rows, "12")).toEqual([12, 4]);
  expect(nos(rows, "1")).toEqual([4, 1]);
  expect(nos(rows, "0")).toEqual([]);
});

test("+2 and DNF find the penalty the solve shows; a DNF over a +2 is a DNF", () => {
  const rows = [
    row(4, { plus2: 1 }),
    row(3, { dnf: true }),
    row(2, { plus2: 1, dnf: true }),
    row(1, { comment: "+2 again" }),
  ];
  expect(nos(rows, "+2")).toEqual([4]);
  expect(nos(rows, "dnf")).toEqual([3, 2]);
  expect(nos(rows, "ДНФ")).toEqual([3, 2]);
  expect(nos(rows, "+2 dnf")).toEqual([]);
});

test("a mark's name in either language finds the mark, or a comment with the word", () => {
  const rows = [
    row(4, { mark: "cross" }),
    row(3, { mark: "lockup", comment: "ugh" }),
    row(2, { comment: "bad cross" }),
    row(1, { mark: "pll" }),
  ];
  expect(nos(rows, "Cross")).toEqual([4, 2]);
  expect(nos(rows, "крест")).toEqual([4]);
  expect(nos(rows, "клин")).toEqual([3]);
  expect(nos(rows, "lockup ugh")).toEqual([3]);
  expect(nos(rows, "PLL")).toEqual([1]);
  // The stored `#pll` line is not the person's words.
  expect(nos(rows, "#pll")).toEqual([]);
});

test("a date finds that local day, in any year when none is written", () => {
  const rows = [
    row(5, { startedAt: at(2026, 11, 3, 23) }),
    row(4, { startedAt: at(2026, 11, 3, 0) }),
    row(3, { startedAt: at(2026, 11, 4, 0) }),
    row(2, { startedAt: at(2025, 11, 3, 8) }),
    row(1, { startedAt: at(2025, 3, 11, 8) }),
  ];
  for (const query of ["3 Nov", "Nov 3", "nov 3", "3 ноя", "3 ноября"])
    expect(nos(rows, query), query).toEqual([5, 4, 2]);
  expect(nos(rows, "3.11")).toEqual([5, 4, 2]);
  expect(nos(rows, "3.11.2025")).toEqual([2]);
  expect(nos(rows, "03.11.25")).toEqual([2]);
  expect(nos(rows, "2025-11-03")).toEqual([2]);
  expect(nos(rows, "3 November 2026")).toEqual([5, 4]);
  expect(nos(rows, "nov 3, 2026")).toEqual([5, 4]);
  expect(nos(rows, "11 mar")).toEqual([1]);
  expect(nos(rows, "4 нояб.")).toEqual([3]);
});

test("a date that cannot be is words; a date and words together both count", () => {
  const rows = [
    row(2, { startedAt: at(2026, 11, 3), comment: "pb" }),
    row(1, { startedAt: at(2026, 11, 3) }),
  ];
  expect(nos(rows, "3 nov pb")).toEqual([2]);
  expect(nos(rows, "32.11")).toEqual([]);
  expect(nos(rows, "3.13")).toEqual([]);
  expect(nos([row(1, { comment: "12.34 lucky" })], "12.34")).toEqual([1]);
  // A month's name alone is a word of the comment.
  expect(nos([row(1, { comment: "may be" })], "may")).toEqual([1]);
});

test("a typed time finds the result as its line shows it", () => {
  const rows = [
    row(6, { timeMs: 12_734 }),
    row(5, { timeMs: 10_700, plus2: 1 }),
    row(4, { timeMs: 62_345 }),
    row(3, { timeMs: 12_791, dnf: true }),
    row(2, { timeMs: 9_120 }),
    row(1, { timeMs: 12_000, comment: "12.7 at last" }),
  ];
  // The shown figures, a +2's sum among them (10.70 + 2 is 12.70+).
  expect(nos(rows, "12.7")).toEqual([6, 5, 3, 1]);
  expect(nos(rows, "12.73")).toEqual([6]);
  expect(nos(rows, "12.734", 3)).toEqual([6]);
  expect(nos(rows, "12.734")).toEqual([]);
  // Minutes, and a DNF by the time it stopped at.
  expect(nos(rows, "1:02")).toEqual([4]);
  expect(nos(rows, "12.79")).toEqual([3]);
  expect(nos(rows, "12.79 dnf")).toEqual([3]);
  expect(nos(rows, "9.")).toEqual([2]);
});

test("3.11 is a day and a time: either finds a solve", () => {
  const rows = [
    row(3, { timeMs: 3_115, startedAt: at(2026, 5, 1) }),
    row(2, { timeMs: 20_000, startedAt: at(2026, 11, 3) }),
    row(1, { timeMs: 20_000, startedAt: at(2026, 5, 1) }),
  ];
  expect(nos(rows, "3.11")).toEqual([3, 2]);
  expect(readQuery("3.11")).toEqual([
    {
      kind: "time",
      time: "3.11",
      day: { kind: "day", day: 3, month: 11, year: null },
    },
  ]);
});

test("the terms read from a query", () => {
  expect(readQuery("+2 F2L 3 Nov lucky 15")).toEqual([
    { kind: "penalty", penalty: "plus2" },
    { kind: "mark", mark: "f2l", word: "f2l" },
    { kind: "day", day: 3, month: 11, year: null },
    { kind: "words", word: "lucky" },
    { kind: "number", no: 15, word: "15" },
  ]);
});

test("a day in figures is day first, the year in two figures when not this one", () => {
  const today = at(2026, 12, 13);
  expect(dayInFigures(at(2024, 1, 7), today)).toBe("07.01.24");
  expect(dayInFigures(at(2026, 11, 3), today)).toBe("03.11");
  expect(dayInFigures(at(2000, 12, 31), today)).toBe("31.12.00");
});
