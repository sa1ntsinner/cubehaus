import {
  pictureOf,
  recolour,
  type TrainerCaseData,
  turnPicture,
} from "@cubehaus/algs/trainer";
import { pairPreview } from "./f2l-cards";
import { learnGroups, plainSet, type TrainSet } from "./train-state";

const order = [
  "T",
  "L",
  "S",
  "AS",
  "U",
  "Pi",
  "H",
  "O",
  "0 up",
  "1 up",
  "2 up",
  "3 up",
  "oriented",
];
type Name = readonly [en: string, ru: string];
const names: Record<string, Name> = {
  S: ["Sune", "Суне"],
  AS: ["Antisune", "Антисуне"],
  // The second block's last pair, by where its two pieces are.
  top: ["Both on top", "Оба наверху"],
  edge: ["Edge in the slot", "Ребро в слоте"],
  corner: ["Corner in the slot", "Угол в слоте"],
  slot: ["Both in the slot", "Оба в слоте"],
  front: ["Edge at the bottom front", "Ребро внизу спереди"],
  back: ["Edge at the bottom back", "Ребро внизу сзади"],
  oriented: ["Oriented", "Ориентированы"],
};
/** OLL by its edges, then the cases with every corner up. `L` elsewhere is a corner case. */
const ollNames: Record<string, Name> = {
  dot: ["Dot", "Точка"],
  line: ["Line", "Палка"],
  L: ["L shape", "Галка"],
  cross: ["Cross", "Крест"],
  corners: ["All corners up", "Все углы вверх"],
};
/** PLL by what is swapped. */
const pllNames: Record<string, Name> = {
  edges: ["Edges only", "Только рёбра"],
  corners: ["Corners only", "Только углы"],
  g: ["G perms", "G-пермы"],
  adjacent: ["Adjacent corners", "Соседние углы"],
  diagonal: ["Diagonal corners", "Диагональные углы"],
};
/** A group's name as cubers say it, in the set it belongs to. */
export function groupName(set: TrainSet, id: string, ru: boolean): string {
  const say = (name?: Name) => name?.[ru ? 1 : 0];
  const plain = plainSet(set);
  if (set === "four-parity") {
    if (id === "oll") return ru ? "OLL-паритет" : "OLL parity";
    const what = say(pllNames[id])?.toLowerCase() ?? id;
    return ru ? `PLL-паритет, ${what}` : `PLL parity, ${what}`;
  }
  const up = /^([0-4]) up$/.exec(id)?.[1];
  if (up) {
    // How many corners already show the top's colour.
    if (up === "0") return ru ? "Ни одного угла вверх" : "No corners up";
    if (up === "1") return ru ? "1 угол вверх" : "1 corner up";
    return ru ? `${up} угла вверх` : `${up} corners up`;
  }
  // The last two centres, by how many pieces of each still have to change places.
  const swaps = /^\d$/.exec(id)?.[0];
  if (swaps) {
    if (ru) return swaps === "1" ? "Менять 1 деталь" : `Менять ${swaps} детали`;
    return swaps === "1" ? "1 piece to swap" : `${swaps} pieces to swap`;
  }
  const own =
    plain === "oll" ? ollNames[id] : plain === "pll" ? pllNames[id] : undefined;
  return say(own) ?? say(names[id]) ?? id;
}
/** In the order they are learnt: the cross first and the dots last; edges, then corners. */
const learnt: Partial<Record<TrainSet, readonly string[]>> = {
  oll: ["cross", "corners", "line", "L", "dot"],
  pll: ["edges", "corners", "adjacent", "g", "diagonal"],
};
export function byShape(set: TrainSet) {
  const ids = learnt[plainSet(set)] ?? order;
  return (a: { id: string }, b: { id: string }) =>
    ids.indexOf(a.id) - ids.indexOf(b.id);
}
export function pairSections(set: TrainSet, ru: boolean) {
  const pairs = learnGroups(set);
  if (!pairs) return null;
  return pairs.map(({ id, en, ids, ...group }) => ({
    id,
    name: ru ? group.ru : en,
    ids,
  }));
}
// The 2×2 model stores URF, UFL, ULB, UBR twists after the permutation.
// Rotating U changes where the cycle starts, never the shape.
const shapes = new Map<string, string>();
for (const [id, twists] of Object.entries({
  T: "0120",
  L: "0201",
  S: "0222",
  AS: "0111",
  U: "0210",
  Pi: "1122",
  H: "1212",
  O: "0000",
})) {
  for (let n = 0; n < 4; n++)
    shapes.set(twists.slice(n) + twists.slice(0, n), id);
}
/** The 2×2 sets that solve the top in one go: CLL, EG-1, EG-2 and Anti-CLL. */
const isWholeTop = (set: TrainSet) => /^two-(cll|adj|diag|anti)$/.test(set);
export function shapeOf(set: TrainSet, c: TrainerCaseData) {
  return isWholeTop(set)
    ? (shapes.get(c.state.slice(8, 12)) ?? c.group)
    : c.group;
}
export function catalogueGroups(
  set: TrainSet,
  cases: readonly TrainerCaseData[],
  ru: boolean,
) {
  const pairs = pairSections(set, ru);
  if (pairs) {
    const byId = new Map(cases.map((c) => [c.id, c]));
    return pairs
      .map((g) => ({
        id: g.id,
        name: g.name,
        cases: g.ids.flatMap((id) => byId.get(id) ?? []),
      }))
      .filter((g) => g.cases.length);
  }
  const groups = new Map<string, TrainerCaseData[]>();
  for (const c of cases) {
    const shape = shapeOf(set, c);
    const row = groups.get(shape) ?? [];
    row.push(c);
    groups.set(shape, row);
  }
  if (groups.size <= 1 || set === "ollcp" || set === "two-pbl")
    return [{ id: "all", name: null, cases }];
  return Array.from(groups, ([id, row]) => ({
    id,
    name: groupName(set, id, ru),
    cases: row,
  })).sort(byShape(set));
}

