import { cubeState } from "@cubehaus/cube";
import { describe, expect, it } from "vitest";
import { kpuzzle333 } from "./cubing";
import {
  drawLike,
  layoutOfPattern,
  OPEN,
  openSlots,
  SCRAMBLE_LENGTH,
  scrambleLike,
  scrambleTo,
  stateLike,
} from "./setup";

const seeded = (seed: number) => {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const DRAWS = 4000;
/** Counts that should be alike: chi-square no more than six deviations over its mean. */
function even(counts: Map<string, number>, kinds: number, what: string) {
  expect(counts.size, what).toBe(kinds);
  const mean = [...counts.values()].reduce((a, b) => a + b, 0) / kinds;
  const chi = [...counts.values()].reduce(
    (sum, n) => sum + (n - mean) ** 2 / mean,
    0,
  );
  const degrees = kinds - 1;
  expect(chi, `${what}: ${[...counts]}`).toBeLessThan(
    degrees + 6 * Math.sqrt(2 * degrees),
  );
}
const count = (into: Map<string, number>, key: string) =>
  into.set(key, (into.get(key) ?? 0) + 1);

describe("what a case leaves open is drawn evenly", () => {
  it("F2L: the last layer in every order and every way round, the rest as it is", async () => {
    const rng = seeded(1);
    const moves = "R U R'";
    const puzzle = await kpuzzle333();
    const own = layoutOfPattern(puzzle.defaultPattern().applyAlg(moves));
    const [corners, twists, edges, flips] = [0, 1, 2, 3].map(
      () => new Map<string, number>(),
    ) as [
      Map<string, number>,
      Map<string, number>,
      Map<string, number>,
      Map<string, number>,
    ];
    for (let i = 0; i < DRAWS; i++) {
      const state = await stateLike(moves, OPEN.top, rng);
      const top = (pieces: number[]) => pieces.filter((piece) => piece < 4);
      count(corners, top(state.corners.pieces).join(""));
      count(edges, top(state.edges.pieces).join(""));
      const at = (orbit: { pieces: number[]; orientation: number[] }) =>
        orbit.orientation.filter((_, k) => (orbit.pieces[k] as number) < 4);
      count(twists, at(state.corners).join(""));
      count(flips, at(state.edges).join(""));
      for (const orbit of ["corners", "edges"] as const)
        own[orbit].pieces.forEach((piece, k) => {
          if (piece < 4) return;
          expect(state[orbit].pieces[k]).toBe(piece);
          expect(state[orbit].orientation[k]).toBe(own[orbit].orientation[k]);
        });
    }
    even(corners, 24, "corners");
    even(edges, 24, "edges");
    even(twists, 27, "twists");
    even(flips, 8, "flips");
  });

  it("OLL: every PLL and every turn of the top after it, the top's colours as they are", async () => {
    const rng = seeded(2);
    const moves = "F R U R' U' F'";
    const puzzle = await kpuzzle333();
    const own = layoutOfPattern(puzzle.defaultPattern().applyAlg(moves));
    const orders = new Map<string, number>();
    for (let i = 0; i < DRAWS * 2; i++) {
      const state = await stateLike(moves, OPEN.order, rng);
      expect(state.corners.orientation).toEqual(own.corners.orientation);
      expect(state.edges.orientation).toEqual(own.edges.orientation);
      count(
        orders,
        `${state.corners.pieces.slice(0, 4)}/${state.edges.pieces.slice(0, 4)}`,
      );
    }
    // 4! · 4! / 2: a single swap cannot be made.
    even(orders, 288, "orders");
  });

  it("PLL: how far the top is from home at the end, and nothing else", async () => {
    const rng = seeded(3);
    const ends = new Map<string, number>();
    for (let i = 0; i < DRAWS; i++)
      count(ends, JSON.stringify(await stateLike("R U R'", OPEN.nothing, rng)));
    even(ends, 4, "turns");
  });

  it("CMLL and the second block leave six edges, a cross all but itself", async () => {
    const rng = seeded(4);
    for (const [open, edge, places, corner] of [
      [OPEN.middle, 4, 6, 1],
      [OPEN.aroundBlocks, 6, 6, 4],
      [OPEN.allButCross, 8, 8, 8],
      [openSlots(["FR", "BL"]), 8, 6, 6],
    ] as const) {
      const at = new Map<string, number>();
      const corners = new Map<string, number>();
      for (let i = 0; i < DRAWS; i++) {
        const state = await stateLike("", open, rng);
        const place = state.edges.pieces.indexOf(edge);
        count(at, `${place}/${state.edges.orientation[place]}`);
        // A corner of the top: with its place fixed, the turn before the case is left.
        count(corners, `${state.corners.pieces.indexOf(0)}`);
      }
      even(at, places * 2, `edge ${edge}`);
      even(corners, corner === 1 ? 4 : corner, "corner");
    }
  });
});

it("a turn of the whole cube in the moves is taken out, the case left as it is seen", async () => {
  const rng = seeded(5);
  const scramble = await scrambleTo(
    await stateLike("y R U R'", OPEN.top, rng),
    rng,
  );
  const cube = cubeState(3, scramble);
  // Held with the first moves turned: the slot at the front right is the open one.
  expect(cube.F[4]).toBe("F");
  expect(cube.F[8] === "F" && cube.F[5] === "F").toBe(false);
  expect(cube.L.slice(3).every((cell) => cell === "L")).toBe(true);
});

it("a scramble is as long as any, however near its state is to solved, and hardly ever the same", async () => {
  const rng = seeded(6);
  const puzzle = await kpuzzle333();
  const near = layoutOfPattern(puzzle.defaultPattern().applyAlg("R U R'"));
  const met = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const scramble = await scrambleTo(near, rng);
    const { length } = scramble.split(" ");
    expect(length).toBeGreaterThanOrEqual(SCRAMBLE_LENGTH.least);
    expect(length).toBeLessThanOrEqual(SCRAMBLE_LENGTH.most);
    expect(cubeState(3, scramble)).toEqual(cubeState(3, "R U R'"));
    met.add(scramble);
  }
  expect(met.size).toBeGreaterThan(35);
});

