import { pictureOf, turnPicture } from "./pictures";
import { canonOf } from "./recognition";
import { recolour } from "./show";
import type { TrainerCaseData } from "./types";

/**
 * The cases a person takes for one another, as the recognition trainers ask them: for each
 * PLL or OLL case, every other case of the set in one order, from the one most like it.
 * Everything is read from the sticker model (`pictureOf`), never typed by hand.
 *
 * - **Same.** OLL: the same top, which of the nine top stickers show the top colour, up to
 *   a U turn (OLL 18 and 19: the dot and two corners on one side). PLL: the same kind of
 *   swap, which corners and which edges move and how (three corners round, two
 *   neighbouring ones, two across; the same for the edges), up to a U turn after.
 * - **Mirror.** The case seen in a mirror, and for OLL every case whose top is the mirror
 *   of this one's (OLL 8 and 11 against 7 and 12).
 * - **Near.** The rest, nearest first. OLL: how many top stickers differ, the top turned
 *   and mirrored to fit best, then how many side stickers. PLL: how many of the six side
 *   stickers seen on two sides differ between the closest two views of the two cases, the
 *   colours renamed (what a solver sees: blocks, lights, bars), then how many views come
 *   that close.
 *
 * Within a tier the order is by the same measure, then by the set's own order, so the
 * result is the same on every run.
 */
export type Tiers = {
  same: readonly string[];
  mirror: readonly string[];
  near: readonly string[];
  /** The near tier's distance (stickers apart), for its ties. */
  distance: ReadonlyMap<string, number>;
};

export type LookSet = "pll" | "oll";

const TURNS = [0, 1, 2, 3] as const;
const RING = "FRBL";

/** Which stickers show the top colour: `U` or `x`. */
const maskOf = (picture: string) =>
  [...picture].map((letter) => (letter === "U" ? "U" : "x")).join("");

/**
 * The picture seen in a mirror standing on the right of the cube's front, left and right
 * changing places: the top's columns swap, the front's and back's rows run the other way,
 * the right's row becomes the left's and back, and the side colours R and L swap.
 */
export function mirrorPicture(picture: string): string {
  const swap = (row: string) =>
    [...row]
      .reverse()
      .map((letter) => (letter === "R" ? "L" : letter === "L" ? "R" : letter))
      .join("");
  const top = [2, 1, 0, 5, 4, 3, 8, 7, 6].map((i) => picture[i]).join("");
  const row = (side: number) => picture.slice(9 + side * 3, 12 + side * 3);
  return top + swap(row(0)) + swap(row(3)) + swap(row(2)) + swap(row(1));
}

const differ = (a: string, b: string, from = 0, to = a.length) => {
  let d = 0;
  for (let i = from; i < to; i++) if (a[i] !== b[i]) d++;
  return d;
};

/** One spelling for a picture up to a U turn (and, for PLL, the side colours renamed round). */
function canonical(picture: string, recolours: boolean): string {
  let best: string | null = null;
  for (const t of TURNS)
    for (const k of recolours ? TURNS : [0]) {
      const seen = recolour(turnPicture(picture, t), k);
      if (best === null || seen < best) best = seen;
    }
  return best as string;
}

/** The shape of a cycle-free permutation of four places round the top. */
function swapKind(perm: readonly number[], across: string): string {
  const moved = perm
    .map((to, at) => (to === at ? -1 : at))
    .filter((at) => at >= 0);
  if (moved.length === 0) return "none";
  if (moved.length === 3) return "three";
  if (moved.length === 2) {
    const [a, b] = moved as [number, number];
    return (b - a) % 2 === 0 ? across : "next";
  }
  // Four moved: two swaps, or the four round (a U turn, never left after the best turn).
  const first = perm[0] as number;
  if (perm[first] === 0) return first % 2 === 0 ? `two-${across}` : "two-next";
  return "four";
}

/**
 * A PLL's kind of swap: corners then edges, read from where each top piece stands in the
 * picture (a corner by its sticker on the side clockwise from it, an edge by its side
 * sticker), at the turn after it that leaves the fewest pieces out of place.
 */
