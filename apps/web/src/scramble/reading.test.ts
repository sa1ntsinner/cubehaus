import { describe, expect, it } from "vitest";
import { lineCount, readingParts, stepPart } from "./reading";

describe("readingParts", () => {
  it("runs a cube's moves on in parts of two rows of five", () => {
    const moves = Array.from({ length: 23 }, (_, n) => `R${n}`);
    const parts = readingParts(moves.join(" "), "777");
    expect(parts.map((part) => part.rows.map((row) => row.length))).toEqual([
      [5, 5],
      [5, 5],
      [3],
    ]);
    expect(parts.map((part) => part.first)).toEqual([0, 10, 20]);
    expect(parts[1]?.rows[0]?.[0]).toBe("R10");
  });

  it("runs on across the scramble's own line breaks", () => {
    const parts = readingParts("R U F\nD L B R2 U2 F2 D2", "666");
    expect(parts).toHaveLength(1);
    expect(parts[0]?.rows).toEqual([
      ["R", "U", "F", "D", "L"],
      ["B", "R2", "U2", "F2", "D2"],
    ]);
  });

  it("keeps a megaminx's lines, one a part, three pairs over two and the U", () => {
    const line = "R++ D-- R++ D-- R++ D-- R-- D++ R-- D-- U'";
    const parts = readingParts(`${line}\n${line}`, "minx");
    expect(parts).toHaveLength(2);
    expect(parts[0]?.rows.map((row) => row.length)).toEqual([6, 5]);
    expect(parts[0]?.rows[1]?.at(-1)).toBe("U'");
    expect(parts[1]?.first).toBe(11);
  });

  it("has no part for no moves", () => {
    expect(readingParts("", "777")).toEqual([]);
    expect(readingParts("\n", "minx")).toEqual([]);
  });
});

describe("lineCount", () => {
  it("counts a line once, whatever the subpixel", () => {
    expect(lineCount([10, 10.2, 9.8, 40, 40.4, 70])).toBe(3);
    expect(lineCount([])).toBe(0);
  });
});

describe("stepPart", () => {
  it("steps on and back and holds at the ends", () => {
    expect(stepPart(0, 1, 10)).toBe(1);
    expect(stepPart(9, 1, 10)).toBe(9);
    expect(stepPart(0, -1, 10)).toBe(0);
    expect(stepPart(5, -1, 10)).toBe(4);
    expect(stepPart(0, 1, 0)).toBe(0);
  });
});
