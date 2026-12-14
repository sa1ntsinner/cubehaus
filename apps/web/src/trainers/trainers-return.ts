/**
 * Where the trainers' way back leads (DESIGN.md section 14c): the screen they were opened
 * from, named on the back plate, when that is not the timer: Today, Weak spots,
 * Algorithms, Progress. A solve's window has its own way back (weak/practice-return.ts),
 * which comes first. Kept while the trainers are in view, whichever trainer or mode;
 * forgotten as soon as they are left.
 */

/** The screens the trainers name on their way back; any other leads to the timer. */
export type TrainersOrigin = "today" | "weak" | "algorithms" | "progress";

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
  if (isTrainers(left)) return from;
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

/** Heard on every change of address (App.tsx), before the new entry is marked. */
export function noteTrainersRoute(
  left: string,
  next: string,
  depthLeft: number,
): void {
  opened = trainersAfter(opened, left, next, depthLeft);
}

/** The screen the trainers in view were opened from, if not the timer. */
export function trainersFrom(): TrainersFrom | null {
  return opened;
}
