/**
 * The proof that a random set-up is what it says (random-setup.ts), for every case of every
 * set: it leaves the case, solved by the algorithm the page shows; it is an ordinary
 * scramble; and it gives nothing of an answer away. Read by the random-setup tests.
 */
import { type CubeState, cubeState } from "@cubehaus/cube";
import { takenBack, tidy, undoes } from "@cubehaus/cube/turns";
import { describe, expect, test } from "vitest";
import { goal, seen } from "./big";
import type { BigSetId } from "./big-picture";
import { loadTrainerSet, trainerSetIds } from "./load-set";
import {
  loadSecondBlockPairs,
  loadVls,
  loadZbll,
  loadZbllGroup,
} from "./more-sets";
import { loadOllcpGroup, ollcpGroups } from "./ollcp-set";
import { cubeOf, randomSetup } from "./random-setup";
import { setupOf } from "./setup";
import { startOf, yFoldOf } from "./start";
import type { SetId, TrainerCaseData } from "./types";

/** A fixed seed, so a failure comes again. */
const seeded = (seed: number) => {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const FACES = ["U", "L", "F", "R", "B", "D"] as const;
const SIDES = ["F", "R", "B", "L"] as const;
const whole = (cells: readonly string[]) =>
  cells.every((cell) => cell === cells[0]);
const topTurns = ["", "U", "U2", "U'"];
const solved = (s: CubeState) => FACES.every((face) => whole(s[face]));
const lower = (s: CubeState) =>
  whole(s.D) && SIDES.every((side) => whole(s[side].slice(3)));
const topOne = (s: CubeState) => whole(s.U);
const cornersHome = (s: CubeState) =>
  SIDES.every((side) => s[side][0] === s[side][2] && s[side][0] === s[side][8]);
/** However the cube is held at the end, and whatever turn of the top is left. */
const HOLDS = ["", "x", "x2", "x'", "z", "z'"].flatMap((a) =>
  ["", "y", "y2", "y'"].map((b) => `${a} ${b}`.trim()),
);
const held = (s: CubeState, n: number, made: (s: CubeState) => boolean) =>
  HOLDS.some((hold) => made(cubeState(n, hold, s)));
const upToTop = (s: CubeState, n: number, made: (s: CubeState) => boolean) =>
  topTurns.some((turn) => made(turn ? cubeState(n, turn, s) : s));
/** Roux's blocks: two layers of the left and the right side but for their middles. */
const blocks = (s: CubeState) =>
  whole(s.L.slice(3)) &&
  whole(s.R.slice(3)) &&
  [s.F, s.B, s.D].every((face, k) =>
    [0, 2].every((column) =>
      whole(
        (k < 2 ? [1, 2] : [0, 1, 2]).map((r) => face[r * 3 + column] as string),
      ),
    ),
  );

/** What the set's algorithms come to, read from the stickers alone. */
function reachedAs(set: string, key: string, s: CubeState): boolean {
  const n = cubeOf(set);
  if (n > 3) {
    if (set === "four-parity" && key !== "flip") return upToTop(s, n, solved);
    return goal(set as BigSetId, key, s);
  }
  if (set === "two-oll") return whole(s.U) && whole(s.D);
  if (n === 2)
    return upToTop(s, n, solved) || upToTop(cubeState(2, "D", s), n, solved);
  if (/^f2l/.test(set)) return lower(s);
  if (/^(oh-oll|oll$|oll-|ls-|vls)/.test(set)) return lower(s) && topOne(s);
  if (/^(coll|ollcp)/.test(set))
    return lower(s) && topOne(s) && upToTop(s, n, cornersHome);
  if (set === "cmll") return blocks(s) && upToTop(s, n, cornersHome);
  if (set === "sb") return blocks(s);
  return upToTop(s, n, solved);
}

/**
 * Held as before the moves, by the centres: only the last layer may be left turned. In any
 * hold a side turned by mistake would pass for it. The 2×2 lends the centres of a 3×3. The
 * last centres and edges of a big cube have no turn to be left, so any hold will do.
 */
const reached = (set: string, key: string, scramble: string, moves: string) => {
  const n = cubeOf(set);
  const end = cubeState(n, `${scramble} ${moves}`);
  if (n > 3 && !(set === "four-parity" && key !== "flip"))
    return held(end, n, (one) => reachedAs(set, key, one));
  const upright = HOLDS.find((hold) => {
    const { U, F } =
      n === 4 ? cubeState(4, hold, end) : cubeState(3, `${moves} ${hold}`);
    const centre = n === 4 ? 5 : 4;
    return U[centre] === "U" && F[centre] === "F";
  });
  if (upright === undefined) return false;
  return reachedAs(set, key, cubeState(n, upright, end));
};

const EVERY: Record<string, () => Promise<readonly TrainerCaseData[]>> = {
  ...Object.fromEntries(
    trainerSetIds.map((set) => [set, () => loadTrainerSet(set as SetId)]),
  ),
  "two-anti": () => loadTrainerSet("two-anti"),
  sb: loadSecondBlockPairs,
  vls: async () => (await loadVls()).flatMap((group) => group.cases),
  zbll: async () =>
    (await Promise.all((await loadZbll()).map(loadZbllGroup))).flat(),
  ollcp: async () =>
    (await Promise.all(ollcpGroups().map((g) => loadOllcpGroup(g.oll)))).flat(),
};

const LENGTH = {
  2: [10, 11],
  3: [17, 22],
  4: [28, 50],
  5: [28, 72],
} as const;
const ordinary = {
  2: /^[RUF][2']?$/,
  3: /^[ULFRBD][2']?$/,
  4: /^([ULFRBD]|[URF]w)[2']?$/,
  5: /^[ULFRBD]w?[2']?$/,
} as const;

/** The proof for some of the sets, each in a file of its own so that they run side by side. */
export const prove = (sets: RegExp) =>
  describe.each(Object.keys(EVERY).filter((set) => sets.test(set)))(
    "%s",
    (set) => {
      test("a random set-up leaves the case and gives nothing away", async () => {
        const cases = await (
          EVERY[set] as () => Promise<readonly TrainerCaseData[]>
        )();
        const rng = seeded(20261224);
        const size = cubeOf(set);
        const least = 300;
        const times = Math.max(1, Math.ceil(least / cases.length));
        for (const c of cases) {
          const algs = c.algs.map((alg) => alg.moves);
          let last = "";
          for (let i = 0; i < times; i++) {
            const alg = c.algs[
              i % c.algs.length
            ] as TrainerCaseData["algs"][number];
            const moves = setupOf(
              set as Parameters<typeof setupOf>[0],
              alg as never,
            );
            const scramble = await randomSetup(
              { set, moves, algs, ...(last ? { last } : {}) },
              rng,
            );
            const turns = scramble.split(" ");
            const said = `${c.id}: ${scramble} for ${moves}`;
            expect(turns.length, said).toBeGreaterThanOrEqual(LENGTH[size][0]);
            expect(turns.length, said).toBeLessThanOrEqual(LENGTH[size][1]);
            expect(
              turns.every((turn) => ordinary[size].test(turn)) && tidy(turns),
              said,
            ).toBe(true);
            // The case as the page has it: the algorithm that starts there solves it.
            const key =
              size > 3
                ? (seen(set as BigSetId, cubeState(size, scramble))?.key ?? "")
                : "";
            if (size > 3) expect(key, said).not.toBe("");
            const start = startOf(alg, yFoldOf(set));
            expect(
              reached(set, key, scramble, start.moves),
              `${said}, then ${start.moves}`,
            ).toBe(true);
            // Nothing of an algorithm: neither one taken back nor the way the case is made.
            for (const other of algs)
              expect(undoes(scramble, other, size), `${said} is ${other}`).toBe(
                false,
              );
            const way = takenBack(start.moves.split(" ")).join(" ");
            const end = turns.at(-1)?.startsWith("U")
              ? turns.slice(0, -1)
              : turns;
            expect(end.join(" ").endsWith(way), said).toBe(false);
            expect(scramble, c.id).not.toBe(last);
            last = scramble;
          }
        }
      }, 120_000);
    },
  );
