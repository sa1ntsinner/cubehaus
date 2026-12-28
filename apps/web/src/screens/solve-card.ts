import {
  eventInfo,
  formatTime,
  penaltyOf,
  resultValue,
  type Solve,
} from "@cubehaus/core";
import type { CSSProperties } from "react";
import type { AppView, SolveRow } from "../app-state";
import { formatFileResult } from "./file-result";

/**
 * A solve as a card (DESIGN.md section 8, *Past solves*): its result large, a second line
 * only where the result needs one, and a ground that says how fast it was for this session.
 */

/** The solves the scale is taken from, and the fewest it takes. */
const RECENT = 100;
const LEAST = 5;
/** The steps of the scale either side of its plain middle. */
const STEPS = 4;

export interface Pace {
  /** The tenth of the times that is fastest ends here, the slowest begins at `slow`. */
  fast: number;
  slow: number;
}

/**
 * The scale of a session: from the 10th to the 90th percentile of its last hundred valid
 * results, so one lucky or one lost solve does not move it. None under five of them.
 */
export function paceOf(
  rows: readonly SolveRow[],
  precision: 2 | 3,
): Pace | null {
  const kept = paces.get(rows);
  if (kept?.precision === precision) return kept.pace;
  const newest = rows[0]?.solve;
  const values: number[] = [];
  // A Multi-Blind result is points and a time in one: its distances mean nothing.
  if (newest && eventInfo(newest.event).kind !== "multi")
    for (const { solve } of rows) {
      const value = resultValue(solve, precision);
      if (Number.isFinite(value)) values.push(value);
      if (values.length === RECENT) break;
    }
  let pace: Pace | null = null;
  if (values.length >= LEAST) {
    values.sort((a, b) => a - b);
    const at = (share: number) => {
      const place = share * (values.length - 1);
      const low = Math.floor(place);
      const from = values[low] as number;
      return from + ((values[low + 1] ?? from) - from) * (place - low);
    };
    pace = { fast: at(0.1), slow: at(0.9) };
  }
  paces.set(rows, { precision, pace });
  return pace;
}
const paces = new WeakMap<
  readonly SolveRow[],
  { precision: number; pace: Pace | null }
>();

/** From -4, the fastest, through 0, the plain card, to 4, the slowest. */
export function toneOf(
  solve: Solve,
  pace: Pace | null,
  precision: 2 | 3,
): number {
  if (!pace || pace.slow <= pace.fast || penaltyOf(solve) !== "ok") return 0;
  const value = resultValue(solve, precision);
  if (!Number.isFinite(value)) return 0;
  const share = (value - pace.fast) / (pace.slow - pace.fast);
  return Math.round((Math.min(1, Math.max(0, share)) * 2 - 1) * STEPS) || 0;
}

/** The tone as the card's ground (design/solve-cards.css); the plain one is the sheet's. */
export function toneGround(tone: number): CSSProperties {
  if (tone === 0) return {};
  const end = tone < 0 ? "fast" : "slow";
  const share = (Math.abs(tone) / STEPS) * 100;
  return {
    "--card-tone": `color-mix(in oklab, var(--card-${end}) ${share}%, var(--card))`,
  } as CSSProperties;
}

/** What a card says: the result, and under it what was added or the time a DNF had. */
export function cardText(
  solve: Solve,
  precision: AppView["settings"]["precision"],
): { main: string; note: string | null } {
  const result = formatFileResult(solve, precision);
  if (solve.event === "333mbf") {
    const [, dnf, score, time] =
      result.match(/^(DNF)?\s*\(?(\d+\/\d+)?\s*([^)]*)\)?$/) ?? [];
    if (dnf) return { main: dnf, note: score ? `${score} ${time}` : null };
    return score
      ? { main: score, note: time || null }
      : { main: result, note: null };
  }
  if (solve.event === "333fm") return { main: result, note: null };
  if (solve.dnf)
    return {
      main: "DNF",
      note: solve.timeMs > 0 ? formatTime(solve.timeMs, { precision }) : null,
    };
  if (solve.plus2 > 0)
    return { main: result.replace(/\+$/, ""), note: `+${2 * solve.plus2}` };
  return { main: result, note: null };
}

/** The width of a line of figures, in its own type size (design/index.css). */
export function emsOf(text: string): number {
  let ems = 0;
  for (const letter of text)
    ems += /[.:]/.test(letter) ? 0.25 : /[\d+/ ]/.test(letter) ? 0.63 : 0.7;
  return Math.round(ems * 100) / 100;
}
