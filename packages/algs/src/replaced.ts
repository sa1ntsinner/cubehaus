import PAIR_HISTORY from "./data/f2l-history.json";
import REFERENCE_HISTORY from "./data/f2l-reference-history.json";
import WRITTEN_HISTORY from "./data/f2l-written-history.json";
import LEAD_HISTORY from "./data/lead-history.json";
import LIST_HISTORY from "./data/list-history.json";
import SCORE_HISTORY from "./data/score-history.json";
import SOLVES_HISTORY from "./data/solves-history.json";
/**
 * Main algorithms that were replaced, oldest change first. Someone who drilled a case
 * before a change, and never chose an algorithm for it, learnt the main algorithm of that
 * time. Keep the exact strings here. The trainer resolves them like explicit choices,
 * through the live writing, its aliases or a retired algorithm. Merging a spelling
 * alone does not change the default or start a new interval.
 *
 * - 2026-11-23, the algorithm review: where a finger-friendly find of our search scored at
 *   least 2 below the main algorithm it went first.
 * - 1.0.1, the community lists (docs/algorithm-sources.md): PLL, OLL and COLL lead with the
 *   algorithm cubers use most today, and the finds above moved to the end of their lists.
 *
 * - 1.0.1, the execution scorer (docs/algorithm-scoring.md): every set's default is the
 *   best execution among the public-list algorithms, or the established one where the
 *   two are within the model's resolution. MAIN_BEFORE_SCORE names what led before.
 * - 2026-12-14, the list leads (docs/algorithm-scoring.md): wherever a case has a public
 *   list, its most-used algorithm is the default and the model orders the rest.
 *   MAIN_BEFORE_LEAD names what led before.
 *
 * - 2026-12-15, picked by hand (MAIN_BEFORE_PICK): the 2×2 J perm.
 *
 * replaced.test.ts checks the tables against the shipped data.
 */
export const MAIN_BEFORE_REVIEW: Readonly<Record<string, string>> = {
  "pll-01231032": "R2 U R' U' y R U R' U' R U R' U' R U R' y' R U' R2",
  "pll-01321023": "R U R' F' R U2 R' U2 R' F R U R U2 R'",
  "oll-00112100": "R U R' U' R U' R' F' U' F R U R'",
  "oll-00111020": "R' U' R U' R' U R U l U' R' U x",
  "oll-00112010": "R U R' U R U' R' U' R' F R F'",
  "oll-00111200": "R' U' R U' R' U2 R F R U R' U' F'",
  "coll-01320201": "R' U F U F' U' R U2 F U2 F'",
  "coll-01322220": "F R' U R U' F' U R' U' R",
};

/**
 * When the review's algorithms went live: the first deploy after the change was
 * committed. An attempt from before it was made on the old main algorithm.
 */
export const REVIEW_LIVE_AT = Date.parse("2026-11-23T13:32:44Z");

