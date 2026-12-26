import type { Stat } from "./average";
import { pbHistory } from "./progress";
import { rolling } from "./rolling";

/** The results a best is kept of. */
export type BestName = "single" | "mo3" | "ao5" | "ao12" | "ao100";

/** Every solve of a puzzle, oldest first, whichever session it is in. */
export type EventSolves = {
  /** As they count: a DNF Infinity, a +2 added, truncated to the precision on show. */
  values: Float64Array;
  /** Each solve's session, as a number the solves of one session share. */
  session: ArrayLike<number>;
};

export type EventBest = {
  name: BestName;
  /**
   * The result each solve ends, in the order of `values`: its average is over its own
   * session's last solves, NaN while the session is too short for one.
   */
  series: Float64Array;
  /** Where the best fell, oldest first; the last is the best that stands. */
  records: number[];
};

/**
 * Averages over solves of one session: at each solve, that of its own session's last
 * solves, NaN while the session is too short for one. Each is worked out on its first ask
 * and kept with the function.
 */
export type SessionAverages = (stat: Stat) => Float64Array;
export function sessionRolling(
  { values, session }: EventSolves,
  /**
   * An average as it is shown (`shownAverage`). Bests are found among these: two that read
   * the same are equal, and digits nobody sees make no new best.
   */
  shown: (average: number) => number = (average) => average,
): SessionAverages {
  const members = new Map<number, number[]>();
  for (let i = 0; i < values.length; i++) {
    const of = session[i] as number;
    const held = members.get(of);
    if (held) held.push(i);
    else members.set(of, [i]);
  }
  const work = (stat: Stat) => {
    if (members.size <= 1) return rolling(values, stat);
    const out = new Float64Array(values.length).fill(NaN);
    for (const places of members.values()) {
      if (places.length < stat.n) continue;
      const own = rolling(
        Float64Array.from(places, (place) => values[place] as number),
        stat,
      );
      for (const [i, place] of places.entries()) out[place] = own[i] as number;
    }
    return out;
  };
  const kept = new Map<string, Float64Array>();
  return (stat) => {
    const key = `${stat.kind}${stat.n}`;
    const series = kept.get(key) ?? work(stat).map(shown);
    kept.set(key, series);
    return series;
  };
}

/** Where the `n` solves of the average that ends at `end` are, oldest first. */
export function sessionWindow(
  session: ArrayLike<number>,
  end: number,
  n: number,
): number[] {
  const places: number[] = [];
  for (let i = end; i >= 0 && places.length < n; i--)
    if (session[i] === session[end]) places.push(i);
  return places.reverse();
}

const averages: Record<
  "time" | "moves" | "multi",
  readonly { name: BestName; stat: Stat }[]
> = {
  time: [
    { name: "ao5", stat: { kind: "ao", n: 5 } },
    { name: "ao12", stat: { kind: "ao", n: 12 } },
    { name: "ao100", stat: { kind: "ao", n: 100 } },
  ],
  moves: [{ name: "mo3", stat: { kind: "mo", n: 3 } }],
  multi: [],
};

/**
 * A person's bests of one puzzle: the one rule, wherever a personal best is stated. An
 * average is consecutive solves of one session, never of two, and the puzzle's best is
 * the best over its sessions; equal ones stand where the first was made. Solves of
 * sessions that interleave in time do not break each other's averages. A result that has
 * only ever been DNF, or was never reached, is left out.
 */
export function eventBests(
  { values, session }: EventSolves,
  kind: "time" | "moves" | "multi",
  /** The averages of these solves, when some are worked out already. */
  within: SessionAverages = sessionRolling({ values, session }),
): EventBest[] {
  return [
    { name: "single" as const, series: values },
    ...averages[kind].map(({ name, stat }) => ({ name, series: within(stat) })),
  ]
    .map((each) => ({ ...each, records: pbHistory(each.series) }))
    .filter(({ records }) => records.length > 0);
}
