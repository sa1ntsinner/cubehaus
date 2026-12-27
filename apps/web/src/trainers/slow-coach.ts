import type { TrainerAttempt } from "@cubehaus/storage";
import { formatRate, MAX_RATE, stepRate } from "./metronome";

/**
 * The slow turning coach (DESIGN.md section 14c). A run's score is the ticks it took: one
 * turn is due on each tick, so a run with no pause takes as many ticks as the solve has
 * turns, and every tick spent looking for the next piece adds one. At one rate, fewer
 * ticks is better; the figure means the same at every rate.
 */

/** Turns in a usual 3×3 solve, about. */
export const SOLVE_TURNS = 58;
/** Slow turning goes at this share of the person's own pace. */
export const SLOW_SHARE = 0.6;
/** A run within this many ticks kept to the beat: a usual solve's turns and a few lost. */
export const STEADY_TICKS = 70;
/** A run past this many lost the beat: two beats in every five passed with no turn. */
export const LOST_TICKS = 82;
/** Under this many the person turned ahead of the beat: no solve is that short. */
export const FEWEST_TICKS = 42;
/** Under this many turns or ticks nothing was solved: a run let go of. */
const ABORTED = 25;
/** The most turns believed of a solve, and the usual time under which it has about 58. */
const MOST_TURNS = 110;
const QUICK_MS = 20_000;
/** The fewest timed 3×3 solves a suggestion is made from, and the most it reads. */
const FEWEST = 5;
const NEWEST = 50;

const median = (sorted: readonly number[]): number => {
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
};

/** The person's usual 3×3 solve (ms) from their newest results; null with fewer than five. */
export function usualTime(timesMs: readonly number[]): number | null {
  const timed = timesMs
    .filter((ms) => Number.isFinite(ms) && ms > 0)
    .slice(-NEWEST)
    .sort((a, b) => a - b);
  return timed.length < FEWEST ? null : median(timed);
}

/**
 * Every solve once: those read from the store, and of the open session's the ones it had
 * not then. Solves brought from another app may share one moment and are each of them kept.
 */
export function allSolves<S extends { at: number; ms: number }>(
  before: readonly S[],
  open: readonly S[],
): S[] {
  const key = ({ at, ms }: S) => `${at}/${ms}`;
  const had = new Set(before.map(key));
  return [...before, ...open.filter((each) => !had.has(key(each)))];
}

/**
 * Their usual solve (ms) as it was at any moment, from the solves made by then, and before
 * the fifth of them as the first ones were; `other` where there are fewer than five.
 */
export function usualAt(
  solves: readonly { at: number; ms: number }[],
  other: number | null,
): (at: number) => number | null {
  const timed = solves
    .filter(({ ms }) => Number.isFinite(ms) && ms > 0)
    .sort((a, b) => a.at - b.at);
  const known = new Map<number, number | null>();
  return (at) => {
    let from = 0;
    let to = timed.length;
    while (from < to) {
      const mid = (from + to) >> 1;
      if ((timed[mid]?.at as number) <= at) from = mid + 1;
      else to = mid;
    }
    from = Math.max(from, Math.min(FEWEST, timed.length));
    if (!known.has(from))
      known.set(
        from,
        usualTime(
          timed.slice(Math.max(0, from - NEWEST), from).map(({ ms }) => ms),
        ),
      );
    return known.get(from) ?? other;
  };
}

/**
 * A rate to begin at, from the person's own 3×3 results (ms, oldest first; a DNF is not a
 * number): their pace is about 58 turns over their median time, and slow turning goes at
 * about 60 % of it, on the half grid, between 1 and 6. Null with fewer than five results.
 */
export function suggestedRate(timesMs: readonly number[]): number | null {
  const usual = usualTime(timesMs);
  if (usual === null) return null;
  const pace = SOLVE_TURNS / (usual / 1000);
  const rate = Math.round(pace * SLOW_SHARE * 2) / 2;
  return Math.min(6, Math.max(1, rate));
}

