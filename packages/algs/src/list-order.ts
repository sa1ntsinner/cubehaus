import type { Entry, Family, Variant } from "./catalog";

export function trainerDefault(row: Entry, previous: string) {
  // Gb keeps its existing default pending a separate choice.
  if (row.id === "pll-01322031") return previous;
  const first = row.families[0];
  const lead = first?.variants[0];
  const old = row.families
    .flatMap((f) => f.variants)
    .find((v) => v.moves === previous);
  if (!first || !lead || !old || old.retired) throw Error(row.id);
  if (first.variants.includes(old)) return lead.moves;

  // Use the exact writings at the stored angle, including fractional
  // milliseconds. Allow for floating point error at exactly 3%.
  return lead.seconds / old.seconds <= 1.03 + Number.EPSILON
    ? lead.moves
    : previous;
}

export const compareVariants = (a: Variant, b: Variant) =>
  Number(a.retired) - Number(b.retired) ||
  Number(!!b.listed) - Number(!!a.listed) ||
  a.seconds - b.seconds ||
  a.auf - b.auf ||
  (a.sourceRank ?? Infinity) - (b.sourceRank ?? Infinity) ||
  (a.moves < b.moves ? -1 : a.moves > b.moves ? 1 : 0);

export function orderFamilies(a: Family, b: Family) {
  const x = a.variants[0],
    y = b.variants[0];
  if (!x || !y) throw Error("Empty family");
  return (
    Number(x.retired) - Number(y.retired) ||
    (b.sourceCount ?? 0) - (a.sourceCount ?? 0) ||
    compareVariants(x, y) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}