/** The main algorithms from the review until the community lists replaced them. */
export const MAIN_BEFORE_LISTS: Readonly<Record<string, string>> = {
  "pll-01230312": "l' U R' D2 R U' R' D2 R2 x'",
  "pll-01231032": "F2 U' F2 U2 R2 U R2 U F2 R2 U2 R2 U F2",
  "pll-03210213": "R' U R U' R2 F' U' F U R F R' F' R2",
  "pll-01321302": "R2 u R' U R' U' R u' R2 y' R' U R",
  "pll-01322031": "F' U' F R2 u R' U R U' R u' R2",
  "pll-01323201": "R2 u' R U' R U R' u R2 y R U' R'",
  "pll-01322310": "R U R' y' R2 u' R U' R' U R' u R2",
  "pll-01320213": "R' U L' U2 R U' R' U2 R L",
  "pll-01320132": "L' U R U' L U2 R' U R U2 R'",
  "pll-03210321": "L U' R U2 L' U R' L U' R U2 L' U R'",
  "pll-03212103": "R' U L' U2 R U' L R' U L' U2 R U' L",
  "pll-01321023": "R U' R F2 U R U R U' R' U' F2 R2",
  "pll-01320321": "R' U R' U' y R' F' R2 U' R' U R' F R F",
  "pll-01322103": "R2 U' R2 U' R2 U y' R U R' B2 R U' R'",
  "pll-03211230": "M' U M2 U M2 U M' U2 M2",
  "oll-11111212": "R U B' R B R2 U' R' F R F'",
  "oll-11111122": "r U r' U2 r U2 R' U2 R U' r'",
  "oll-11110222": "r' R2 U R' U r U2 r' U M'",
  "oll-11110111": "M U' r U2 r' U' R U' R' M'",
  "oll-00111110": "l' U' L U' L' U2 l",
  "oll-00112220": "M R U R' U R U2 R' U M'",
  "oll-01010222": "r U' r' U' r U r' F' U F",
  "oll-11110102": "F R' F' R2 r' U R U' R' U' M'",
  "oll-11110012": "r U R' U R U2 r2 U' R U' R' U2 r",
  "oll-11110021": "M U R U R' U' M' R' F R F'",
  "oll-00000102": "F' r U R' U' r' F R",
  "oll-00110000": "M' U M U2 M' U M",
  "oll-00112100": "F R' U' R2 U' R2 U2 R U' F'",
  "oll-00110021": "R U B' U' R' U R B R'",
  "oll-01010021": "R U R2 U' R' F R U R U' F'",
  "oll-00112010": "F' U' F2 R U R' U' F2 U2 F",
  "oll-01010102": "R B' R' U' R U B U' R'",
  "oll-00112001": "R U' R' U2 R U y R U' R' U' F'",
  "oll-00111200": "R' U R U2 R' U' F' U F U R",
  "oll-00110012": "F U R U' R' F'",
  "oll-00112211": "F' L' U' L U L' U' L U F",
  "oll-01011221": "R U R' U R U' B U' B' R'",
  "oll-01011212": "R U2 R2 U' R U' R' U2 F R F'",
  "oll-01012121": "r' U' r U' R' U R U' R' U R r' U r",
  "coll-01321212": "F U2 R2 U R' U R U2 R' U R' U2 F'",
  "coll-01322121": "R F R2 U' R2 U' R2 U2 R2 U' F' R'",
  "coll-01321122": "R U R' U F2 R U2 R' U2 R' F2 R",
  "coll-01321221": "R F U R2 U2 R2 U R2 U R2 F' R'",
  "coll-01322112": "F U2 R U' R U2 R' U' R U' R2 U2 F'",
  "coll-01322211": "R' F2 R U2 R U2 R' F2 U' R U' R'",
  "coll-03211122": "F R2 U' R U' R U' R' U2 R' U R2 F'",
  "coll-01230012": "R U R' U R U2 R2 U' R U' R' U2 R",
  "coll-01320012": "R U R' U R' F2 U' R2 U' R2 U F2 U R",
  "coll-01321200": "R' U2 R U F U' R' U2 R U F'",
  "coll-03210012": "F U' R' U R U F' R' U2 R",
  "coll-01230021": "R U R2 U' R2 U' R2 U2 R U' R U' R'",
  "coll-01320021": "F' U2 R' U' R U' F U' R' U' R",
  "coll-01321002": "R' U' R F R' U R U' F'",
  "coll-01322100": "F U' R' U2 R U F' U' R' U2 R",
  "coll-03210021": "R' U F' R' U2 R U2 F U' R' U R2",
  "coll-01230102": "R U R U' R' U R2 U R2 U R2 U' R U' R",
  "coll-01320102": "R' U' F U F' R F U' F'",
  "coll-01321020": "F U' R' U' R U F' U2 R' U2 R",
  "coll-03210102": "F U' R' U R U F' U R' U R",
  "coll-01320222": "R' U2 R U F R' U R U' F'",
  "coll-01322022": "R' U' F U F' R U F U2 F'",
  "coll-01322202": "F R' U2 R F' R' F U2 F' R",
  "coll-01322220": "L U' R' U L' U' R",
  "coll-03210222": "F R U' R2 U2 R U R' U R2 U R' F'",
  "coll-01320111": "F U R' U' R F' U' R' U2 R",
  "coll-01321011": "F U2 F' U' R' F U' F' U R",
  "coll-01321101": "R' U R U' F U R' U' R F'",
  "coll-01321110": "R' F U2 F' R F R' U2 R F'",
  "coll-03210111": "F R U' R2 U' R U' R' U2 R2 U R' F'",
};

/**
 * When the community lists went live. Set to the day they were committed; move it to the
 * first deploy that carries them if that comes later.
 */
export const LISTS_LIVE_AT = Date.parse("2026-11-30T21:00:00Z");

/**
 * PLACEHOLDER: when the scored lists went live. Set it to the moment of the first deploy
 * that carries them. Until then it only has to be later than LISTS_LIVE_AT; a drill made
 * before the real deploy but after this instant would be read as learnt with the new
 * default.
 */
