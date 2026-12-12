import { describe, expect, it } from "vitest";
import { seededRandom, seededScramble } from "./seeded-scramble";

describe("seeded scrambles for the layout specs", () => {
  it("are the same for the same seed and differ for another", () => {
    const one = seededScramble("333", seededRandom(7));
    expect(seededScramble("333", seededRandom(7))).toBe(one);
    expect(seededScramble("333", seededRandom(8))).not.toBe(one);
  });

  it("write each puzzle's widest tokens at its usual length", () => {
    const random = seededRandom(1);
    const seven = Array.from({ length: 20 }, () =>
      seededScramble("777", random),
    ).join(" ");
    expect(seven.split(" ")).toHaveLength(20 * 100);
    expect(seven).toMatch(/\b3[UDRLFB]w['2]?\b/);
    expect(seededScramble("333", random)?.split(" ")).toHaveLength(21);
    expect(seededScramble("333", random)).toMatch(/^([UDRLFB]['2]? ?)+$/);
    const minx = seededScramble("minx", random) ?? "";
    expect(minx.split("\n")).toHaveLength(7);
    expect(minx.split("\n")[0]).toMatch(/^([RD](\+\+|--) ){10}U'?$/);
  });

  it("leave the other puzzles to the real generator", () => {
    expect(seededScramble("sq1", seededRandom(1))).toBeNull();
    expect(seededScramble("clock", seededRandom(1))).toBeNull();
  });
});
