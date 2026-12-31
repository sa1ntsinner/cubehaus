import { expect, test } from "vitest";
import { fitFile, fromGaps, narrowFile } from "./fit";

const room = (height: number) => ({
  room: height,
  gap: 8,
  row: 44,
  fixed: 0,
  totalsChrome: 13,
  totals: [30, 30, 30],
});

test("a file with room keeps every line and total", () => {
  expect(fitFile(room(400))).toEqual({ lines: true, totals: 3, list: 289 });
});

test("the totals give way, last first, so one whole line stays", () => {
  // 13 + 90 + 8 + 44 = 155 for all three
  expect(fitFile(room(155))).toMatchObject({
    lines: true,
    totals: 3,
    list: 44,
  });
  expect(fitFile(room(154))).toMatchObject({
    lines: true,
    totals: 2,
    list: 73,
  });
  expect(fitFile(room(95))).toMatchObject({ lines: true, totals: 1, list: 44 });
  expect(fitFile(room(94))).toMatchObject({ lines: true, totals: 0, list: 94 });
});

test("a room under one whole line shows no part of the file", () => {
  expect(fitFile(room(44))).toEqual({ lines: true, totals: 0, list: 44 });
  expect(fitFile(room(43))).toEqual({ lines: false, totals: 0, list: 0 });
  expect(fitFile({ ...room(60), fixed: 24 })).toMatchObject({ lines: false });
});

test("nothing measured yet leaves the file as it is", () => {
  expect(fitFile({ ...room(90), row: 0 })).toEqual({
    lines: true,
    totals: 3,
    list: 90,
  });
});

test("the totals that must stand push the last line out, not the other way round", () => {
  const file = { ...room(94), keep: 2 };
  // 13 + 60 + 8 = 81: two totals, and no line of 44 beside them.
  expect(fitFile(file)).toEqual({ lines: false, totals: 2, list: 0 });
  expect(fitFile({ ...file, room: 125 })).toMatchObject({
    lines: true,
    totals: 2,
  });
});

const narrow = { gap: 12, fixed: 0, line: 29, row: 48, total: 28, most: 4 };

test("a narrow window keeps each total a line of text leaves room for", () => {
  // 76 px at 600 × 800: 29 + 12 + 28 fits one total, a card with it wants 12 more.
  expect(narrowFile({ ...narrow, room: 76, spare: 25 })).toEqual({
    totals: 1,
    least: 88,
  });
  // 134 px at 690 × 900: three.
  expect(narrowFile({ ...narrow, room: 134, spare: 45 })).toEqual({
    totals: 3,
    least: 144,
  });
});

test("a narrow window takes no more than the free room above the time", () => {
  expect(narrowFile({ ...narrow, room: 76, spare: 11 })).toEqual({
    totals: 1,
    least: 0,
  });
  // A row alone is lifted off the averages the same way.
  expect(narrowFile({ ...narrow, room: 23, spare: 30 })).toEqual({
    totals: 0,
    least: 48,
  });
  // Room enough as it is, or for no total at all: nothing moves.
  expect(narrowFile({ ...narrow, room: 300, spare: 40 })).toEqual({
    totals: 4,
    least: 0,
  });
  expect(narrowFile({ ...narrow, room: 60, spare: 40 })).toEqual({
    totals: 0,
    least: 0,
  });
});

test("the gaps between a narrow window's rows give what a row of cards still lacks", () => {
  // 10.5 px at 600 × 800 in Times, half a pixel at 500 × 600, 2.5 at 400 × 560.
  expect(fromGaps({ lack: 10.5, gap: 12, gaps: 8 })).toBe(2);
  expect(fromGaps({ lack: 0.5, gap: 8, gaps: 8 })).toBe(1);
  expect(fromGaps({ lack: 2.5, gap: 8, gaps: 8 })).toBe(1);
  // Nothing lacks, or the cards would touch the averages (640 × 480).
  expect(fromGaps({ lack: 0, gap: 8, gaps: 8 })).toBe(0);
  expect(fromGaps({ lack: 13, gap: 8, gaps: 8 })).toBe(0);
  expect(fromGaps({ lack: 17, gap: 8, gaps: 8 })).toBe(0);
});
