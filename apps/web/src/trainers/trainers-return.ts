import type { TrainerCaseData } from "@cubehaus/algs/trainer";
import type { TrainSet } from "../train-state";
import { moveExercise } from "./exercise";

/** The exact view and shuffled choices the learner just saw. No new attempt on return. */
export type RecognitionQuestion = {
  c: TrainerCaseData;
  auf: number;
  colour: number;
  view: string;
  options: readonly TrainerCaseData[];
};
export type RecognitionResult = {
  right: boolean;
  ms: number;
  chosen: TrainerCaseData;
};
type Review = { shown: RecognitionQuestion; result: RecognitionResult };
type SetName = "pll" | "oll";
type Visit = {
  route: string;
  set: TrainSet;
  caseId: string;
  review: Review | null;
  parent: TrainersFrom | null;
};
let visit: Visit | null = null;
let returning: Visit | null = null;

/** Scope the temporary answer to the single hop from a wrong answer to Learn. */
export function visitAnswer(route: string, set: SetName, review: Review) {
  visit = { route, set, caseId: review.shown.c.id, review, parent: opened };
}
export function visitCubeCase(route: string, set: TrainSet, caseId: string) {
  visit = { route, set, caseId, review: null, parent: opened };
}
export function takeCubeCase(set: TrainSet) {
  if (returning?.set !== set || returning.review !== null) return null;
  const id = returning.caseId;
  returning = null;
  return id;
}
export function answerOrigin(route: string) {
  return visit && route === `#/train/${visit.set}/learn` ? visit : null;
}
export function takeAnswer(set: SetName) {
  if (returning?.set !== set || !returning.review) return null;
  const { review } = returning;
  returning = null;
  return review;
}

/**
 * Where the trainers' way back leads (DESIGN.md section 14c): the screen they were opened
 * from, named on the back plate, when that is not the timer: Today, Weak spots,
 * Algorithms, Progress. A solve's window has its own way back (weak/practice-return.ts),
 * which comes first. Kept while the trainers are in view, whichever trainer or mode;
 * forgotten as soon as they are left.
 */

/** The screens the trainers name on their way back; any other leads to the timer. */
export type TrainersOrigin =
  | "menu"
  | "today"
  | "weak"
  | "algorithms"
  | "progress";

export type TrainersFrom = {
  origin: TrainersOrigin;
  /** The address to go back to. */
  route: string;
  /** How far the timer stood behind it (navigation.ts), to step back over the trainers. */
  depth: number;
};

const isTrainers = (route: string) =>
  route === "#/trainers" || route.startsWith("#/trainers/");

/** The screen an address shows, when it is one the trainers name. */
export function originOf(route: string): TrainersOrigin | null {
  if (route === "#/today") return "today";
  if (route === "#/weak") return "weak";
  if (route === "#/progress") return "progress";
  if (route === "#/train" || route.startsWith("#/train/")) return "algorithms";
  return null;
}

/** The origin kept, noted or forgotten on a change of address from `left` to `next`. */
export function trainersAfter(
  from: TrainersFrom | null,
  left: string,
  next: string,
  depthLeft: number,
): TrainersFrom | null {
  if (!isTrainers(next)) return null;
  if (left === "#/trainers" || left === "#/trainers/")
    return { origin: "menu", route: left, depth: depthLeft };
  if (isTrainers(left))
    return next === "#/trainers" || next === "#/trainers/" ? null : from;
  const origin = originOf(left);
  return origin ? { origin, route: left, depth: depthLeft } : null;
}

/**
 * How to go back to it from an entry `depthHere` entries over the timer: steps back in
 * the history over the trainers' own entries, or, with no timer behind (a screen opened
 * from its address), the address replaced.
 */
export function wayBack(
  from: TrainersFrom,
  depthHere: number,
): { steps: number } | { replace: string } {
  const steps = depthHere - from.depth;
  return from.depth > 0 && steps > 0 ? { steps } : { replace: from.route };
}

let opened: TrainersFrom | null = null;
let fromPractice = false;
export function weakFromPractice() {
  return fromPractice;
}

/** Heard on every change of address (App.tsx), before the new entry is marked. */
export function noteTrainersRoute(
  left: string,
  next: string,
  depthLeft: number,
): void {
  if (left === next) return;
  if (next === "#/weak" && !(isTrainers(left) && opened?.origin === "weak")) {
    fromPractice = left === "#/trainers" || left === "#/trainers/";
    weakPosition = null;
  }
  if (!answerOrigin(next)) moveExercise(next);
  returning = null;
  if (visit && answerOrigin(left) && next === visit.route) {
    opened = visit.parent;
    returning = visit;
    visit = null;
    return;
  }
  if (visit && !(visit.route === left && answerOrigin(next))) visit = null;
  opened =
    left === "#/weak" &&
    fromPractice &&
    (next === "#/trainers" || next === "#/trainers/")
      ? null
      : trainersAfter(opened, left, next, depthLeft);
}

/** The screen the trainers in view were opened from, if not the timer. */
export function trainersFrom(): TrainersFrom | null {
  return opened;
}

type WeakPosition = { days: 7 | 30; key: string; scroll: number };
let weakPosition: WeakPosition | null = null;
export function rememberWeak(position: WeakPosition) {
  weakPosition = position;
}
export function takeWeak() {
  const position = weakPosition;
  weakPosition = null;
  return position;
}
