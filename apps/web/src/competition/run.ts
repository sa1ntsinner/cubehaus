import {
  afterPenaltyKey,
  countedMs,
  EVENTS,
  type EventId,
  eventInfo,
  formatTime,
  inspectionPenalty,
  isEventId,
} from "@cubehaus/core";
import { statOf } from "@cubehaus/stats";
import type { CallMode } from "../calls";
import { localDayKey } from "../day";

/**
 * A competition run (DESIGN.md section 14e): one round, or five, of the event's own round
 * format (an average of five, or a mean of three for the events that use it), as at a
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

/** The most rounds a run holds: a five-round run, or a single round taken on. */
export const ROUNDS = 5;
export const RUN_PREFIX = "competition.run.";
export const runKey = (id: string) => `${RUN_PREFIX}${id}`;

/** How many rounds a run is set out for when it starts. */
export type RunLength = 1 | 5;

/** The rounds kept as this device's choice: five when it says so, else one. */
export const readLength = (text: string | null): RunLength =>
  text === "5" ? 5 : 1;

/**
 * The events a run is held in: timed, with inspection, and a round format of an average
 * of five or a mean of three (the events' own `format`), in WCA order (3×3 first).
 */
export const COMPETITION_EVENTS: readonly EventId[] = EVENTS.filter(
  (event) =>
    (event.format === "ao5" || event.format === "mo3") &&
    event.kind === "time" &&
    event.inspectionMs !== null,
).map((event) => event.id);

/** A round's format for the event: `ao5`, or `mo3` where the event's rounds are a mean. */
export const roundFormat = (event: EventId): "ao5" | "mo3" =>
  eventInfo(event).format === "mo3" ? "mo3" : "ao5";

/** The solves of one round: five, or three for a mean of three. */
export const perRound = (event: EventId) =>
  roundFormat(event) === "mo3" ? 3 : 5;

/** The most solves a run of the event holds. */
export const totalOf = (event: EventId) => ROUNDS * perRound(event);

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
  /**
   * The shape it was kept in. 1: before a round was a result on its own (always five
   * rounds; an abandoned one was promised to be kept out of the results whole). 2: now.
   */
  v: 1 | 2;
  id: string;
  event: EventId;
  /** The rounds it was set out for: 1, or 5 (every run of shape 1). */
  rounds: RunLength;
  startedAt: number;
  /** Drawn ahead, at most five rounds': the scramble of solve i is `scrambles[i]`. */
  scrambles: string[];
  solves: RunSolve[];
  stage: Stage;
  /** An attempt of the next solve is under way (inspection started). */
  begun: boolean;
  /** When the run was done or abandoned. */
  endedAt: number | null;
};

