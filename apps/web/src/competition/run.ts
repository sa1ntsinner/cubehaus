import {
  countedMs,
  EVENTS,
  type EventId,
  formatTime,
  inspectionPenalty,
  isEventId,
  nextPlus2,
} from "@cubehaus/core";
import { statOf } from "@cubehaus/stats";
import type { CallMode } from "../calls";
import { localDayKey } from "../day";

/**
 * A competition run (DESIGN.md section 14e): five rounds of an average of five, as at a
 * competition. It is one record from start to end, kept apart from the sessions as one
 * synced setting (`competition.run.<id>`, docs/data-format.md), so its solves never
 * count in a session's statistics, records or the day's solves. Everything here is pure:
 * the screen asks it what comes next and stores what it hands back.
 *
 * The course: each solve has its scramble, drawn ahead and kept in the record, so a run
 * resumed after a reload shows the same ones. A solve is timed once; nothing is deleted
 * or solved again. After it the person may declare a penalty on it, +2 or DNF as a judge
 * would give, until the next attempt begins (in a round's pause, until the next round).
 * After every fifth solve the round pauses; the fifth round's pause leads to the end.
 * An attempt begun (inspection started) and not finished, because the screen was left,
 * counts as a DNF when the run is taken up again: no scramble is solved twice. A run
 * can be abandoned at any time; abandoned or unfinished, it is never shown as a result.
 */

export const ROUNDS = 5;
export const PER_ROUND = 5;
export const TOTAL = ROUNDS * PER_ROUND;
export const RUN_PREFIX = "competition.run.";
export const runKey = (id: string) => `${RUN_PREFIX}${id}`;

/** The events whose rounds are an average of five, in WCA order (3×3 first). */
export const COMPETITION_EVENTS: readonly EventId[] = EVENTS.filter(
  (event) =>
    event.format === "ao5" &&
    event.kind === "time" &&
    event.inspectionMs !== null,
).map((event) => event.id);

export type RunSolve = {
  /** The measured time, without penalties: the difference of two input timestamps. */
  timeMs: number;
  /** +2s, the inspection's and the judge's together, as on the timer. */
  plus2: number;
  dnf: boolean;
  inspectionMs: number | null;
  startedAt: number;
  /** An attempt the screen was left in the middle of: a DNF no one can take back. */
  left?: true;
};

export type Stage = "solving" | "pause" | "done" | "abandoned";

export type Run = {
  id: string;
  event: EventId;
  startedAt: number;
  /** Drawn ahead, at most 25: the scramble of solve i is `scrambles[i]`. */
  scrambles: string[];
  solves: RunSolve[];
  stage: Stage;
  /** An attempt of the next solve is under way (inspection started). */
  begun: boolean;
  /** When the run was done or abandoned. */
  endedAt: number | null;
};

export function createRun(id: string, event: EventId, now: number): Run {
  return {
    id,
    event,
    startedAt: now,
    scrambles: [],
    solves: [],
    stage: "solving",
    begun: false,
    endedAt: null,
  };
}

const live = (run: Run) => run.stage === "solving" || run.stage === "pause";

/** Where the run stands: the round, the solve in it (5 in a pause), and the solve's place. */
export function placeOf(run: Run): {
  round: number;
  solve: number;
  index: number;
} {
  const index = run.solves.length;
  if (run.stage !== "solving" && index > 0)
    return {
      round: Math.floor((index - 1) / PER_ROUND),
      solve: ((index - 1) % PER_ROUND) + 1,
      index,
    };
  return {
    round: Math.floor(index / PER_ROUND),
    solve: index % PER_ROUND,
    index,
  };
}

/** The scramble of the solve to come, once it is drawn; none in a pause or after. */
export function scrambleNow(run: Run): string | null {
  if (run.stage !== "solving") return null;
  return run.scrambles[run.solves.length] ?? null;
}

