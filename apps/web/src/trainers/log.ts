import { newId } from "@cubehaus/core";
import type { TrainerAttempt } from "@cubehaus/storage";
import { formatRate } from "./metronome";
import { STEADY_TICKS, ticksIn } from "./slow-coach";

/**
 * What the trainers keep: one row per attempt in the algorithm trainer's own table
 * (`trainer_attempt`), under set names of their own, so the rows are in the backup and
 * sync with the rest and nothing new is stored. The columns are read as follows.
 *
 * - `tr-cross`: `caseId` the level, after `pair-` when the pair was asked for too;
 *   `scramble` the scramble, then after ` // ` the shortest cross's length, then after
 *   ` // ` the shortest xcross's; `recogMs` the planning time, `execMs` the time the
 *   cross took without looking; `grade` is `good` with all asked for solved, `hard` with
 *   the cross and not the pair, `again` without the cross.
 * - `tr-xcross`: `caseId` the level; `scramble` the scramble, then after ` // ` the
 *   solution typed (empty when the person solved on a real cube and said how it went),
 *   then after ` // ` the shortest xcross's length, then after ` // ` the inspection in
 *   seconds as for `tr-cross` (`8` for Worth it?'s own clock); `recogMs` the planning time.
 * - `tr-pair`: `caseId` the level, `scramble` the scramble and, after ` // `, the cross,
 *   `recogMs` the time to answer; `grade` is `good` with place and orientation right,
 *   `hard` with the place right alone, `again` otherwise.
 * - `tr-pll`, `tr-oll`: `caseId` the case shown, `auf` the angle it was shown at (the
 *   U turns its picture in Algorithms is turned by; docs/data-format.md),
 *   `recogMs` the time to name it; on a wrong answer `scramble` is the id of the case
 *   picked (null on a right one, and on rows from before 2026-12-07), so the trainer
 *   knows which cases the person takes for which.
 * - `tr-slow`: `caseId` the rate in turns per second (`3`, `2.5`), `scramble` the
 *   scramble, `recogMs` the inspection (null without one), `execMs` the run from the
 *   release to the stop; the ticks it took follow from the two (slow-coach.ts `ticksIn`).
 *   `missed` and `grade` `again` mean the run took more than 70 ticks.
 * `execMs` is 0 everywhere else (nothing is executed) and `missed` is a wrong answer. `auf`
 * is a U turn and nothing else: the table takes 0 to 3 only.
 */
export const LOG = {
  cross: "tr-cross",
  xcross: "tr-xcross",
  pair: "tr-pair",
  pll: "tr-pll",
  oll: "tr-oll",
  slow: "tr-slow",
} as const;
export type LogSet = (typeof LOG)[keyof typeof LOG];

const row = (
  setId: LogSet,
  fields: Pick<
    TrainerAttempt,
    "caseId" | "mode" | "auf" | "scramble" | "recogMs" | "missed" | "grade"
  >,
  at: number,
): TrainerAttempt => ({ id: newId(), setId, execMs: 0, at, ...fields });

export function xcrossAttempt(
  entry: {
    level: string;
    scramble: string;
    /** The solution typed and checked, when there was one. */
    solution: readonly string[] | null;
    best: number;
    planMs: number;
    solved: boolean;
    /** The inspection in seconds, `0` for no limit. */
    limit: string;
  },
  at: number,
): TrainerAttempt {
  return row(
    LOG.xcross,
    {
      caseId: entry.level,
      mode: "scramble",
      auf: 0,
      scramble: `${entry.scramble} // ${entry.solution?.join(" ") ?? ""} // ${entry.best} // ${entry.limit}`,
      recogMs: Math.round(entry.planMs),
      missed: !entry.solved,
      grade: entry.solved ? "good" : "again",
    },
    at,
  );
}

export function crossAttempt(
  entry: {
    /** The level, after `pair-` with the pair asked for. */
    caseId: string;
    scramble: string;
    cross: number;
    best: number;
    planMs: number;
    execMs: number;
    crossSolved: boolean;
    /** Null when the pair was not asked for. */
    pairSolved: boolean | null;
    /** The inspection in seconds, `0` for no limit. */
    limit: string;
  },
  at: number,
): TrainerAttempt {
  const all = entry.crossSolved && entry.pairSolved !== false;
  return {
    ...row(
      LOG.cross,
      {
        caseId: entry.caseId,
        mode: "scramble",
        auf: 0,
        scramble: `${entry.scramble} // ${entry.cross} // ${entry.best} // ${entry.limit}`,
        recogMs: Math.round(entry.planMs),
        missed: !entry.crossSolved,
        grade: all ? "good" : entry.crossSolved ? "hard" : "again",
      },
      at,
    ),
    execMs: Math.round(entry.execMs),
  };
}

export function pairAttempt(
  entry: {
    level: string;
    scramble: string;
    cross: readonly string[];
    ms: number;
    /** Every place asked for was right; with `full`, every orientation too. */
    placed: boolean;
    full: boolean;
  },
  at: number,
): TrainerAttempt {
  return row(
    LOG.pair,
    {
      caseId: entry.level,
      mode: "scramble",
      auf: 0,
      scramble: `${entry.scramble} // ${entry.cross.join(" ")}`,
      recogMs: Math.round(entry.ms),
      missed: !entry.placed,
      grade: !entry.placed ? "again" : entry.full ? "good" : "hard",
    },
    at,
  );
}

