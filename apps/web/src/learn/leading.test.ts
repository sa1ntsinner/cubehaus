import {
  loadSecondBlockPairs,
  loadVls,
  loadZbll,
  loadZbllGroup,
} from "@cubehaus/algs/more";
import { loadOllcpGroup, ollcpGroups } from "@cubehaus/algs/ollcp";
import {
  loadTrainerSet,
  type SetId,
  startOf,
  type TrainerCaseData,
  yFoldOf,
} from "@cubehaus/algs/trainer";
import * as cube from "@cubehaus/cube";
import { type CubeState, cubeState } from "@cubehaus/cube";
import { expect, test, vi } from "vitest";
import { heldStill, readAs } from "../../scripts/lead-search";
import { caseSetup } from "../alg-setup";
import { pairPreview } from "../f2l-cards";
import type { TrainSet } from "../train-state";
import { asScrambled, caseView, lettersAfter } from "./algs";
import { keepsTurn, movesFrom, pictureStart } from "./case-moves";
import { leadingMoves } from "./leading";

const more: Record<string, () => Promise<readonly TrainerCaseData[]>> = {
  sb: loadSecondBlockPairs,
  vls: async () => (await loadVls()).flatMap((group) => group.cases),
  zbll: async () =>
    (await Promise.all((await loadZbll()).map(loadZbllGroup))).flat(),
  ollcp: async () =>
    (await Promise.all(ollcpGroups().map((g) => loadOllcpGroup(g.oll)))).flat(),
};
const SETS = [
  ...["f2l", "f2l-left", "f2l-back", "f2l-back-left", "ls-front", "ls-right"],
  ...["oll", "oh-oll", "oh-oll-right", "vls", "coll", "ollcp", "cmll", "sb"],
  ...["pll", "oh-pll", "oh-pll-right", "zbll"],
  ...["two-oll", "two-pbl", "two-cll", "two-adj", "two-diag", "two-anti"],
  ...["four-parity", "four-l2c", "four-l2e", "five-l2c", "five-l2e"],
];
const casesOf = (set: string) => more[set]?.() ?? loadTrainerSet(set as SetId);
const sizeOf = (set: string) =>
  set.startsWith("two")
    ? 2
    : set.startsWith("four")
      ? 4
      : /^five/.test(set)
        ? 5
        : 3;

const SIDES = ["F", "R", "B", "L"] as const;
const whole = (cells: readonly string[]) =>
  cells.every((cell) => cell === cells[0]);
const HOLDS = ["", "x", "x2", "x'", "z", "z'"].flatMap((a) =>
  ["", "y", "y2", "y'"].map((b) => `${a} ${b}`.trim()),
);
const lower = (s: CubeState) =>
  whole(s.D) && SIDES.every((side) => whole(s[side].slice(3)));
const corners = (s: CubeState) =>
  SIDES.every((side) => s[side][0] === s[side][2]) &&
  ["", "U", "U2", "U'"].some((turn) => {
    const end = cubeState(3, turn, s);
    return SIDES.every((side) => end[side][0] === end[side][8]);
  });
const blocks = (s: CubeState) =>
  whole(s.L.slice(3)) &&
  whole(s.R.slice(3)) &&
  [s.F, s.B].every((face) =>
    [0, 2].every((column) => face[3 + column] === face[6 + column]),
  ) &&
  [0, 2].every((column) => whole([0, 3, 6].map((r) => s.D[r + column] ?? "")));
const centres = (s: CubeState, n: number) =>
  Object.values(s).every((face) =>
    whole(
      face.filter((_, i) => {
        const [r, c] = [Math.floor(i / n), i % n];
        return r > 0 && r < n - 1 && c > 0 && c < n - 1;
      }),
    ),
  );
/** The edges of a big cube joined: along each side its inner stickers are one colour. */
const joined = (s: CubeState, n: number) =>
  Object.values(s).every((face) =>
    [0, n - 1].every(
      (at) =>
        whole(face.slice(at * n + 1, at * n + n - 1)) &&
        whole(face.filter((_, i) => i % n === at && i > n && i < n * (n - 1))),
    ),
  );
const solved = (s: CubeState, n: number) =>
  ["", "U", "U2", "U'"].some((turn) =>
    Object.values(cubeState(n, turn, s)).every(whole),
  );