export function addScramble(run: Run, scramble: string): Run {
  if (!live(run) || run.scrambles.length >= TOTAL) return run;
  return { ...run, scrambles: [...run.scrambles, scramble] };
}

/** Inspection of the next solve has started: from here it is that solve's attempt. */
export function begin(run: Run): Run {
  if (run.stage !== "solving" || run.begun || scrambleNow(run) === null)
    return run;
  return { ...run, begun: true };
}

/** A timed solve: the next one, on its scramble. A fifth of a round pauses the run. */
export function record(run: Run, solve: RunSolve): Run {
  if (run.stage !== "solving" || scrambleNow(run) === null) return run;
  const solves = [...run.solves, solve];
  return {
    ...run,
    solves,
    begun: false,
    stage: solves.length % PER_ROUND === 0 ? "pause" : "solving",
  };
}

/** Whether the newest solve still takes a penalty: until the next attempt begins. */
export function penaltyOpen(run: Run): boolean {
  const last = run.solves.at(-1);
  return (
    live(run) &&
    !run.begun &&
    last !== undefined &&
    !last.left &&
    // A new round has begun once its pause is left: the last round's solves are closed.
    (run.stage === "pause" || run.solves.length % PER_ROUND !== 0)
  );
}

/**
 * The judge's call on the newest solve: `plus2` adds a +2 of its own or takes it away
 * again, `dnf` sets or clears DNF, as the timer's keys do; what inspection gave stays.
 */
export function declare(run: Run, kind: "plus2" | "dnf"): Run {
  const last = run.solves.at(-1);
  if (!last || !penaltyOpen(run)) return run;
  const auto = inspectionPenalty(last.inspectionMs);
  if (kind === "dnf" && auto.dnf) return run;
  const changed: RunSolve =
    kind === "plus2"
      ? { ...last, plus2: nextPlus2(last) }
      : { ...last, dnf: !last.dnf };
  return { ...run, solves: [...run.solves.slice(0, -1), changed] };
}

/** From a round's pause: the next round, or after the fifth, the end. */
export function nextRound(run: Run, now: number): Run {
  if (run.stage !== "pause") return run;
  return run.solves.length >= TOTAL
    ? { ...run, stage: "done", endedAt: now }
    : { ...run, stage: "solving" };
}

export function abandon(run: Run, now: number): Run {
  if (!live(run)) return run;
  return { ...run, stage: "abandoned", begun: false, endedAt: now };
}

/** A stored run taken up again: an attempt that was under way is a DNF. */
export function resume(run: Run): Run {
  if (!run.begun || run.stage !== "solving") return { ...run, begun: false };
  return record(run, {
    timeMs: 0,
    plus2: 0,
    dnf: true,
    inspectionMs: null,
    startedAt: run.endedAt ?? run.startedAt,
    left: true,
  });
}

/** A solve as the file writes it: `12.34`, `14.34+`, `DNF`. */
export function resultText(solve: RunSolve, precision: 2 | 3 = 2): string {
  if (solve.dnf) return "DNF";
  const text = formatTime(solve.timeMs + 2000 * solve.plus2, { precision });
  return solve.plus2 > 0 ? `${text}+` : text;
}

/** A competition has the judge's calls: the person's own sound, or the voice when off. */
export const callMode = (chosen: CallMode): CallMode =>
  chosen === "off" ? "voice" : chosen;

/** A solve as it counts: DNF as Infinity, else its time with +2s at the precision shown. */
export function countOf(solve: RunSolve, precision: 2 | 3 = 2): number {
  return solve.dnf
    ? Infinity
    : countedMs(solve.timeMs + 2000 * solve.plus2, precision);
}

/**
 * The WCA average of five: the best and the worst dropped, the mean of the middle three;
 * a DNF is the worst, two make the average DNF. NaN for fewer than five.
 */
export function roundAverage(
  solves: readonly RunSolve[],
  precision: 2 | 3 = 2,
): number {
  if (solves.length < PER_ROUND) return Number.NaN;
  return statOf(
    solves.slice(0, PER_ROUND).map((solve) => countOf(solve, precision)),
    { kind: "ao", n: PER_ROUND },
  );
}

