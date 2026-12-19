// SpeedCubeDB /a/3x3/F2L, setup states checked on 2026-12-18. These
// are aliases, never keys for personal variants, attempts or scheduling.
const learningOrder = [
  9, 1, 10, 2, 11, 6, 12, 7, 15, 4, 14, 8, 13, 3, 16, 5, 18, 21, 19, 23, 20, 17,
  24, 22, 31, 32, 33, 36, 34, 35, 29, 30, 27, 25, 28, 26, 37, 39, 41, 38, 40,
];
export function speedNumber(local: number) {
  const i = learningOrder.indexOf(local);
  return i < 0 ? undefined : i + 1;
}
const slotNames = {
  FR: ["fr", "frontright", "rightfront", "правыйпередний", "переднийправый"],
  FL: ["fl", "frontleft", "leftfront", "левыйпередний", "переднийлевый"],
  BR: ["br", "backright", "rightback", "правыйзадний", "заднийправый"],
  BL: ["bl", "backleft", "leftback", "левыйзадний", "заднийлевый"],
} as const;
const normal = (s: string) => s.toLowerCase().replace(/[\s.#№-]/g, "");
export function querySlot(query: string) {
  const key = normal(query);
  return (Object.keys(slotNames) as (keyof typeof slotNames)[]).find((slot) =>
    slotNames[slot].some((alias) => alias === key),
  );
}
export function matchPair(local: number, query: string) {
  const key = normal(query);
  if (!key || key === "f2l" || querySlot(key)) return true;
  const found = /^(speedcubedb|scdb|f2l)?(\d{1,2})$/.exec(key);
  if (!found) return false;
  const n = Number(found[2]);
  return (
    (found[1] !== "f2l" && speedNumber(local) === n) ||
    ((!found[1] || found[1] === "f2l") && local === n)
  );
}
