import { describe, expect, test } from "vitest";
import { columnsFor, planCards } from "./cards";

describe("the places of the cards", () => {
  const plan = planCards({
    count: 12,
    days: [
      { first: 0, at: 3 },
      { first: 4, at: 2 },
      { first: 5, at: 1 },
    ],
    columns: 3,
    pitch: 70,
    label: 30,
  });

  test("a day starts a row of its own under its date", () => {
    expect(plan.spot(0)).toEqual({ column: 0, top: 30 });
    expect(plan.spot(3)).toEqual({ column: 0, top: 100 });
    expect(plan.days.map(({ top }) => top)).toEqual([0, 170, 270]);
    expect(plan.spot(4)).toEqual({ column: 0, top: 200 });
    expect(plan.spot(9)).toEqual({ column: 1, top: 370 });
    expect(plan.height).toBe(270 + 30 + 3 * 70);
  });

  test("only the rows a band meets are named, and all of them", () => {
    expect(plan.between(0, 1000)).toEqual({ first: 0, last: 12 });
    expect(plan.between(120, 210)).toEqual({ first: 3, last: 5 });
    expect(plan.between(310, 360)).toEqual({ first: 5, last: 8 });
    expect(plan.between(5000, 6000)).toEqual({ first: 12, last: 12 });
  });

  test("the arrows keep their column from day to day", () => {
    expect(plan.beside(1, 1)).toBe(3);
    expect(plan.beside(3, 1)).toBe(4);
    expect(plan.beside(4, 1)).toBe(5);
    expect(plan.beside(6, -1)).toBe(4);
    expect(plan.beside(0, -1)).toBe(0);
    expect(plan.beside(10, 1)).toBe(11);
    expect(plan.beside(11, 1)).toBe(11);
  });

  test("with no days the cards are one run", () => {
    const flat = planCards({
      count: 7,
      days: [],
      columns: 3,
      pitch: 70,
      label: 30,
    });
    expect(flat.height).toBe(210);
    expect(flat.spot(6)).toEqual({ column: 0, top: 140 });
    expect(flat.days).toEqual([]);
  });

  test("three columns on every phone, more where there is room", () => {
    for (const width of [288, 358, 398]) expect(columnsFor(width)).toBe(3);
    expect(columnsFor(488)).toBe(4);
    expect(columnsFor(812)).toBe(7);
  });
});
