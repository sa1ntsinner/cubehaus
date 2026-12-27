import { expect, test } from "vitest";
import { turnAt } from "./page-turn";

const width = 390;
test("a whole swipe over a page still settling turns it, however slowly it ended", () => {
  // Caught 172 px short of its place and drawn 250 px on: only 78 px past the middle.
  expect(
    turnAt({ x: -78, from: 172, own: -250, took: 900, speed: 0, width }),
  ).toBe(1);
  expect(
    turnAt({ x: 78, from: -172, own: 250, took: 900, speed: 0, width }),
  ).toBe(-1);
});
test("a finger that trembles as it lifts takes nothing back", () => {
  for (const speed of [0.0001, 0.03])
    expect(
      turnAt({ x: -78, from: 172, own: -250, took: 900, speed, width }),
    ).toBe(1);
});
test("a page caught early is sent on by a flick, and one put in its place stays", () => {
  expect(
    turnAt({ x: 220, from: 320, own: -100, took: 60, speed: -1.5, width }),
  ).toBe(1);
  expect(
    turnAt({ x: 0, from: 172, own: -172, took: 700, speed: 0, width }),
  ).toBe(0);
});
test("a quick stroke is a swipe, though it ends at rest about the middle", () => {
  // The first flick was short: the page was caught 240 px off and drawn 250 px on.
  const caught = { x: -10, from: 240, own: -250, speed: 0, width };
  expect(turnAt({ ...caught, took: 220 })).toBe(1);
  // Led there by a slow hand it was only put in its place.
  expect(turnAt({ ...caught, took: 900 })).toBe(0);
});
test("a page caught and let go, or drawn back at the end, stays", () => {
  expect(
    turnAt({ x: 100, from: 120, own: -20, took: 200, speed: 0, width }),
  ).toBe(0);
  expect(
    turnAt({ x: -78, from: 172, own: -250, took: 900, speed: 0.3, width }),
  ).toBe(0);
});
test("a page at rest turns past its share of a step, or by the finger's speed", () => {
  expect(
    turnAt({ x: -170, from: 0, own: -170, took: 300, speed: 0, width }),
  ).toBe(1);
  expect(
    turnAt({ x: -100, from: 0, own: -100, took: 60, speed: 0, width }),
  ).toBe(0);
  expect(
    turnAt({ x: -60, from: 0, own: -60, took: 60, speed: -1.5, width }),
  ).toBe(1);
  expect(
    turnAt({ x: 20, from: 0, own: 20, took: 100, speed: -1.5, width }),
  ).toBe(0);
});
