import type { CrossColour } from "./cross-colour";
import type { EventId } from "./events";
import type { SolveMark } from "./mark";
import type { SplitPart } from "./splits";

export type Penalty = "ok" | "plus2" | "dnf";
/** Where a result came from; `stackmat` and `bluetooth` are timers outside the app. */
export type InputKind =
  | "keyboard"
  | "touch"
  | "manual"
  | "imported"
  | "stackmat"
  | "bluetooth"
  | "smart-cube";

export interface Solve {
  id: string;
  sessionId: string;
  event: EventId;
  timeMs: number;
  plus2: number;
  dnf: boolean;
  scramble: string;
  startedAt: number;
  inspectionMs: number | null;
  /** The person's words; a mark stored with them is read out into `mark`. */
  comment: string | null;
  /** What cost the solve its time (mark.ts); kept on the comment's last line. */
  mark?: SolveMark | null | undefined;
  input: InputKind;
  turnStream?: string;
  moves?: number | null;
  solution?: string | null;
  cubesSolved?: number | null;
  cubesAttempted?: number | null;
  /** 3×3: the colour the cross was built on, when the app assigned one (schema 9). */
  crossColour?: CrossColour | null;
  /**
   * 3×3: the drill its scramble was made for (`pll`, `cross-solved`…), when it was not a
   * standard one. Such a solve is practice: it is in no best of the puzzle (drill.ts).
   */
  drill?: string | null;
  /** The part names and raw durations recorded in this solve. */
  splits?: readonly SplitPart[];
  /**
   * A further attempt on the scramble of an earlier solve: that solve's id. A repeat is
   * stored apart and never counts in the session's statistics.
   */
  repeatOf?: string;
  /** How many live repeats a solve has, when the read counted them. */
  repeats?: number;
}

export function penaltyOf(solve: Pick<Solve, "plus2" | "dnf">): Penalty {
  return solve.dnf ? "dnf" : solve.plus2 > 0 ? "plus2" : "ok";
}

export function effectiveMs(
  solve: Pick<Solve, "timeMs" | "plus2" | "dnf">,
): number {
  return solve.dnf ? Infinity : solve.timeMs + 2000 * solve.plus2;
}

export function inspectionPenalty(inspectionMs: number | null): {
  plus2: number;
  dnf: boolean;
} {
  if (inspectionMs !== null && inspectionMs >= 17000)
    return { plus2: 0, dnf: true };
  return {
    plus2: inspectionMs !== null && inspectionMs >= 15000 ? 1 : 0,
    dnf: false,
  };
}

/**
 * What the key or the swipe of a penalty makes of a solve, wherever it is pressed: on the
 * timer, on a paired phone, in a competition. DNF goes on and off over the +2 under it; +2
 * goes on and off too, and on a DNF makes it a +2: out of sight under the DNF it would
 * change nothing one can see.
 */
export function afterPenaltyKey(
  solve: Pick<Solve, "inspectionMs" | "plus2" | "dnf">,
  key: "plus2" | "dnf",
): { plus2: number; dnf: boolean } {
  if (key === "dnf") return { plus2: solve.plus2, dnf: !solve.dnf };
  return {
    plus2: solve.dnf && solve.plus2 > 0 ? solve.plus2 : nextPlus2(solve),
    dnf: false,
  };
}

export function nextPlus2(
  solve: Pick<Solve, "inspectionMs" | "plus2">,
): number {
  const auto = inspectionPenalty(solve.inspectionMs).plus2;
  return solve.plus2 > auto ? auto : auto + 1;
}
