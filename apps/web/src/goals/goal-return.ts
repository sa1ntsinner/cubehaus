/**
 * The way back to Today from the work a goal opened (DESIGN.md section 14d-1). While the
 * person stays in that trainer its header holds the goal's count, a press away from
 * Today; any other screen forgets the goal.
 */

/** The goal a trainer was opened from, and the trainer's own addresses. */
export type FromGoal = {
  id: string;
  /** The trainer's address prefix (`#/trainers/pll/`): its own steps stay inside. */
  trainer: string;
};

/** The goal kept, or forgotten, on a change of address to `next`. */
export function goalAfter(
  from: FromGoal | null,
  next: string,
): FromGoal | null {
  return from && next.startsWith(from.trainer) ? from : null;
}

let opened: FromGoal | null = null;

/** A trainer is about to open from a goal of Today. */
export function noteFromGoal(from: FromGoal): void {
  opened = from;
}

/** The goal the trainer in view was opened from. */
export function fromGoal(): FromGoal | null {
  return opened;
}

/** Heard on every change of address (App.tsx). */
export function noteGoalRoute(next: string): void {
  opened = goalAfter(opened, next);
}
