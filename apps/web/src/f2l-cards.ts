import { f2lOrder, slotOf, type TrainerCaseData } from "@cubehaus/algs/trainer";
import {
  f2lState,
  slotMirrored,
  slotStickers,
  turnTop,
} from "@cubehaus/scramble/f2l-state";

// A number is shared across slots. Permanent case ids remain the keys for
// attempts, drill membership and personal algorithms, even if the order changes.
const positions = [
  ["FL", "f2l-left"],
  ["FR", "f2l"],
  ["BL", "f2l-back-left"],
  ["BR", "f2l-back"],
] as const;
const columns = positions.map(([slot, set]) =>
  f2lOrder(set).map(({ id, label }) => ({ slot, set, id, label })),
);
export const pairRows = (columns[0] ?? []).map((_, i) =>
  columns.flatMap((column) => column[i] ?? []),
);
const byId = new Map(
  pairRows.flatMap((row) => row.map((c) => [c.id, row] as const)),
);
export const pairRow = (id: string) => byId.get(id);

// Anchor the row to the selected algorithm. In the diagonal reflection
// UFR stays put, but UF and UR swap when only the edge is on top.
export function pairAngle(c: TrainerCaseData, turns = 0) {
  const s = f2lState(c.state);
  const left = slotMirrored(slotOf(c.id) ?? "fr");
  const place =
    s.corner < 4 ? (left ? -s.corner : s.corner) : left ? 1 - s.edge : s.edge;
  return (((place - turns) % 4) + 4) % 4;
}
export function pairPictureAt(
  card: (typeof pairRows)[number][number],
  angle = 0,
) {
  const slot = slotOf(card.set) ?? "fr";
  const state = f2lState(card.id.slice(-4));
  const offset = slotMirrored(slot)
    ? (state.corner < 4 ? 0 : 1) - angle
    : angle;
  // The centre of the top keeps its colour: it says how the cube is held.
  const seen = slotStickers(turnTop(state, offset), slot);
  return `${seen.slice(0, 4)}U${seen.slice(5)}`;
}

export function pairPreview(id: string) {
  const card = pairRow(id)?.find((c) => c.id === id);
  return card ? pairPictureAt(card) : undefined;
}