// Compare only the top colour, including the side strips. A single oriented
// corner goes at UFR. The open card always uses the actual algorithm instead.
const cache = new WeakMap<TrainerCaseData, string>();
const zbllCache = new WeakMap<
  TrainerCaseData,
  { face: string; colour: number }
>();
/** The corners' stickers in a 21-letter top picture. */
const CORNERS = [0, 2, 6, 8, 9, 11, 12, 14, 15, 17, 18, 20];
/**
 * A ZBLL tile: every case of a corner case turned and coloured so that its corners look
 * the same, and the tiles beside one another differ by their edges alone.
 */
function zbllFace(c: TrainerCaseData): { face: string; colour: number } {
  const cached = zbllCache.get(c);
  if (cached) return cached;
  const read = (p: string) => CORNERS.map((i) => p[i]).join("");
  let best = "";
  let colour = 0;
  for (let n = 0; n < 4; n++)
    for (let k = 0; k < 4; k++) {
      const face = recolour(pictureOf(c, n), k);
      const up = (p: string) => read(p).replace(/[^U]/g, "x");
      const [a, b] = [up(face), up(best)];
      if (!best || a < b || (a === b && read(face) < read(best))) {
        best = face;
        colour = k;
      }
    }
  const found = { face: best, colour };
  zbllCache.set(c, found);
  return found;
}
/** The open case is the tile's cube, turned to where its algorithm starts. */
export const caseColour = (set: TrainSet, c: TrainerCaseData) =>
  set === "zbll" ? zbllFace(c).colour : 0;
export function previewFace(set: TrainSet, c: TrainerCaseData) {
  if (set.startsWith("f2l")) return pairPreview(c.id);
  if (set === "zbll") return zbllFace(c).face;
  const two = isWholeTop(set) || set === "two-oll";
  if (!two && !["coll", "cmll", "oll", "oh-oll", "oh-oll-right"].includes(set))
    return;
  const cached = cache.get(c);
  if (cached) return cached;
  const face = pictureOf(c);
  const indices = two
    ? [3, 2, 0, 1, 4, 5, 6, 7, 8, 9, 10, 11]
    : [8, 6, 0, 2, 7, 5, 3, 1, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  const key = (p: string) =>
    indices.map((i) => (p[i] === "U" ? "1" : "0")).join("");
  let best = face;
  for (let n = 1; n < 4; n++) {
    const next = two ? pictureOf(c, n) : turnPicture(face, n);
    if (key(next) > key(best)) best = next;
  }
  cache.set(c, best);
  return best;
}
