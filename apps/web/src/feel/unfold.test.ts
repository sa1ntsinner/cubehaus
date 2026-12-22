import { describe, expect, test } from "vitest";
import { type GrabSample, speedOf } from "./history-grab";
import { eased, opens } from "./unfold";

describe("letting the unfolding list go", () => {
  const travel = 560;

  test("a short slow pull opens it, a nudge does not", () => {
    expect(opens(60 / travel, 0, travel, "shut")).toBe(true);
    expect(opens(20 / travel, 0, travel, "shut")).toBe(false);
  });

  test("a fifth of the way back closes it, less springs open again", () => {
    expect(opens(1 - 130 / travel, 0, travel, "open")).toBe(false);
    expect(opens(1 - 60 / travel, 0, travel, "open")).toBe(true);
  });

  test("a flick decides from anywhere, both ways", () => {
    expect(opens(0.02, 0.8, travel, "shut")).toBe(true);
    expect(opens(0.97, -0.8, travel, "open")).toBe(false);
    expect(opens(0.6, -0.8, travel, "shut")).toBe(false);
  });

  test("past open it gives less and less", () => {
    expect(eased(0.5)).toBe(0.5);
    expect(eased(-0.2)).toBe(0);
    expect(eased(1.1)).toBeLessThan(1.1);
    expect(eased(5)).toBeLessThan(1.12);
  });
});

describe("the finger's speed at release", () => {
  /** Moves `gap` ms apart, `step` px each, the finger lifting `lift` ms after the last. */
  const moves = (count: number, gap: number, step: number) =>
    Array.from({ length: count }, (_, i) => ({
      y: 100 + i * step,
      t: 1000 + i * gap,
    }));
  const lastT = (history: readonly GrabSample[]) =>
    (history[history.length - 1] as GrabSample).t;

  test("a steady finger reads its own speed", () => {
    const history = moves(6, 16, 40);
    expect(speedOf(history, lastT(history) + 8)).toBeCloseTo(2.5, 5);
  });

  test("with only two moves it still reads the speed between them", () => {
    const history = moves(2, 20, 50);
    expect(speedOf(history, lastT(history) + 10)).toBeCloseTo(2.5, 5);
  });

  test("a last move that went nowhere, close behind the one before, is left out", () => {
    const history = [...moves(5, 16, 40)];
    history.push({ y: (history[4] as GrabSample).y, t: lastT(history) + 4 });
    expect(speedOf(history, lastT(history) + 2)).toBeCloseTo(2.5, 5);
  });

  test("moves a frame of 30 Hz apart, one gap longer, read near the finger's speed", () => {
    // 83 px a step; the steps 33, 33, 50, 33, 50 ms apart as frames deliver them: a
    // finger at about 2.1 px per ms. Over the last gap alone this read 1.67, under a flick.
    const ts = [0, 33, 66, 116, 149, 199];
    const history = ts.map((t, i) => ({ y: 95 + i * 83, t: 2000 + t }));
    const speed = speedOf(history, lastT(history) + 12);
    expect(speed).toBeGreaterThan(1.8);
    expect(speed).toBeLessThan(2.6);
  });

  test("two moves stamped at the same moment do not divide by nothing", () => {
    const history = [
      { y: 100, t: 1000 },
      { y: 180, t: 1033 },
      { y: 260, t: 1033 },
    ];
    expect(speedOf(history, 1040)).toBeCloseTo(160 / 33, 5);
  });

  test("a finger that stopped before it lifted throws nothing", () => {
    const history = moves(4, 16, 40);
    expect(speedOf(history, lastT(history) + 120)).toBe(0);
    expect(speedOf([], 0)).toBe(0);
  });
});