export function swapShape(picture: string): string {
  const row = (side: number) => picture.slice(9 + side * 3, 12 + side * 3);
  const corners = TURNS.map((side) => RING.indexOf(row(side)[2] as string));
  const edges = TURNS.map((side) => RING.indexOf(row(side)[1] as string));
  let best: { moved: number; key: string } | null = null;
  for (const k of TURNS) {
    // A corner at place i (between side i and the next) shows side i's colour at home.
    const cornerPerm = corners.map((home) => (home + k) % 4);
    const e = edges.map((home) => (home + k) % 4);
    const key = `${swapKind(cornerPerm, "across")}/${swapKind(e, "across")}`;
    // Four round is a U turn of those pieces: of two readings as short, the other one.
    const moved =
      cornerPerm.filter((to, at) => to !== at).length +
      e.filter((to, at) => to !== at).length +
      (key.includes("four") ? 0.5 : 0);
    if (!best || moved < best.moved || (moved === best.moved && key < best.key))
      best = { moved, key };
  }
  return (best as { key: string }).key;
}

/** The six side stickers seen on two sides, at each U turn, colours named from the first. */
function twoSideViews(picture: string): string[] {
  return TURNS.map((t) => canonOf(turnPicture(picture, t).slice(0, 15)));
}

const cache = new WeakMap<
  readonly TrainerCaseData[],
  ReadonlyMap<string, Tiers>
>();

/** Every case's rivals, in tiers, for a PLL or OLL set. */
export function rivalTiers(
  set: LookSet,
  cases: readonly TrainerCaseData[],
): ReadonlyMap<string, Tiers> {
  const known = cache.get(cases);
  if (known) return known;
  const result = set === "oll" ? ollTiers(cases) : pllTiers(cases);
  cache.set(cases, result);
  return result;
}

type Scored = { id: string; at: number; score: readonly number[] };
const byScore = (x: Scored, y: Scored) => {
  for (let i = 0; i < Math.max(x.score.length, y.score.length); i++) {
    const d = (x.score[i] ?? 0) - (y.score[i] ?? 0);
    if (d !== 0) return d;
  }
  return x.at - y.at;
};
const ids = (list: Scored[]) => list.sort(byScore).map((each) => each.id);
const tiersOf = (same: Scored[], mirror: Scored[], near: Scored[]): Tiers => ({
  same: ids(same),
  mirror: ids(mirror),
  near: ids(near),
  distance: new Map(near.map((each) => [each.id, each.score[0] as number])),
});

function ollTiers(
  cases: readonly TrainerCaseData[],
): ReadonlyMap<string, Tiers> {
  const masks = cases.map((c) => maskOf(pictureOf(c)));
  const tops = masks.map((m) => m.slice(0, 9));
  const topKey = tops.map((top) => canonical(`${top}${"x".repeat(12)}`, false));
  const mirrorTopKey = masks.map((m) =>
    canonical(`${mirrorPicture(m).slice(0, 9)}${"x".repeat(12)}`, false),
  );
  const wholeKey = masks.map((m) => canonical(m, false));
  const mirrorWholeKey = masks.map((m) => canonical(mirrorPicture(m), false));
  /** Side stickers apart, with `b` turned so its top is `a`'s; null if no turn fits. */
  const sidesApart = (a: string, b: string): number | null => {
    let best: number | null = null;
    for (const t of TURNS) {
      const turned = turnPicture(b, t);
      if (turned.slice(0, 9) !== a.slice(0, 9)) continue;
      const d = differ(a, turned, 9, 21);
      if (best === null || d < best) best = d;
    }
    return best;
  };
  // The top's edges alone and its corners alone, each up to a U turn and either hand.
  const part = (top: string, keep: readonly number[]) => {
    const only = [...top].map((l, i) => (keep.includes(i) ? l : "x")).join("");
    const pad = "x".repeat(12);
    return [only, mirrorPicture(`${only}${pad}`).slice(0, 9)]
      .map((each) => canonical(`${each}${pad}`, false))
      .sort()[0];
  };
  const edgeShape = tops.map((top) => part(top, [1, 3, 5, 7]));
  const cornerShape = tops.map((top) => part(top, [0, 2, 6, 8]));
  /**
   * Top stickers apart, then whether the corners' shape differs (2) and the edges' (1), then
   * all stickers apart, at the best turn and either hand.
   */
  const apart = (i: number, j: number): [number, number, number] => {
    const a = masks[i] as string;
    const b = masks[j] as string;
    const shapes =
      Number(edgeShape[i] !== edgeShape[j]) +
      2 * Number(cornerShape[i] !== cornerShape[j]);
    let best: [number, number] = [99, 99];
    for (const seen of [b, mirrorPicture(b)])
      for (const t of TURNS) {
        const turned = turnPicture(seen, t);
        const score: [number, number] = [
          differ(a, turned, 0, 9),
          differ(a, turned),
        ];
        if (score[0] < best[0] || (score[0] === best[0] && score[1] < best[1]))
          best = score;
      }
    return [best[0], shapes, best[1]];
  };
  const out = new Map<string, Tiers>();
  cases.forEach((c, i) => {
    const same: Scored[] = [];
    const mirror: Scored[] = [];
    const near: Scored[] = [];
    const a = masks[i] as string;
    cases.forEach((d, j) => {
      if (i === j) return;
      const b = masks[j] as string;
      if (topKey[j] === topKey[i])
        same.push({ id: d.id, at: j, score: [sidesApart(a, b) ?? 99] });
      else if (
        (topKey[j] === mirrorTopKey[i] && mirrorTopKey[i] !== topKey[i]) ||
        wholeKey[j] === mirrorWholeKey[i]
      )
        mirror.push({
          id: d.id,
          at: j,
          score: [sidesApart(mirrorPicture(a), b) ?? 99],
        });
      else near.push({ id: d.id, at: j, score: apart(i, j) });
    });
    out.set(c.id, tiersOf(same, mirror, near));
  });
  return out;
}

