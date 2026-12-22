import CURATED from "./candidates/curated.json";
import PUBLIC from "./candidates/public-alternatives.json";
import SHIPPED_BEFORE from "./candidates/shipped-before.json";
import { type ScoreSet, scoreExecution } from "./execution";
import {
  MAIN_BEFORE_LEAD,
  MAIN_BEFORE_LISTS,
  MAIN_BEFORE_PICK,
  MAIN_BEFORE_REVIEW,
} from "./replaced";
import { pickUsed, type Used } from "./used";

/**
 * Defaults picked by hand, over the list's first place: where the list's count is known to
 * lead with an algorithm cubers do not use for the case. Each is in the case's list already.
 */
export const PICKED_LEADS: Readonly<Record<string, string>> = {
  "two-pbl-0312456700000000": "R' F R F' R U2 R' U R U2 R'",
};

/** The well-known algorithms of a case from the public lists, the most used first. */
export const publicMoves = (id: string): readonly string[] =>
  (PUBLIC as Record<string, string[]>)[id] ?? [];

const shippedBefore = new Set(
  Object.values(SHIPPED_BEFORE as Record<string, Record<string, string[]>>)
    .flatMap((set) => Object.values(set))
    .flat(),
);
const everyListed = new Set([
  ...Object.values(PUBLIC as Record<string, string[]>).flat(),
  ...Object.values(CURATED as Record<string, Record<string, string[]>>)
    .flatMap((set) => Object.values(set))
    .flat()
    .filter((moves) => !shippedBefore.has(moves)),
]);
/**
 * Whether an algorithm stands in a public list, under any case name: a Sune our search
 * found for an OLLCP case is still the Sune people use.
 */
export const isListed = (moves: string): boolean => everyListed.has(moves);

/**
 * The model's resolution. Two executions closer than this are a tie for it: the weights
 * are not known that well, and hands differ by more. Inside a tie the algorithm most
 * cubers use leads; outside it the faster one does (docs/algorithm-scoring.md).
 */
export const RESOLUTION = 0.08;

type Candidate = { moves: string; auf: number };

export type RankOptions = {
  /** The default before: it keeps a place in the list. */
  old?: string | undefined;
  /** The first algorithm of the public list for the case. */
  established?: string | undefined;
  /**
   * Whether an algorithm comes from a public list. Left out, every one does. The model
   * is not measured, so a find of our own search does not lead a case that has an
   * algorithm people use: it leads only where there is none.
   */
  isPublic?: ((moves: string) => boolean) | undefined;
  /**
   * F2L: whether the plain-words idea can be written for an algorithm (f2l-idea.ts).
   * Within the resolution a readable algorithm leads; a case that had its idea keeps one.
   */
  readable?: ((alg: Candidate) => boolean) | undefined;
  /** Whether the default before had an idea: then the new one must. */
  hadIdea?: boolean | undefined;
  /**
   * The public list's first place leads whenever the case has it, however the model
   * scores it: the most-used algorithm is the default, and the model orders the rest.
   */
  listLeads?: boolean | undefined;
  /** How many solvers use a writing: one that enough of them do takes the lead (used.ts). */
  used?: Used | undefined;
  /** Told which lead gave way to it. */
  outused?: ((was: string) => void) | undefined;
};

/**
 * A case's algorithms, the default first. With `listLeads` the established algorithm (the
 * public list's most used) is the default wherever the case has one. Otherwise the default
 * is taken from the public-list algorithms where the case has any: the best execution
 * among them, or the established one where the best is within the resolution of it. The rest follow by score, our own
 * finds among them. The algorithms that were ever the default keep a place, so no drilled
 * case loses its own.
 */
export function rank<T extends Candidate>(
  set: ScoreSet,
  id: string,
  options: readonly T[],
  limit: number,
  {
    old,
    established,
    isPublic,
    readable,
    hadIdea,
    listLeads,
    used,
    outused,
  }: RankOptions,
): T[] {
  const unique = new Map<string, { alg: T; cost: number }>();
  for (const alg of options)
    if (!unique.has(alg.moves))
      unique.set(alg.moves, {
        alg,
        cost: scoreExecution(alg.moves, { set }).seconds,
      });
  // A stable sort: equal scores keep the order of the sources.
  const sorted = [...unique.values()].sort((a, b) => a.cost - b.cost);
  const listed = isPublic
    ? sorted.filter(({ alg }) => isPublic(alg.moves))
    : sorted;
  const pool = listed.length ? listed : sorted;
  const best = pool[0];
  const within = (x: { cost: number }) =>
    best !== undefined && x.cost <= best.cost * (1 + RESOLUTION);
  const known = established
    ? pool.find(({ alg }) => alg.moves === established)
    : undefined;
  const picked = PICKED_LEADS[id]
    ? sorted.find(({ alg }) => alg.moves === PICKED_LEADS[id])
    : undefined;
  let lead = picked ?? (known && (listLeads || within(known)) ? known : best);
  if (
    lead &&
    !picked &&
    readable &&
    !readable(lead.alg) &&
    !(listLeads && known)
  ) {
    const can = pool.filter(({ alg }) => readable(alg));
    lead =
      can.find(within) ??
      (hadIdea
        ? (can[0] ?? sorted.find(({ alg }) => readable(alg)) ?? lead)
        : lead);
  }
  if (lead && lead !== sorted[0]) {
    sorted.splice(sorted.indexOf(lead), 1);
    sorted.unshift(lead);
  }
  const star = sorted[0]?.alg;
  const first = star ? [star.moves] : [];
  if (star && used) {
    const pick = pickUsed(
      set,
      star,
      sorted.map(({ alg }) => alg),
      used,
    );
    first.unshift(...[pick.lead, ...pick.next].map((alg) => alg.moves));
    if (pick.lead !== star) outused?.(star.moves);
    const place = ({ alg }: { alg: T }) =>
      first.indexOf(alg.moves) + 1 || first.length + 1;
    sorted.sort((a, b) => place(a) - place(b));
  }
  const keep = new Set(
    [
      ...first,
      old,
      MAIN_BEFORE_REVIEW[id],
      MAIN_BEFORE_LISTS[id],
      MAIN_BEFORE_LEAD[id],
      MAIN_BEFORE_PICK[id],
    ].filter((s): s is string => !!s && unique.has(s)),
  );
  for (const { alg } of sorted) if (keep.size < limit) keep.add(alg.moves);
  return sorted.filter(({ alg }) => keep.has(alg.moves)).map(({ alg }) => alg);
}

/** Algorithms that fell off the list stay known to people who chose them as theirs. */
export function rankedList<T extends Candidate>(
  set: ScoreSet,
  id: string,
  options: readonly T[],
  legacy: readonly T[],
  limit: number,
  more: Omit<RankOptions, "old"> = {},
) {
  const algs = rank(set, id, options, limit, {
    ...more,
    old: legacy[0]?.moves,
  });
  const retiredAlgs = legacy.filter(
    (old) => !algs.some((a) => a.moves === old.moves),
  );
  return retiredAlgs.length ? { algs, retiredAlgs } : { algs };
}
