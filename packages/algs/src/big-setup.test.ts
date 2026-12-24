import { cubeState } from "@cubehaus/cube";
import { randomTurns } from "@cubehaus/cube/plan";
import { kpuzzle333 } from "@cubehaus/scramble/cubing";
import { layoutOfPattern } from "@cubehaus/scramble/setup";
import { describe, expect, test } from "vitest";
import type { BigSetId } from "./big-picture";
import {
  centreAngles,
  edgesClass,
  layoutOf,
  looseEdges,
  parityOf,
} from "./big-setup";
import CORES from "./data/big-cores.json";
import { randomSetup } from "./random-setup";

const seeded = (seed: number) => {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
};

test("a big cube whose edges are joined is read as the 3×3 it is", async () => {
  const puzzle = await kpuzzle333();
  const rng = seeded(11);
  for (let i = 0; i < 40; i++) {
    const moves = randomTurns(15, rng).join(" ");
    const own = layoutOfPattern(puzzle.defaultPattern().applyAlg(moves));
    for (const n of [3, 4, 5])
      expect(layoutOf(cubeState(n, moves), n), `${n} ${moves}`).toEqual(own);
  }
});

/**
 * Whether the pieces of the edges are an odd number of swaps from home, which is whether
 * an OLL parity is still to come: each quarter turn of an inner layer changes it, and
 * nothing else does.
 */
const inner = (scramble: string) =>
  scramble.split(" ").filter((turn) => /^.w'?$/.test(turn)).length % 2;

describe.each([4, 5] as const)("the cores of the %i×%i", (n) => {
  const cores = CORES[n] as unknown as {
    parity: Record<string, string[]>;
    edges: Record<string, string[]>;
    centres: Record<string, string[]>;
    mixers: [string[], string[]];
  };
  test("leave the centres home and do what they are filed under", () => {
    for (const [kind, list] of Object.entries(cores.parity))
      for (const core of list) {
        const cube = cubeState(n, core);
        expect(looseEdges(cube, n), core).toEqual([]);
        expect(parityOf(layoutOf(cube, n)), core).toBe(kind);
      }
    for (const [kind, list] of Object.entries(cores.edges))
      for (const core of list)
        expect(edgesClass(cubeState(n, core), n), core).toBe(kind);
    for (const [kind, list] of Object.entries(cores.centres))
      for (const core of list)
        expect(centreAngles(cubeState(n, core), n).flat(), core).toContain(
          kind,
        );
    for (const [odd, list] of cores.mixers.entries())
      for (const core of list) {
        expect(centreAngles(cubeState(n, core), n)[0]?.[0], core).toMatch(
          /^U+-F+$/,
        );
        expect(inner(core), core).toBe(odd);
      }
    for (const list of [
      ...Object.values(cores.parity),
      ...Object.values(cores.edges),
      ...Object.values(cores.centres),
      ...cores.mixers,
    ])
      expect(list.length).toBeGreaterThanOrEqual(12);
  });
});

test("last two centres: every piece of an edge may be anywhere", async () => {
  // A 4×4's wing told by its own two stickers: where a white and green one is found.
  const rng = seeded(12);
  const draws = 1200;
  const at = new Map<string, number>();
  for (let i = 0; i < draws; i++) {
    const scramble = await randomSetup(
      { set: "four-l2c" as BigSetId, moves: "Rw U Rw'" },
      rng,
    );
    const cube = cubeState(4, scramble);
    cube.U.forEach((cell, k) => {
      const edge = [1, 2, 4, 7, 8, 11, 13, 14].includes(k);
      if (edge) at.set(cell, (at.get(cell) ?? 0) + 1);
    });
  }
  // Eight places on top, six colours that come there alike.
  const mean = (draws * 8) / 6;
  expect(at.size).toBe(6);
  for (const [colour, n] of at)
    expect(Math.abs(n - mean), `${colour} ${n}`).toBeLessThan(
      6 * Math.sqrt(mean),
    );
});

test("a parity is still to come as often as not", async () => {
  const { loadTrainerSet } = await import("./load-set");
  const { setupOf } = await import("./setup");
  const rng = seeded(14);
  const draws = 240;
  for (const set of ["four-l2c", "five-l2c", "four-l2e"] as const) {
    const cases = await loadTrainerSet(set);
    let edgesOdd = 0;
    let joinedOdd = 0;
    for (let i = 0; i < draws; i++) {
      const alg = cases[i % cases.length]?.algs[0] as never;
      const scramble = await randomSetup(
        { set, moves: setupOf(set, alg) },
        rng,
      );
      edgesOdd += inner(scramble);
      if (set !== "four-l2e") continue;
      const cube = cubeState(4, scramble);
      const kind = parityOf(layoutOf(cube, 4, looseEdges(cube, 4)));
      if (kind.endsWith("1")) joinedOdd++;
    }
    // Four standard deviations of a fair coin.
    const far = 4 * Math.sqrt(draws / 4);
    expect(Math.abs(edgesOdd - draws / 2), `${set}: ${edgesOdd}`).toBeLessThan(
      far,
    );
    if (set === "four-l2e")
      expect(
        Math.abs(joinedOdd - draws / 2),
        `${set}, joined: ${joinedOdd}`,
      ).toBeLessThan(far);
  }
}, 60_000);

test("OLL parity comes with a PLL parity as often as without", async () => {
  const rng = seeded(13);
  let both = 0;
  const flip = "Rw U2 Rw U2 Rw' U2 Rw U2 Lw' U2 Rw U2 Rw' U2 Rw' x' U2 Rw'";
  for (let i = 0; i < 80; i++) {
    const scramble = await randomSetup(
      { set: "four-parity", moves: flip },
      rng,
    );
    const kind = parityOf(layoutOf(cubeState(4, scramble), 4));
    expect(kind).toMatch(/^1/);
    if (kind === "11") both++;
  }
  expect(both).toBeGreaterThan(20);
  expect(both).toBeLessThan(60);
});
