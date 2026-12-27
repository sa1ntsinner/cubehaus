/**
 * Build the page lookups from the listed rows and the saved six-face searches.
 * Run with "pages" to reuse the searches, or a goal name to refresh that search first.
 *
 *   node --import ../../packages/algs/scripts/resolve.mjs scripts/leads.ts [pages | goal …]
 */
import { readFileSync, writeFileSync } from "node:fs";
import {
  loadSecondBlockPairs,
  loadVls,
  loadZbll,
  loadZbllGroup,
} from "@cubehaus/algs/more";
import { loadOllcpGroup, ollcpGroups } from "@cubehaus/algs/ollcp";
import {
  loadTrainerSet,
  startOf,
  type TrainerCaseData,
  yFoldOf,
} from "@cubehaus/algs/trainer";
import { cubeState } from "@cubehaus/cube";
import { takenBack } from "@cubehaus/cube/turns";
import {
  applyCube,
  boundsFor,
  CO,
  type Cube,
  coIndex,
  cpIndex,
  efIndex,
  epIndex,
  type Goal,
  MOVES18,
  movesOf18,
  moveTables,
  optimal,
} from "../../../packages/algs/src/optimal";
import { kpuzzle } from "../../../packages/algs/src/verify";
import {
  keepsTurn,
  pictureStart,
  setupMoves,
  thenTurn,
} from "../src/learn/case-moves";
import { leadKey } from "../src/learn/leading";
import { bestLead, heldStill, listedLead } from "./lead-search";

type Free = {
  corners: "home" | "placed" | "free";
  edges: number[];
  flips: boolean;
};
/** What each goal leaves open of the solved cube, and the sets whose cases end there. */
const GOALS: Record<string, { free: Free; sets: string[]; nodes: number }> = {
  solved: {
    free: { corners: "home", edges: [], flips: false },
    sets: ["pll", "oh-pll", "oh-pll-right"],
    nodes: 40_000_000,
  },
  // The same, less far each: there are hundreds of them.
  zbll: {
    free: { corners: "home", edges: [], flips: false },
    sets: ["zbll"],
    nodes: 8_000_000,
  },
  corners: {
    free: { corners: "home", edges: [0, 1, 2, 3], flips: false },
    sets: ["coll", "ollcp"],
    nodes: 40_000_000,
  },
  top: {
    free: { corners: "placed", edges: [0, 1, 2, 3], flips: false },
    sets: ["oll", "oh-oll", "oh-oll-right", "ls-front", "ls-right", "vls"],
    nodes: 100_000_000,
  },
  pairs: {
    free: { corners: "free", edges: [0, 1, 2, 3], flips: true },
    sets: ["f2l", "f2l-left", "f2l-back", "f2l-back-left"],
    nodes: 100_000_000,
  },
  roux: {
    free: { corners: "home", edges: [0, 1, 2, 3, 4, 6], flips: true },
    sets: ["cmll"],
    nodes: 100_000_000,
  },
  block: {
    free: { corners: "free", edges: [0, 1, 2, 3, 4, 6], flips: true },
    sets: ["sb"],
    nodes: 100_000_000,
  },
};

const casesOf = async (set: string): Promise<readonly TrainerCaseData[]> =>
  set === "sb"
    ? loadSecondBlockPairs()
    : set === "vls"
      ? (await loadVls()).flatMap((group) => group.cases)
      : set === "zbll"
        ? (await Promise.all((await loadZbll()).map(loadZbllGroup))).flat()
        : set === "ollcp"
          ? (
              await Promise.all(ollcpGroups().map((g) => loadOllcpGroup(g.oll)))
            ).flat()
          : loadTrainerSet(set as Parameters<typeof loadTrainerSet>[0]);

const solved = (): Cube => ({
  corners: { pieces: [...Array(8).keys()], orientation: Array(8).fill(0) },
  edges: { pieces: [...Array(12).keys()], orientation: Array(12).fill(0) },
});

/** Every way to put `count` of some places in a row. */
function* rows(from: readonly number[], count: number): Generator<number[]> {
  if (count === 0) yield [];
  else
    for (const one of from)
      for (const rest of rows(
        from.filter((other) => other !== one),
        count - 1,
      ))
        yield [one, ...rest];
}

function goalOf({ corners, edges, flips }: Free): Goal {
  const cornerGoals = new Set<number>();
  for (const order of corners === "home"
    ? [[0, 1, 2, 3]]
    : rows([0, 1, 2, 3], 4))
    for (let twist = 0; twist < (corners === "free" ? 27 : 1); twist++) {
      const c = solved();
      c.corners.pieces.splice(0, 4, ...order);
      const three = [
        twist % 3,
        Math.floor(twist / 3) % 3,
        Math.floor(twist / 9),
      ];
      const last = (9 - three.reduce((a, b) => a + b, 0)) % 3;
      c.corners.orientation.splice(0, 4, ...three, last);
      cornerGoals.add(cpIndex(c) * CO + coIndex(c));
    }
  const half = (first: number) => {
    const goals = new Set<number>();
    const loose = edges.filter((piece) => piece >= first && piece < first + 6);
    for (const places of rows(edges, loose.length))
      for (let turn = 0; turn < (flips ? 2 ** loose.length : 1); turn++) {
        const pieces = Array(12).fill(-1) as number[];
        const orientation = Array(12).fill(0) as number[];
        for (let piece = first; piece < first + 6; piece++)
          if (!loose.includes(piece)) pieces[piece] = piece;
        places.forEach((place, i) => {
          pieces[place] = loose[i] as number;
          orientation[place] = (turn >> i) & 1;
        });
        const c = { ...solved(), edges: { pieces, orientation } };
        goals.add((epIndex(c, first) << 6) | efIndex(c, first));
      }
    return goals;
  };
  return {
    corners: cornerGoals,
    edgesA: half(0),
    edgesB: half(6),
    holds: (c) =>
      c.corners.pieces.every((piece, at) =>
        at > 3 || corners === "home" ? piece === at : piece < 4,
      ) &&
      c.corners.orientation.every(
        (twist, at) => twist === 0 || (at < 4 && corners === "free"),
      ) &&
      c.edges.pieces.every((piece, at) => edges.includes(at) || piece === at) &&
      c.edges.orientation.every(
        (flip, at) => flip === 0 || (flips && edges.includes(at)),
      ),
  };
}

