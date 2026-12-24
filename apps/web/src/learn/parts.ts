import type { TrainerAttempt } from "@cubehaus/storage";
import { pairRows } from "../f2l-cards";
import { crossLengths } from "../trainers/log";
import { failed, type Know, type Knowledge, type Said, type Try } from "./know";

/**
 * The solve as it is learnt (DESIGN.md section 14c): four parts from the ground up, and
 * in each the things in the order of learning. The path suggests, and locks nothing.
 */
export const PARTS = ["cross", "f2l", "oll", "pll"] as const;
export type PartId = (typeof PARTS)[number];
export const isPart = (value: string): value is PartId =>
  (PARTS as readonly string[]).includes(value);

/**
 * What is understood and not memorised: the steps of the cross and the three ideas of
 * F2L. A step is a cross that many moves away; the last is the same with the eyes closed,
 * which is the cross trainer's own exercise.
 */
export const CROSS_SET = "tr-cross-steps";
export const CROSS_STEPS = [
  "cross-3",
  "cross-4",
  "cross-5",
  "cross-6",
  "cross-blind",
] as const;
export type CrossStep = (typeof CROSS_STEPS)[number];
export const isCrossStep = (value: string): value is CrossStep =>
  (CROSS_STEPS as readonly string[]).includes(value);
/** How many moves away a step's cross is; null with the eyes closed. */
export const stepMoves = (step: CrossStep): number | null =>
  step === "cross-blind" ? null : Number(step.slice(6));

export const IDEAS = ["put", "join", "out"] as const;
export type IdeaId = (typeof IDEAS)[number];
export const isIdea = (value: string): value is IdeaId =>
  (IDEAS as readonly string[]).includes(value);
/** Tries that make an idea or a step understood. */
export const UNDERSTOOD = 3;
/** The case an idea is shown on, then three more of its kind, by number. */
const IDEA_TRIES: Record<IdeaId, readonly number[]> = {
  put: [1, 4, 2, 3],
  join: [5, 7, 10, 17],
  // An edge stuck in the slot, then a corner twice, then an edge again.
  out: [33, 30, 27, 32],
};
/**
 * What a set begins with: an idea of F2L, or what OLL and PLL are. Its sentence stands in
 * place of the case's.
 */
export type Lesson = IdeaId | "oll" | "pll";

/** The four slots' cases of one number: knowing the number in any slot counts. */
export const slotsOf = (number: number): readonly string[] =>
  (pairRows[number - 1] ?? []).map((card) => card.id);
export const frontRight = (number: number): string =>
  pairRows[number - 1]?.find((card) => card.set === "f2l")?.id ?? "";
export const ideaTries = (idea: IdeaId): string[] =>
  IDEA_TRIES[idea].map(frontRight);

/** The state of what is understood: three tries in a row that worked. */
export function understood(
  tries: readonly Try[],
  said: Said | null | undefined,
): Know {
  const since = said ? tries.filter((each) => each.at > said.at) : tries;
  if (since.length === 0) return said?.as ?? "new";
  if (said?.as === "known" && !since.some(failed)) return "known";
  const last = since.slice(-UNDERSTOOD);
  return last.length === UNDERSTOOD && !last.some(failed)
    ? "known"
    : "learning";
}

/**
 * An idea is known when the cases it is taught on are, so it can never say more than they
 * do: one sitting makes it Learning, remembered days later it is Known.
 */
export function ideaKnow(idea: IdeaId, know: Knowledge): Know {
  const cases = ideaTries(idea).map((id) => know.of(id));
  if (cases.every((each) => each === "known")) return "known";
  return cases.some((each) => each !== "new") ? "learning" : "new";
}
/** Met: three of its cases went right the last time. The next idea waits for no more. */
export const ideaMet = (idea: IdeaId, know: Knowledge): boolean =>
  ideaTries(idea).filter((id) => {
    const memory = know.memory(id);
    return memory ? !memory.lastWrong : know.of(id) === "known";
  }).length >= UNDERSTOOD;

/**
 * Each step's tries: its own, and the cross trainer's. A cross planned and made without
 * looking proves every step up to its length, and the eyes closed as well.
 */