/** The ticks a run took: the first sounds on the release, then one each interval. */
export function ticksIn(runMs: number, rate: number): number {
  if (!(runMs >= 0) || !(rate > 0)) return 0;
  return Math.floor((runMs * rate) / 1000 + 1e-9) + 1;
}

/** What a smart cube's own turns say of a run. */
export type Beat = {
  /** Turns as a hand makes them: a half turn is one, a slice is one. */
  turns: number;
  /** Times a beat or more passed with no turn, and the longest of them. */
  stops: number;
  longestMs: number;
  /** The beats that passed so in all. */
  missed: number;
};
/** A kept run as the coach reads it; with a smart cube, its turns too. */
export type Run = {
  rate: number;
  ticks: number;
  ms: number;
  at: number;
} & Partial<Beat>;

const OPPOSITE: Record<string, string> = {
  U: "D",
  D: "U",
  R: "L",
  L: "R",
  F: "B",
  B: "F",
};
/** Two opposite faces this close are one slice, or both hands at once. */
const TOGETHER_MS = 90;

/** The turns of one solve (`offsets` in ms from the first) held against a beat of `rate`. */
export function beatOf(
  moves: readonly string[],
  offsets: readonly number[],
  rate: number,
): Beat {
  const beat = 1000 / rate;
  // When each turn began, a half turn or a slice from its first quarter.
  const starts: number[] = [];
  let ended = 0;
  let face = "";
  let longestMs = 0;
  let stops = 0;
  let missed = 0;
  for (const [i, move] of moves.entries()) {
    const at = offsets[i] ?? 0;
    const gap = at - ended;
    const own = move[0] ?? "";
    const joined =
      starts.length > 0 &&
      ((own === face && gap < beat * 0.6) ||
        (own === OPPOSITE[face] && gap < Math.min(TOGETHER_MS, beat * 0.5)));
    ended = at;
    face = own;
    if (joined) continue;
    if (starts.length > 0) {
      const beats = Math.round(gap / beat);
      if (beats > 1) {
        stops++;
        missed += beats - 1;
        longestMs = Math.max(longestMs, Math.round(gap));
      }
    }
    starts.push(at);
  }
  return { turns: starts.length, stops, longestMs, missed };
}

/** A run's beat as it is kept behind its scramble, and read back. */
export const writeBeat = ({ turns, stops, longestMs, missed }: Beat): string =>
  ` // ${turns} ${stops} ${longestMs} ${missed}`;
function readBeat(scramble: string | null, rate: number): Beat | null {
  const found = scramble?.match(/ \/\/ (\d+) (\d+) (\d+)(?: (\d+))?$/);
  if (!found) return null;
  const [turns = 0, stops = 0, longestMs = 0] = found.slice(1, 4).map(Number);
  // Rows without the beats in all: the longest stop as it was, one in each other.
  const missed =
    found[4] !== undefined
      ? Number(found[4])
      : stops > 0
        ? stops - 1 + Math.max(1, Math.round((longestMs * rate) / 1000) - 1)
        : 0;
  return { turns, stops, longestMs, missed };
}

/**
 * How a run went with its beat, by its ticks against its turns. `kept`: at most about one
 * beat in five passed with no turn. `lost`: more than two in five did. `between`: a few
 * pauses, which is what is being practised. `ahead`: turned faster than the beat, which is
 * not keeping it. A smart cube counts the turns, and the beats its stops let pass however
 * quickly they were made up for; without one `usual` stands for the turns.
 */
export type RunVerdict = "kept" | "between" | "lost" | "ahead";
export function verdictOf(
  run: Pick<Run, "ticks"> & Partial<Beat>,
  usual: number = SOLVE_TURNS,
): RunVerdict {
  const turns = run.turns || usual;
  const share = turns / SOLVE_TURNS;
  if (run.ticks < FEWEST_TICKS * share) return "ahead";
  const ticks = Math.max(run.ticks, turns + (run.missed ?? 0));
  return ticks <= STEADY_TICKS * share
    ? "kept"
    : ticks > LOST_TICKS * share
      ? "lost"
      : "between";
}
/** A stored attempt of the `tr-slow` set as a run; null if it is not one. */
export function runOf(attempt: TrainerAttempt): Run | null {
  const rate = Number(attempt.caseId);
  if (!(rate > 0) || !(attempt.execMs >= 0)) return null;
  return {
    rate,
    ticks: ticksIn(attempt.execMs, rate),
    ms: attempt.execMs,
    at: attempt.at,
    ...readBeat(attempt.scramble, rate),
  };
}

