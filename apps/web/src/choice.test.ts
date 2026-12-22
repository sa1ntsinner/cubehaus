import { describe, expect, test } from "vitest";
import { moveActive, placeList, typeAhead } from "./choice";

const viewport = { width: 1000, height: 800 };

describe("the menu's place", () => {
  test("under the control, on its right edge in the right half of the screen", () => {
    expect(
      placeList(
        { left: 700, top: 100, right: 800, bottom: 144 },
        { width: 160, height: 200 },
        viewport,
      ),
    ).toEqual({
      left: 640,
      top: 148,
      maxHeight: 644,
      above: false,
      alignRight: true,
    });
  });

  test("on its left edge in the left half", () => {
    const placed = placeList(
      { left: 40, top: 100, right: 140, bottom: 144 },
      { width: 160, height: 200 },
      viewport,
    );
    expect([placed.left, placed.alignRight]).toEqual([40, false]);
  });

  test("on the edge the control stands on in its own row, wherever that row is", () => {
    const plate = { left: 600, top: 100, right: 700, bottom: 144 };
    const list = { width: 160, height: 200 };
    const at = (row: { left: number; right: number }) =>
      placeList(plate, list, viewport, 8, 4, { top: 0, bottom: 0 }, row).left;
    expect(at({ left: 600, right: 960 })).toBe(600);
    expect(at({ left: 300, right: 700 })).toBe(540);
  });

  test("over the control near the foot, when there is more room there", () => {
    const placed = placeList(
      { left: 700, top: 700, right: 800, bottom: 744 },
      { width: 160, height: 200 },
      viewport,
    );
    expect(placed).toMatchObject({ above: true, top: 496, maxHeight: 688 });
  });

  test("never under the device's own top: a tall list over the control starts below it", () => {
    const placed = placeList(
      { left: 700, top: 700, right: 800, bottom: 744 },
      { width: 160, height: 2000 },
      viewport,
      8,
      4,
      { top: 59, bottom: 34 },
    );
    expect(placed).toMatchObject({ above: true, top: 67, maxHeight: 629 });
  });

  test("stays under when it fits there, however much room is over it", () => {
    const placed = placeList(
      { left: 700, top: 500, right: 800, bottom: 544 },
      { width: 160, height: 200 },
      viewport,
    );
    expect(placed.above).toBe(false);
  });

  test("a list taller than either side takes the larger and scrolls", () => {
    const placed = placeList(
      { left: 700, top: 300, right: 800, bottom: 344 },
      { width: 160, height: 2000 },
      viewport,
    );
    expect(placed).toMatchObject({ above: false, top: 348, maxHeight: 444 });
  });

  test("never past the screen's margins on a narrow phone", () => {
    const phone = { width: 320, height: 568 };
    const right = placeList(
      { left: 250, top: 100, right: 304, bottom: 144 },
      { width: 300, height: 100 },
      phone,
    );
    expect(right.left).toBe(8);
    const left = placeList(
      { left: 16, top: 100, right: 120, bottom: 144 },
      { width: 310, height: 100 },
      phone,
    );
    expect(left.left).toBe(8);
  });
});

describe("typing a letter", () => {
  const labels = ["Off", "On", "Official", "Seconds", "секунды"];

  test("one letter walks the lines that begin with it, round and round", () => {
    expect(typeAhead(labels, "o", -1)).toBe(0);
    expect(typeAhead(labels, "o", 0)).toBe(1);
    expect(typeAhead(labels, "oo", 1)).toBe(2);
    expect(typeAhead(labels, "ooo", 2)).toBe(0);
  });

  test("a run of letters finds the first line that begins with it, the current one too", () => {
    expect(typeAhead(labels, "of", 0)).toBe(0);
    expect(typeAhead(labels, "offi", 0)).toBe(2);
    expect(typeAhead(labels, "SE", 0)).toBe(3);
    expect(typeAhead(labels, "се", 0)).toBe(4);
  });

  test("nothing found changes nothing, and a line that cannot be chosen is passed over", () => {
    expect(typeAhead(labels, "x", 0)).toBe(-1);
    expect(typeAhead(labels, "", 0)).toBe(-1);
    expect(typeAhead(labels, "o", 0, (index) => index !== 1)).toBe(2);
  });
});

describe("the keys", () => {
  test("step, page and ends stop at the ends", () => {
    expect(moveActive(0, "ArrowDown", 3)).toBe(1);
    expect(moveActive(2, "ArrowDown", 3)).toBe(2);
    expect(moveActive(0, "ArrowUp", 3)).toBe(0);
    expect(moveActive(1, "Home", 3)).toBe(0);
    expect(moveActive(1, "End", 3)).toBe(2);
    expect(moveActive(2, "PageDown", 30)).toBe(10);
    expect(moveActive(2, "PageUp", 30)).toBe(0);
    expect(moveActive(-1, "ArrowDown", 3)).toBe(0);
    expect(moveActive(0, "ArrowDown", 0)).toBe(-1);
  });

  test("lines that cannot be chosen are passed over, never landed on", () => {
    const enabled = (index: number) => index !== 1 && index !== 3;
    expect(moveActive(0, "ArrowDown", 4, enabled)).toBe(2);
    expect(moveActive(2, "ArrowDown", 4, enabled)).toBe(2);
    expect(moveActive(2, "ArrowUp", 4, enabled)).toBe(0);
    expect(moveActive(0, "End", 4, enabled)).toBe(2);
    expect(moveActive(2, "Home", 4, (index) => index !== 0)).toBe(1);
  });
});
