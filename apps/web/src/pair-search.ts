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
/** `13`, `F2L 13` and the number as other sites write it all name one case. */
export function matchPair(number: number, query: string) {
  const key = normal(query);
  if (!key || key === "f2l" || querySlot(key)) return true;
  const found = /^(?:speedcubedb|scdb|f2l)?(\d{1,2})$/.exec(key);
  return found !== null && Number(found[1]) === number;
}