/** What a set's algorithms come to, read from the stickers. */
function made(set: string, id: string, s: CubeState): boolean {
  const n = sizeOf(set);
  if (/-l2c$/.test(set)) return centres(s, n);
  if (/-l2e$/.test(set) || id === "four-parity-flip")
    return centres(s, n) && joined(s, n);
  if (n !== 3)
    return set === "two-oll"
      ? whole(s.U) && whole(s.D)
      : solved(s, n) || solved(cubeState(n, "D", s), n);
  if (/^f2l/.test(set)) return lower(s);
  if (/oll$|oll-right$|^ls-|^vls/.test(set) && !/^coll/.test(set))
    return lower(s) && whole(s.U);
  if (/^(coll|ollcp)/.test(set)) return lower(s) && whole(s.U) && corners(s);
  if (set === "cmll") return blocks(s) && corners(s);
  if (set === "sb") return blocks(s);
  return solved(s, 3);
}

test("every listed setup is a lookup without a cube search", async () => {
  const state = vi.spyOn(cube, "cubeState");
  try {
    for (const name of SETS) {
      const set = name as TrainSet;
      for (const c of await casesOf(set)) {
        for (const alg of c.algs) {
          const view = caseView(set, { ...c, algs: [alg, ...c.algs] }, {});
          state.mockClear();
          const lead = leadingMoves(set, c, view.setup, alg);
          expect(state, c.id).not.toHaveBeenCalled();
          expect(lead, c.id).toBeTruthy();
          if (sizeOf(set) !== 2)
            expect(readAs(set, cubeState(sizeOf(set), lead)), c.id).toBe(
              readAs(set, cubeState(sizeOf(set), view.setup)),
            );
        }
      }
    }
  } finally {
    state.mockRestore();
  }
}, 120_000);

test.each(SETS)(
  "%s: the leading moves make the picture on a solved cube, and the first algorithm does its work after them",
  async (name) => {
    const set = name as TrainSet;
    const n = sizeOf(set);
    const wrong: string[] = [];
    for (const c of await casesOf(set)) {
      if (!c.algs[0]) continue;
      const seen = caseView(set, c, {});
      const lead = leadingMoves(set, c, seen.setup);
      const said = `${c.id}: ${lead}`;
      const turns = lead.split(" ");
      // Only sides are turned; a big cube's layers are what its cases are about.
      if (!turns.every((t) => (n > 3 ? /^\d?[A-Zrl]/ : /^[ULFRBD]/).test(t)))
        wrong.push(`${said} turns more than a side`);
      const shortest = Math.min(
        ...c.algs.map(
          (alg) => heldStill(startOf(alg, yFoldOf(set)).moves, n === 3).length,
        ),
      );
      // The turn of the top the picture stands at may come before and after them.
      if (n <= 3 && turns.length > shortest + 2) wrong.push(`${said} is long`);
      const end = cubeState(n, `${lead} ${seen.moves.join(" ")}`);
      if (!HOLDS.some((hold) => made(set, c.id, cubeState(n, hold, end))))
        wrong.push(`${said} then ${seen.moves.join(" ")}`);

      // The picture itself, letter by letter: what it leaves grey may be anything.
      if (set === "f2l") {
        const all = cubeState(3, lead);
        const drawn = pairPreview(c.id) ?? "";
        const shown = [...all.U, ...all.F, ...all.R];
        if ([...drawn].some((as, i) => as !== "x" && as !== shown[i]))
          wrong.push(`${said} is not the picture`);
      } else if (!keepsTurn(set)) {
        const drawn =
          n === 2
            ? asScrambled(set, seen.stickers, lead)
            : lettersAfter(set, lead, seen.stickers);
        const tells =
          /oll|^ls-|^vls|^sb/.test(set) && !/^(coll|ollcp)/.test(set);
        const same = [...seen.stickers].every((as, i) => {
          if (as === "x" || set === "sb") return true;
          if (tells) return (as === "U") === (drawn[i] === "U");
          // COLL and its like: an edge's side says nothing.
          const edge = i > 8 && (i - 9) % 3 === 1;
          if (/^(coll|ollcp|cmll)/.test(set) && (edge || (i < 9 && i % 2)))
            return true;
          return as === drawn[i];
        });
        if (!same) wrong.push(`${said} is not the picture`);
      }
      if (leadingMoves(set, c, seen.setup) !== lead)
        wrong.push(`${said} twice`);
    }
    expect(wrong).toEqual([]);
  },
  120_000,
);

