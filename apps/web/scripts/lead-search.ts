import { startOf, type TrainerCaseData, yFoldOf } from "@cubehaus/algs/trainer";
import { type CubeState, cubeState } from "@cubehaus/cube";
import { pieceMask } from "@cubehaus/cube/pieces";
import { takenBack } from "@cubehaus/cube/turns";
import { caseSetup } from "../src/alg-setup";
import { F2L_PIECES, keepsTurn } from "../src/learn/case-moves";
import type { TrainSet } from "../src/train-state";

type Side = "U" | "D" | "L" | "R" | "F" | "B";
type Turn = { layers: string; quarters: number };
const OPPOSITE: Record<Side, Side> = {
  U: "D",
  D: "U",
  L: "R",
  R: "L",
  F: "B",
  B: "F",
};
/** Which side each name means after a quarter turn of the whole cube. */
const HELD: Record<"x" | "y" | "z", Record<Side, Side>> = {
  x: { U: "F", F: "D", D: "B", B: "U", L: "L", R: "R" },
  y: { F: "R", R: "B", B: "L", L: "F", U: "U", D: "D" },
  z: { R: "U", D: "R", L: "D", U: "L", F: "F", B: "B" },
};
/** A turn of the whole cube that goes the way of each side's own turn. */
const WAY: Record<Side, ["x" | "y" | "z", 1 | 3]> = {
  R: ["x", 1],
  L: ["x", 3],
  U: ["y", 1],
  D: ["y", 3],
  F: ["z", 1],
  B: ["z", 3],
};
const SLICE: Record<string, Side> = { M: "L", E: "D", S: "F" };

/**
 * The same turns with the cube held still: a turn of the whole cube is taken out and what
 * follows is named by the sides it then turns. With `sides`, a 3×3's turns of two layers
 * and of the middle one become turns of its six sides as well.
 */
