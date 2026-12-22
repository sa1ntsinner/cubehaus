import type { Entry, Family, Variant } from "./catalog";

// Exact picture costs, including fractional milliseconds. Allow for
// floating point error at exactly 3%.
const withinCeiling = (seconds: number, baseline: number) =>
  seconds <= baseline || seconds / baseline <= 1.03 + Number.EPSILON;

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

  return withinCeiling(lead.seconds, old.seconds) ? lead.moves : previous;
}

export const compareVariants = (a: Variant, b: Variant) =>
  Number(a.retired) - Number(b.retired) ||
  Number(!!b.listed) - Number(!!a.listed) ||
  a.seconds - b.seconds ||
  a.auf - b.auf ||
  (a.sourceRank ?? Infinity) - (b.sourceRank ?? Infinity) ||
  (a.moves < b.moves ? -1 : a.moves > b.moves ? 1 : 0);

type Support = Pick<Family, "sourceCount">;

export function compareSupport(a: Support, b: Support) {
  return (b.sourceCount ?? 0) - (a.sourceCount ?? 0);
}

export function orderFamilies(a: Family, b: Family) {
  const x = a.variants[0],
    y = b.variants[0];
  if (!x || !y) throw Error("Empty family");
  return (
    Number(x.retired) - Number(y.retired) ||
    compareSupport(a, b) ||
    compareVariants(x, y) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

// A pairwise 3% comparator can cycle. Start each group at its fastest
// writing and only reorder peers within 3% of that fixed cost.
function preferClose<T extends Family | Variant>(sorted: T[]) {
  const writing = (item: Family | Variant) =>
    "variants" in item ? (item.variants[0] as Variant) : item;
  const votes = (item: T) => ("sourceCount" in item ? item.sourceCount : 0);
  const trusted = (item: T) => Number("trusted" in item && item.trusted);
  for (let i = 0; i < sorted.length; ) {
    const first = sorted[i] as T;
    const best = writing(first);
    if (best.retired) break;
    let end = i + 1;
    while (end < sorted.length) {
      const item = sorted[end] as T;
      const v = writing(item);
      if (
        v.retired ||
        votes(item) !== votes(first) ||
        !withinCeiling(v.seconds, best.seconds)
      )
        break;
      end++;
    }
    if (end > i + 1) {
      const group = sorted.slice(i, end).map((item) => {
        const { moves } = writing(item);
        return {
          item,
          faces: moves.match(/[FB]/g)?.length ?? 0,
          rotations: moves.match(/[xyz]/g)?.length ?? 0,
        };
      });
      group.sort(
        (a, b) =>
          a.faces - b.faces ||
          a.rotations - b.rotations ||
          trusted(b.item) - trusted(a.item),
      );
      sorted.splice(i, group.length, ...group.map((g) => g.item));
    }
    i = end;
  }
}

export function orderPairFamilies(row: Entry, previous: Variant) {
  const { families } = row;
  for (const f of families) {
    f.variants.sort(compareVariants);
    preferClose(f.variants);
  }
  families.sort(orderFamilies);
  preferClose(families);
  const first = families[0];
  const lead = first?.variants[0];
  if (!first || !lead || lead.retired) throw Error(row.id);
  row.preferred = lead.moves;
  const matches = (v: Variant) =>
    !v.retired &&
    (v.moves === previous.moves ||
      v.aliases?.some((a) => a.moves === previous.moves));
  const incumbent = families.find((f) => f.variants.some(matches));
  if (!incumbent) throw Error(row.id);
  const tied = first.sourceCount === incumbent.sourceCount;
  if (
    tied
      ? lead.seconds <= previous.seconds
      : withinCeiling(lead.seconds, previous.seconds)
  )
    return;

  // Keep the previous writing first, leaving the challenger next in line.
  const kept = incumbent.variants.find(matches);
  if (!kept) throw Error(row.id);
  incumbent.variants.splice(incumbent.variants.indexOf(kept), 1);
  incumbent.variants.unshift(kept);
  families.splice(families.indexOf(incumbent), 1);
  families.unshift(incumbent);
  row.preferred = kept.moves;
}
