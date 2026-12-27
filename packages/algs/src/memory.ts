/**
 * What the person remembers of each thing they train, and what to show them next. One
 * model for every trainer that asks for a case: naming a last-layer case at one look
 * (each case from each of its angles is its own item) and drilling a set on the real cube
 * (each case an item, and its angles chosen the same way).
 *
 * The model follows the published idea of spaced repetition with a forgetting curve:
 * every item has a *stability* S, the days after which the chance of recalling it has
 * fallen to 90 %, and a *difficulty* D from 1 to 10. Recall after t days is
 * R = 1 / (1 + t / (9 S)), so R is 0.9 at t = S and keeps falling. Each attempt is graded
 * from what the person did, never from what they say:
 *
 * - `again`: wrong (or marked missed);
 * - `hard`: right but slower than 1.5 times the person's typical time in the set;
 * - `easy`: right and quicker than 0.8 times it;
 * - `good`: right otherwise, and always while the set has fewer than five timed answers.
 *
 * A right answer multiplies S by 1 + 2.5 · b · (11 − D) / 10 · g, where b is 0.4 for hard,
 * 1 for good and 1.6 for easy, and g grows with how much had been forgotten: (1 − R) / 0.1,
 * held between 0.02 and 3. So an answer given after a day's gap, at R near 0.9, roughly
 * doubles or trebles S, while the same answer a minute after the last adds two or three
 * per cent: cramming in one sitting builds little. A wrong answer keeps 30 % of S. D rises
 * by 1.2 on a miss and 0.5 on a slow answer, falls by 0.2 on a good one and 0.8 on an easy
 * one, and drifts back toward 5 by a twentieth each time. The first answer sets S to
 * 15 minutes, 2.4 hours, 12 hours or 2 days and D to 7, 6, 5 or 3.5.
 *
 * Nothing new is stored: the whole state is replayed from the attempts already kept, in
 * order, so the same history always gives the same memory, on every device.
 *
 * What comes next, in this order:
 * 1. never an item shown in the last three draws (fewer in a small pool);
 * 2. an item missed last time, once three others have come between (the longest waiting);
 * 3. an item not shown for three times as many draws as there are items, so every item
 *    keeps coming back however well it is known (the longest waiting);
 * 4. an item never shown, every second draw while there are any (drawn at random);
 * 5. otherwise drawn at random by need: 0.15 + 5 · (1 − R now) + 1.5 · ((D − 1) / 9)².
 */

export const DAY = 86_400_000;

export type Grade = "again" | "hard" | "good" | "easy";

/** One attempt as the model reads it: the item, when, the time it took and whether it failed. */
export type Trace = {
  item: string;
  at: number;
  /** The time that counts (recognition, or recognition and execution), or null untimed. */
  ms: number | null;
  wrong: boolean;
};

export type Memory = {
  item: string;
  /** Days until recall falls to 90 %. */
  stability: number;
  /** 1 (easy) to 10 (hard). */
  difficulty: number;
  seen: number;
  /** Wrong answers, all time. */
  lapses: number;
  /** When it was last answered. */
  last: number;
  lastWrong: boolean;
  /** The times of its last right answers, oldest first. */
  times: number[];
};

const SLOW = 1.5;
const FAST = 0.8;
/** Right answers with a time before the set's typical time is trusted, and how many it reads. */
const TYPICAL_FROM = 5;
const TYPICAL_OF = 50;
const ITEM_TIMES = 12;

const FIRST_S: Record<Grade, number> = {
  again: 15 / 1440,
  hard: 0.1,
  good: 0.5,
  easy: 2,
};
const FIRST_D: Record<Grade, number> = {
  again: 7,
  hard: 6,
  good: 5,
  easy: 3.5,
};
const GROW = 2.5;
const BONUS: Record<Exclude<Grade, "again">, number> = {
  hard: 0.4,
  good: 1,
  easy: 1.6,
};
const KEEP_ON_MISS = 0.3;
const STEP_D: Record<Grade, number> = {
  again: 1.2,
  hard: 0.5,
  good: -0.2,
  easy: -0.8,
};
const DRIFT = 0.05;
const MIN_S = 10 / 1440;
const MAX_S = 3650;

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** An attempt's grade against the person's typical time in the set. */
export function gradeAgainst(
  ms: number | null,
  wrong: boolean,
  typical: number | null,
): Grade {
  if (wrong) return "again";
  if (ms === null || typical === null || typical <= 0) return "good";
  const ratio = ms / typical;
  return ratio > SLOW ? "hard" : ratio < FAST ? "easy" : "good";
}

/** The chance of recalling the item at `now`, 0 to 1. */
export function recallAt(memory: Memory, now: number): number {
  const days = Math.max(0, now - memory.last) / DAY;
  return 1 / (1 + days / (9 * memory.stability));
}

