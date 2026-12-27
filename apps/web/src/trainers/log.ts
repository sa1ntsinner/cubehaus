import { newId } from "@cubehaus/core";
import type { TrainerAttempt } from "@cubehaus/storage";
import { formatRate } from "./metronome";
import { type Beat, ticksIn, verdictOf, writeBeat } from "./slow-coach";

/**
 * What the trainers keep: one row per attempt in the algorithm trainer's own table
 * (`trainer_attempt`), under set names of their own, so the rows are in the backup and
 * sync with the rest and nothing new is stored. The columns are read as follows.
 *
 * - `tr-cross`: `caseId` the level, after `pair-` when the pair was asked for too;
 *   `scramble` the scramble, then after ` // ` the shortest cross's length, then after
 *   ` // ` the shortest xcross's, then after ` // ` the inspection in seconds, and from
 *   2026-12-10, when the person gave it, after ` // ` their own cross: its moves as typed
 *   and checked, or a bare count (cross-length.ts), and from 2026-12-16 after typed moves,
 *   after ` // `, the holding they were read from (`DL`: yellow on top, orange in front); `recogMs` the planning time, `execMs` the time the
 *   cross took without looking; `grade` is `good` with all asked for solved, `hard` with
 *   the cross and not the pair, `again` without the cross.
 * - `tr-xcross`: `caseId` the level; `scramble` the scramble, then after ` // ` the
 *   solution typed (empty when the person solved on a real cube and said how it went),
 *   then after ` // ` the shortest xcross's length, then after ` // ` the inspection in
 *   seconds as for `tr-cross` (`8` for Worth it?'s own clock), and from 2026-12-16 after a
 *   typed solution, after ` // `, the holding it was read from; `recogMs` the planning time.
 * - `tr-pair`: `caseId` the level, `scramble` the scramble and, after ` // `, the cross,
 *   `recogMs` the time to answer; `grade` is `good` with place and orientation right,
 *   `hard` with the place right alone, `again` otherwise.
 * - `tr-pll`, `tr-oll`: `caseId` the case shown, `auf` the angle it was shown at (the
 *   U turns its picture in Algorithms is turned by; docs/data-format.md),
 *   `recogMs` the time to name it; on a wrong answer `scramble` is the id of the case
 *   picked (null on a right one, and on rows from before 2026-12-07), so the trainer
 *   knows which cases the person takes for which. A PLL answer given in a training group
 *   (from 2026-12-08) adds ` // ` and the group's id after it (`pll-rb // lights-block`,
 *   ` // epll` on a right one); an answer in All has none.
 * - `tr-slow`: `caseId` the rate in turns per second (`3`, `2.5`), `scramble` the
 *   scramble, `recogMs` the inspection (null without one), `execMs` the run from the
 *   release to the stop; the ticks it took follow from the two (slow-coach.ts `ticksIn`).
 *   With a smart cube ` // ` and four numbers follow the scramble: the turns made, the
 *   stops (a beat or more with no turn), the longest of them in ms and the beats that
 *   passed with no turn (left out on rows from before 2026-12-25). `missed` and `grade`
 *   `again` mean the beat was not kept (slow-coach.ts `verdictOf`).
 * - `tr-pll-attack`, `tr-oll-attack` (from 2026-12-15): a time attack (time-attack.ts):
 *   `caseId` the pace and the order (`all/order`, `one/shuffle`; OLL one by one only),
 *   `scramble` the cases' names without their spaces (`Aa`, `OLL21`) in the order done
 *   and, one by one, after ` // ` each case's time in ms; `execMs` the whole run.
 * - `tr-pll-predict` (from 2026-12-15): PLL prediction (prediction.ts): `caseId` the OLL case
 *   shown (its edges oriented), `auf` the U turns between its OLL and the PLL that
 *   follows, `scramble` that PLL's id, then after ` // ` the answer given (`solved`,
 *   `lights` or `none`: what the corners show after the OLL), then after ` // ` the OLL
 *   moves the person was shown; `recogMs` the time to answer.
 * - `tr-f2l` (from 2026-12-16): the F2L trainer's parts on the algorithm base (F2l.tsx):
 *   `caseId` the part and what was asked, after a colon (`first:3` the order of three open
 *   pairs, `free:f2l-0120`, `keyhole:f2l-0120`, `pseudo:FR`); `scramble` the position's
 *   moves from a solved cube, then after ` // ` the slots that were open, then after
 *   ` // ` the slot picked (the order only) and after ` // ` the estimated seconds lost
 *   against the best; `recogMs` the time to answer; `grade` `good` for the best (and for
 *   the parts that only show an answer), `hard` near it, `again` slower or out of time.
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
  /** A PLL time attack (time-attack.ts `attackAttempt`). */
  pllAttack: "tr-pll-attack",
  /** An OLL time attack, kept as PLL's is. */
  ollAttack: "tr-oll-attack",
  /** PLL prediction from the OLL before it (prediction.ts). */
  pllPredict: "tr-pll-predict",
  /** The F2L trainer's own parts (F2l.tsx `f2lAttempt`). */
  f2lParts: "tr-f2l",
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
    /** The holding the typed solution was read from (2026-12-16). */
    holding?: string | null;
    best: number;
    /** Null where the scramble was finished out of the cube's reach. */
    planMs: number | null;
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
      scramble: `${entry.scramble} // ${entry.solution?.join(" ") ?? ""} // ${entry.best} // ${entry.limit}${entry.solution?.length && entry.holding ? ` // ${entry.holding}` : ""}`,
      recogMs: entry.planMs === null ? null : Math.round(entry.planMs),
      missed: !entry.solved,
      grade: entry.solved ? "good" : "again",
    },
    at,
  );
}

