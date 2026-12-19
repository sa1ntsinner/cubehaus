import {
  type F2lSetId,
  f2lOrder,
  pictureOf,
  type TrainerCaseData,
  turnPicture,
} from "@cubehaus/algs/trainer";
import { pairPreview } from "./f2l-cards";
import { learnGroups, type TrainSet } from "./train-state";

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
const names: Record<string, [string, string]> = {
  S: ["Sune", "Sune"],
  AS: ["Anti-Sune", "Anti-Sune"],
  edges: ["Edges", "Рёбра"],
  corners: ["Corners", "Углы"],
  g: ["G perms", "G"],
  adjacent: ["Adjacent", "Соседние"],
  diagonal: ["Diagonal", "Диагональ"],
  dot: ["Dot", "Точка"],
  line: ["Line", "Линия"],
  cross: ["Cross", "Крест"],
  oll: ["OLL", "OLL"],
  oriented: ["Oriented", "Ориентированы"],
  joined: ["Paired", "Собранная пара"],
  apart: ["Separated", "Раздельно"],
};
export function groupName(id: string, ru: boolean) {
  if (/^\d up$/.test(id)) return ru ? `${id[0]} сверху` : id;
  if (/^\d$/.test(id)) return (ru ? "Группа " : "Group ") + id;
  return names[id]?.[ru ? 1 : 0] ?? id;
}
export function byShape(a: { id: string }, b: { id: string }) {
  return order.indexOf(a.id) - order.indexOf(b.id);
}
export function pairSections(set: TrainSet, ru: boolean) {
  const pairs = learnGroups(set);
  if (!pairs) return null;
  const places = f2lOrder(set as F2lSetId);
  return [
    ...["joined", "apart"].map((id) => ({
      id,
      name: groupName(id, ru),
      ids: places
        .filter(
          (p) => p.section.startsWith("top-") && p.section.endsWith(`-${id}`),
        )
        .map((p) => p.id),
    })),
    ...pairs.slice(1).map((g) => ({ ...g, name: ru ? g.ru : g.en })),
  ];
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
export function shapeOf(set: TrainSet, c: TrainerCaseData) {
  return ["two-cll", "two-adj", "two-diag"].includes(set)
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
    name: groupName(id, ru),
    cases: row,
  })).sort(byShape);
}

// Compare only the top colour, including the side strips. A single oriented
// corner goes at UFR. The open card always uses the actual algorithm instead.
const cache = new WeakMap<TrainerCaseData, string>();
export function previewFace(set: TrainSet, c: TrainerCaseData) {
  if (set.startsWith("f2l")) return pairPreview(c.id);
  const two = ["two-cll", "two-adj", "two-diag", "two-oll"].includes(set);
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