export function heldStill(moves: string, sides: boolean): string[] {
  let named: Record<Side, Side> = {
    U: "U",
    D: "D",
    L: "L",
    R: "R",
    F: "F",
    B: "B",
  };
  const out: Turn[] = [];
  const add = (layers: string, quarters: number) => {
    // Turns of two opposite sides go in any order, so one side's are added up over them.
    const axis = (turn: Turn) => {
      const side = turn.layers.replace(/[^A-Za-z]|w/g, "").toUpperCase();
      return [side, OPPOSITE[side as Side]].sort().join("");
    };
    const next = { layers, quarters };
    for (let i = out.length - 1; i >= 0; i--) {
      const before = out[i] as Turn;
      if (axis(before) !== axis(next)) break;
      if (before.layers !== layers) continue;
      before.quarters = (before.quarters + quarters) % 4;
      if (before.quarters === 0) out.splice(i, 1);
      return;
    }
    if (quarters % 4) out.push(next);
  };
  const hold = (about: "x" | "y" | "z", quarters: number) => {
    for (let k = 0; k < quarters % 4; k++) {
      const was = named;
      named = Object.fromEntries(
        Object.entries(HELD[about]).map(([side, from]) => [side, was[from]]),
      ) as Record<Side, Side>;
    }
  };
  for (const move of moves.split(/\s+/).filter(Boolean)) {
    const [, deep = "", letter = "", wide = "", twice, back] =
      /^(\d*)([A-Za-z])(w?)(2?)('?)$/.exec(move) ?? [];
    const quarters = (twice ? 2 : 1) * (back ? 3 : 1);
    if (/[xyz]/.test(letter)) {
      hold(letter as "x", quarters);
      continue;
    }
    const middle = SLICE[letter];
    const side = middle ?? (letter.toUpperCase() as Side);
    const [about, way] = WAY[side];
    if (sides && middle) {
      add(named[side], 4 - (quarters % 4));
      add(named[OPPOSITE[side]], quarters);
      hold(about, way * quarters);
    } else if (sides && (wide || letter !== side)) {
      add(named[OPPOSITE[side]], quarters);
      hold(about, way * quarters);
    } else if (middle) {
      const now = named[side];
      const slice = Object.entries(SLICE).find(
        ([, as]) => as === now || as === OPPOSITE[now],
      ) as [string, Side];
      add(slice[0], slice[1] === now ? quarters : 4 - (quarters % 4));
    } else {
      const now = named[side];
      add(deep + (letter === side ? now : now.toLowerCase()) + wide, quarters);
    }
  }
  return out.map(
    ({ layers, quarters }) => layers + ["", "", "2", "'"][quarters % 4],
  );
}

const sizeOf = (set: string) =>
  set.startsWith("two-")
    ? 2
    : set.startsWith("four-")
      ? 4
      : set.startsWith("five-")
        ? 5
        : 3;
const ORDER = ["U", "L", "F", "R", "B", "D"] as const;
const TOP_CORNERS = ["UFR", "UFL", "UBR", "UBL"] as const;
/** Roux's two blocks: all but the middle layer, the top left out. */
const BLOCKS = [
  "FR",
  "FL",
  "BR",
  "BL",
  "DR",
  "DL",
  "DFR",
  "DFL",
  "DBR",
  "DBL",
] as const;

/**
 * What the picture of a set says of a cube, and that alone: two cubes that read the same
 * here are the same case, seen from the same side. What a picture leaves grey is `x`.
 */
export function readAs(set: string, state: CubeState): string {
  const all = ORDER.flatMap((side) => state[side]);
  if (set === "two-oll")
    return all.map((s) => (s === "U" || s === "D" ? s : "x")).join("");
  const exact = () => all.join("");
  if (sizeOf(set) !== 3) return exact();
  const only = (pieces: readonly string[], top = false) => {
    const mask = pieceMask(state, pieces as Parameters<typeof pieceMask>[1]);
    return all
      .map((s, i) => (mask[i] || i % 9 === 4 || (top && s === "U") ? s : "x"))
      .join("");
  };
  if (keepsTurn(set as TrainSet)) return only(F2L_PIECES);
  if (/^(oh-oll|oll$|oll-|ls-|vls|wv)/.test(set)) return only(F2L_PIECES, true);
  if (/^(coll|ollcp)/.test(set))
    return only([...F2L_PIECES, ...TOP_CORNERS], true);
  if (set === "cmll") return only([...BLOCKS, ...TOP_CORNERS]);
  if (set === "sb") return only(BLOCKS);
  return exact();
}

const TURNS = ["", "U", "U2", "U'"];

/**
 * The same moves with one of a big cube's halves turned from the other side: `Rw` of a 4×4
 * is `Lw` and the cube turned over, `3Rw` of a 5×5 is `Lw` with it. It takes away a turn of
 * the whole cube that only such a turn makes up for.
 */
function fromOtherSide(moves: string, size: number): string[] {
  const words = moves.split(" ");
  const half = size === 5 ? /^3([ULFRBD])w(2?)('?)$/ : /^([ULFRBD])w(2?)('?)$/;
  return words.flatMap((word, at) => {
    const [, side, twice = "", back = ""] = half.exec(word) ?? [];
    if (!side) return [];
    const [about, way] = WAY[side as Side];
    const quarters = ((twice ? 2 : 1) * (back ? 3 : 1) * way) % 4;
    const other = `${OPPOSITE[side as Side]}w${twice}${back}`;
    const whole = about + ["", "", "2", "'"][quarters];
    return [
      [...words.slice(0, at), other, whole, ...words.slice(at + 1)].join(" "),
    ];
  });
}

/** The first of the shortest of these, turned with the top, that reads as wanted. */
function fewest(
  set: string,
  ways: readonly string[],
  wanted: string,
  sides: boolean,
): string | undefined {
  const found = new Map<string, number>();
  const size = sizeOf(set);
  const all =
    size > 3 ? ways.flatMap((way) => [way, ...fromOtherSide(way, size)]) : ways;
  for (const way of all)
    for (const before of TURNS)
      for (const after of TURNS) {
        const turns = heldStill(`${before} ${way} ${after}`, sides);
        found.set(turns.join(" "), turns.length);
      }
  return [...found]
    .sort((a, b) => a[1] - b[1])
    .find(([way]) => readAs(set, cubeState(size, way)) === wanted)?.[0];
}

/** The fewest moves among the case's algorithms taken back, the cube held still. */
export function listedLead(
  set: string,
  c: Pick<TrainerCaseData, "algs">,
  like: string,
): string {
  const wanted = readAs(set, cubeState(sizeOf(set), like));
  // As the data sets each one up, and as its own moves do.
  const back = c.algs.flatMap((alg) => [
    caseSetup(set, c, alg, () => false),
    takenBack(startOf(alg, yFoldOf(set)).moves.split(" ")).join(" "),
  ]);
  // Turns of the six sides; two layers at once only where the case cannot be had without.
  return (
    (sizeOf(set) === 3 ? fewest(set, back, wanted, true) : undefined) ??
    fewest(set, back, wanted, false) ??
    like
  );
}

export function bestLead(
  set: string,
  c: TrainerCaseData,
  as: string,
  ahead?: string,
): string {
  const wanted = readAs(set, cubeState(sizeOf(set), as));
  const long = (moves: string) => moves.split(" ").length;
  const found = ahead && fewest(set, [ahead], wanted, true);
  let way = found;
  // Found for the angle the case is listed at; another may ask for a turn or two more.
  if (!way || !ahead || long(way) > long(ahead)) {
    const listed = listedLead(set, c, as);
    if (!way || long(listed) <= long(way)) way = listed;
  }
  return way;
}