const same = (a: number, b: number) => formatRate(a) === formatRate(b);

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** The rule of the offer (docs in DESIGN.md section 14c), each number once. */
export const OFFER = {
  /** Kept this many times in a row: a faster pace. */
  up: 5,
  /**
   * Each time a pace was tried and left with the beat lost, twice as many are asked for
   * before it is offered again, to `upMost`; so many need not all be kept, only `most` of
   * them and the last `up`. Forgotten after `againFor`.
   */
  upMost: 80,
  most: 0.8,
  againFor: 30 * DAY,
  /** This many of the last `of` lost, the newest with them: a slower one. */
  down: 4,
  of: 5,
  /** Passed over, an offer waits this many solves, then twice as many, to `quietMost`. */
  quiet: 10,
  quietMost: 40,
  /**
   * A sitting's first solves are cold: one that got away counts towards a slower pace only
   * when it is the third lost in a row, though it ends a row of kept ones as any other does.
   */
  cold: 2,
  sitting: 4 * 60 * MINUTE,
  /** Longer away than this, and what was kept before says nothing now. */
  stale: 14 * DAY,
  slowest: 1,
} as const;

/**
 * A pace on offer, and when the run that raised it was made. `within`: the ticks the runs
 * behind it stayed within (up) or went over (down); null where a smart cube judged any.
 */
export type Offer = {
  to: number;
  at: number;
  within: number | null;
  /** How many of the last five fell behind, of an offer down. */
  lost?: number;
};

type Way = "up" | "down";
/** `cold`: got away among a sitting's first, which speaks against `kept` alone. */
type RowEntry = RunVerdict | "cold";
/** What is remembered of one pace. */
type Memory = {
  at: number;
  row: RowEntry[];
  /** The newest ticks of whole solves, for `turnsBy`, and the fewest ever. */
  ticks: number[];
  best: number;
  lostInRow: number;
  /** The newest in a row that no smart cube counted. */
  byHand: number;
  /** Per direction: solves an offer still waits, and how often it was passed over. */
  quiet: Record<Way, number>;
  passed: Record<Way, number>;
};
const blank = (at: number): Memory => ({
  at,
  row: [],
  ticks: [],
  best: Number.POSITIVE_INFINITY,
  lostInRow: 0,
  byHand: 0,
  quiet: { up: 0, down: 0 },
  passed: { up: 0, down: 0 },
});

const middle = (values: readonly number[]) =>
  median([...values].sort((a, b) => a - b));

/**
 * The turns of this person's solve. A smart cube has counted them. Without one, a solve
 * that takes as many ticks at a pace a whole turn a second slower has no pauses in it to
 * lose: those ticks are its turns, and going slower still would not bring them down. Not
 * for somebody quick, nor for more ticks than any method turns: those are pauses.
 */
function turnsBy(
  paces: ReadonlyMap<number, Memory>,
  counted: readonly number[],
  own: number | null,
): number {
  if (counted.length >= OFFER.of) return middle(counted);
  if (own !== null && own < QUICK_MS) return SOLVE_TURNS;
  const known = [...paces]
    .filter(([, { ticks }]) => ticks.length >= OFFER.of)
    .map(([rate, { ticks }]) => ({ rate, ticks: middle(ticks) }))
    .filter(({ ticks }) => ticks > STEADY_TICKS && ticks <= MOST_TURNS)
    .sort((a, b) => a.rate - b.rate);
  for (const slow of known)
    for (const fast of known)
      if (fast.rate - slow.rate >= 1 && slow.ticks >= fast.ticks * 0.95)
        return Math.min(slow.ticks, fast.ticks);
  return SOLVE_TURNS;
}