export function createRun(
  id: string,
  event: EventId,
  now: number,
  rounds: RunLength = 5,
): Run {
  return {
    v: 2,
    id,
    event,
    rounds,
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
  const per = perRound(run.event);
  if (run.stage !== "solving" && index > 0)
    return {
      round: Math.floor((index - 1) / per),
      solve: ((index - 1) % per) + 1,
      index,
    };
  return {
    round: Math.floor(index / per),
    solve: index % per,
    index,
  };
}

/** The scramble of the solve to come, once it is drawn; none in a pause or after. */
export function scrambleNow(run: Run): string | null {
  if (run.stage !== "solving") return null;
  return run.scrambles[run.solves.length] ?? null;
}

export function addScramble(run: Run, scramble: string): Run {
  if (!live(run) || run.scrambles.length >= totalOf(run.event)) return run;
  return { ...run, scrambles: [...run.scrambles, scramble] };
}

/** Inspection of the next solve has started: from here it is that solve's attempt. */
export function begin(run: Run): Run {
  if (run.stage !== "solving" || run.begun || scrambleNow(run) === null)
    return run;
  return { ...run, begun: true };
}

/** A timed solve: the next one, on its scramble. A round's last pauses the run. */
export function record(run: Run, solve: RunSolve): Run {
  if (run.stage !== "solving" || scrambleNow(run) === null) return run;
  const solves = [...run.solves, solve];
  return {
    ...run,
    solves,
    begun: false,
    stage: solves.length % perRound(run.event) === 0 ? "pause" : "solving",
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
    (run.stage === "pause" || run.solves.length % perRound(run.event) !== 0)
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
  // The clock's own DNF, an inspection too long, is not the judge's to change.
  if (auto.dnf) return run;
  const changed: RunSolve = { ...last, ...afterPenaltyKey(last, kind) };
  return { ...run, solves: [...run.solves.slice(0, -1), changed] };
}

/** From a round's pause: the next round, or after the fifth, the end. */
export function nextRound(run: Run, now: number): Run {
  if (run.stage !== "pause") return run;
  return run.solves.length >= totalOf(run.event)
    ? { ...run, stage: "done", endedAt: now }
    : { ...run, stage: "solving" };
}

/** From a round's pause: the run ends here, its rounds kept. */
export function finish(run: Run, now: number): Run {
  if (run.stage !== "pause") return run;
  return { ...run, stage: "done", endedAt: now };
}

/** Whether a round can follow the one just finished: five at most. */
export const moreRounds = (run: Run) => run.solves.length < totalOf(run.event);

/**
 * The scrambles to draw ahead: the rounds set out for, and the round under way or next
 * once a run of one is taken on past its plan.
 */
export function scramblesWanted(run: Run): number {
  const per = perRound(run.event);
  const reached =
    Math.floor(run.solves.length / per) + (run.stage === "solving" ? 1 : 0);
  return Math.min(totalOf(run.event), Math.max(run.rounds, reached) * per);
}

/**
 * Where the pause leads first: a five-round run goes on to its next round, a run of one
 * (or one taken on past its plan) to the end; the other way is a plain plate beside it.
 */
export function pauseLeadsOn(run: Run): boolean {
  if (!moreRounds(run)) return false;
  const done = Math.floor(run.solves.length / perRound(run.event));
  return done < run.rounds;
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
 * A round's result in its format. The WCA average of five: the best and the worst
 * dropped, the mean of the middle three; a DNF is the worst, two make it DNF. The mean of
 * three: all three, any DNF makes it DNF. NaN for a round not complete.
 */
export function roundAverage(
  solves: readonly RunSolve[],
  precision: 2 | 3 = 2,
  format: "ao5" | "mo3" = "ao5",
): number {
  const n = format === "mo3" ? 3 : 5;
  if (solves.length < n) return Number.NaN;
  return statOf(
    solves.slice(0, n).map((solve) => countOf(solve, precision)),
    { kind: format === "mo3" ? "mo" : "ao", n },
  );
}

/** The places of an average of five left out of it, the best and the worst; none in a mean. */
export function droppedOf(
  solves: readonly RunSolve[],
  precision: 2 | 3 = 2,
  format: "ao5" | "mo3" = "ao5",
): Set<number> {
  const dropped = new Set<number>();
  if (format === "mo3" || solves.length < 5) return dropped;
  const order = solves
    .slice(0, 5)
    .map((solve, index) => ({ value: countOf(solve, precision), index }));
  order.sort((a, b) => a.value - b.value || a.index - b.index);
  dropped.add((order[0] as { index: number }).index);
  dropped.add((order.at(-1) as { index: number }).index);
  return dropped;
}

/** A finished round: a result on its own, whatever became of the run after it. */
export type RoundResult = {
  run: Run;
  /** The round's place in its run, from 0. */
  round: number;
  solves: RunSolve[];
  format: "ao5" | "mo3";
  average: number;
  dropped: Set<number>;
  /** When its last solve was started: the round's date. */
  at: number;
};

/** Each round of the run that is complete; a round under way is no result. */
export function roundsOf(run: Run, precision: 2 | 3 = 2): RoundResult[] {
  // Abandoned when the question said nothing of it would be kept: kept out, as promised.
  if (run.v === 1 && run.stage === "abandoned") return [];
  const per = perRound(run.event);
  const format = roundFormat(run.event);
  const rounds: RoundResult[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    const solves = run.solves.slice(round * per, (round + 1) * per);
    if (solves.length < per) break;
    rounds.push({
      run,
      round,
      solves,
      format,
      average: shown(roundAverage(solves, precision, format), precision),
      dropped: droppedOf(solves, precision, format),
      at: (solves.at(-1) as RunSolve).startedAt,
    });
  }
  return rounds;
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
  const averages = roundsOf(run, precision).map((round) => round.average);
  const per = perRound(run.event);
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
      worst = { index, round: Math.floor(index / per), value };
  });
  return { averages, mean, worst };
}

/**
 * The rounds finished on local day `day` (`YYYY-MM-DD`), for a goal that counts them:
 * every complete round of every run, the run finished, abandoned or still going.
 */
export function roundsFinishedOn(
  runs: readonly Run[],
  day: string,
  timeZone?: string,
): RoundResult[] {
  return runs
    .flatMap((run) => roundsOf(run))
    .filter((round) => localDayKey(round.at, timeZone) === day);
}

export const runText = (run: Run) => JSON.stringify(run);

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
    !(
      (v.v === 1 && v.rounds === undefined) ||
      (v.v === 2 && (v.rounds === 1 || v.rounds === 5))
    ) ||
    typeof v.id !== "string" ||
    typeof v.event !== "string" ||
    !isEventId(v.event) ||
    !COMPETITION_EVENTS.includes(v.event) ||
    !isCount(v.startedAt) ||
    !Array.isArray(v.scrambles) ||
    v.scrambles.length > totalOf(v.event) ||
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
    v: v.v,
    id: v.id,
    event: v.event,
    // Kept before one round could be chosen: a run of five.
    rounds: v.rounds === 1 ? 1 : 5,
    startedAt: v.startedAt,
    scrambles: v.scrambles as string[],
    solves: solves as RunSolve[],
    stage: v.stage as Stage,
    begun: v.begun,
    endedAt: v.endedAt,
  };
}
