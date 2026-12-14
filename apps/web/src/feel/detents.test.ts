import { describe, expect, test } from "vitest";
import { nextStop, rubberTop, shown, stopAfter, stopsFor } from "./detents";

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
