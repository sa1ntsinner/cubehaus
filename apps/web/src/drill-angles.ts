import {
  type AngleKind,
  angleFromScramble,
  lookOf,
  type Memory,
  pickNext,
  remember,
  type Trace,
  type TrainerCaseData,
  viewItem,
} from "@cubehaus/algs/trainer";
import type { TrainerAttempt } from "@cubehaus/storage";

/**
 * The drill's memory (`@cubehaus/algs` memory.ts) and the angle each case is met at on
 * the real cube. One model with naming a case at one look: here each case is an item, and
 * each case at each of its looks (`caseId@look`) is one too, for choosing the angle and for
 * the figures per angle.
 *
 * An attempt's angle is read from what it kept: shown as a picture, its `auf`; set up from
 * a scramble, the cube that scramble makes (so rows from before the angle was chosen have
 * theirs too, and nothing new is stored: `auf` of a scramble row is written as that same
 * angle from now on, for anyone reading the export). Null for a set without angles or a
 * scramble that does not make the case.
 */
const angles = new Map<string, number | null>();

export function attemptLook(
  attempt: TrainerAttempt,
  c: TrainerCaseData,
  kind: AngleKind,
): number | null {
  if (attempt.mode === "picture") return lookOf(c, attempt.auf & 3, kind);
  if (!attempt.scramble) return null;
  const key = `${c.id} ${attempt.scramble}`;
  if (!angles.has(key)) {
    if (angles.size > 20_000) angles.clear();
    angles.set(key, angleFromScramble(c, attempt.scramble, kind));
  }
  return angles.get(key) ?? null;
}

/**
 * The time an attempt counts for the model: recognition, where it was timed apart (a
 * split drill, or the look at a picture before the hold), and execution together.
 */
const timeOf = (attempt: TrainerAttempt) =>
  attempt.execMs + (attempt.recogMs ?? 0) || null;

/**
 * The drill's traces, oldest first: one per attempt for its case and, where the angle is
 * known, one for the case at its look.
 */
export function drillMemory(
  attempts: readonly TrainerAttempt[],
  cases: ReadonlyMap<string, TrainerCaseData>,
  kind: AngleKind | null,
): {
  cases: Map<string, Memory>;
  history: string[];
  looks: Map<string, Memory>;
  lookHistory: Map<string, string[]>;
  typical: number | null;
} {
  const sorted = [...attempts].sort((a, b) => a.at - b.at);
  const caseTraces: Trace[] = [];
  const lookTraces: Trace[] = [];
  const lookHistory = new Map<string, string[]>();
  for (const attempt of sorted) {
    const ms = timeOf(attempt);
    caseTraces.push({
      item: attempt.caseId,
      at: attempt.at,
      ms,
      wrong: attempt.missed,
    });
    const c = kind ? cases.get(attempt.caseId) : undefined;
    const look = c && kind ? attemptLook(attempt, c, kind) : null;
    if (look === null) continue;
    const item = viewItem(attempt.caseId, look);
    lookTraces.push({ item, at: attempt.at, ms, wrong: attempt.missed });
    const own = lookHistory.get(attempt.caseId) ?? [];
    own.push(item);
    lookHistory.set(attempt.caseId, own);
  }
  const byCase = remember(caseTraces);
  return {
    cases: byCase.items,
    history: caseTraces.map((trace) => trace.item),
    looks: remember(lookTraces).items,
    lookHistory,
    typical: byCase.typical,
  };
}

/** The next case among those wanted, from the drill's memory. */
export function nextDrillCase(input: {
  ids: readonly string[];
  memory: ReturnType<typeof drillMemory>;
  last: string | null;
  now: number;
  rng: () => number;
  /**
   * A case never drilled every this many draws while there are any: 3 for the person's
   * own cases, 1 for the whole set, which is chosen to go through every case.
   */
  newEvery?: number;
}): string | null {
  const { ids, memory, last, now, rng } = input;
  const history = [...memory.history];
  if (last !== null && history.at(-1) !== last) history.push(last);
  return pickNext({
    items: ids,
    memory: memory.cases,
    history,
    now,
    rng,
    newEvery: input.newEvery ?? 3,
  });
}

/**
 * How far the top is turned after a case's set-up, so that the case comes up at the angle
 * `at`. `start` is where the set-up leaves it (its algorithm's start); written for another
 * side in front, a scramble turns the case with the cube, `colour` quarters on. The angle
 * is not read from the set-up renamed: only turns of the sides can be renamed.
 */
export const turnTo = (at: number, start: number, colour: number): number =>
  (((at - start - colour) % 4) + 4) % 4;

/**
 * The angle to meet a case at: its look from the model (a look never met first, then the
 * one that most wants it), then among the angles that look alike the one met longest ago.
 */
export function aimAngle(input: {
  c: TrainerCaseData;
  kind: AngleKind;
  memory: ReturnType<typeof drillMemory>;
  attempts: readonly TrainerAttempt[];
  now: number;
  rng: () => number;
  /** Only these angles (a PLL group's, on the real cube); all four when left out or empty. */
  angles?: readonly number[] | undefined;
}): number {
  const { c, kind, memory, attempts, now, rng } = input;
  const allowed =
    input.angles && input.angles.length > 0 ? input.angles : [0, 1, 2, 3];
  const own = [0, 1, 2, 3].map((a) => lookOf(c, a, kind));
  const items = [...new Set(allowed.map((a) => own[a] as number))].map((look) =>
    viewItem(c.id, look),
  );
  const picked = pickNext({
    items,
    memory: memory.looks,
    history: memory.lookHistory.get(c.id) ?? [],
    now,
    rng,
    newEvery: 1,
  });
  const look = Number(picked?.slice(picked.lastIndexOf("@") + 1) ?? 0);
  const members = allowed.filter((a) => own[a] === look);
  if (members.length === 0) return allowed[0] as number;
  if (members.length === 1) return members[0] as number;
  // Alike angles: the one an attempt stood at longest ago, as far as the rows say.
  const lastAt = new Map<number, number>();
  for (const attempt of attempts)
    if (attempt.caseId === c.id && attempt.mode === "picture")
      lastAt.set(attempt.auf & 3, attempt.at);
  const oldest = Math.min(...members.map((a) => lastAt.get(a) ?? -1));
  const ties = members.filter((a) => (lastAt.get(a) ?? -1) === oldest);
  return (
    ties[Math.min(ties.length - 1, Math.floor(rng() * ties.length))] ?? look
  );
}
