import { pairRows } from "./f2l-cards";
import { speedNumber } from "./pair-search";

const cards = pairRows.flatMap((row, i) =>
  row.map((c) => ({ ...c, local: i + 1, source: speedNumber(i + 1) })),
);
export const pairInfo = (id: string) => cards.find((c) => c.id === id);
export function lessonHash(id: string, angle: number) {
  return `#/train/f2l/learn/v1/${id}/${angle}`;
}
export function lessonOf(hash: string) {
  const match =
    /^#\/train\/f2l\/learn\/(v[1-9]\d*)\/(f2l(?:-back)?(?:-left)?-\d{4})\/([0-3])$/.exec(
      hash,
    );
  if (match) {
    const card = pairInfo(match[2] ?? "");
    const legacy = match[1] !== "v1";
    return card
      ? { ...card, legacy, angle: legacy ? null : Number(match[3]) }
      : null;
  }
  const source =
    /^#\/train\/f2l\/learn\/scdb\/(\d{1,2})(?:\/(FR|FL|BR|BL))?$/i.exec(hash);
  if (!source) return null;
  const card = cards.find(
    (c) =>
      c.source === Number(source[1]) &&
      c.slot === (source[2] ?? "FR").toUpperCase(),
  );
  return card ? { ...card, legacy: false, angle: null } : null;
}
