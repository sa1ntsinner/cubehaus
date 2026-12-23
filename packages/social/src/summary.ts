/**
 * What a public profile shows of a person's solving: a small document their own device
 * makes from their solves and sends when it changes. The server keeps it as it came
 * (checked, never computed) and hands it to whoever opens the profile, so it never needs
 * the solves themselves.
 */
import { aboutTimes, eventLabels, knownAchievement } from "./achievements";

/** A puzzle's bests in milliseconds (moves × 1000 for Fewest Moves); null where none. */
export type Bests = {
  e: string;
  s: number | null;
  a5: number | null;
  a12: number | null;
  a100: number | null;
};

/** The newest personal best: the puzzle, which figure, its value and when. */
export type NewestBest = {
  e: string;
  k: "s" | "a5" | "a12" | "a100";
  v: number;
  at: number;
};

export type Summary = {
  v: 1;
  /** Minutes east of UTC on the owner's clock, so a viewer knows the owner's today. */
  off: number;
  /** Days in the run that was going on `last`, and the day it last grew. */
  streak: number;
  last: string | null;
  /** The longest run ever. */
  longest: number;
  /** Solves counted, on every puzzle. */
  solves: number;
  /**
   * The year of practice days: one digit a day, 0 (none) to 4 (most), the last digit the
   * day `end`.
   */
  cal: string;
  end: string;
  /** Earned achievements: `[id, moment or 0]`. */
  ach: [string, number][];
  bests: Bests[];
  pb: NewestBest | null;
};

export const CAL_DAYS = 371;
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const stats = ["s", "a5", "a12", "a100"] as const;

const count = (value: unknown, max: number): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= max;
const moment = (value: unknown) => count(value, 4_102_444_800_000);
const result = (value: unknown) => value === null || count(value, 86_400_000);
function day(value: unknown): value is string {
  if (typeof value !== "string" || !dayPattern.test(value)) return false;
  const date = new Date(value);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

/** The summary as the server keeps it, or null when anything in it is not as it must be. */
export function checkedSummary(value: unknown): Summary | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (input.v !== 1) return null;
  if (
    typeof input.off !== "number" ||
    !Number.isInteger(input.off) ||
    Math.abs(input.off) > 14 * 60
  )
    return null;
  if (!count(input.streak, 100_000) || !count(input.longest, 100_000))
    return null;
  if (input.last !== null && !day(input.last)) return null;
  if (!count(input.solves, 100_000_000)) return null;
  if (
    typeof input.cal !== "string" ||
    !/^[0-4]*$/.test(input.cal) ||
    input.cal.length > CAL_DAYS ||
    !day(input.end)
  )
    return null;
  if (!Array.isArray(input.ach) || input.ach.length > 200) return null;
  const ach: [string, number][] = [];
  const seen = new Set<string>();
  for (const item of input.ach as unknown[]) {
    if (!Array.isArray(item) || item.length !== 2) return null;
    const [id, at] = item as unknown[];
    if (typeof id !== "string" || !moment(at)) return null;
    // An id from a newer version is left out, not refused: old servers keep working.
    if (!knownAchievement(id) || seen.has(id)) continue;
    seen.add(id);
    ach.push([id, at as number]);
  }
  if (!Array.isArray(input.bests) || input.bests.length > 30) return null;
  const bests: Bests[] = [];
  const events = new Set<string>();
  for (const item of input.bests as unknown[]) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    if (
      typeof row.e !== "string" ||
      !Object.hasOwn(eventLabels, row.e) ||
      events.has(row.e)
    )
      return null;
    if (!stats.every((key) => result(row[key]))) return null;
    events.add(row.e);
    bests.push({
      e: row.e,
      s: row.s as number | null,
      a5: row.a5 as number | null,
      a12: row.a12 as number | null,
      a100: row.a100 as number | null,
    });
  }
  let pb: NewestBest | null = null;
  if (input.pb !== null && input.pb !== undefined) {
    const row = input.pb as Record<string, unknown>;
    if (
      typeof row !== "object" ||
      typeof row.e !== "string" ||
      !Object.hasOwn(eventLabels, row.e) ||
      !stats.includes(row.k as (typeof stats)[number]) ||
      !count(row.v, 86_400_000) ||
      !moment(row.at)
    )
      return null;
    pb = {
      e: row.e,
      k: row.k as NewestBest["k"],
      v: row.v as number,
      at: row.at as number,
    };
  }
  return {
    v: 1,
    off: input.off,
    streak: input.streak,
    last: input.last as string | null,
    longest: input.longest,
    solves: input.solves,
    cal: input.cal,
    end: input.end as string,
    ach,
    bests,
    pb,
  };
}

/** The summary without anything that tells a time: for a profile that hides its times. */
export function withoutTimes(summary: Summary): Summary {
  return {
    ...summary,
    bests: [],
    pb: null,
    ach: summary.ach.filter(([id]) => !aboutTimes(id)),
  };
}

/**
 * A result as the timer writes it: 9.87, 1:02.34, from ten minutes whole seconds
 * (10:38, 1:02:03); moves for Fewest Moves.
 */
export function formatResult(event: string, ms: number, average = false) {
  if (event === "333fm")
    return average ? (ms / 1000).toFixed(2) : String(Math.round(ms / 1000));
  const centis = Math.floor(ms / 10);
  const fraction = String(centis % 100).padStart(2, "0");
  const seconds = Math.floor(centis / 100);
  if (seconds < 60) return `${seconds}.${fraction}`;
  const minutes = Math.floor(seconds / 60);
  const rest = String(seconds % 60).padStart(2, "0");
  if (minutes < 10) return `${minutes}:${rest}.${fraction}`;
  if (minutes < 60) return `${minutes}:${rest}`;
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${rest}`;
}