test("another algorithm of a pair, or the person's own, leaves its leading moves as they are", async () => {
  for (const c of await loadTrainerSet("f2l")) {
    const [first] = c.algs;
    if (!first) continue;
    const lead = leadingMoves("f2l", c, caseView("f2l", c, {}).setup);
    for (const alg of c.algs) {
      const view = caseView("f2l", { ...c, algs: [alg, ...c.algs] }, {});
      expect(leadingMoves("f2l", c, view.setup), c.id).toBe(lead);
    }
    const mine = { ...first, moves: `${first.moves} R R'` };
    const algs = [...c.algs, mine];
    expect(
      leadingMoves(
        "f2l",
        { ...c, algs },
        caseView("f2l", c, {}).setup,
        mine,
        (moves) => moves === mine.moves,
      ),
    ).toBe(lead);
  }
});

test("a 2×2's algorithm is solved from the leading moves beside it, which turn sides only", async () => {
  const wrong: string[] = [];
  for (const set of ["two-pbl", "two-cll", "two-adj", "two-diag", "two-anti"])
    for (const c of await casesOf(set)) {
      const beside = new Map<string, string>();
      for (const alg of c.algs) {
        const like = caseSetup(set, c, alg, () => false);
        const lead = leadingMoves(set as TrainSet, c, like, alg);
        const { turns, rotation, moves } = startOf(alg, yFoldOf(set));
        const end = cubeState(2, `${lead} ${moves}`);
        const at = `${turns}/${rotation}`;
        if (
          (beside.get(at) ?? lead) !== lead ||
          /[xyz]/.test(lead) ||
          !HOLDS.some((hold) => made(set, c.id, cubeState(2, hold, end)))
        )
          wrong.push(`${c.id}: ${lead} then ${moves}`);
        beside.set(at, lead);
      }
    }
  expect(wrong).toEqual([]);
});

test("turns written with the cube held still turn the same sides", () => {
  expect(heldStill("y R U R'", true)).toEqual(["B", "U", "B'"]);
  expect(heldStill("R U R' d R' U R y", true).join(" ")).toMatch(/^R U R' U/);
  expect(heldStill("M2 U M2", true).join(" ")).not.toMatch(/[MES]/);
  expect(heldStill("R L R'", true)).toEqual(["L"]);
  expect(heldStill("U R R' U'", true)).toEqual([]);
  // Held as they end, they leave the same cube.
  const upright = (moves: string) =>
    HOLDS.map((hold) => cubeState(3, `${moves} ${hold}`)).find(
      (s) => s.U[4] === "U" && s.F[4] === "F",
    );
  for (const moves of [
    "r U R' U' r' F R F'",
    "M' U M E2 S",
    "x R' u2 f z' b l'",
  ])
    expect(cubeState(3, heldStill(moves, true).join(" "))).toEqual(
      upright(moves),
    );
});

test.each([
  ["ls-front", "ls-front-1011", "y' U' R' U2 R"],
  ["vls", "vls-1111-0102", "y' U B' R B R' U2 B' R B R'"],
] as const)(
  "%s: an own y' algorithm keeps the listed setup at the same angle",
  async (set, id, moves) => {
    const c = (await casesOf(set)).find((one) => one.id === id);
    const first = c?.algs[0];
    if (!c || !first) throw new Error(id);
    const mine = { moves, metrics: first.metrics, auf: 0 };
    const own = (s: string) => s === moves;
    const withMine = { ...c, algs: [...c.algs, mine] };
    const like = caseSetup(set, withMine, mine, (one) => own(one.moves));
    // The listed row folds its initial U turn into the picture. The y' row keeps it written.
    const listed = caseSetup(set, c, first, () => false);
    const angle = startOf(first, "none").turns;
    const same = [listed, ["", "U'", "U2", "U"][angle]].join(" ");
    const lead = leadingMoves(set, withMine, like, mine, own);
    expect(readAs(set, cubeState(3, lead))).toBe(
      readAs(set, cubeState(3, same)),
    );
    expect(lead).toBe(
      leadingMoves(set, c, same, {
        ...first,
        auf: (first.auf + 4 - angle) % 4,
      }),
    );
  },
);

test("the twelve face turns for PLL Z keep the whole picture and every row solves it", async () => {
  const c = (await loadTrainerSet("pll")).find((one) => one.label === "Z");
  if (!c) throw new Error("PLL Z");
  const view = caseView("pll", c, {});
  const lead = leadingMoves("pll", c, view.setup, view.alg);
  expect(lead.split(" ")).toHaveLength(12);
  const start = cubeState(3, lead);
  expect(start).toEqual(cubeState(3, view.setup));
  for (const alg of c.algs) {
    const moves = movesFrom("pll", alg, pictureStart("pll", c, view.alg));
    const end = cubeState(3, moves, start);
    expect(
      HOLDS.some((hold) => solved(cubeState(3, hold, end), 3)),
      moves,
    ).toBe(true);
  }
});
