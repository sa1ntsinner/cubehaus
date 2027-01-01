import { expect, test } from "vitest";
import { createOwedSteps, LATE_MS } from "./owed-steps";

test("each press made while a scramble is on its way is a step of its own once it has come", () => {
  let now = 0;
  const owed = createOwedSteps(() => now);
  // Nothing is on its way: the press steps by itself.
  expect(owed.waits(1)).toBe(false);
  owed.asked(1);
  now = 40;
  expect(owed.waits(1)).toBe(true);
  now = 80;
  expect(owed.waits(1)).toBe(true);
  now = 150;
  expect(owed.waiting()).toBe(true);
  owed.came();
  expect(owed.waiting()).toBe(false);
  expect(owed.next()).toBe(true);
  // The step taken for it is on its way in its turn, and the other press waits on.
  owed.asked(2);
  expect(owed.waits(2)).toBe(true);
  owed.came();
  expect(owed.next()).toBe(true);
  expect(owed.next()).toBe(true);
  expect(owed.next()).toBe(false);
});

test("a press waits for no scramble but the one asked for by a press", () => {
  const owed = createOwedSteps(() => 0);
  owed.asked(1);
  // A solve or another puzzle has asked for its own since.
  expect(owed.waits(2)).toBe(false);
});

test("a step for another reason forgets what was owed", () => {
  const owed = createOwedSteps(() => 0);
  owed.asked(1);
  owed.waits(1);
  owed.forget();
  expect(owed.next()).toBe(false);
  expect(owed.waits(1)).toBe(false);
});

test("three quick presses are three steps however long a scramble takes to come", () => {
  let now = 0;
  const owed = createOwedSteps(() => now);
  owed.asked(1);
  now = 100;
  expect(owed.waits(1)).toBe(true);
  now = 200;
  expect(owed.waits(1)).toBe(true);
  // A slow phone: each 4×4 scramble takes longer than a press may wait.
  now = 1800;
  owed.came();
  expect(owed.next()).toBe(true);
  owed.asked(2);
  now = 3600;
  owed.came();
  expect(owed.next()).toBe(true);
  owed.asked(3);
  now = 5400;
  owed.came();
  expect(owed.next()).toBe(false);
});

test("of many presses that waited too long only the last two still count: no scramble goes on changing long after the hand has stopped", () => {
  let now = 0;
  const owed = createOwedSteps(() => now);
  owed.asked(1);
  for (; now < 600; now += 60) owed.waits(1);
  now += LATE_MS;
  owed.came();
  expect([owed.next(), owed.next(), owed.next()]).toEqual([true, true, false]);
});