/**
 * The pace to offer at `rate`, or null. Read from the runs alone, every time anew, so it
 * is the same after a reload, the next day and on another device. Each pace remembers its
 * own runs. The next solve that is not at the offered pace passes the offer over; a run
 * let go of, or a cold one that went badly, does not. `own`: the person's usual solve (ms)
 * at a moment; slow turning never goes past the pace of that, and an offer held back by it
 * was never seen, so never passed over.
 */
export function paceOffer(
  runs: readonly Run[],
  rate: number,
  { now, own }: { now: number; own: (at: number) => number | null },
): Offer | null {
  const paces = new Map<number, Memory>();
  /** Paces left with the beat lost: how often, and when last. */
  const failed = new Map<number, { times: number; at: number }>();
  const counted: number[] = [];
  let usual: number = SOLVE_TURNS;
  let sat = 0;
  let before = Number.NEGATIVE_INFINITY;
  let last: { rate: number; verdict: RunVerdict } | null = null;
  let offer: (Offer & { from: number; way: Way }) | null = null;

  const needFor = (pace: number, at: number) => {
    let need: number = OFFER.up;
    for (const [from, { times, at: when }] of failed)
      if (from <= pace && at - when < OFFER.againFor)
        need = Math.max(need, Math.min(OFFER.upMost, OFFER.up * 2 ** times));
    return need;
  };

  // A clock that was wrong once must not hold the newest place for good.
  const inOrder = runs
    .filter((run) => run.at <= now + DAY)
    .sort((a, b) => a.at - b.at);
  for (const run of inOrder) {
    if ((run.turns || run.ticks) < ABORTED) continue;
    const away = run.at - before;
    before = run.at;
    sat = away > OFFER.sitting ? 1 : sat + 1;
    if (away > OFFER.stale) {
      paces.clear();
      failed.clear();
      last = null;
      offer = null;
    }
    // As the pace is written, so that 3.0000001 is 3.
    const pace = Number(formatRate(run.rate));
    let mine = paces.get(pace);
    if (!mine || run.at - mine.at > OFFER.stale) mine = blank(run.at);
    paces.set(pace, mine);
    mine.at = run.at;

    if (run.turns) counted.push(run.turns);
    if (counted.length > 20) counted.shift();
    if (verdictOf(run, usual) !== "ahead") {
      mine.ticks.push(run.ticks);
      if (mine.ticks.length > 10) mine.ticks.shift();
    }
    const solve = own(run.at);
    const turns = turnsBy(paces, counted, solve);
    if (turns > usual + 5) {
      // Longer solves than was thought: the beat was not lost where it seemed to be.
      failed.clear();
      if (!run.turns) for (const each of paces.values()) each.row = [];
      last = null;
      offer = null;
    }
    usual = turns;

    const verdict = verdictOf(run, usual);
    const good = verdict === "kept" || verdict === "ahead";
    const best = run.ticks < mine.best;
    if (verdict !== "ahead") mine.best = Math.min(mine.best, run.ticks);
    mine.lostInRow = verdict === "lost" ? mine.lostInRow + 1 : 0;
    if (sat <= OFFER.cold && !good && mine.lostInRow <= OFFER.cold) {
      mine.row.push("cold");
      if (mine.row.length > OFFER.upMost) mine.row.shift();
      continue;
    }

    if (last && pace < last.rate && last.verdict === "lost") {
      const times = (failed.get(last.rate)?.times ?? 0) + 1;
      failed.set(last.rate, { times, at: run.at });
      mine.row = [];
    }
    if (offer) {
      const from = paces.get(offer.from);
      if (pace === offer.to) {
        mine.row = [];
        if (from) from.passed[offer.way] = 0;
      } else if (from) {
        const times = ++from.passed[offer.way];
        from.quiet[offer.way] = Math.min(
          OFFER.quietMost,
          OFFER.quiet * 2 ** (times - 1),
        );
      }
    }
    offer = null;
    last = { rate: pace, verdict };
    mine.byHand = run.turns ? 0 : mine.byHand + 1;
    mine.row.push(verdict);
    if (mine.row.length > OFFER.upMost) mine.row.shift();
    for (const way of ["up", "down"] as const)
      mine.quiet[way] = Math.max(0, mine.quiet[way] - 1);

    const kept = (some: readonly RowEntry[]) =>
      some.filter((each) => each === "kept").length;
    const newest = mine.row.filter((each) => each !== "cold").slice(-OFFER.of);
    const within = (ticks: number) =>
      mine.byHand < OFFER.of ? null : Math.floor((ticks * usual) / SOLVE_TURNS);
    // The fastest: the person's own pace in a solve, down to the half grid.
    const fastest =
      solve === null
        ? MAX_RATE
        : Math.floor((usual / (solve / 1000)) * 2 + 1e-9) / 2;
    if (kept(mine.row.slice(-OFFER.up)) === OFFER.up) {
      failed.delete(pace);
      const to = stepRate(pace, 1);
      const need = needFor(to, run.at);
      if (
        mine.quiet.up === 0 &&
        pace < MAX_RATE &&
        to <= fastest &&
        mine.row.length >= need &&
        kept(mine.row.slice(-need)) >= need * OFFER.most
      )
        offer = {
          to,
          at: run.at,
          within: within(STEADY_TICKS),
          from: pace,
          way: "up",
        };
    } else if (
      mine.quiet.down === 0 &&
      pace > OFFER.slowest &&
      verdict === "lost" &&
      !best &&
      newest.length === OFFER.of &&
      newest.filter((each) => each === "lost").length >= OFFER.down
    )
      offer = {
        to: Math.max(OFFER.slowest, stepRate(pace, -1)),
        at: run.at,
        within: within(LOST_TICKS),
        lost: newest.filter((each) => each === "lost").length,
        from: pace,
        way: "down",
      };
  }
  if (!offer || !same(offer.from, rate) || now - offer.at > OFFER.stale)
    return null;
  const { to, at, within, lost } = offer;
  return { to, at, within, ...(lost ? { lost } : {}) };
}

