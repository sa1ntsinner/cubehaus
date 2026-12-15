import { crossLengths } from "../trainers/log";
import { dayOfMs, inMinutes, tallyKey, type Work } from "./model";

/**
 * What the goals are counted from, as `Store.goals` reads it for a span of days. Every
 * count is derived on reading; nothing is entered by hand.
 */
export type GoalSource = {
  /** `inspectionMs`: how long inspection ran; null or absent where none was kept. */
  solves: readonly {
    at: number;
    event: string;
    inspectionMs?: number | null;
  }[];
  attempts: readonly TrainerRow[];
  cases: readonly { setId: string; at: number }[];
  /** Active ms by day; null while the activity record is off. */
  active: readonly { day: string; ms: number }[] | null;
  /**
   * Active ms by day, section and puzzle (the activity record's screens), for goals in
   * minutes; null while the record is off, absent where not read.
   */
  screens?:
    | readonly {
        day: string;
        section: string;
        event: string | null;
        ms: number;
      }[]
    | null;
  /** Competition runs finished, by day (competition-runs.ts); none where not read. */
  competition?: readonly { day: string; count: number }[];
};
export type TrainerRow = {
  setId: string;
  caseId: string;
  /** `scramble` when set up on a real cube from a scramble, `picture` when shown drawn. */
  mode: string;
  missed: boolean;
  grade: string;
  at: number;
  /** Cross only (`tr-cross`): what the row keeps of the lengths (log.ts). */
  scramble?: string | null;
};

/** A day's counts by what they count (model.ts `tallyKey`). */
export type Tally = ReadonlyMap<string, number>;

/**
 * The algorithm set a trainer row is a clean drill on the real cube of, or null: the one
 * place that reading lives. A drill keeps one row per attempt in `trainer_attempt` under
 * the set's own id (`pll`, `oll`, `coll`, `f2l-left` …); one set up on the cube from a
 * scramble has `mode` `scramble`, one shown as a picture `picture`, and `missed` is set
 * when the person marked it missed. The trainers' own rows are under `tr-…` (log.ts), the
 * recognition rounds `tr-pll` and `tr-oll` among them: none of those is a drill.
 */
export function drillSuccess(row: TrainerRow): string | null {
  if (row.setId.startsWith("tr-") || row.mode !== "scramble" || row.missed)
    return null;
  return row.setId;
}

/**
 * A span's drills of one set on the real cube (`from` inclusive, `to` exclusive): every
 * attempt set up from a scramble, and those of them not missed (`clean`, what a goal
 * counts). The same rule as `drillSuccess`, in the shape the drill itself reads; the
 * only copy (drill-session.ts once had its own).
 */
export function drillsOn(
  attempts: readonly Pick<TrainerRow, "setId" | "mode" | "missed" | "at">[],
  setId: string,
  from: number,
  to: number,
): { attempts: number; clean: number } {
  let count = 0;
  let clean = 0;
  for (const attempt of attempts) {
    if (attempt.setId !== setId || attempt.mode !== "scramble") continue;
    if (attempt.at < from || attempt.at >= to) continue;
    count++;
    if (!attempt.missed) clean++;
  }
  return { attempts: count, clean };
}

/** What one trainer row counts towards: only work that went right (log.ts says how). */
export function attemptKeys(row: TrainerRow): string[] {
  switch (row.setId) {
    case "tr-cross": {
      // The cross made; with the pair asked for (`pair-…`), both made is `good`.
      const made = row.missed
        ? []
        : row.caseId.startsWith("pair-") && row.grade === "good"
          ? ["cross", "cross-pair"]
          : ["cross"];
      // The plan's length, where the person gave theirs: one more with it, and one more
      // within the shortest + 1.
      const { optimum, own } = crossLengths({
        setId: row.setId,
        scramble: row.scramble ?? null,
      });
      if (optimum === null || own === null) return made;
      return own <= optimum + 1
        ? [...made, "cross-plan-n", "cross-plan-in"]
        : [...made, "cross-plan-n"];
    }
    case "tr-xcross":
      return row.missed ? [] : ["xcross"];
    case "tr-pair":
      // The place and, where it was asked, the way it faces: `good`.
      return row.grade === "good" ? ["pair"] : [];
    case "tr-slow":
      // Every saved run (a run ended with Esc is not kept).
      return ["slow"];
    case "tr-pll":
      return row.missed ? [] : ["look-pll"];
    case "tr-oll":
      return row.missed ? [] : ["look-oll"];
    default: {
      const set = drillSuccess(row);
      return set === null ? [] : [`drill:${set}`];
    }
  }
}

