import type { TrainerCaseData } from "@cubehaus/algs/trainer";
import type { Way } from "../navigation";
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
};
let visit: Visit | null = null;
let returning: Visit | null = null;

/** Scope the temporary answer to the single hop from a wrong answer to Learn. */
export function visitAnswer(route: string, set: SetName, review: Review) {
  visit = { route, set, caseId: review.shown.c.id, review };
}
export function visitCubeCase(route: string, set: TrainSet, caseId: string) {
  visit = { route, set, caseId, review: null };
}
export function takeCubeCase(set: TrainSet) {
  if (returning?.set !== set || returning.review !== null) return null;
  const id = returning.caseId;
  returning = null;
  return id;
}
export function answerOrigin(route: string) {
  if (!visit) return null;
  const learn = `#/train/${visit.set}/learn`;
  // The case has its own address, and pages may be turned from it.
  return route === learn || route.startsWith(`${learn}/`) ? visit : null;
}
export function takeAnswer(set: SetName) {
  if (returning?.set !== set || !returning.review) return null;
  const { review } = returning;
  returning = null;
  return review;
}

/**
 * Heard on every change of address (App.tsx): the answer looked up in Algorithms is kept
 * for the one hop there and given back with the exercise. Where each way back leads is the
 * history's own (navigation.ts).
 */
export function noteTrainersRoute(left: string, next: string, way: Way): void {
  if (left === next) return;
  // Opened anew, the weak spots start at their top; come back to, where they were left.
  if (next === "#/weak" && way === "opened") weakPosition = null;
  const answer = answerOrigin(next) !== null;
  if (!answer) moveExercise(next);
  returning = null;
  if (visit && answerOrigin(left) && next === visit.route) {
    returning = visit;
    visit = null;
    return;
  }
  if (visit && !((visit.route === left || answerOrigin(left)) && answer))
    visit = null;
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