function next(was: Memory | undefined, trace: Trace, grade: Grade): Memory {
  if (!was)
    return {
      item: trace.item,
      stability: FIRST_S[grade],
      difficulty: FIRST_D[grade],
      seen: 1,
      lapses: grade === "again" ? 1 : 0,
      last: trace.at,
      lastWrong: grade === "again",
      times: grade === "again" || trace.ms === null ? [] : [trace.ms],
    };
  const recall = recallAt(was, trace.at);
  const stability =
    grade === "again"
      ? was.stability * KEEP_ON_MISS
      : was.stability *
        (1 +
          GROW *
            BONUS[grade] *
            ((11 - was.difficulty) / 10) *
            clamp((1 - recall) / 0.1, 0.02, 3));
  const stepped = was.difficulty + STEP_D[grade];
  return {
    item: was.item,
    stability: clamp(stability, MIN_S, MAX_S),
    difficulty: clamp(stepped + DRIFT * (5 - stepped), 1, 10),
    seen: was.seen + 1,
    lapses: was.lapses + (grade === "again" ? 1 : 0),
    last: Math.max(was.last, trace.at),
    lastWrong: grade === "again",
    times:
      grade === "again" || trace.ms === null
        ? was.times
        : [...was.times, trace.ms].slice(-ITEM_TIMES),
  };
}

/**
 * Every item's memory, replayed from its attempts in the order given (oldest first), and
 * the person's typical time over their last right answers in the set.
 */
export function remember(traces: readonly Trace[]): {
  items: Map<string, Memory>;
  typical: number | null;
} {
  const items = new Map<string, Memory>();
  const right: number[] = [];
  let typical: number | null = null;
  for (const trace of traces) {
    const grade = gradeAgainst(trace.ms, trace.wrong, typical);
    items.set(trace.item, next(items.get(trace.item), trace, grade));
    if (!trace.wrong && trace.ms !== null) {
      right.push(trace.ms);
      if (right.length > TYPICAL_OF) right.shift();
      typical = right.length >= TYPICAL_FROM ? median(right) : null;
    }
  }
  return { items, typical };
}

/** How well an item is known, in a word a person acts on. */
export type Level = "new" | "learning" | "known" | "automatic";
/** Days of stability that make an item known, and automatic when quick as well. */
export const KNOWN_DAYS = 3;
export const AUTOMATIC_DAYS = 10;

export function levelOf(
  memory: Memory | undefined,
  typical: number | null,
  _now: number,
): Level {
  if (!memory) return "new";
  if (memory.lastWrong || memory.stability < KNOWN_DAYS) return "learning";
  const own = median(memory.times);
  return memory.stability >= AUTOMATIC_DAYS &&
    own !== null &&
    typical !== null &&
    own <= typical * FAST
    ? "automatic"
    : "known";
}

/** How much an item wants showing now: more when it is fading and when it is hard. */
export function needOf(memory: Memory, now: number): number {
  const fading = 1 - recallAt(memory, now);
  const hard = (memory.difficulty - 1) / 9;
  return 0.15 + 5 * fading + 1.5 * hard * hard;
}

const SPACING = 3;
const SWEEP = 3;
const NEW_EVERY = 2;

/**
 * The item to show next. `history` is every item drawn before, oldest first (the items of
 * the attempts kept, in order). Deterministic for one history and one `rng`.
 */
export function pickNext(input: {
  items: readonly string[];
  memory: ReadonlyMap<string, Memory>;
  history: readonly string[];
  now: number;
  rng: () => number;
  /** A new item every this many draws while there are any; 2 by default. */
  newEvery?: number;
}): string | null {
  const { items, memory, history, now, rng } = input;
  const newEvery = input.newEvery ?? NEW_EVERY;
  if (items.length === 0) return null;
  if (items.length === 1) return items[0] as string;
  const recent = new Set(history.slice(-Math.min(SPACING, items.length - 1)));
  const open = items.filter((item) => !recent.has(item));
  const from = open.length > 0 ? open : [...items];
  // Draws since each item was last shown, and since the last first showing.
  const lastAt = new Map<string, number>();
  const firstSeen = new Set<string>();
  let lastNew = -1;
  history.forEach((item, i) => {
    lastAt.set(item, i);
    if (!firstSeen.has(item)) {
      firstSeen.add(item);
      lastNew = i;
    }
  });
  const since = (item: string) =>
    history.length - (lastAt.get(item) ?? Number.NEGATIVE_INFINITY);
  const known = from.filter((item) => memory.has(item));
  const fresh = from.filter((item) => !memory.has(item));
  const longest = (list: readonly string[]) =>
    list.reduce((best, item) => (since(item) > since(best) ? item : best));

  const overdue = known.filter((item) => since(item) >= SWEEP * items.length);
  if (overdue.length > 0) return longest(overdue);
  const wrong = (item: string | undefined) =>
    item !== undefined && memory.get(item)?.lastWrong === true;
  const missed = known.filter(wrong);
  // Cases that never go right would shut the rest out: every other draw is another's.
  if (
    missed.length > 0 &&
    (missed.length === from.length || !wrong(history.at(-1)))
  )
    return longest(missed);
  const others = known.filter((item) => !wrong(item));
  const pickFresh = () =>
    fresh[Math.min(fresh.length - 1, Math.floor(rng() * fresh.length))];
  if (
    fresh.length > 0 &&
    (others.length === 0 || history.length - lastNew >= newEvery)
  )
    return pickFresh() as string;
  if (others.length === 0) return (pickFresh() ?? from[0]) as string;
  const weights = others.map((item) => needOf(memory.get(item) as Memory, now));
  let at = rng() * weights.reduce((sum, w) => sum + w, 0);
  for (let i = 0; i < others.length; i++) {
    at -= weights[i] as number;
    if (at < 0) return others[i] as string;
  }
  return others.at(-1) as string;
}
