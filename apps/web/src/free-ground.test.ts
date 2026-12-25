import { expect, test } from "vitest";
import { type Box, freeGround } from "./free-ground";

const box = (
  left: number,
  top: number,
  right: number,
  bottom: number,
): Box => ({
  left,
  top,
  right,
  bottom,
});

// An 800 by 600 window as measured: the scramble, the time, the averages, the times, the
// picture, the session with the screens, the solve's actions.
const parts = [
  box(114, 36, 686, 62),
  box(250.7, 206.5, 549.3, 311.5),
  box(265.7, 359.5, 534.3, 391.5),
  box(568, 86, 768, 512),
  box(32, 368, 224.3, 512),
  box(193, 536, 536, 576),
  box(568, 536, 768, 576),
];
const bounds = box(16, 16, 784, 592);
const anchor = { x: 400, y: 407.5 };

test("a line stands on the axis under the averages where it is free", () => {
  expect(freeGround({ width: 266, height: 68 }, parts, bounds, anchor)).toEqual(
    { left: 267, top: 407.5 },
  );
});

test("with something under the averages it goes over the time, still on the axis", () => {
  const more = [...parts, box(300, 440, 500, 500)];
  expect(freeGround({ width: 266, height: 100 }, more, bounds, anchor)).toEqual(
    { left: 267, top: 98.5 },
  );
});

test("with free ground beside the axis only, it has no place", () => {
  // The row of the English words: centred, it would lie on the times.
  expect(freeGround({ width: 411, height: 40 }, parts, bounds, anchor)).toBe(
    null,
  );
});

test("8 px from a part is clear, less is not", () => {
  const beside = (right: number) =>
    freeGround(
      { width: 200, height: 40 },
      [box(0, 0, right, 600)],
      bounds,
      anchor,
    );
  expect(beside(292)).toEqual({ left: 300, top: 407.5 });
  expect(beside(293)).toBe(null);
});

test("a line wider than the window has no place", () => {
  expect(freeGround({ width: 780, height: 20 }, [], bounds, anchor)).toBe(null);
});
