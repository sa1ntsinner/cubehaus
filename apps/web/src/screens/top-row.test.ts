import { expect, test } from "vitest";
import { type RowAt, rowAfter, rowStart } from "./top-row";

/** The row after the page has been at each of these places, on a page 5000 px long. */
const walk = (places: readonly number[], end = 5000): RowAt =>
  places.reduce((row, y) => rowAfter(row, y, end), rowStart(places[0] ?? 0));

test("it leaves on the way down and is back on the first way up", () => {
  expect(walk([0, 20, 60, 120]).away).toBe(true);
  expect(walk([0, 500, 2000]).away).toBe(true);
  expect(walk([0, 2000, 1990]).away).toBe(false);
  expect(walk([0, 2000, 1960]).away).toBe(false);
  expect(walk([0, 2000, 1960, 2100]).away).toBe(true);
});

test("a hand that trembles moves nothing", () => {
  expect(walk([0, 2000, 1998, 2001, 1999]).away).toBe(true);
  expect(walk([0, 2000, 1960, 1963, 1961]).away).toBe(false);
});

test("at the top it always stands, and the bounce past either end says nothing", () => {
  expect(walk([0, 30]).away).toBe(false);
  expect(walk([0, 300, 0]).away).toBe(false);
  expect(walk([0, 300, 40]).away).toBe(false);
  // Pulled past the top and let go: the page comes down again without a finger.
  expect(walk([0, -80, -40, 0]).away).toBe(false);
  // Thrown past the end, the page comes back up by itself.
  expect(walk([0, 4000, 5000, 5070, 5020, 5000]).away).toBe(true);
  // From there a real way up still brings it.
  expect(walk([0, 5000, 5070, 5000, 4960]).away).toBe(false);
});

test("a page no longer than its window keeps it", () => {
  expect(walk([0, 40, 0], 0).away).toBe(false);
});
