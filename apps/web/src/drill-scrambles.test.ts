import {
  lastSlotSet,
  type SetId,
  type TrainerCaseData,
  trainerSet,
} from "@cubehaus/algs";
import { slotAlg, turnScramble } from "@cubehaus/algs/trainer";
import { type CubeState, cubeState } from "@cubehaus/cube";
import { HOLDINGS, holdingFaces, renameTurns } from "@cubehaus/cube/holding";
import { generateTraining } from "@cubehaus/scramble/training";
import { describe, expect, it } from "vitest";
import { heldScramble } from "./scramble/training-client";
import { plainCaseId, plainSet } from "./train-state";

// A drill's scramble as the trainer shows it (Train.tsx: the set's scramble turned for a
// colour, then renamed for the colour hold), played on a solved cube with our own sticker
// model. Held as the setting says, the case's main algorithm, with a U turn before and
// after as the picture allows, finishes what the set is about: for every case of every
// set, in every one of the 24 holds.

const ROTATIONS = ["", "x", "x2", "x'", "z", "z'"].flatMap((a) =>
  ["", "y", "y2", "y'"].map((b) => [a, b].filter(Boolean).join(" ")),
);
const AUF = ["", "U", "U2", "U'"];

type Check = (cube: CubeState, n: number) => boolean;
const same = (stickers: readonly string[], at: readonly number[]) =>
  at.every((i) => stickers[i] === stickers[at[0] as number]);
const every = (n: number) => Array.from({ length: n * n }, (_, i) => i);
const sides = ["F", "R", "B", "L"] as const;
const solved: Check = (cube, n) =>
  Object.values(cube).every((face) => same(face, every(n)));
// The first two layers whole.
const f2l: Check = (cube) =>
  same(cube.D, every(3)) &&
  sides.every((side) => same(cube[side], [3, 4, 5, 6, 7, 8]));
// The first two layers and the top all one colour.
const oriented: Check = (cube, n) =>
  same(cube.U, every(n)) && same(cube.D, every(n)) && (n === 2 || f2l(cube, n));
// Oriented, and the top's corners in their places.
const corners: Check = (cube, n) =>
  oriented(cube, n) &&
  sides.every(
    (side) =>
      cube[side][0] === cube[side][4] && cube[side][2] === cube[side][4],
  );
// Roux: the two side blocks and the top's corners; CMLL leaves the M slice and top edges.
const roux: Check = (cube) =>
  (["L", "R"] as const).every((side) =>
    same(cube[side], [0, 2, 3, 4, 5, 6, 7, 8]),
  ) &&
  same(cube.U, [0, 2, 6, 8]) &&
  same(cube.D, [0, 3, 6]) &&
  same(cube.D, [2, 5, 8]) &&
  (["F", "B"] as const).every(
    (side) => same(cube[side], [0, 3, 6]) && same(cube[side], [2, 5, 8]),
  );

// A big cube: the faces' centres (every cell but the border).
const centres = (cube: CubeState, n: number) =>
  Object.values(cube).every((face) =>
    same(
      face,
      every(n).filter(
        (i) => i % n > 0 && i % n < n - 1 && i >= n && i < n * (n - 1),
      ),
    ),
  );
// Every edge's pieces joined: along each border of each face, the inner cells one colour.
const edgesJoined = (cube: CubeState, n: number) =>
  Object.values(cube).every((face) => {
    const inner = Array.from({ length: n - 2 }, (_, i) => i + 1);
    return (
      same(face, inner) &&
      same(
        face,
        inner.map((i) => n * (n - 1) + i),
      ) &&
      same(
        face,
        inner.map((i) => i * n),
      ) &&
      same(
        face,
        inner.map((i) => i * n + n - 1),
      )
    );
  });
const lastTwoCentres: Check = (cube, n) => centres(cube, n);
const lastTwoEdges: Check = (cube, n) =>
  centres(cube, n) && edgesJoined(cube, n);
// 4×4 parity: a PLL parity case ends solved; OLL parity ends with the three lower layers
// solved and every top edge pair showing the top colour (the corners are the OLL's).
const parity: Check = (cube, n) =>
  solved(cube, n) ||
  (same(cube.D, every(n)) &&
    sides.every((side) => same(cube[side], every(n).slice(n))) &&
    centres(cube, n) &&
    [1, 2, 4, 8, 7, 11, 13, 14].every((i) => cube.U[i] === cube.U[5]));

const checks: Record<SetId, { n: 2 | 3 | 4 | 5; check: Check }> = {
  pll: { n: 3, check: solved },
  oll: { n: 3, check: oriented },
  coll: { n: 3, check: corners },
  cmll: { n: 3, check: roux },
  f2l: { n: 3, check: f2l },
  "f2l-left": { n: 3, check: f2l },
  "f2l-back": { n: 3, check: f2l },
  "f2l-back-left": { n: 3, check: f2l },
  // Last slot: the pair in and the top oriented; only the corners may stay twisted.
  "ls-right": { n: 3, check: f2l },
  "ls-front": { n: 3, check: f2l },
  "two-oll": { n: 2, check: oriented },
  "two-pbl": { n: 2, check: solved },
  "two-cll": { n: 2, check: solved },
  "two-adj": { n: 2, check: solved },
  "two-diag": { n: 2, check: solved },
  "oh-pll": { n: 3, check: solved },
  "oh-oll": { n: 3, check: oriented },
  "oh-pll-right": { n: 3, check: solved },
  "oh-oll-right": { n: 3, check: oriented },
  "four-parity": { n: 4, check: parity },
  "four-l2c": { n: 4, check: lastTwoCentres },
  "four-l2e": { n: 4, check: lastTwoEdges },
  "five-l2c": { n: 5, check: lastTwoCentres },
  "five-l2e": { n: 5, check: lastTwoEdges },
};
/** Sets whose scrambles ship with their data, shown without a turn of the colours. */
const big = (set: SetId) => set.startsWith("four-") || set.startsWith("five-");

