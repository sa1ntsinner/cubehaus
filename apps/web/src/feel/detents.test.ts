import { describe, expect, test } from "vitest";
import { nextStop, rubberTop, shown, stopAfter, stopsFor } from "./detents";
import { type GrabSample, speedOf } from "./history-grab";

const stops = stopsFor(844, 47);

describe("stops", () => {
  test("half the screen, the whole screen under the status bar, and away", () => {
    expect(stops).toEqual({ away: 844, half: 422, full: 47 });
  });

  test("a screen too short for a half stop above the full one keeps the full one", () => {
    expect(stopsFor(80, 60).half).toBe(60);
  });
});

describe("letting go", () => {
  test("a finger that stops chooses the nearest stop", () => {
    expect(stopAfter(400, 0, stops)).toBe("half");
    expect(stopAfter(120, 0, stops)).toBe("full");
    expect(stopAfter(760, 0, stops)).toBe("away");
  });

  test("a flick carries it on: up to the top from just above half, away from half", () => {
    expect(stopAfter(400, -2.5, stops)).toBe("full");
    expect(stopAfter(430, 4, stops)).toBe("away");
  });

  test("a short slow pull up from the foot opens it at half", () => {
    expect(stopAfter(700, 0, stops)).toBe("half");
  });

  test("a hard flick down from the top puts it away", () => {
    expect(stopAfter(416, 2.5, stops)).toBe("away");
  });

  test("a slow drop from the top stays at half", () => {
    expect(stopAfter(200, 0.8, stops)).toBe("half");
  });
});

describe("a pull down from a stop", () => {
  test("never settles above the stop it left", () => {
    // Down from half, let go a little lower, a slow finger: back to half, not up to the top.
    expect(stopAfter(460, 0, stops, "half")).toBe("half");
    expect(stopAfter(460, 0.4, stops, "half")).toBe("half");
  });

  test("past the next stop down it goes at least there, however slow the finger read", () => {
    expect(stopAfter(430, 0, stops, "full")).toBe("half");
    expect(stopAfter(430, 1.6, stops, "full")).toBe("half");
    expect(stopAfter(430, 2, stops, "full")).toBe("away");
  });

  test("let go in the last quarter it goes away, even with the finger read as still", () => {
    expect(stopAfter(760, 0, stops, "full")).toBe("away");
    expect(stopAfter(760, -0.5, stops, "half")).toBe("away");
  });

  test("a pull up from the strip is not a pull down", () => {
    expect(stopAfter(700, 0, stops, "away")).toBe("half");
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

describe("the handle", () => {
  test("a tap goes up a stop, and from the top back to half", () => {
    expect(nextStop("half")).toBe("full");
    expect(nextStop("full")).toBe("half");
    expect(nextStop("away")).toBe("half");
  });
});

describe("at the edges", () => {
  test("past the top the sheet gives less than the finger moves", () => {
    const pulled = rubberTop(stops.full - 100, stops, 844);
    expect(pulled).toBeLessThan(stops.full);
    expect(pulled).toBeGreaterThan(stops.full - 100);
    expect(rubberTop(300, stops, 844)).toBe(300);
  });

  test("the dim follows the sheet from away to half and stays from there", () => {
    expect(shown(844, stops)).toBe(0);
    expect(shown(633, stops)).toBe(0.5);
    expect(shown(100, stops)).toBe(1);
  });
});