function pllTiers(
  cases: readonly TrainerCaseData[],
): ReadonlyMap<string, Tiers> {
  const pictures = cases.map((c) => pictureOf(c));
  const shapes = pictures.map(swapShape);
  const wholeKey = pictures.map((p) => canonical(p, true));
  const mirrorKey = pictures.map((p) => canonical(mirrorPicture(p), true));
  const views = pictures.map(twoSideViews);
  /** Stickers apart between the closest views, then minus how many views are that close. */
  const apart = (i: number, j: number): [number, number] => {
    let least = 99;
    let count = 0;
    for (const v of views[i] as string[])
      for (const w of views[j] as string[]) {
        const d = differ(v, w);
        if (d < least) {
          least = d;
          count = 1;
        } else if (d === least) count++;
      }
    return [least, -count];
  };
  const out = new Map<string, Tiers>();
  cases.forEach((c, i) => {
    const same: Scored[] = [];
    const mirror: Scored[] = [];
    const near: Scored[] = [];
    cases.forEach((d, j) => {
      if (i === j) return;
      const scored = { id: d.id, at: j, score: apart(i, j) };
      if (shapes[j] === shapes[i]) same.push(scored);
      else if (wholeKey[j] === mirrorKey[i]) mirror.push(scored);
      else near.push(scored);
    });
    out.set(c.id, tiersOf(same, mirror, near));
  });
  return out;
}

/** The most options one round shows: one digit key each. */
export const MOST_OPTIONS = 9;
/** Options a round fills up to from mirrors and near cases, and the most it adds the person's own. */
export const USUAL_OPTIONS = 4;

/**
 * The rivals one round shows beside the case, without the person's history:
 *
 * - every case with the same top (OLL) or the same kind of swap (PLL);
 * - then mirrors, while the round has at most four options;
 * - and when that still leaves the case alone, the nearest: every case at the least
 *   distance, up to four options.
 */
export function plainRivals(tiers: Tiers): string[] {
  const out = [...tiers.same].slice(0, MOST_OPTIONS - 1);
  for (const id of tiers.mirror)
    if (out.length + 1 < USUAL_OPTIONS) out.push(id);
  if (out.length === 0 && tiers.near.length > 0) {
    const least = tiers.distance.get(tiers.near[0] as string);
    for (const id of tiers.near)
      if (out.length + 1 < USUAL_OPTIONS && tiers.distance.get(id) === least)
        out.push(id);
  }
  return out;
}

/** One answer as the log keeps it: the case shown, and the case picked when it was wrong. */
export type Pick = { caseId: string; chose: string | null };

/** How many of the person's latest answers their confusions are read from. */
export const RECENT_PICKS = 300;

/**
 * Which cases the person took for which, over their latest answers: for each case, every
 * case it was confused with either way (shown one, picked the other), with how many times
 * and how lately (the index of the latest, higher is later).
 */