/** An average as it is shown and counted: rounded half up at the precision on show. */
function shown(ms: number, precision: 2 | 3): number {
  if (!Number.isFinite(ms)) return ms;
  const unit = ms >= 600_000 ? 1000 : precision === 3 ? 1 : 10;
  return Math.round(Number((ms / unit).toPrecision(12))) * unit;
}

export type RunSummary = {
  /** Each finished round's average, as shown. */
  averages: number[];
  /** The mean of the five, DNF if one of them is; NaN until all five are there. */
  mean: number;
  /** The worst solve of the run (a DNF first), the earliest of equals. */
  worst: { index: number; round: number; value: number } | null;
};

export function summaryOf(run: Run, precision: 2 | 3 = 2): RunSummary {
  const averages: number[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    const solves = run.solves.slice(round * PER_ROUND, (round + 1) * PER_ROUND);
    if (solves.length < PER_ROUND) break;
    averages.push(shown(roundAverage(solves, precision), precision));
  }
  const mean =
    averages.length < ROUNDS
      ? Number.NaN
      : averages.some((value) => value === Infinity)
        ? Infinity
        : averages.reduce((sum, value) => sum + value, 0) / ROUNDS;
  let worst: RunSummary["worst"] = null;
  run.solves.forEach((solve, index) => {
    const value = countOf(solve, precision);
    if (worst === null || value > worst.value)
      worst = { index, round: Math.floor(index / PER_ROUND), value };
  });
  return { averages, mean, worst };
}

/** The runs finished on local day `day` (`YYYY-MM-DD`), for a goal that counts them. */
export function finishedOn(
  runs: readonly Run[],
  day: string,
  timeZone?: string,
): Run[] {
  return runs.filter(
    (run) =>
      run.stage === "done" &&
      run.endedAt !== null &&
      localDayKey(run.endedAt, timeZone) === day,
  );
}

export const runText = (run: Run) => JSON.stringify({ v: 1, ...run });

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const STAGES: readonly Stage[] = ["solving", "pause", "done", "abandoned"];

function solveOf(value: unknown): RunSolve | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (
    !isCount(v.timeMs) ||
    !isCount(v.plus2) ||
    typeof v.dnf !== "boolean" ||
    !(v.inspectionMs === null || isCount(v.inspectionMs)) ||
    !isCount(v.startedAt)
  )
    return null;
  return {
    timeMs: v.timeMs,
    plus2: v.plus2,
    dnf: v.dnf,
    inspectionMs: v.inspectionMs,
    startedAt: v.startedAt,
    ...(v.left === true ? { left: true as const } : {}),
  };
}

/** A stored run, or null for anything that is not one this version can trust. */
export function parseRun(text: string | null | undefined): Run | null {
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (
    v.v !== 1 ||
    typeof v.id !== "string" ||
    typeof v.event !== "string" ||
    !isEventId(v.event) ||
    !COMPETITION_EVENTS.includes(v.event) ||
    !isCount(v.startedAt) ||
    !Array.isArray(v.scrambles) ||
    v.scrambles.length > TOTAL ||
    !v.scrambles.every((each) => typeof each === "string") ||
    !Array.isArray(v.solves) ||
    v.solves.length > v.scrambles.length ||
    typeof v.stage !== "string" ||
    !STAGES.includes(v.stage as Stage) ||
    typeof v.begun !== "boolean" ||
    !(v.endedAt === null || isCount(v.endedAt))
  )
    return null;
  const solves = v.solves.map(solveOf);
  if (solves.some((solve) => solve === null)) return null;
  return {
    id: v.id,
    event: v.event,
    startedAt: v.startedAt,
    scrambles: v.scrambles as string[],
    solves: solves as RunSolve[],
    stage: v.stage as Stage,
    begun: v.begun,
    endedAt: v.endedAt,
  };
}
