import { median } from "@cubehaus/algs/memory";
import { caseMedian, type TrainerCaseData } from "@cubehaus/algs/trainer";
import { startIn } from "../alg-line";
import {
  type AlgChoices,
  myAlg,
  myAlgUse,
  sameClock,
  type TrainSet,
} from "../train-state";
import { failed, type Said, type Try } from "./know";

/**
 * Clean timed tries of a case, and cases with as many, before a time says anything. After
 * five, six people in ten who are equally good at every case had one named slow; by these
 * figures it is at most about one in ten, at any one look (slow.test.ts).
 */
const TIMED = 10;
const CASES = 5;
/** Over the time an algorithm of that length takes this person, */
const OVER = 1.25;
const OVER_MS = 300;
/** and not by a few bad tries: so many of the last ones are over it. */
const LAST = 5;
const LAST_OVER = 4;
/** The tries a time is the middle of and a miss is counted in, and the least for a miss. */
const WINDOW = 12;
const TRIES = 5;
const MISSES = 2;
const MISSED_SHARE = 0.2;

export type SlowCase = {
  /** The time its own page tells. */
  ms: number;
  /** What an algorithm of that length takes this person. */
  pace: number;
  /** The tries the time is the middle of. */
  of: number;
};
export type MissedCase = { missed: number; of: number };
/** Each from the one that stands out most. */
export type Slow = {
  slow: ReadonlyMap<string, SlowCase>;
  missed: ReadonlyMap<string, MissedCase>;
};

/**
 * The tries a case's usual time is taken from: clean, timed, and by the clock of the
 * last of them. A try with its look timed apart holds the turning alone, and is no
 * measure of one that holds both.
 */
const timedOf = (tries: readonly Try[], id: string): Try[] => {
  const clean = tries.filter(
    (each) => each.caseId === id && !failed(each) && each.execMs > 0,
  );
  return sameClock(clean, clean.at(-1)?.split);
};
export const usualOf = (tries: readonly Try[], id: string): number | null =>
  caseMedian(timedOf(tries, id), id);

/**
 * A case's usual time before a set and its time in it, by one clock; null where either is
 * not known.
 */
export function gainOf(
  tries: readonly Try[],
  done: readonly Try[],
  id: string,
  /** Whether a try of a time was made with the case's algorithm (`myAlgUse`). */
  used: (at: number) => boolean = () => true,
): { before: number; now: number } | null {
  const mine = timedOf(done, id);
  const now = median(mine.map(({ execMs }) => execMs));
  const before = caseMedian(
    sameClock(
      tries.filter(
        (each) => each.caseId === id && used(each.at) && !failed(each),
      ),
      mine.at(-1)?.split,
    ),
    id,
  );
  return before === null || now === null ? null : { before, now };
}

type Timed = { id: string; ms: number; turns: number };
/**
 * What an algorithm of a length takes this person: a start, the look and the first grip,
 * and a time for each turn. A short algorithm is mostly start, a long one mostly turns, so
 * neither is slow for its length. The line lies in the middle of all the cases, and a few
 * that go badly do not move it.
 */
function paceOf(timed: readonly Timed[]): (turns: number) => number {
  const slopes = timed.flatMap((a, i) =>
    timed
      .slice(i + 1)
      .flatMap((b) =>
        a.turns === b.turns ? [] : [(a.ms - b.ms) / (a.turns - b.turns)],
      ),
  );
  const turn = Math.max(0, median(slopes) ?? 0);
  const start = median(timed.map(({ ms, turns }) => ms - turn * turns)) ?? 0;
  if (start >= 0) return (turns) => start + turn * turns;
  const each = median(timed.map(({ ms, turns }) => ms / turns)) ?? 0;
  return (turns) => each * turns;
}