export function lookAttempt(
  set: "pll" | "oll",
  entry: {
    caseId: string;
    auf: number;
    ms: number;
    wrong: boolean;
    /** The case picked, kept on a wrong answer. */
    chose?: string;
  },
  at: number,
): TrainerAttempt {
  return row(
    LOG[set],
    {
      caseId: entry.caseId,
      mode: "picture",
      auf: entry.auf,
      scramble: entry.wrong ? (entry.chose ?? null) : null,
      recogMs: Math.round(entry.ms),
      missed: entry.wrong,
      grade: entry.wrong ? "again" : "good",
    },
    at,
  );
}

export function slowAttempt(
  entry: {
    rate: number;
    scramble: string;
    runMs: number;
    inspectionMs: number | null;
  },
  at: number,
): TrainerAttempt {
  const steady = ticksIn(entry.runMs, entry.rate) <= STEADY_TICKS;
  return {
    ...row(
      LOG.slow,
      {
        caseId: formatRate(entry.rate),
        mode: "scramble",
        auf: 0,
        scramble: entry.scramble,
        recogMs:
          entry.inspectionMs === null ? null : Math.round(entry.inspectionMs),
        missed: !steady,
        grade: steady ? "good" : "again",
      },
      at,
    ),
    execMs: Math.round(entry.runMs),
  };
}

/** A PLL or OLL answer: the case shown, and the case picked when it was wrong. */
export function lookPick(attempt: TrainerAttempt): {
  caseId: string;
  chose: string | null;
} {
  return {
    caseId: attempt.caseId,
    chose: attempt.missed ? attempt.scramble : null,
  };
}

/** The turns typed in an xcross attempt, or null when it was solved on a real cube. */
export function typedTurns(attempt: TrainerAttempt): number | null {
  if (attempt.setId !== LOG.xcross) return null;
  const typed = attempt.scramble?.split(" // ")[1];
  return typed
    ? typed.split(/\s+/).filter((move) => move && !/^[xyz]/.test(move)).length
    : null;
}

/**
 * The inspection a cross or x-cross attempt was planned under, in seconds (`0` for no
 * limit); rows from before the choice had the official 15.
 */
export function inspectionOf(attempt: TrainerAttempt): string {
  return attempt.scramble?.split(" // ")[3] || "15";
}

/** The shortest xcross of an xcross attempt's scramble, in turns. */
export function shortestOf(attempt: TrainerAttempt): number | null {
  const best = Number(attempt.scramble?.split(" // ")[2]);
  return Number.isInteger(best) && best > 0 ? best : null;
}

/** A run of attempts in a few figures. */
export type Figures = {
  count: number;
  /** The share that were right, 0 to 1. */
  rate: number;
  /** The median time of the right ones, in ms; null with none. */
  ms: number | null;
  /** The median time the right ones took to make, in ms; null with none made. */
  execMs: number | null;
  /** Xcross: the mean turns over the shortest, over solutions typed and right. */
  extra: number | null;
  /** Pair: the share right with the orientation too. */
  full: number | null;
};

export const WINDOW = 20;

function figures(attempts: readonly TrainerAttempt[]): Figures | null {
  if (attempts.length === 0) return null;
  const right = attempts.filter((attempt) => !attempt.missed);
  const times = right
    .map((attempt) => attempt.recogMs)
    .filter((ms): ms is number => ms !== null)
    .sort((a, b) => a - b);
  const over = right
    .map((attempt) => {
      const typed = typedTurns(attempt);
      const best = shortestOf(attempt);
      return typed === null || best === null ? null : typed - best;
    })
    .filter((value): value is number => value !== null);
  const mid = times.length >> 1;
  const made = right
    .map((attempt) => attempt.execMs)
    .filter((ms) => ms > 0)
    .sort((a, b) => a - b);
  const half = made.length >> 1;
  return {
    count: attempts.length,
    rate: right.length / attempts.length,
    ms:
      times.length === 0
        ? null
        : times.length % 2
          ? (times[mid] as number)
          : ((times[mid - 1] as number) + (times[mid] as number)) / 2,
    execMs:
      made.length === 0
        ? null
        : made.length % 2
          ? (made[half] as number)
          : ((made[half - 1] as number) + (made[half] as number)) / 2,
    extra:
      over.length === 0
        ? null
        : over.reduce((sum, value) => sum + value, 0) / over.length,
    full:
      attempts.filter((attempt) => attempt.grade === "good").length /
      attempts.length,
  };
}

/**
 * How it is going: the last twenty attempts and the twenty before them, so a change is
 * seen without a chart. `caseId` narrows it to one level.
 */
export function progressOf(
  attempts: readonly TrainerAttempt[],
  caseId?: string,
): { recent: Figures | null; before: Figures | null } {
  const own =
    caseId === undefined
      ? attempts
      : attempts.filter((attempt) => attempt.caseId === caseId);
  return {
    recent: figures(own.slice(-WINDOW)),
    before: figures(own.slice(-2 * WINDOW, -WINDOW)),
  };
}
