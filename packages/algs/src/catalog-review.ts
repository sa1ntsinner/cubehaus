import REVIEW from "./candidates/review-search.json";
import { htm } from "./review-algs";
import { type Optimum, type ReviewedSet, renderReview } from "./review-report";
import { SOLVED } from "./two";
import { statesOf, goalOf as twoGoalOf } from "./two-build";
import { classesOf, seenKey, stateFromKey, type TwoSet } from "./two-cases";
import { distances, indexOf } from "./two-search";
import type { SetId, TrainerCaseData } from "./types";

type Row = Optimum & { friendly: string[] };
const rows = REVIEW as unknown as Record<string, Record<string, Row>>;

export function catalogReview(
  trainerSet: (id: SetId) => readonly TrainerCaseData[],
) {
  const sets: ReviewedSet[] = [];
  const how3 =
    "our six-face search, deepened turn by turn from every U turn before, a budget of 10⁹ nodes a case";
  for (const [id, title] of [
    ["pll", "PLL"],
    ["oll", "OLL"],
    ["coll", "COLL"],
  ] as const)
    sets.push({
      id,
      title,
      cases: trainerSet(id),
      // The main algorithm as shipped now (a review find may have become it).
      optimum: Object.fromEntries(
        trainerSet(id).map((c) => [
          c.id,
          {
            ...(rows[id]?.[c.id] as Row),
            main: htm(c.algs[0]?.moves as string),
          },
        ]),
      ),
      how: how3,
    });
  // The other slots are the front right cases turned or mirrored: the same shortest.
  for (const [id, title, prefix] of [
    ["f2l", "F2L front right", "f2l-"],
    ["f2l-left", "F2L front left", "f2l-left-"],
    ["f2l-back", "F2L back right", "f2l-back-"],
    ["f2l-back-left", "F2L back left", "f2l-back-left-"],
  ] as const) {
    const cases = trainerSet(id as SetId);
    const optimum: Record<string, Optimum> = {};
    for (const c of cases) {
      const fr = (rows.f2l as Record<string, Row>)[
        `f2l-${c.id.slice(prefix.length)}`
      ] as Row;
      optimum[c.id] = { ...fr, main: htm(c.algs[0]?.moves as string) };
    }
    sets.push({
      id,
      title,
      cases,
      optimum,
      how:
        id === "f2l"
          ? how3
          : "the front right case's shortest, the same case seen from another side (a y turn or the mirror keeps every length)",
    });
  }
  // The 2×2: our exhaustive tables. Without centres an L, D or B turn is an R, U or F
  // turn and a turn of the whole cube, so R, U and F reach every length six faces do.
  for (const [id, title] of [
    ["two-oll", "2×2 OLL"],
    ["two-pbl", "2×2 PBL"],
    ["two-cll", "2×2 CLL"],
    ["two-adj", "2×2 adjacent swap"],
    ["two-diag", "2×2 diagonal swap"],
  ] as const) {
    const set = id as TwoSet;
    const table = distances(twoGoalOf(set));
    const classes = classesOf(set).filter(
      (c) => !c.includes(seenKey(set, SOLVED)),
    );
    const optimum: Record<string, Optimum> = {};
    for (const c of trainerSet(id)) {
      const keys = classes.find((k) =>
        k.includes(seenKey(set, stateFromKey(c.state))),
      ) as string[];
      const shortest = Math.min(
        ...statesOf(set, keys).map((s) => table[indexOf(s)] as number),
      );
      optimum[c.id] = {
        main: htm(c.algs[0]?.moves as string),
        optimum: shortest,
        atLeast: shortest,
        optimal: null,
      };
    }
    sets.push({
      id,
      title,
      cases: trainerSet(id),
      optimum,
      how: "exact distance tables over all 3 674 160 positions in R, U and F, every state of the case; equal to six faces on a cube without centres",
    });
  }
  return renderReview(sets, NOTES);
}
/** What the report says about how it was made and what was changed. */
const NOTES: readonly string[] = [
  "The six-face search proved the shortest of every one of the 159 3×3 cases it was given (PLL 21, OLL 57, COLL 40, F2L 41); none ran out of its budget. It took 3 min 35 s on one core, the tables included.",
  "Finger-friendly finds: for each case the search also listed algorithms in U R F D L (no B) at least two turns shorter than the main one, and the shortest plus one. From 2026-11-23 the best by score went first where it scored at least 2 below the main algorithm (PLL E and Ra, OLL 29, 36, 38 and 42, COLL L 3 and S 5).",
  "The lengths below use the current trainer defaults. Families rank by independent listings, then execution cost. OLL, PLL and COLL keep the previous default if switching families would cost over 3% more at the saved angle. The original search and its proofs are unchanged.",
  "No F2L case had a find clearly better than its R, U, F algorithm; the back slots (R, U, B) and the left slots (mirrors) were not searched for finds.",
  "Wide turns (r, l, f) and the M slice were not searched. The search counts in face turns, where a wide turn is the opposite face's turn and a rotation, so every length here already covers algorithms with wide turns; an M slice counts two. Our verifier and both cube models play wide turns and slices, so a written algorithm with them can still be checked and added.",
];