function slowBy(
  by: ReadonlyMap<string, readonly Try[]>,
  turnsOf: (id: string) => Turns | null,
): [string, SlowCase][] {
  const clocks = new Map<
    boolean,
    (Timed & { most: number; of: number; last: number[] })[]
  >([
    [false, []],
    [true, []],
  ]);
  const timedWith = (id: string, used = (_at: number) => true) =>
    timedOf(
      (by.get(id) ?? []).filter(({ at }) => used(at)),
      id,
    );
  for (const id of by.keys()) {
    const turns = turnsOf(id);
    const mine = timedWith(id, turns?.used);
    const ms = mine.length < TIMED ? null : caseMedian(mine, id);
    if (ms !== null && turns)
      clocks.get(Boolean(mine.at(-1)?.split))?.push({
        id,
        ms,
        turns: turns.turns,
        most: turns.most,
        of: Math.min(WINDOW, mine.length),
        last: mine.slice(-LAST).map(({ execMs }) => execMs),
      });
  }
  return [...clocks.values()]
    .flatMap((timed) => {
      if (timed.length < CASES) return [];
      const pace = paceOf(timed);
      return timed.map((each) => ({ ...each, usual: pace(each.most) }));
    })
    .filter(
      ({ ms, usual, last }) =>
        ms >= usual * OVER &&
        ms - usual >= OVER_MS &&
        last.filter((each) => each > usual).length >= LAST_OVER,
    )
    .sort((a, b) => b.ms / b.usual - a.ms / a.usual)
    .map(({ id, ms, usual, of }) => [id, { ms, pace: Math.round(usual), of }]);
}

/**
 * An algorithm's turns, those of the longest one its tries may have been made with, and
 * which tries those are, where that is known: the others are of another algorithm.
 */
type Turns = {
  turns: number;
  most: number;
  used?: (at: number) => boolean;
};

/**
 * The cases of one set that go slower than this person's own pace, and those that go
 * wrong (DESIGN.md section 14c, *Slow and missed*). A few tries say nothing, and where
 * all go alike there is nothing to name.
 */
export function slowOf(
  tries: readonly Try[],
  /** Of the algorithm the person uses for a case; null when it is not known. */
  turnsOf: (id: string) => Turns | null,
  /** What was said of a case, and when: a miss before it is history (know.ts). */
  said: ReadonlyMap<string, Pick<Said, "at">> = new Map(),
): Slow {
  const by = new Map<string, Try[]>();
  for (const each of tries) {
    const all = by.get(each.caseId);
    if (all) all.push(each);
    else by.set(each.caseId, [each]);
  }
  const missed = [...by]
    .map(([id, all]) => {
      const from = said.get(id)?.at ?? Number.NEGATIVE_INFINITY;
      const last = all.filter((each) => each.at > from).slice(-WINDOW);
      return [
        id,
        { missed: last.filter(failed).length, of: last.length },
      ] as const;
    })
    .filter(
      ([, { missed, of }]) =>
        of >= TRIES && missed >= MISSES && missed >= of * MISSED_SHARE,
    )
    .sort(([, a], [, b]) => b.missed / b.of - a.missed / a.of);
  return { slow: new Map(slowBy(by, turnsOf)), missed: new Map(missed) };
}

/** What goes slowly or wrong of a set, by the algorithms the person uses. */
export function slowIn(
  of: {
    set: TrainSet;
    cases: readonly TrainerCaseData[];
    choices: AlgChoices;
  },
  tries: readonly Try[],
  said?: ReadonlyMap<string, Pick<Said, "at">>,
): Slow {
  const cases = new Map(of.cases.map((c) => [c.id, c]));
  const turnsOf = (c: TrainerCaseData, choices: AlgChoices) => {
    const alg = myAlg(c, choices, of.set);
    return alg.metrics.moves - startIn(of.set, alg).dropped;
  };
  return slowOf(
    tries.filter((each) => cases.has(each.caseId)),
    (id) => {
      const c = cases.get(id);
      if (!c?.algs.length) return null;
      const turns = turnsOf(c, of.choices);
      const use = myAlgUse(c, of.choices, of.set);
      // A try does not say which algorithm it was made with. One chosen since must not
      // turn the times of the first one, a longer one, into slow ones.
      const most = use && !use.early ? turns : Math.max(turns, turnsOf(c, {}));
      return { turns, most, ...(use && { used: use.used }) };
    },
    said,
  );
}