/**
 * The length of the person's own cross: a count, and the moves when they were typed, with
 * the holding they were read from (top then front, `holding.ts`) when it is known.
 */
export type OwnCross = {
  count: number;
  moves: readonly string[] | null;
  holding?: string | null;
};

export function crossAttempt(
  entry: {
    /** The level, after `pair-` with the pair asked for. */
    caseId: string;
    scramble: string;
    cross: number;
    best: number;
    /** Null where the scramble was finished out of the cube's reach. */
    planMs: number | null;
    execMs: number;
    crossSolved: boolean;
    /** Null when the pair was not asked for. */
    pairSolved: boolean | null;
    /** The inspection in seconds, `0` for no limit. */
    limit: string;
    /** The person's own cross, when they gave it. */
    own?: OwnCross | null;
  },
  at: number,
): TrainerAttempt {
  // Typed moves keep the holding they were read from as a sixth part (2026-12-16).
  const typed = entry.own?.moves?.length ? entry.own.moves.join(" ") : null;
  const own = !entry.own
    ? ""
    : typed
      ? ` // ${typed}${entry.own.holding ? ` // ${entry.own.holding}` : ""}`
      : ` // ${entry.own.count}`;
  const all = entry.crossSolved && entry.pairSolved !== false;
  return {
    ...row(
      LOG.cross,
      {
        caseId: entry.caseId,
        mode: "scramble",
        auf: 0,
        scramble: `${entry.scramble} // ${entry.cross} // ${entry.best} // ${entry.limit}${own}`,
        recogMs: entry.planMs === null ? null : Math.round(entry.planMs),
        missed: !entry.crossSolved,
        grade: all ? "good" : entry.crossSolved ? "hard" : "again",
      },
      at,
    ),
    execMs: Math.round(entry.execMs),
  };
}

export function f2lAttempt(
  entry: {
    part: "first" | "free" | "keyhole" | "pseudo" | "cases";
    asked: string;
    setup: string;
    open: readonly string[];
    picked?: string | undefined;
    lost?: number | undefined;
    ms: number;
    grade: "good" | "hard" | "again";
  },
  at: number,
): TrainerAttempt {
  const tail =
    entry.picked === undefined
      ? ""
      : ` // ${entry.picked} // ${(entry.lost ?? 0).toFixed(2)}`;
  return row(
    LOG.f2lParts,
    {
      caseId: `${entry.part}:${entry.asked}`,
      mode: "scramble",
      auf: 0,
      scramble: `${entry.setup} // ${entry.open.join(" ")}${tail}`,
      recogMs: Math.round(entry.ms),
      missed: entry.grade === "again",
      grade: entry.grade,
    },
    at,
  );
}

/** An F2L order attempt as its position and verdict; null for another row. */
export function f2lOrderOf(attempt: TrainerAttempt) {
  if (attempt.setId !== LOG.f2lParts || !attempt.caseId.startsWith("first:"))
    return null;
  const [setup = "", open = "", picked = "", lost = "0"] = (
    attempt.scramble ?? ""
  ).split(" // ");
  return {
    setup,
    open: open.split(" ").filter(Boolean),
    picked,
    lost: Number(lost),
    grade: attempt.grade,
    at: attempt.at,
  };
}

