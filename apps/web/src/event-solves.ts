import { countedSeries, type EventId, eventInfo } from "@cubehaus/core";
import {
  type BestName,
  eventBests,
  type SessionAverages,
  sessionRolling,
  sessionWindow,
  shownAverage,
} from "@cubehaus/stats";
import type { ProgressSeries, Store } from "@cubehaus/storage";

/** Which solves of a puzzle: full ones on its own scrambles, or those of drills. */
export type SolveKind = "standard" | "drill";

/** A read of solves with those of the other kind left out, as if they were not there. */
export type EventSolves = {
  values: Float64Array;
  startedAt: Float64Array;
  /** Each solve's session, a key of `sessionIds`. */
  session: Float64Array;
  sessionIds: Readonly<Record<number, string>>;
  /** Each solve's row in the store (`atRows`). */
  row: Float64Array;
  plus2?: Float64Array | undefined;
  inspectionMs?: Float64Array | undefined;
  /** Where each stood in the whole read; null when nothing was left out. */
  from: Uint32Array | null;
  /** Their averages, each worked out once: the chart, the bests and the profile share them. */
  averages: SessionAverages;
};

/** By the times of a read: the store hands the same ones out until something changes. */
const picked = new WeakMap<Float64Array, Map<string, EventSolves>>();

/** The solves of one kind in a read. Times count as the timer shows them. */
export function solvesOfKind(
  read: ProgressSeries,
  event: EventId,
  kind: SolveKind = "standard",
  precision: 2 | 3 = 2,
): EventSolves {
  const key = `${event} ${kind} ${precision}`;
  const known = picked.get(read.values) ?? new Map<string, EventSolves>();
  picked.set(read.values, known);
  let solves = known.get(key);
  if (!solves) {
    solves = pickSolves(read, event, kind, precision);
    known.set(key, solves);
  }
  return { ...solves, sessionIds: read.sessionIds ?? {} };
}

function pickSolves(
  read: ProgressSeries,
  event: EventId,
  kind: SolveKind,
  precision: 2 | 3,
): EventSolves {
  const { drill } = read;
  const wanted = kind === "drill" ? 1 : 0;
  const from =
    drill || wanted
      ? Uint32Array.from(read.values.keys()).filter(
          (i) => (drill?.[i] ?? 0) === wanted,
        )
      : null;
  const pick = (all: Float64Array) =>
    from ? Float64Array.from(from, (i) => all[i] as number) : all;
  const none = () => new Float64Array(read.values.length);
  const raw = pick(read.values);
  const values =
    eventInfo(event).kind === "time" ? countedSeries(raw, precision) : raw;
  const session = pick(read.session ?? none());
  return {
    values,
    averages: sessionRolling(
      { values, session },
      eventInfo(event).kind === "time"
        ? (average) => shownAverage(average, precision)
        : undefined,
    ),
    startedAt: pick(read.startedAt),
    session,
    sessionIds: read.sessionIds ?? {},
    row: pick(read.row ?? none()),
    plus2: read.plus2 && pick(read.plus2),
    inspectionMs: read.inspectionMs && pick(read.inspectionMs),
    from,
  };
}

/**
 * Every solve's number in its own session, as the list and its window say it: the solves
 * left out of `EventSolves` are counted, those of other sessions are not.
 */
export function numbersOf(
  { values, session }: ProgressSeries,
  from: EventSolves["from"],
): Float64Array {
  const last = new Map<number, number>();
  const all = Float64Array.from(values, (_, i) => {
    const of = session?.[i] ?? 0;
    const no = (last.get(of) ?? 0) + 1;
    last.set(of, no);
    return no;
  });
  return from ? Float64Array.from(from, (i) => all[i] as number) : all;
}

/** The kind most of a read's solves are of. */
export function mainKind({ values, drill }: ProgressSeries): SolveKind {
  let drills = 0;
  for (const each of drill ?? []) drills += each;
  return drills * 2 > values.length ? "drill" : "standard";
}

/**
 * Every solve of a puzzle: every session of it, archived and imported ones too, and none
 * from the trash or of a session kept out of the records. Drills are marked, not left
 * out (`solvesOfKind`).
 */
export function readEvent(
  store: Store,
  sessions: readonly { id: string; event: EventId }[],
  event: EventId,
  /** Those of sessions kept out of the records as well: practice, not results. */
  every = false,
): Promise<ProgressSeries> {
  return store.solves.scopedSeries({
    kind: "selection",
    ids: sessions.filter((each) => each.event === event).map(({ id }) => id),
    event,
    ...(every ? { every } : {}),
  });
}

/** The solves of one result, to open it over them. */
export type ResultSolves = {
  /** Their rows in the store, oldest first. */
  rows: number[];
  /** No solve of their session lies between them: they can be numbered in a row. */
  unbroken: boolean;
};

export const resultSizes = {
  single: 1,
  mo3: 3,
  ao5: 5,
  ao12: 12,
  ao100: 100,
} as const satisfies Record<BestName, number>;

/** The solves of the result that ends at `index`; `read` is what `solves` came from. */
export function solvesOfResult(
  solves: EventSolves,
  read: ProgressSeries,
  name: BestName,
  index: number,
): ResultSolves {
  const { session, row, from } = solves;
  const places = sessionWindow(session, index, resultSizes[name]);
  const first = places[0] as number;
  let between = 0;
  if (from && read.session)
    for (let i = from[first] as number; i <= (from[index] as number); i++)
      if (read.session[i] === session[index]) between++;
  return {
    rows: places.map((place) => row[place] as number),
    unbroken: !from || between === places.length,
  };
}

export type PersonalBest = ResultSolves & {
  name: BestName;
  value: number;
  /** When its last solve started. */
  at: number;
  /** The session it was made in. */
  sessionId: string;
};

/**
 * The person's bests of a puzzle, with the day and the session of each. Only solves on
 * its own scrambles count: a drill's are left out, and the solves on either side of one
 * follow each other.
 */
export function personalBests(
  read: ProgressSeries,
  event: EventId,
  precision: 2 | 3 = 2,
): PersonalBest[] {
  const solves = solvesOfKind(read, event, "standard", precision);
  return eventBests(solves, eventInfo(event).kind, solves.averages).map(
    ({ name, series, records }) => {
      const index = records.at(-1) as number;
      return {
        name,
        value: series[index] as number,
        at: solves.startedAt[index] as number,
        sessionId: solves.sessionIds[solves.session[index] as number] ?? "",
        ...solvesOfResult(solves, read, name, index),
      };
    },
  );
}
