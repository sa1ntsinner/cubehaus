import type { Entry, Family, Variant } from "./catalog";
import { pairOpening } from "./f2l-writings";
import { joined } from "./joins";
import {
  compareSupport,
  compareVariants,
  drags,
  orderFamilies,
} from "./list-order";
import { parseLine } from "./parse-line";
import { startOf, yFoldOf } from "./start";
import { plainWriting } from "./written";

// Compare what is turned from the picture. In particular Learn absorbs y
// on a last layer, but shows it on a pair. Never rename turns into a fixed
// frame or reflect them as we do for the broader family id.
function execution(set: string, word: string) {
  const parsed = parseLine(word);
  if (!parsed) throw Error(word);
  const pair = set.startsWith("f2l");
  // A publisher's `R R'` is no turn at all, only two groups of moves printed in a row.
  const clean = joined(parsed);
  const moves = pair ? pairOpening(clean, 0).moves : clean;
  // A last-slot picture keeps the y grip visible. An opening U adjacent
  // to it is still an adjustment, in either order. Compare the grip separately.
  const slot = set === "vls" || set === "wv";
  const start = startOf({ moves }, slot ? "whole" : yFoldOf(set));
  const key = start.moves
    .replace(/( [Uxyz][2']?)+$/, "")
    .replace(/\b2?([URFDLB])w/g, (_, face) => face.toLowerCase())
    // Two identical flicks can spell a half turn. Do not commute turns or
    // combine a grip change with a neighbouring turn.
    .replace(/\b([URFDLBurfdlbMES])('?) \1\2(?= |$)/g, (_, face) => `${face}2`);
  return {
    key: start.rotation ? `${start.rotation}/${key}` : key,
    head: moves.slice(0, moves.length - start.moves.length),
    stacked: moves !== parsed || !!plainWriting(set, parsed, 0),
  };
}

export function executionKey(set: string, word: string) {
  return execution(set, word).key;
}

type Member = {
  family: Family;
  variant: Variant;
  head: string;
  /** Has turns that do nothing or that the picture takes: there is a shorter spelling. */
  stacked: boolean;
};

// All members of a family share the same independent publisher votes.
// Preserve the speed-checked default and the precedence of listed over
// search-only writings. Between comparable holds choose the picture's
// hold or the shorter one. Within a hold use reference order.
function compare(
  preferred: string,
  differentHolds: boolean,
  a: Member,
  b: Member,
) {
  const x = a.variant,
    y = b.variant;
  const length = x.moves.split(" ").length - y.moves.split(" ").length;
  return (
    compareSupport(a.family, b.family) ||
    Number(a.stacked) - Number(b.stacked) ||
    Number(y.moves === preferred) - Number(x.moves === preferred) ||
    Number(!!y.listed) - Number(!!x.listed) ||
    Number(!!x.auf) - Number(!!y.auf) ||
    (differentHolds && x.auf && y.auf ? length : 0) ||
    (x.sourceRank ?? Infinity) - (y.sourceRank ?? Infinity) ||
    length ||
    compareVariants(x, y)
  );
}

export function mergeVariants(set: string, c: Entry) {
  const led = c.families[0]?.variants[0]?.moves === c.preferred;
  const groups = new Map<string, Member[]>();
  for (const family of c.families)
    for (const variant of family.variants) {
      if (variant.retired) continue;
      const { key, head, stacked } = execution(set, variant.moves);
      const group = groups.get(key) ?? [];
      group.push({ family, variant, head, stacked });
      groups.set(key, group);
    }
  const ranks = new Map<Variant, number>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const differentHolds = group.some((m) => m.head !== group[0]?.head);
    const [first, ...others] = group.sort((a, b) =>
      compare(c.preferred, differentHolds, a, b),
    );
    if (!first) throw Error(c.id);
    const kept = first.variant;
    for (const { family, variant } of others) {
      const { moves, auf, source, sourceRank } = variant;
      kept.aliases ??= [];
      kept.aliases.push({
        moves,
        auf,
        source,
        ...(sourceRank ? { sourceRank } : {}),
      });
      if (sourceRank)
        ranks.set(
          kept,
          Math.min(ranks.get(kept) ?? kept.sourceRank ?? Infinity, sourceRank),
        );
      if (moves === c.preferred) c.preferred = kept.moves;
      if (variant.listed) kept.listed = true;
      // A family id can be a saved key in its own right.
      if (family !== first.family) {
        variant.retired = true;
        delete variant.sourceRank;
      } else family.variants.splice(family.variants.indexOf(variant), 1);
    }
  }
  for (const f of c.families) f.variants.sort(compareVariants);
  const main = c.families
    .flatMap((f) => f.variants)
    .find((v) => v.moves === c.preferred);
  const slow = (f: Family) => {
    const v = f.variants[0];
    return Number(!!v && !v.retired && !!main && drags(v, main));
  };
  c.families.sort(
    (a, b) =>
      Number(a.variants[0]?.retired) - Number(b.variants[0]?.retired) ||
      slow(a) - slow(b) ||
      orderFamilies(a, b),
  );
  // A shorter spelling can make a family cheaper. At equal support the star stays.
  const star = c.families.find((f) =>
    f.variants.some((v) => v.moves === c.preferred && !v.retired),
  );
  const first = star?.variants.find((v) => v.moves === c.preferred);
  if (led && star && first && !compareSupport(c.families[0] ?? star, star)) {
    c.families = [star, ...c.families.filter((f) => f !== star)];
    star.variants = [first, ...star.variants.filter((v) => v !== first)];
  }
  // A rank from a different hold must not break an existing speed tie.
  for (const [v, rank] of ranks) v.sourceRank = rank;
}

export function trainerAliases(v: Variant) {
  return v.aliases ? { aliases: v.aliases.map((a) => a.moves) } : {};
}
