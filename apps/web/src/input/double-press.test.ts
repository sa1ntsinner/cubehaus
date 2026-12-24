import { expect, test } from "vitest";
import { type FingerPress, hearPress } from "./double-press";

/** The taps heard as presses of their own, by when they came. */
function heard(taps: readonly (readonly [at: number, x: number])[]) {
  let last: FingerPress = null;
  const own: number[] = [];
  for (const [timeStamp, clientX] of taps) {
    const press = { timeStamp, clientX, clientY: 0, detail: 1 };
    const said = hearPress(press, last, true);
    last = said.last;
    if (!said.again) own.push(timeStamp);
  }
  return own;
}

test("a finger drumming on one place presses once, until it rests", () => {
  expect(
    heard([
      [0, 100],
      [300, 104],
      [600, 100],
      [1100, 100],
    ]),
  ).toEqual([0, 1100]);
});

test("a button farther away hears its own press at once, after a double tap too", () => {
  expect(
    heard([
      [0, 100],
      [150, 100],
      [300, 180],
    ]),
  ).toEqual([0, 300]);
});