type F2lOrder = NonNullable<ReturnType<typeof f2lOrderOf>>;
/**
 * The positions to ask again, each once: missed, and not answered with the best pair
 * since. A right answer before the miss does not count, and the position asked last is
 * left out: its answer is still in sight.
 */
export function missedOrders(rows: readonly F2lOrder[]): F2lOrder[] {
  const inOrder = [...rows].sort((a, b) => a.at - b.at);
  const open = new Map<string, F2lOrder>();
  for (const row of inOrder) {
    if (row.grade === "again") open.set(row.setup, row);
    else if (row.grade === "good") open.delete(row.setup);
  }
  open.delete(inOrder.at(-1)?.setup ?? "");
  return [...open.values()];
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
    /** PLL: the training group the answer was given in; none in All. */
    group?: string | undefined;
  },
  at: number,
): TrainerAttempt {
  const chose = entry.wrong ? (entry.chose ?? null) : null;
  return row(
    LOG[set],
    {
      caseId: entry.caseId,
      mode: "picture",
      auf: entry.auf,
      scramble: entry.group ? `${chose ?? ""} // ${entry.group}` : chose,
      recogMs: Math.round(entry.ms),
      missed: entry.wrong,
      grade: entry.wrong ? "again" : "good",
    },
    at,
  );
}

export function predictAttempt(
  entry: {
    /** The OLL case shown. */
    caseId: string;
    /** The PLL case that follows it, and the U turns before that PLL. */
    pll: string;
    turns: number;
    /** The OLL moves shown with the case: the person's own for it. */
    moves: string;
    said: string;
    wrong: boolean;
    ms: number;
  },
  at: number,
): TrainerAttempt {
  return row(
    LOG.pllPredict,
    {
      caseId: entry.caseId,
      mode: "picture",
      auf: ((entry.turns % 4) + 4) % 4,
      scramble: `${entry.pll} // ${entry.said} // ${entry.moves}`,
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
    /** What a smart cube's turns say of the beat. */
    beat?: Beat | undefined;
  },
  at: number,
): TrainerAttempt {
  const ticks = ticksIn(entry.runMs, entry.rate);
  const verdict = verdictOf({ ticks, ...entry.beat });
  const steady = verdict === "kept" || verdict === "ahead";
  return {
    ...row(
      LOG.slow,
      {
        caseId: formatRate(entry.rate),
        mode: "scramble",
        auf: 0,
        scramble: entry.scramble + (entry.beat ? writeBeat(entry.beat) : ""),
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

/** A turn of the whole cube is not a move. */
const turnsIn = (moves: readonly string[]) =>
  moves.filter((move) => !/^[xyz]/.test(move)).length;

/**
 * The shortest cross and the person's own of a cross attempt (cross-length.ts); null where not
 * known. Here, beside the row it reads, so the day's goals count it without the cube model.
 */
export function crossLengths(
  attempt: Pick<TrainerAttempt, "setId" | "scramble">,
): {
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

/** A PLL or OLL answer: the case shown, and the case picked when it was wrong. */
export function lookPick(attempt: TrainerAttempt): {
  caseId: string;
  chose: string | null;
} {
  const chose = attempt.scramble?.split(" // ")[0] || null;
  return { caseId: attempt.caseId, chose: attempt.missed ? chose : null };
}

/** The PLL training group an answer was given in, or null (All, and rows from before groups). */
export function lookGroup(attempt: TrainerAttempt): string | null {
  return attempt.scramble?.split(" // ")[1] || null;
}

/** Right answers of the last twenty that make a group learned. */
export const LEARNED_AT = 18;

/**
 * A PLL group's figures, or All's with `group` null: its own answers only, the last twenty
 * and the twenty before; learned at 18 right of the last twenty.
 */
export function groupFigures(
  attempts: readonly TrainerAttempt[],
  group: string | null,
): { recent: Figures | null; before: Figures | null; learned: boolean } {
  const own = attempts.filter((attempt) => lookGroup(attempt) === group);
  const { recent, before } = progressOf(own);
  return {
    recent,
    before,
    learned:
      recent !== null &&
      recent.count >= WINDOW &&
      Math.round(recent.rate * recent.count) >= LEARNED_AT,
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
  /** The mean time of the right ones, in ms; null with none. */
  mean: number | null;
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
    mean:
      times.length === 0
        ? null
        : times.reduce((sum, ms) => sum + ms, 0) / times.length,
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
