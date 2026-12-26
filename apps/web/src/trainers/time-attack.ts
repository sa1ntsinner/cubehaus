import { countedMs } from "@cubehaus/core";
import type { TrainerAttempt } from "@cubehaus/storage";

/**
 * Time attack (DESIGN.md section 14c): every case of a set done in a row on the real cube,
 * against one clock. No React here: the order of a run, its splits, how a run is stored
 * and read back, and which run is a record.
 */

/** The sets a time attack is offered for. The rest of the code takes the set as given. */
export type AttackSet = "pll" | "oll";
export const ATTACK_SETS: readonly AttackSet[] = ["pll", "oll"];
export const isAttackSet = (value: string): value is AttackSet =>
  (ATTACK_SETS as readonly string[]).includes(value);

/** All the cases in view while the clock runs, or one case at a time with a press each. */
export type Pace = "all" | "one";
export const PACES: readonly Pace[] = ["all", "one"];
export const isPace = (value: string): value is Pace =>
  value === "all" || value === "one";
/**
 * The paces a set offers. OLL's 57 cases cannot all be read at a glance, and hands on the
 * cube scroll nothing: its run is one by one, so the screen always knows the case to do
 * and how far the run is.
 */
export const pacesFor = (set: AttackSet): readonly Pace[] =>
  set === "oll" ? ["one"] : PACES;

/**
 * A case's name as kept in a run's row, where names stand apart by spaces: the label with
 * its spaces taken out (`Aa`, `OLL21`).
 */
export const keptName = (label: string) => label.replaceAll(" ", "");

/** The set's own order, or a new shuffle each run. */
export type Order = "order" | "shuffle";
export const ORDERS: readonly Order[] = ["order", "shuffle"];
export const isOrder = (value: string): value is Order =>
  value === "order" || value === "shuffle";

/** The trainer table's set a time attack of `set` is kept under (log.ts). */
export const attackLog = (set: AttackSet) => `tr-${set}-attack` as const;

/**
 * A run's cases: the set's order as given, or shuffled (Fisher–Yates with `random`, a
 * number in [0, 1)). The input is never changed.
 */
export function deckOf<T>(
  cases: readonly T[],
  order: Order,
  random: () => number,
): T[] {
  const deck = [...cases];
  if (order === "order") return deck;
  for (let index = deck.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [deck[index], deck[other]] = [deck[other] as T, deck[index] as T];
  }
  return deck;
}

/** The time a case took on average, in ms: the whole run over its cases. */
export const perCase = (ms: number, cases: number) =>
  cases > 0 ? ms / cases : 0;

/** The indices of the `count` slowest splits, slowest first. */
export function slowest(splits: readonly number[], count = 3): number[] {
  return splits
    .map((ms, index) => ({ ms, index }))
    .sort((a, b) => b.ms - a.ms || a.index - b.index)
    .slice(0, count)
    .map(({ index }) => index);
}

/** A finished run as kept. */
export type AttackRun = {
  id: string;
  at: number;
  pace: Pace;
  order: Order;
  /** The whole run, from the release to the last press. */
  ms: number;
  /** The cases' names in the order they were done. */
  cases: string[];
  /** One by one: each case's time, in that order; null for all at once. */
  splits: number[] | null;
};

/**
 * The row a run is kept as, in the trainers' own table (log.ts): `case_id` the pace and
 * the order (`all/order`, `one/shuffle`), `scramble` the cases' names in the order done,
 * then, one by one, after ` // ` each case's time in ms; `exec_ms` the whole run.
 */
export function attackAttempt(
  set: AttackSet,
  run: Omit<AttackRun, "id" | "at">,
  id: string,
  at: number,
): TrainerAttempt {
  const names = run.cases.join(" ");
  const splits = run.splits?.map((ms) => Math.round(ms)).join(" ");
  return {
    id,
    setId: attackLog(set),
    caseId: `${run.pace}/${run.order}`,
    mode: "picture",
    auf: 0,
    scramble: splits ? `${names} // ${splits}` : names,
    recogMs: null,
    execMs: Math.round(run.ms),
    missed: false,
    grade: "good",
    at,
  };
}

/** A kept row read back as a run; null when it is not one. */
export function attackRunOf(attempt: TrainerAttempt): AttackRun | null {
  const [pace = "", order = ""] = attempt.caseId.split("/");
  if (!isPace(pace) || !isOrder(order) || !(attempt.execMs > 0)) return null;
  const [names = "", times] = (attempt.scramble ?? "").split(" // ");
  const cases = names.split(" ").filter(Boolean);
  const splits = times
    ? times
        .split(" ")
        .map(Number)
        .filter((ms) => Number.isFinite(ms))
    : null;
  return {
    id: attempt.id,
    at: attempt.at,
    pace,
    order,
    ms: attempt.execMs,
    cases,
    splits: splits && splits.length === cases.length ? splits : null,
  };
}

/** Runs of one pace and order, oldest first. */
export const runsOf = (
  runs: readonly AttackRun[],
  pace: Pace,
  order: Order,
): AttackRun[] =>
  runs.filter((run) => run.pace === pace && run.order === order);

/** Runs are ranked as they are read: two that show the same time are equal. */
const read = (run: AttackRun) => countedMs(run.ms);

/** The fastest of `runs` (the first of equals); null with none. */
export function bestOf(runs: readonly AttackRun[]): AttackRun | null {
  let best: AttackRun | null = null;
  for (const run of runs) if (!best || read(run) < read(best)) best = run;
  return best;
}

/**
 * A record: `run` is faster than every earlier run of its pace and order. The first run
 * of a kind beats nothing, so it is no record.
 */
export function isRecord(runs: readonly AttackRun[], run: AttackRun): boolean {
  const earlier = runsOf(runs, run.pace, run.order).filter(
    (each) => each.id !== run.id && each.at <= run.at,
  );
  return earlier.length > 0 && earlier.every((each) => read(run) < read(each));
}

/** The newest `count` runs of a pace and order, newest first, the fastest of all marked. */
export function lastRuns(
  runs: readonly AttackRun[],
  pace: Pace,
  order: Order,
  count = 5,
): { run: AttackRun; best: boolean }[] {
  const own = runsOf(runs, pace, order);
  const best = bestOf(own);
  return own
    .slice(-count)
    .reverse()
    .map((run) => ({ run, best: run.id === best?.id }));
}