it("the draw keeps the parity it was given, or draws both when told to", () => {
  const rng = seeded(7);
  const solved = {
    edges: { pieces: [...Array(12).keys()], orientation: Array(12).fill(0) },
    corners: { pieces: [...Array(8).keys()], orientation: Array(8).fill(0) },
  };
  const odd = (pieces: number[]) =>
    pieces.flatMap((a, i) => pieces.slice(i + 1).filter((b) => b < a)).length %
    2;
  const kinds = new Map<string, number>();
  for (let i = 0; i < DRAWS; i++) {
    const kept = drawLike(solved, OPEN.order, rng);
    expect(odd(kept.edges.pieces)).toBe(odd(kept.corners.pieces));
    const any = drawLike(solved, OPEN.order, rng, false);
    count(kinds, `${odd(any.edges.pieces) ^ odd(any.corners.pieces)}`);
  }
  even(kinds, 2, "parity");
});

it("the last turns of a scramble, taken back, are no way to make the case", async () => {
  const rng = seeded(8);
  for (const [moves, open, made] of [
    ["R U R'", OPEN.top, (s: string) => lower(s)],
    ["R2 D", OPEN.allButCross, (s: string) => cross(s)],
  ] as const)
    for (let i = 0; i < 60; i++) {
      const turns = (await scrambleLike(moves, open, rng)).split(" ");
      expect(made(turns.join(" "))).toBe(false);
      for (let cut = 1; cut <= 12; cut++)
        expect(made(turns.slice(0, -cut).join(" ")), turns.join(" ")).toBe(
          false,
        );
    }
});
const lower = (moves: string) => {
  const cube = cubeState(3, moves);
  return (
    cube.D.every((cell) => cell === "D") &&
    (["F", "R", "B", "L"] as const).every((side) =>
      cube[side].slice(3).every((cell) => cell === side),
    )
  );
};
const cross = (moves: string) => {
  const cube = cubeState(3, moves);
  return (
    [1, 3, 5, 7].every((at) => cube.D[at] === "D") &&
    (["F", "R", "B", "L"] as const).every((side) => cube[side][7] === side)
  );
};
