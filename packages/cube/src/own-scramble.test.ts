import { describe, expect, it } from "vitest";
import { guessCubeSize, readScramble } from "./own-scramble";

describe("a scramble typed or pasted by hand", () => {
  it("reads WCA notation into the engine's", () => {
    expect(readScramble("R U2 F’ Rw 3Uw2 x", 6)).toEqual({
      scramble: "R U2 F' Rw 3Uw2 x",
      invalid: [],
    });
  });
  it("takes several lines, a label in front and runs of spaces", () => {
    expect(readScramble("Scramble: R  U\nF'\r\nD2 ", 3)).toEqual({
      scramble: "R U F' D2",
      invalid: [],
    });
    expect(readScramble("скрамбл: R U", 3).scramble).toBe("R U");
  });
  it("names each word that is not a move of this cube, once", () => {
    expect(readScramble("R Q U Q Rx", 3)).toEqual({
      scramble: "R U",
      invalid: ["Q", "Rx"],
    });
  });
  it("reads nothing from nothing", () => {
    expect(readScramble("  \n ", 3)).toEqual({ scramble: "", invalid: [] });
  });
});

describe("which cube a scramble is for", () => {
  it("knows nothing from nothing", () => {
    expect(guessCubeSize("")).toBeUndefined();
    expect(guessCubeSize("hello there")).toBeUndefined();
  });
  it("tells a 2×2 by its short run of R, U and F", () => {
    expect(guessCubeSize("R U' F2 R' U F' R2 U2 F")).toBe(2);
  });
  it("tells a 3×3 by its faces", () => {
    expect(
      guessCubeSize("D2 L2 B2 U' F2 U R2 D' B2 U2 R' B U' L' D2 F' R' B' U2"),
    ).toBe(3);
  });
  it("tells the big cubes by their wide moves and their length", () => {
    const four = `${"R U F ".repeat(10)}Rw Uw2 Fw' Rw2`;
    expect(guessCubeSize(four)).toBe(4);
    const five = "Rw U Fw' Dw L Bw ".repeat(10);
    expect(guessCubeSize(five)).toBe(5);
    const six = "3Rw U Fw' Dw L Bw R U ".repeat(10);
    expect(guessCubeSize(six)).toBe(6);
    const seven = "3Rw U Fw' Dw L Bw R U 3Fw2 B ".repeat(10);
    expect(guessCubeSize(seven)).toBe(7);
  });
});
