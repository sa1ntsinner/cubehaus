import type { Entry, Family, Variant } from "./catalog";
import type { ScoreSet } from "./execution";
import { turnsId } from "./family";
import { joins } from "./joins";
import { pickUsed, TIE_SOLVERS, type Used } from "./used";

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
  Number(joins(a.moves)) - Number(joins(b.moves)) ||
  Number(!!b.listed) - Number(!!a.listed) ||
  a.seconds - b.seconds ||
  a.auf - b.auf ||
  (a.sourceRank ?? Infinity) - (b.sourceRank ?? Infinity) ||
  (a.moves < b.moves ? -1 : a.moves > b.moves ? 1 : 0);

/** Over two seconds and over twice the star: a curiosity somebody listed, not a way to
 * solve the case. */
export const drags = (v: Variant, star: Variant) =>
  v.seconds > 2 && v.seconds > 2 * star.seconds;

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
    Number(joins(x.moves)) - Number(joins(y.moves)) ||
    compareSupport(a, b) ||
    compareVariants(x, y) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

// A pairwise 3% comparator can cycle. Start each group at its fastest
// writing and only reorder peers within 3% of that fixed cost. Writings of a
// different kind never share a group.
function preferClose<T extends Family | Variant>(
  sorted: T[],
  kind: (v: Variant) => number = () => 0,
) {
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
        kind(v) !== kind(best) ||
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

/**
 * Lets the writings strong solvers turn (used.ts) have their say, last of all. One that
 * enough of them use takes the star, or goes second when it is too slow for it. Under the
 * star the counts only settle ties: families of one `kind` with as many publishers and
 * times within 3%. A count goes to the turns once, whatever grips they are listed in.
 * `safe` says which writings may be a star. Returns the star it replaced.
 */
export function preferUsed(
  set: ScoreSet,
  row: Entry,
  used: Used,
  kind: (v: Variant) => number,
  safe: (v: Variant) => boolean = () => true,
): Variant | undefined {
  const home = (v: Variant) =>
    row.families.find((f) => f.variants.includes(v)) as Family;
  const variants = row.families.flatMap((f) => f.variants);
  const star = variants.find((v) => v.moves === row.preferred);
  if (!star) throw Error(row.id);
  const { lead, next } = pickUsed(
    set,
    star,
    variants.filter((v) => !v.retired && safe(v)),
    used,
  );
  // Where the lists put another family over the star's, it keeps that place.
  const own = home(star);
  const led = lead !== star || row.families[0] === own;
  const top: Variant[] = [
    ...(led ? [lead] : []),
    ...next,
    ...(lead === star ? [] : [star]),
  ];
  if (lead !== star || next.length)
    for (const v of [...top].reverse()) {
      const f = home(v);
      f.variants = [v, ...f.variants.filter((o) => o !== v)];
    }
  const first = new Set(top.map(home));
  const rest = row.families.filter((f) => !first.has(f));
  const shown = (f: Family) => f.variants[0] as Variant;
  const tie = (a: Family, b: Family) =>
    a !== own &&
    b !== own &&
    !shown(a).retired &&
    !shown(b).retired &&
    a.sourceCount === b.sourceCount &&
    kind(shown(a)) === kind(shown(b)) &&
    withinCeiling(shown(a).seconds, shown(b).seconds) &&
    withinCeiling(shown(b).seconds, shown(a).seconds);
  const credited = new Set([star, ...top].map((v) => turnsId(v.moves)));
  const counts = new Map<Family, number>();
  for (const f of rest) {
    const id = turnsId(shown(f).moves);
    const n = used.least(shown(f).moves);
    counts.set(f, credited.has(id) || n < TIE_SOLVERS ? 0 : n);
    credited.add(id);
  }
  const solvers = (f: Family) => counts.get(f) ?? 0;
  for (let i = 0; i < rest.length; ) {
    const best = rest[i] as Family;
    let end = i + 1;
    while (end < rest.length && tie(best, rest[end] as Family)) end++;
    const tied = rest.slice(i, end).sort((a, b) => solvers(b) - solvers(a));
    rest.splice(i, tied.length, ...tied);
    i = end;
  }
  row.families = [...first, ...rest];
  row.preferred = lead.moves;
  return lead === star ? undefined : star;
}

/** What the published lists say of a writing (written.ts). */
export type Judge = {
  /** A person would not write it so. */
  odd: (v: Variant) => boolean;
  /** Somebody prints these exact turns. */
  printed: (v: Variant) => boolean;
  /** It moves no slot but those the case's own pieces stand in. */
  safe: (v: Variant) => boolean;
};
/** How much faster a grip nobody prints has to be to stand above a printed one: the
 * model's own resolution (rank.ts), under which two times are a tie. */
export const PRINT_MARGIN = 0.08;

/** What another family's writing may cost over the star it takes the place of. */
const SWITCH_MARGIN = 0.03;

/**
 * Puts the writings people use first, after `orderPairFamilies` has chosen the star. In a
 * family an odd writing goes under every other, and one nobody prints under each printed
 * one that is not slower by more than the margin. A family that can only be written oddly
 * goes under the other published ones.
 *
 * The star stays unless it breaks one of the two rules itself or needs a slot that may be
 * solved. Then the best writing of its family takes the place if it costs at most the
 * margin more, else the first published family that costs at most 3% more.
 * Both count from the cheaper of the star and the one before it (`previous`). With neither,
 * the star stays, except one that can cost a slot. Returns the star it replaced.
 */
export function preferWritten(
  row: Entry,
  judge: Judge,
  previous: Pick<Variant, "seconds"> = { seconds: Infinity },
): Variant | undefined {
  const { families } = row;
  const star = families[0]?.variants[0];
  const own = families[0];
  if (!star || !own) throw Error(row.id);
  const kind = (v: Variant) =>
    v.retired ? 4 : (judge.odd(v) ? 2 : 0) + (judge.printed(v) ? 0 : 1);
  const cost = (v: Variant) =>
    v.seconds * (kind(v) === 1 ? 1 + PRINT_MARGIN : 1);
  const outdone = own.variants.some(
    (v) => kind(v) === 0 && judge.safe(v) && v.seconds <= cost(star),
  );
  const keeps =
    judge.safe(star) && (kind(star) === 0 || (kind(star) === 1 && !outdone));
  for (const { variants } of families) {
    variants.sort(
      (a, b) =>
        Math.max(1, kind(a)) - Math.max(1, kind(b)) ||
        cost(a) - cost(b) ||
        kind(a) - kind(b) ||
        compareVariants(a, b),
    );
    preferClose(variants, kind);
  }
  // What a case shows of a family keeps the other slots.
  const shown = (f: Family) =>
    (f.variants.find((v) => !v.retired && !v.requires.length) ??
      f.variants[0]) as Variant;
  const place = (f: Family) =>
    (f.sourceCount ? 0 : 2) + Number(judge.odd(shown(f)));
  families.sort(
    (a, b) =>
      Number(a.variants[0]?.retired) - Number(b.variants[0]?.retired) ||
      place(a) - place(b) ||
      orderFamilies(a, b),
  );
  const places = new Map(families.map((f) => [f.variants[0], place(f)]));
  preferClose(families, (v) => places.get(v) ?? 0);

  const best = (f: Family) =>
    f.variants.find((v) => kind(v) < 2 && judge.safe(v));
  const base = Math.min(star.seconds, previous.seconds);
  const within = (v: Variant | undefined, margin: number) =>
    v && v.seconds <= base * (1 + margin) + Number.EPSILON ? v : undefined;
  let lead = keeps ? star : within(best(own), PRINT_MARGIN);
  for (const f of families)
    if (!lead && (f.sourceCount || !own.sourceCount))
      lead = within(best(f), SWITCH_MARGIN);
  if (!lead && judge.safe(star)) lead = star;
  for (const f of families) lead ??= best(f);
  for (const f of families)
    lead ??= f.variants.find((v) => !v.retired && judge.safe(v));
  if (!lead || lead.retired) throw Error(row.id);
  const home = families.find((f) => f.variants.includes(lead)) as Family;
  home.variants = [lead, ...home.variants.filter((v) => v !== lead)];
  row.families = [home, ...families.filter((f) => f !== home)];
  row.preferred = lead.moves;
  return lead === star ? undefined : star;
}