export function confusions(
  picks: readonly Pick[],
): ReadonlyMap<string, ReadonlyMap<string, { times: number; last: number }>> {
  const out = new Map<string, Map<string, { times: number; last: number }>>();
  const from = Math.max(0, picks.length - RECENT_PICKS);
  for (let i = from; i < picks.length; i++) {
    const { caseId, chose } = picks[i] as Pick;
    if (!chose || chose === caseId) continue;
    for (const [a, b] of [
      [caseId, chose],
      [chose, caseId],
    ] as const) {
      const own = out.get(a) ?? new Map();
      const was = own.get(b);
      own.set(b, { times: (was?.times ?? 0) + 1, last: i });
      out.set(a, own);
    }
  }
  return out;
}

/** The cases a person confused with this one: most often first, then latest. */
export function ownRivals(
  id: string,
  confused: ReturnType<typeof confusions>,
): string[] {
  return [...(confused.get(id) ?? new Map()).entries()]
    .sort(([, x], [, y]) => y.times - x.times || y.last - x.last)
    .map(([other]) => other);
}

/**
 * Every other case in the order a round reaches for them: the person's own confusions
 * first, then the same top or swap, the mirrors and the near ones.
 */
export function rivalsOf(
  id: string,
  tiers: ReadonlyMap<string, Tiers>,
  confused: ReturnType<typeof confusions>,
): string[] {
  const own = tiers.get(id);
  if (!own) return [];
  const all = [
    ...ownRivals(id, confused),
    ...own.same,
    ...own.mirror,
    ...own.near,
  ];
  return [...new Set(all)].filter((other) => other !== id && tiers.has(other));
}

/**
 * The options of one round, the case first: its plain rivals (`plainRivals`), and the
 * cases the person confused with it that are not among them, while the round has at most
 * four options (or one more than its plain rivals give, when they give four or more).
 * `within`, the cases being practised, narrows the near ones and the person's own; the
 * same top or swap and the mirrors stay whatever is practised, as they are the point.
 */
export function optionsFor(
  id: string,
  tiers: ReadonlyMap<string, Tiers>,
  confused: ReturnType<typeof confusions>,
  within?: ReadonlySet<string>,
): string[] {
  const own = tiers.get(id);
  if (!own) return [id];
  const inside = (other: string) => !within || within.has(other);
  const near = own.near.filter(inside);
  const plain = plainRivals({
    ...own,
    near: near.length > 0 ? near : own.near,
  });
  const room = Math.max(USUAL_OPTIONS, plain.length + 2) - 1 - plain.length;
  const extra = ownRivals(id, confused)
    .filter(
      (other) =>
        other !== id &&
        tiers.has(other) &&
        inside(other) &&
        !plain.includes(other),
    )
    .slice(0, room);
  return [id, ...extra, ...plain].slice(0, MOST_OPTIONS);
}

/** Each case's mirror image in the set (itself when it is its own), up to a U turn and colours. */
export function mirrorsOf(
  set: LookSet,
  cases: readonly TrainerCaseData[],
): ReadonlyMap<string, string | null> {
  const recolours = set === "pll";
  const shown = (c: TrainerCaseData) =>
    set === "oll" ? maskOf(pictureOf(c)) : pictureOf(c);
  const keys = new Map(
    cases.map((c) => [canonical(shown(c), recolours), c.id]),
  );
  return new Map(
    cases.map((c) => [
      c.id,
      keys.get(canonical(mirrorPicture(shown(c)), recolours)) ?? null,
    ]),
  );
}

/**
 * Two cases side by side, for a wrong answer: the right case as drawn, the chosen one
 * turned (and, for PLL, its colours renamed) to stand as close to it as it can, and the
 * stickers where the two still differ. OLL compares only where the top colour shows.
 */
export function difference(
  set: LookSet,
  right: TrainerCaseData,
  chosen: TrainerCaseData,
): { right: string; chosen: string; differ: number[] } {
  const shown = (p: string) => (set === "oll" ? maskOf(p) : p);
  const a = pictureOf(right);
  let best: { picture: string; d: number } | null = null;
  for (const t of TURNS)
    for (const k of set === "pll" ? TURNS : [0]) {
      const picture = recolour(pictureOf(chosen, t), k);
      const d = differ(shown(a), shown(picture));
      if (!best || d < best.d) best = { picture, d };
    }
  const b = (best as { picture: string }).picture;
  const differs: number[] = [];
  for (let i = 0; i < a.length; i++)
    if (shown(a)[i] !== shown(b)[i]) differs.push(i);
  return { right: a, chosen: b, differ: differs };
}