/** The most paces the row holds, so that it fits the smallest phone beside `Other`. */
const ROW = 5;
/**
 * The paces of the row, slowest first: the one in use, the next either way (so that an
 * offer lights a plate already there, and nothing moves), then the quick ones nearest to
 * it. `was`, the row on the screen, stays while it has all three.
 */
export function rowOf(
  quick: readonly number[],
  rate: number,
  was: readonly number[] = [],
): number[] {
  const near = [stepRate(rate, -1), rate, stepRate(rate, 1)];
  if (near.every((each) => was.some((at) => same(at, each)))) return [...was];
  const row = [...quick];
  for (const each of near)
    if (!row.some((at) => same(at, each))) row.push(each);
  row.sort((a, b) => a - b);
  while (row.length > ROW) {
    const first = rate - (row[0] as number);
    const last = (row.at(-1) as number) - rate;
    if (first > last) row.shift();
    else row.pop();
  }
  return row;
}

/** The newest run is the fewest ticks at its rate (an equal counts, as on the timer). */
export function isBest(runs: readonly Run[]): boolean {
  const newest = runs.at(-1);
  if (!newest || verdictOf(newest) === "ahead") return false;
  const earlier = runs
    .slice(0, -1)
    .filter((run) => same(run.rate, newest.rate) && verdictOf(run) !== "ahead");
  return (
    earlier.length > 0 && earlier.every((run) => newest.ticks <= run.ticks)
  );
}

/** At one rate: the median ticks of the last twenty runs and the fewest ever; null under three. */
export function atRate(
  runs: readonly Run[],
  rate: number,
): { median: number; best: number; count: number } | null {
  const own = runs.filter(
    (run) => same(run.rate, rate) && verdictOf(run) !== "ahead",
  );
  if (own.length < 3) return null;
  const recent = own
    .slice(-20)
    .map((run) => run.ticks)
    .sort((a, b) => a - b);
  return {
    median: Math.round(median(recent)),
    best: Math.min(...own.map((run) => run.ticks)),
    count: own.length,
  };
}
