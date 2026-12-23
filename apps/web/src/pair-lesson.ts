import { pairRows } from "./f2l-cards";

const cards = pairRows.flatMap((row, i) =>
  row.map((c) => ({ ...c, number: i + 1 })),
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
  // The address other sites' numbers were given; the app's own are the same now.
  const numbered =
    /^#\/train\/f2l\/learn\/scdb\/(\d{1,2})(?:\/(FR|FL|BR|BL))?$/i.exec(hash);
  if (!numbered) return null;
  const card = cards.find(
    (c) =>
      c.number === Number(numbered[1]) &&
      c.slot === (numbered[2] ?? "FR").toUpperCase(),
  );
  return card ? { ...card, legacy: false, angle: null } : null;
}