export const SCORE_LIVE_AT = Date.parse("2026-11-30T23:30:00Z");
/** The defaults the scorer replaced (data/score-history.json, written by `pnpm score`). */
export const MAIN_BEFORE_SCORE: Readonly<Record<string, string>> =
  SCORE_HISTORY;

/**
 * PLACEHOLDER: when the list-led defaults went live. Set it to the moment of the first
 * deploy that carries them; until then it is the day they were committed.
 */
export const LEAD_LIVE_AT = Date.parse("2026-12-14T19:30:00Z");
/** The defaults the list's first place replaced (data/lead-history.json, frozen at that release). */
export const MAIN_BEFORE_LEAD: Readonly<Record<string, string>> = LEAD_HISTORY;

/**
 * When the hand picks went live (2026-12-15, docs/algorithm-scoring.md): the first deploy
 * that carried them.
 */
export const PICK_LIVE_AT = Date.parse("2026-12-15T17:00:00Z");
/**
 * Defaults changed by hand where the list's first place is not what cubers use for the
 * case (rank.ts `PICKED_LEADS`), and what led before.
 */
export const MAIN_BEFORE_PICK: Readonly<Record<string, string>> = {
  // 2×2 PBL 4, the adjacent swap: the J perm through R' F R F' is the one people turn.
  "two-pbl-0312456700000000": "R U R' F' R U R' U' R' F R2 U' R'",
};

// Use the data revision date until the release time is known.
export const PAIRS_LIVE_AT = Date.parse("2026-12-22T05:00:00Z");
export const MAIN_BEFORE_PAIRS: Readonly<Record<string, string>> = PAIR_HISTORY;

// Use the revision date until the actual release time is known.
export const LIST_ORDER_LIVE_AT = Date.parse("2026-12-22T05:00:00Z");
export const MAIN_BEFORE_LIST_ORDER: Readonly<Record<string, string>> =
  LIST_HISTORY;

// Revision time until the first release with the additional F2L reference.
export const REFERENCE_LIVE_AT = Date.parse("2026-12-22T12:00:00Z");
export const MAIN_BEFORE_REFERENCE: Readonly<Record<string, string>> =
  REFERENCE_HISTORY;

// Revision time until the first release with the rules for how a pair is written.
export const WRITTEN_LIVE_AT = Date.parse("2026-12-22T19:30:00Z");
/** The stars that broke a rule for a writing (written.ts), until its release. */
export const MAIN_BEFORE_WRITTEN: Readonly<Record<string, string>> =
  WRITTEN_HISTORY;

// Revision time until the first release that counts what solvers turn.
export const SOLVES_LIVE_AT = Date.parse("2026-12-22T19:31:00Z");
/** The stars that gave way to a writing more solvers use (solves.ts), until its release. */
export const MAIN_BEFORE_SOLVES: Readonly<Record<string, string>> =
  SOLVES_HISTORY;

/** Every change of main algorithms, oldest first. */
export const MAIN_CHANGES: readonly {
  liveAt: number;
  before: Readonly<Record<string, string>>;
}[] = [
  { liveAt: REVIEW_LIVE_AT, before: MAIN_BEFORE_REVIEW },
  { liveAt: LISTS_LIVE_AT, before: MAIN_BEFORE_LISTS },
  { liveAt: SCORE_LIVE_AT, before: MAIN_BEFORE_SCORE },
  { liveAt: LEAD_LIVE_AT, before: MAIN_BEFORE_LEAD },
  { liveAt: PICK_LIVE_AT, before: MAIN_BEFORE_PICK },
  { liveAt: PAIRS_LIVE_AT, before: MAIN_BEFORE_PAIRS },
  { liveAt: LIST_ORDER_LIVE_AT, before: MAIN_BEFORE_LIST_ORDER },
  { liveAt: REFERENCE_LIVE_AT, before: MAIN_BEFORE_REFERENCE },
  { liveAt: WRITTEN_LIVE_AT, before: MAIN_BEFORE_WRITTEN },
  { liveAt: SOLVES_LIVE_AT, before: MAIN_BEFORE_SOLVES },
];

/**
 * The main algorithm a case had at `at`: the oldest change after that moment that names
 * the case says what stood before it. Undefined when the case's main algorithm has not
 * changed since.
 */
export function mainAt(caseId: string, at: number): string | undefined {
  for (const change of MAIN_CHANGES)
    if (at < change.liveAt && change.before[caseId])
      return change.before[caseId];
  return undefined;
}
