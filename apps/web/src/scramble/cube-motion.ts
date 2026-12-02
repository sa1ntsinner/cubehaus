/**
 * Which layer turns when the cube's moves change (DESIGN.md section 12a). The picture at
 * rest is always computed from the moves themselves, never added up from the turns shown,
 * so however fast the moves change and whatever is cut short, the cube ends where the
 * moves say. Nothing here knows of the DOM.
 */
import { cubeTurn } from "@cubehaus/cube";

/** Layers `low`…`high` along `axis` (toward R, U, F), turned `angle` radians about it. */
export interface CubeTurn {
  axis: 0 | 1 | 2;
  low: number;
  high: number;
  angle: number;
}

/** One move shown as a turn: drawn over the state after `base`, from one angle to another. */
export interface TurnStep {
  /** The moves of the state the turning layer is drawn on. */
  base: readonly string[];
  move: string;
  /** Made (the layer leaves 0) or taken back (it returns to 0). */
  forward: boolean;
}

/** A quarter turn takes this long, a half turn a little longer: brisk, as hands turn. */
export const QUARTER_MS = 150;
export const HALF_MS = 200;
/** More turns than this waiting are not worth watching: the oldest are skipped. */
export const WAITING_MOST = 2;

/** The full angle a move turns its layers by, about the axis toward R, U or F. */
export function angleOf(move: string, size: number): CubeTurn | null {
  const turn = cubeTurn(move, size);
  if (!turn) return null;
  const quarter = -Math.PI / 2;
  let angle = turn.quarters === 3 ? -quarter : turn.quarters * quarter;
  if (turn.quarters === 2) {
    // A half turn goes the way its face turns: R2 as R does, L2 as L, R2' back.
    const letter = (/[A-Za-z]/.exec(move)?.[0] ?? "").toUpperCase();
    const forward = "LDBME".includes(letter) !== move.endsWith("'");
    angle = forward ? Math.PI : -Math.PI;
  }
  return { axis: turn.axis, low: turn.low, high: turn.high, angle };
}

/** The one move between two lists, when they differ by exactly their last move. */
export function stepBetween(
  from: readonly string[],
  to: readonly string[],
): TurnStep | null {
  const grew = to.length === from.length + 1;
  const shrank = from.length === to.length + 1;
  if (!grew && !shrank) return null;
  const short = grew ? from : to;
  const long = grew ? to : from;
  for (let index = 0; index < short.length; index++)
    if (short[index] !== long[index]) return null;
  return { base: short, move: long.at(-1) as string, forward: grew };
}

/** Whether `next` undoes `step` exactly: the same move on the same state, the other way. */
export function reverses(step: TurnStep, next: TurnStep): boolean {
  return (
    step.forward !== next.forward &&
    step.move === next.move &&
    step.base.length === next.base.length
  );
}

/**
 * How long a turn of `angle` takes: its own time, shorter when a player gives each move
 * a `slot` shorter than that, and shorter again for every turn waiting behind it.
 */
export function turnMs(angle: number, slot: number | undefined, waiting = 0) {
  const own = Math.abs(angle) > 2 ? HALF_MS : QUARTER_MS;
  const fitted = slot === undefined ? own : Math.min(own, slot * 0.8);
  return Math.max(40, fitted / (1 + waiting * 0.75));
}

/** Out fast and settling: a layer pushed, stopping on its click. */
export function ease(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - (1 - clamped) ** 3;
}
