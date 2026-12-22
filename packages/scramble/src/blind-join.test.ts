import { cubeState } from "@cubehaus/cube";
import { describe, expect, test } from "vitest";
import { withoutJoin3, withoutJoin5 } from "./blind-join";
import { kpuzzle333, solve333 } from "./cubing";
import { toOfficial } from "./official";
import { mergeTurns } from "./rewrite";

// The library's own random numbers take no seed, so these build scrambles of its form
// from a seeded generator, faults included, and read what comes out.
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(next: () => number, from: readonly T[]) =>
  from[Math.floor(next() * from.length)] as T;

const amounts = ["", "2", "'"];
const faces = [..."UDFBLR"];
const axis = (move: string) =>
  ({ U: "y", D: "y", F: "z", B: "z", L: "x", R: "x" })[
    /[UDFBLR]/.exec(move)?.[0] ?? ""
  ];
const layers = (move: string) => move.replace(/['2]+$/, "");

// Turns of random layers, never the same layers twice running.
function turns(next: () => number, families: string[], length: number) {
  const moves: string[] = [];
  while (moves.length < length) {
    const family = pick(next, families);
    if (moves.length && layers(moves.at(-1) as string) === family) continue;
    moves.push(family + pick(next, amounts));
  }
  return moves;
}
// The 24 orientations as the library writes them, before the official form.
const endings = (first: string[], second: string) =>
  ["", ...first.flatMap((turn) => amounts.map((a) => turn + a))]
    .filter((turn) => !/F.*2|z2/.test(turn))
    .flatMap((turn) =>
      ["", ...amounts.map((a) => second + a)].map((last) =>
        [turn, last].filter(Boolean),
      ),
    );

/** The same layers turned twice in one run of turns about one axis. */
function repeats(moves: string[]): boolean {
  let run = new Set<string>();
  let last: string | undefined;
  for (const move of moves) {
    if (axis(move) === undefined || axis(move) !== last) run = new Set();
    last = axis(move);
    if (last && run.has(layers(move))) return true;
    run.add(layers(move));
  }
  return false;
}

/** Which colours are on top and in front of a cube that only these turns moved. */
function held(n: number, moves: string[]): string {
  const state = cubeState(n, moves.join(" "));
  const centre = Math.floor((n * n) / 2);
  return `${state.U[centre]}${state.F[centre]}`;
}
/** All 24 orientations, none much more common than another (chance under 1e-6). */
function expectEven(orientations: string[]) {
  const counts = new Map<string, number>();
  for (const o of orientations) counts.set(o, (counts.get(o) ?? 0) + 1);
  expect(counts.size).toBe(24);
  const fair = orientations.length / 24;
  let chi = 0;
  for (const count of counts.values()) chi += (count - fair) ** 2 / fair;
  expect(chi).toBeLessThan(73);
}

describe("a blindfolded scramble has no turn that joins its neighbour", () => {
  test("3x3x3: the state and the orientation stay as drawn", async () => {
    const next = seeded(333);
    const kpuzzle = await kpuzzle333();
    const ways = endings(["Rw", "Fw"], "Dw");
    expect(ways).toHaveLength(24);
    const orientations: string[] = [];
    let joined = 0;
    for (let i = 0; i < 1200; i++) {
      const body = turns(next, faces, 30);
      const suffix = pick(next, ways);
      const raw = [...body, ...suffix].join(" ");
      const fixed = await withoutJoin3(raw, kpuzzle, solve333, next);
      if (fixed !== raw) joined++;
      const moves = fixed.split(" ");
      const start = moves.length - suffix.length;
      expect(moves.slice(start)).toEqual(suffix);
      if (suffix[0])
        expect(axis(moves[start - 1] as string), fixed).not.toBe(
          axis(suffix[0]),
        );
      if (fixed !== raw) expect(repeats(moves), fixed).toBe(false);
      expect(cubeState(3, fixed), raw).toEqual(cubeState(3, raw));
      orientations.push(
        held(3, toOfficial("333bf", fixed).split(" ").slice(start)),
      );
    }
    expect(joined).toBeGreaterThan(0);
    expectEven(orientations);
  }, 120_000);

  test("5x5x5: the orientation first drawn is kept", async () => {
    const next = seeded(555);
    const ways = endings(["3Rw", "3Fw"], "3Uw");
    const families = faces.flatMap((face) => [face, `${face}w`]);
    const orientations: string[] = [];
    for (let i = 0; i < 5000; i++) {
      let first: string[] | undefined;
      const fixed = await withoutJoin5(async () => {
        const suffix = pick(next, ways);
        first ??= suffix;
        return [...turns(next, families, 60), ...suffix].join(" ");
      });
      const moves = fixed.split(" ");
      expect(moves.slice(60)).toEqual(first);
      if (moves[60])
        expect(axis(moves[59] as string), fixed).not.toBe(axis(moves[60]));
      orientations.push(held(5, moves));
    }
    expectEven(orientations);
  });

  test("4x4x4: a layer turned twice in a row is one turn, the state the same", () => {
    const next = seeded(444);
    const families = [...faces, "Uw", "Fw", "Rw"];
    const ways = endings(["x", "z"], "y");
    const orientations: string[] = [];
    for (let i = 0; i < 3000; i++) {
      // Two stages drawn apart, so the second may begin on the first one's layers.
      const suffix = pick(next, ways);
      const raw = [
        ...turns(next, families, 22),
        ...turns(next, families, 22),
        ...suffix,
      ].join(" ");
      const fixed = toOfficial("444bf", raw);
      const moves = fixed.split(" ");
      expect(repeats(moves), `${raw} became ${fixed}`).toBe(false);
      expect(moves.slice(moves.length - suffix.length)).toEqual(suffix);
      if (i < 300) expect(cubeState(4, fixed), raw).toEqual(cubeState(4, raw));
      orientations.push(held(3, suffix));
    }
    expectEven(orientations);
  });

  test("the 4x4x4 scramble that was found with Fw2 Fw' in it", () => {
    const found =
      "F2 U' R2 L' B' D2 F R' D' R' U2 L2 U R2 D B2 R2 L2 U2 B2 U2 Rw2 F D Rw2 F2 D F D Rw2 U' B R2 Rw D Rw' D2 Fw2 Fw' Rw Fw2 F Rw Fw' D' F";
    const fixed = toOfficial("444bf", found);
    expect(fixed).toBe(found.replace("Fw2 Fw'", "Fw"));
    expect(cubeState(4, fixed)).toEqual(cubeState(4, found));
  });

  test("turns that cancel go, and the turns they stood between meet", () => {
    expect(mergeTurns("U Fw2 F Fw' R")).toBe("U Fw F R");
    expect(mergeTurns("D R L R' L' D2 B")).toBe("D' B");
    expect(mergeTurns("R F y F")).toBe("R F y F");
  });
});