/** Counts by local day (`dayOf`, local midnight by default), then by what they count. */
export function tallies(
  source: GoalSource,
  dayOf: (ms: number) => string = dayOfMs,
): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  const inspections = new Map<string, number[]>();
  const bump = (day: string, key: string, by = 1) => {
    let tally = out.get(day);
    if (!tally) {
      tally = new Map();
      out.set(day, tally);
    }
    tally.set(key, (tally.get(key) ?? 0) + by);
  };
  for (const solve of source.solves) {
    const day = dayOf(solve.at);
    bump(day, "solves:*");
    bump(day, `solves:${solve.event}`);
    if (typeof solve.inspectionMs === "number") {
      const list = inspections.get(day);
      if (list) list.push(solve.inspectionMs);
      else inspections.set(day, [solve.inspectionMs]);
    }
  }
  for (const [day, list] of inspections) {
    bump(day, "inspection-n", list.length);
    bump(day, "inspection-median", medianOf(list) ?? 0);
  }
  for (const row of source.attempts) {
    const day = dayOf(row.at);
    for (const key of attemptKeys(row)) bump(day, key);
  }
  for (const added of source.cases) bump(dayOf(added.at), "cases");
  if (source.active)
    for (const { day, ms } of source.active) bump(day, "minutes-ms", ms);
  // A screen's time for a goal in minutes (model.ts `tallyKey`), the timer's by puzzle too.
  for (const { day, section, event, ms } of source.screens ?? []) {
    bump(day, `min:${section}`, ms);
    if (section === "timer" && event) bump(day, `min:timer:${event}`, ms);
  }
  for (const { day, count } of source.competition ?? [])
    bump(day, "competition", count);
  return out;
}

/**
 * What a goal reached in a day's tally. Minutes are whole minutes of active time; the
 * cross plan's length is the share in whole percent (66 for two of three); inspection is
 * the day's median inspection in whole seconds (0 with none measured), so it is reached
 * when the median is at least the target.
 */
export function doneOf(goal: Work, tally: Tally | undefined): number {
  if (!tally) return 0;
  if (goal.kind === "minutes")
    return Math.floor((tally.get("minutes-ms") ?? 0) / 60_000);
  if (inMinutes(goal))
    return Math.floor((tally.get(tallyKey(goal)) ?? 0) / 60_000);
  if (goal.kind === "cross-plan") {
    const n = tally.get("cross-plan-n") ?? 0;
    return n > 0
      ? Math.floor(((tally.get("cross-plan-in") ?? 0) * 100) / n)
      : 0;
  }
  if (goal.kind === "inspection")
    return (tally.get("inspection-n") ?? 0) > 0
      ? Math.floor((tally.get("inspection-median") ?? 0) / 1000)
      : 0;
  return tally.get(tallyKey(goal)) ?? 0;
}

/** How many of a day's solves kept an inspection length. */
export const measuredOf = (tally: Tally | undefined) =>
  tally?.get("inspection-n") ?? 0;

/** The middle value (the mean of the two middle ones for an even count); null for none. */
export function medianOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

/**
 * The inspection goal's figures for a day: the solves with an inspection length, their
 * median, and the share inspected no shorter than `targetS` seconds (8.00 s keeps 8,
 * 7.99 does not). Solves without a length (inspection off, typed, imported, made before
 * lengths were kept) are not in them.
 */
export function inspectionFigures(
  values: readonly number[],
  targetS: number,
): { count: number; medianMs: number | null; share: number | null } {
  const count = values.length;
  if (count === 0) return { count, medianMs: null, share: null };
  const met = values.filter((ms) => ms >= targetS * 1000).length;
  return { count, medianMs: medianOf(values), share: met / count };
}
