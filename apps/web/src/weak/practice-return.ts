/**
 * The way back from an exercise opened from a solve's window (DESIGN.md section 8, *From a
 * mistake to practice*). While the person stays in that trainer its way back names the
 * solve; leaving it for the timer (its way back, Escape, the browser's Back) opens the
 * same window again where it stood. Going on to any other screen forgets the solve.
 */

/** The solve an exercise was opened from, and the trainer's own addresses. */
export type PractisedFrom = {
  id: string;
  no: number;
  /** Where the window stood: its body, the whole box where it scrolls as one, and whether
   * its plate showed the analysis. */
  scroll: { body: number; box: number; analysis?: boolean };
  /** The trainer's address prefix (`#/trainers/cross/`): its own steps stay inside. */
  trainer: string;
};

/** The trainer prefix of an exercise's route: `#/trainers/<set>/`. */
export function trainerOf(route: string): string {
  const match = /^#\/trainers\/[^/]+\//.exec(route);
  return match ? match[0] : route;
}

const timerRoutes: ReadonlySet<string> = new Set(["", "#", "#/"]);

/**
 * What a change of address from `left` to `next` does to the solve an exercise came
 * from: kept while the trainer is in view, given back when the trainer is left for the
 * timer, forgotten on any other way.
 */
export function afterRoute(
  from: PractisedFrom | null,
  left: string,
  next: string,
): { from: PractisedFrom | null; back: PractisedFrom | null } {
  if (!from) return { from: null, back: null };
  if (next.startsWith(from.trainer)) return { from, back: null };
  const back =
    left.startsWith(from.trainer) && timerRoutes.has(next) ? from : null;
  return { from: null, back };
}

let practised: PractisedFrom | null = null;
let comingBack: PractisedFrom | null = null;

/** An exercise is about to open from a solve's window. */
export function notePractised(from: PractisedFrom): void {
  practised = from;
  comingBack = null;
}

/** The solve the exercise in view came from, for its way back's words. */
export function practisedFrom(): PractisedFrom | null {
  return practised;
}

/** Heard on every change of address (App.tsx). */
export function notePracticeRoute(left: string, next: string): void {
  const after = afterRoute(practised, left, next);
  practised = after.from;
  if (after.back) comingBack = after.back;
}

/** The solve whose window opens again, taken once the timer is back in view. */
export function takeComingBack(): PractisedFrom | null {
  const back = comingBack;
  comingBack = null;
  return back;
}
