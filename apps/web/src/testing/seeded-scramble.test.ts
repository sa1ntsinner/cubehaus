import { describe, expect, it } from "vitest";
import { longScramble, seededRandom, seededScramble } from "./seeded-scramble";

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

  it("come as long as a long puzzle's own, with a blindfolded cube's last turns", () => {
    const random = seededRandom(1);
    expect(longScramble("444bf", random)).toMatch(/ x['2]? y['2]?$/);
    expect(longScramble("555bf", random)).toMatch(/ 3Rw['2]? 3Uw['2]?$/);
    expect(longScramble("clock", random).split(" ")).toHaveLength(15);
    expect(longScramble("sq1", random)).toMatch(
      /^\(-?\d,-?\d\)( \/ \(-?\d,-?\d\)){10,15}$/,
    );
    const lengths = Array.from(
      { length: 200 },
      () => longScramble("fto", random).split(" ").length,
    );
    expect(Math.max(...lengths)).toBe(31);
  });
});