export function crossTries(
  steps: readonly Try[],
  trainer: readonly TrainerAttempt[],
): Map<CrossStep, Try[]> {
  const by = new Map<CrossStep, Try[]>(CROSS_STEPS.map((step) => [step, []]));
  for (const each of steps)
    if (isCrossStep(each.caseId)) by.get(each.caseId)?.push(each);
  for (const each of trainer) {
    by.get("cross-blind")?.push(each);
    if (failed(each)) continue;
    const length = crossLengths(each).optimum ?? 6;
    for (const step of CROSS_STEPS) {
      const moves = stepMoves(step);
      if (moves !== null && moves <= length) by.get(step)?.push(each);
    }
  }
  for (const tries of by.values()) tries.sort((a, b) => a.at - b.at);
  return by;
}

/**
 * What is known of a step. A fluent solver has them all, and a person who has put a pair in
 * has the ones a cross is made by (`taken`), until one goes wrong or is told.
 */
export const stepKnow = (
  tries: readonly Try[],
  said: Said | undefined,
  taken: boolean,
): Know => {
  const know = understood(tries, said);
  return know === "new" && taken && !said ? "known" : know;
};

/** How far a part is known, 0 to 1: a thing being learnt is half of one. */
export const shareOf = (knows: readonly { know: Know; weight?: number }[]) => {
  const total = knows.reduce((sum, { weight = 1 }) => sum + weight, 0);
  const got = knows.reduce(
    (sum, { know, weight = 1 }) =>
      sum + weight * (know === "known" ? 1 : know === "learning" ? 0.5 : 0),
    0,
  );
  return total === 0 ? 0 : got / total;
};
/** An idea of F2L weighs as four of its cases. */
export const IDEA_WEIGHT = 4;

/** Where the path stands: what the button teaches next. Null when all of it is known. */
export type Step =
  | { part: "cross" | "f2l" }
  | { part: "oll" | "pll"; first: boolean };
/** The part the person is in: the one they tried or marked last. */
export type Hand = {
  part: PartId;
  /** Of OLL and PLL: the last case is one of the first ten or six. */
  first: boolean;
};
export type Standing = {
  /** The four steps of the cross that need open eyes. */
  cross: readonly Know[];
  /**
   * A pair was put in and no step of the cross begun: the path does not lead back to it.
   * Its steps are still shown as they are, not begun.
   */
  made: boolean;
  ideas: readonly Know[];
  /** Whether every idea was met, known or not yet. */
  met: boolean;
  /** The 41 cases, each as well as it is known in any slot. */
  pairs: readonly Know[];
  oll: { first: readonly Know[]; all: readonly Know[] };
  pll: { first: readonly Know[]; all: readonly Know[] };
  hand: Hand | null;
};
const done = (knows: readonly Know[]) =>
  knows.every((know) => know === "known");

const crossDone = (at: Standing) => at.made || done(at.cross);

/** The step left in the part in hand; null when that part is done. */
function inPart(at: Standing, { part, first }: Hand): Step | null {
  if (part === "cross") return crossDone(at) ? null : { part };
  if (part === "f2l") return done(at.pairs) ? null : { part };
  const left = !done(at[part].first);
  // The first ten and the first six are a part of their own, until the person goes on
  // to the rest by themselves.
  if (first) return left ? { part, first: true } : null;
  return done(at[part].all) ? null : { part, first: left };
}

/**
 * The next step. It stays in the part in hand until that part is done; the person leaves
 * it by opening another. Without one, or after it, the path from the ground up.
 */
export function nextStep(at: Standing): Step | null {
  const here = at.hand && inPart(at, at.hand);
  if (here) return here;
  if (!crossDone(at)) return { part: "cross" };
  if (!at.met) return { part: "f2l" };
  if (!done(at.oll.first)) return { part: "oll", first: true };
  if (!done(at.pll.first)) return { part: "pll", first: true };
  if (!done(at.pairs)) return { part: "f2l" };
  if (!done(at.pll.all)) return { part: "pll", first: false };
  if (!done(at.oll.all)) return { part: "oll", first: false };
  return null;
}
/** Past the beginner's path: the first screen is for practising. */
export const isExpert = (at: Standing) =>
  crossDone(at) && at.met && done(at.oll.first) && done(at.pll.first);
