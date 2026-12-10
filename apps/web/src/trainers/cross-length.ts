import { checkSolution } from "@cubehaus/cube/plan";
import type { TrainerAttempt } from "@cubehaus/storage";
import { LOG, type OwnCross } from "./log";

/**
 * How long the person's own cross was, against the shortest (DESIGN.md section 14c,
 * Cross). A cross attempt (`tr-cross`, log.ts) keeps the shortest cross's length in its
 * `scramble` after the first ` // `; from 2026-12-10 the person's own may follow the
 * inspection as a fifth part: a bare number of moves as they said it, or the moves they
 * typed, checked on the cube model. A row without it is an attempt whose length is not
 * known, as every row before that day is.
 */

export type { OwnCross };

/** A turn of the whole cube is not a move. */
const turnsIn = (moves: readonly string[]) =>
  moves.filter((move) => !/^[xyz]/.test(move)).length;

/** The shortest cross and the person's own of a cross attempt; null where not known. */
export function crossLengths(attempt: TrainerAttempt): {
  optimum: number | null;
  own: number | null;
  moves: string[] | null;
} {
  const parts =
    attempt.setId === LOG.cross ? (attempt.scramble?.split(" // ") ?? []) : [];
  const shortest = Number(parts[1]);
  const optimum = Number.isInteger(shortest) && shortest > 0 ? shortest : null;
  const kept = parts[4]?.trim() ?? "";
  if (!kept) return { optimum, own: null, moves: null };
  if (/^\d+$/.test(kept)) {
    const count = Number(kept);
    return { optimum, own: count > 0 ? count : null, moves: null };
  }
  const moves = kept.split(/\s+/);
  return { optimum, own: turnsIn(moves), moves };
}

/** Attempts with a known length: the share no longer than optimum + 1, the mean excess. */
export type LengthFigures = { count: number; within: number; excess: number };

export function lengthFigures(
  attempts: readonly TrainerAttempt[],
): LengthFigures | null {
  let count = 0;
  let within = 0;
  let excess = 0;
  for (const attempt of attempts) {
    const { optimum, own } = crossLengths(attempt);
    if (optimum === null || own === null) continue;
    count++;
    if (own <= optimum + 1) within++;
    excess += own - optimum;
  }
  return count === 0
    ? null
    : { count, within: within / count, excess: excess / count };
}

/** The first instant of the last seven local days: midnight six days before today. */
export function weekStart(now: number): number {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - 6);
  return day.getTime();
}

/** The figures of this sitting (from `since`, when the screen opened) and of the week. */
export function lengthSummary(
  attempts: readonly TrainerAttempt[],
  since: number,
  now: number,
): { sitting: LengthFigures | null; week: LengthFigures | null } {
  const from = weekStart(now);
  return {
    sitting: lengthFigures(attempts.filter((attempt) => attempt.at >= since)),
    week: lengthFigures(attempts.filter((attempt) => attempt.at >= from)),
  };
}

/**
 * For each shortest-cross length, how often the person's plan was longer than optimum
 * + 1: the lengths where that happens most first (then the more often met). Attempts
 * with a length not known are left out.
 */
export function longPlansByOptimum(
  attempts: readonly TrainerAttempt[],
): { optimum: number; count: number; long: number; share: number }[] {
  const by = new Map<number, { count: number; long: number }>();
  for (const attempt of attempts) {
    const { optimum, own } = crossLengths(attempt);
    if (optimum === null || own === null) continue;
    const entry = by.get(optimum) ?? { count: 0, long: 0 };
    entry.count++;
    if (own > optimum + 1) entry.long++;
    by.set(optimum, entry);
  }
  return [...by]
    .map(([optimum, { count, long }]) => ({
      optimum,
      count,
      long,
      share: long / count,
    }))
    .sort(
      (a, b) => b.share - a.share || b.count - a.count || a.optimum - b.optimum,
    );
}

/** The most moves a count may say. */
export const MAX_COUNT = 40;

/**
 * A digit typed for the count: it joins the one before when typed close after it
 * (`fresh` false) and the two stay a count, else it starts again. A zero alone says
 * nothing.
 */
export function typeCount(
  current: number | null,
  digit: number,
  fresh: boolean,
): number | null {
  if (!fresh && current !== null && current < 10) {
    const joined = current * 10 + digit;
    if (joined <= MAX_COUNT) return joined;
  }
  return digit === 0 ? current : digit;
}

/** Typed moves checked on the cube model: taken only when they make the cross. */
export type OwnCheck =
  | { ok: true; moves: string[]; count: number }
  | { ok: false; why: "empty" | "notMoves" }
  | { ok: false; why: "noCross"; edges: number; turn: number };

export function checkOwnCross(held: string, text: string): OwnCheck {
  if (!text.trim()) return { ok: false, why: "empty" };
  const checked = checkSolution(held, text);
  if (!checked.moves) return { ok: false, why: "notMoves" };
  if (!checked.cross)
    return {
      ok: false,
      why: "noCross",
      edges: checked.edges,
      turn: checked.turn,
    };
  return { ok: true, moves: checked.moves, count: checked.count };
}