const FILE = new URL("./shorter.json", import.meta.url);
const asked = process.argv.slice(2);
if (!asked.includes("pages")) {
  const moves = movesOf18(await kpuzzle());
  const tables = moveTables(moves);
  for (const [name, { free, sets, nodes }] of Object.entries(GOALS)) {
    if (asked.length && !asked.includes(name)) continue;
    const goal = goalOf(free);
    const bounds = boundsFor(tables, goal);
    console.log(`${name}: tables made`);
    const found: Record<string, Record<string, string>> = {};
    for (const set of sets) {
      const shorter: Record<string, string> = {};
      let given = 0;
      const cases = await casesOf(set);
      for (const c of cases) {
        const alg = c.algs[0];
        if (!alg) continue;
        const like = setupMoves(set, c, alg, pictureStart(set, c, alg));
        const listed = listedLead(set, c, like).split(" ");
        const start = listed.reduce(
          (cube, move) => applyCube(cube, moves[MOVES18.indexOf(move)] as Cube),
          solved(),
        );
        const best = optimal(tables, bounds, moves, goal, [start], {
          maxDepth: listed.length - 1,
          budget: c.id === "pll-03211230" ? 50_000_000 : nodes,
        });
        if (best.alg) shorter[c.id] = takenBack(best.alg.split(" ")).join(" ");
        else if (best.provenAtLeast < listed.length) given++;
      }
      found[set] = shorter;
      console.log(
        `${set}: ${Object.keys(shorter).length} of ${cases.length} shorter, ${given} not searched to the end`,
      );
      // Read again each time: goals may be run side by side.
      const kept = JSON.parse(readFileSync(FILE, "utf8"));
      writeFileSync(
        FILE,
        `${JSON.stringify({ ...kept, ...found }, null, 2)}\n`,
      );
    }
  }
}

const sets = [
  ...Object.values(GOALS).flatMap((goal) => goal.sets),
  "two-oll",
  "two-pbl",
  "two-cll",
  "two-adj",
  "two-diag",
  "two-anti",
  "four-parity",
  "four-l2c",
  "four-l2e",
  "five-l2c",
  "five-l2e",
];
const shorter: Record<string, Record<string, string>> = JSON.parse(
  readFileSync(FILE, "utf8"),
);
const pages: Record<string, Record<string, Record<string, string>>> = {};
for (const set of sets) {
  const cases: Record<string, Record<string, string>> = {};
  for (const c of await casesOf(set)) {
    const first = c.algs[0];
    if (!first) continue;
    const ahead = shorter[set]?.[c.id];
    const rows: Record<string, string> = {};
    for (const alg of [...c.algs, ...(c.retiredAlgs ?? [])]) {
      const key = leadKey(set, alg);
      if (rows[key]) continue;
      const from = pictureStart(set, c, alg);
      let like = setupMoves(set, c, alg, from);
      if (
        set === "four-parity" &&
        from &&
        !["", "U", "U2", "U'"].some((turn) =>
          Object.values(cubeState(4, [like, from.moves, turn].join(" "))).every(
            (side) => side.every((s) => s === side[0]),
          ),
        )
      )
        like = takenBack(from.moves.split(" ")).join(" ");
      rows[key] = bestLead(set, c, like, ahead);
      if (set === "four-parity" && from) rows[from.turns] ??= rows[key];
    }
    // A personal row can start at an angle absent from the list.
    if (!keepsTurn(set)) {
      const base = rows[leadKey(set, first)] as string;
      const from = startOf(first, yFoldOf(set));
      for (let angle = 0; angle < (set.startsWith("two-") ? 16 : 4); angle++) {
        if (rows[angle]) continue;
        const turn = (angle % 4) - from.turns;
        const y = Math.floor(angle / 4) - from.rotation;
        const like = thenTurn(thenTurn(base, turn + y), -y, "D");
        rows[angle] = set.startsWith("two-")
          ? like
          : bestLead(
              set,
              c,
              heldStill(like, !/^(four|five)/.test(set)).join(" "),
              ahead,
            );
      }
    }
    cases[c.id] = rows;
  }
  pages[set] = cases;
  console.log(set);
}
writeFileSync(
  new URL("../src/learn/leads.json", import.meta.url),
  `${JSON.stringify(pages, null, 2)}\n`,
);