/** The whole-cube turn that holds a solved cube as `holding` says. */
const holdTurn = new Map(
  HOLDINGS.map((holding) => {
    const faces = holdingFaces(holding);
    const turn = ROTATIONS.find((turn) => {
      const cube = cubeState(3, turn);
      // A centre shows the colour of the face it started on.
      return cube.U[4] === faces.U && cube.F[4] === faces.F;
    });
    if (turn === undefined) throw new Error(`No turn holds ${holding}`);
    return [holding, turn];
  }),
);

function finishes(
  scramble: string,
  alg: string,
  holding: string,
  n: 2 | 3 | 4 | 5,
  check: Check,
): boolean {
  const hold = holdTurn.get(holding) ?? "";
  // The side in front is free (the trainer turns the colours round, and an F2L case may
  // stand in any slot until the cube is turned); a 2×2's bottom may be turned too. A big
  // cube's case is held as it is drawn: its front is the front.
  const fronts = n > 3 ? [""] : ["", "y", "y2", "y'"];
  const bottoms = n === 2 ? AUF.map((turn) => turn.replace("U", "D")) : [""];
  // An algorithm may end with the cube turned: the result is read in any hold.
  for (const front of fronts)
    for (const bottom of bottoms)
      for (const before of AUF)
        for (const after of AUF)
          for (const turn of ROTATIONS) {
            const moves = [
              scramble,
              hold,
              front,
              bottom,
              before,
              alg,
              after,
              turn,
            ];
            if (check(cubeState(n, moves.filter(Boolean).join(" ")), n))
              return true;
          }
  return false;
}

const slotOf = (set: SetId) =>
  set === "f2l-left"
    ? "fl"
    : set === "f2l-back"
      ? "br"
      : set === "f2l-back-left"
        ? "bl"
        : null;

/** Each case's main algorithm and a drill scramble, as the trainer makes them. */
async function casesOf(
  set: SetId,
): Promise<{ id: string; scramble: string; alg: string }[]> {
  const data: readonly TrainerCaseData[] =
    set === "ls-right" || set === "ls-front"
      ? lastSlotSet(set)
      : trainerSet(set);
  const out: { id: string; scramble: string; alg: string }[] = [];
  for (const c of data) {
    const alg = c.algs[0]?.moves ?? "";
    // The 2×2's, CMLL's and the big cubes' scrambles ship with the data: every one.
    if (set.startsWith("two-") || set === "cmll") {
      out.push({ id: c.id, scramble: c.scrambles?.[0] ?? "", alg });
      continue;
    }
    if (big(set)) {
      for (const scramble of c.scrambles ?? [])
        out.push({ id: c.id, scramble, alg });
      continue;
    }
    const slot = slotOf(set);
    // A one-handed set drills PLL's or OLL's own cases, as the trainer asks for them.
    const made = await generateTraining(
      {
        kind: (slot ? "f2l" : plainSet(set)) as "pll",
        caseIds: [slot ? `f2l-${c.id.slice(-4)}` : plainCaseId(set, c.id)],
      },
      Math.random,
    );
    out.push({
      id: c.id,
      scramble: slot ? slotAlg(made.scramble, slot) : made.scramble,
      alg,
    });
  }
  return out;
}

describe("a drill's scramble shows the case its algorithm finishes", () => {
  for (const set of Object.keys(checks) as SetId[]) {
    it(`${set}: every case, every hold`, async () => {
      const { n, check } = checks[set];
      const cases = await casesOf(set);
      expect(cases.length).toBeGreaterThan(0);
      const failed: string[] = [];
      for (const [index, { id, scramble, alg }] of cases.entries())
        for (const holding of HOLDINGS) {
          const colour = big(set) ? 0 : index % 4;
          const shown =
            set.startsWith("two-") || set === "cmll" || big(set)
              ? renameTurns(
                  turnScramble(scramble, colour),
                  holdingFaces(holding),
                )
              : heldScramble(
                  { kind: "pll", caseIds: [id] },
                  turnScramble(scramble, colour),
                  holding,
                );
          if (!finishes(shown, alg, holding, n, check))
            failed.push(`${id} ${holding}: ${shown} | ${alg}`);
        }
      expect(failed.slice(0, 5)).toEqual([]);
    }, 600_000);
  }
});

it("ollcp: every case, every hold", async () => {
  const { loadOllcp } = await import("@cubehaus/algs/ollcp");
  const failed: string[] = [];
  for (const [index, c] of (await loadOllcp()).entries())
    for (const holding of HOLDINGS) {
      const shown = renameTurns(
        turnScramble(c.scrambles[0] ?? "", index % 4),
        holdingFaces(holding),
      );
      if (!finishes(shown, c.algs[0]?.moves ?? "", holding, 3, corners))
        failed.push(`${c.id} ${holding}`);
    }
  expect(failed.slice(0, 5)).toEqual([]);
}, 600_000);
