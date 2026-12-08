import { describe, expect, it } from "vitest";
import {
  aufVariants,
  type LastLayer,
  llKey,
  ollKey,
  pllKey,
} from "./last-layer";
import { lastLayerCases, memberOf } from "./last-layer-cases";

// A drill on the real cube (Trainers › On the cube, Algorithms › Drill) meets a last-layer
// case from any side and ends with an AUF of its own: each scramble is a member of the
// case with a random U turn before and after (`memberOf`). The rng's last draw picks one
// of the 16 pairs, so a draw of (k + ½) / 16 gives pair k: before = k >> 2, after = k & 3.
const pair = (k: number) => () => (k + 0.5) / 16;

describe("the drills' AUF before and after", () => {
  const { pll, oll } = lastLayerCases();

  it("every PLL case comes with each of the four U turns before and after", () => {
    for (const c of pll) {
      const variants = aufVariants(c.state);
      for (let k = 0; k < 16; k++) {
        const drawn = memberOf(c.id, pair(k));
        expect(llKey(drawn)).toBe(llKey(variants[k] as LastLayer));
        expect(`pll-${pllKey(drawn)}`).toBe(c.id);
      }
    }
  });

  it("an asymmetric case, met at all sixteen turn pairs, is sixteen different tops", () => {
    const jb = pll.find((c) => c.label === "Jb");
    if (!jb) throw new Error("no Jb");
    const tops = new Set(
      Array.from({ length: 16 }, (_, k) => llKey(memberOf(jb.id, pair(k)))),
    );
    expect(tops.size).toBe(16);
  });

  it("every OLL case keeps its class at every turn pair", () => {
    for (const c of oll)
      for (let k = 0; k < 16; k++)
        expect(`oll-${ollKey(memberOf(c.id, pair(k)))}`).toBe(c.id);
  });
});
