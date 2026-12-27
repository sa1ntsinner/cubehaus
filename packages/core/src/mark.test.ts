import { expect, test } from "vitest";
import {
  type MarkedSolve,
  markOrder,
  marksFor,
  marksOn,
  packComment,
  readComment,
  SOLVE_MARKS,
  toggleMark,
} from "./mark";

test("the five marks, in the order of a solve", () => {
  expect(SOLVE_MARKS).toEqual(["cross", "f2l", "oll", "pll", "lockup"]);
});

test("a mark rides on the comment's own last line and is not comment text", () => {
  expect(readComment(null)).toEqual({ comment: null, mark: null });
  expect(readComment("Lost the last pair")).toEqual({
    comment: "Lost the last pair",
    mark: null,
  });
  expect(readComment("#f2l")).toEqual({ comment: null, mark: "f2l" });
  expect(readComment("Lost the last pair\n#f2l")).toEqual({
    comment: "Lost the last pair",
    mark: "f2l",
  });
  expect(readComment("two\nlines\n#lockup")).toEqual({
    comment: "two\nlines",
    mark: "lockup",
  });
});

test("only a whole last line that names a mark is one", () => {
  for (const raw of [
    "#F2L",
    "# f2l",
    "#f2ls",
    "pair #f2l",
    "#f2l\nafter",
    "#nothing",
    "#",
  ])
    expect(readComment(raw)).toEqual({ comment: raw, mark: null });
});

test("packing is the inverse of reading", () => {
  expect(packComment(null, null)).toBeNull();
  expect(packComment("", null)).toBeNull();
  expect(packComment(null, "pll")).toBe("#pll");
  expect(packComment("", "pll")).toBe("#pll");
  expect(packComment("slow", null)).toBe("slow");
  expect(packComment("slow", "oll")).toBe("slow\n#oll");
  for (const comment of [
    null,
    "a",
    "two\nlines",
    "#cross",
    "\u2060#oll",
    "a\n\u2060\u2060#lockup",
    "timing\n#pll",
    "\\#oll",
    "a\n\\\\#f2l",
  ])
    for (const mark of [null, ...SOLVE_MARKS])
      expect(readComment(packComment(comment, mark))).toEqual({
        comment,
        mark,
      });
});

test("the same key takes the mark off, another replaces it", () => {
  expect(toggleMark(null, "f2l")).toBe("f2l");
  expect(toggleMark("f2l", "f2l")).toBeNull();
  expect(toggleMark("f2l", "pll")).toBe("pll");
  expect(toggleMark("pll", null)).toBeNull();
});

test("marks are for the 3×3 solved by stages", () => {
  expect(marksFor("333")).toBe(true);
  expect(marksFor("333oh")).toBe(true);
  for (const event of ["222", "333fm", "333mbf", "333bf", "444"] as const)
    expect(marksFor(event)).toBe(false);
});

const at = (iso: string) => new Date(iso).getTime();
const solves: MarkedSolve[] = [
  { startedAt: at("2026-12-07T09:00:00"), mark: "f2l" },
  { startedAt: at("2026-12-09T23:59:59"), mark: "cross" },
  { startedAt: at("2026-12-10T00:00:00"), mark: "f2l" },
  { startedAt: at("2026-12-10T08:00:00"), mark: "f2l" },
  { startedAt: at("2026-12-10T08:01:00"), mark: null },
  { startedAt: at("2026-12-10T08:02:00") },
  { startedAt: at("2026-12-10T23:00:00"), mark: "lockup" },
  { startedAt: at("2026-12-11T00:00:00"), mark: "pll" },
];

test("marksOn counts each mark in a half-open span of local time", () => {
  const day = marksOn(
    solves,
    at("2026-12-10T00:00:00"),
    at("2026-12-11T00:00:00"),
  );
  expect(day).toEqual({ cross: 0, f2l: 2, oll: 0, pll: 0, lockup: 1 });
  // The week from Monday 7 December.
  const week = marksOn(
    solves,
    at("2026-12-07T00:00:00"),
    at("2026-12-14T00:00:00"),
  );
  expect(week).toEqual({ cross: 1, f2l: 3, oll: 0, pll: 1, lockup: 1 });
  expect(marksOn([], 0, Number.MAX_SAFE_INTEGER)).toEqual({
    cross: 0,
    f2l: 0,
    oll: 0,
    pll: 0,
    lockup: 0,
  });
});

test("markOrder lists the marks met, most first, ties in the solve's order", () => {
  expect(markOrder({ cross: 9, f2l: 14, oll: 0, pll: 3, lockup: 3 })).toEqual([
    ["f2l", 14],
    ["cross", 9],
    ["pll", 3],
    ["lockup", 3],
  ]);
  expect(markOrder({ cross: 0, f2l: 0, oll: 0, pll: 0, lockup: 0 })).toEqual(
    [],
  );
});
