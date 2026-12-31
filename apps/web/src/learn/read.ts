import type { Store, TrainerAttempt } from "@cubehaus/storage";
import { useEffect, useState } from "react";
import type { AppView, createAppState } from "../app-state";
import { replayDrillChanges } from "../db/drill-journal";
import { useRefusal } from "../ready-lazy";
import { LOG } from "../trainers/log";
import { type Knowledge, knowledge, type Said } from "./know";
import { readWords } from "./know-store";
import { CROSS_SET, crossTries } from "./parts";

export type App = ReturnType<typeof createAppState>;

/** What is kept of one set: its attempts, what is in turn, the words tapped. */
export type SetKnow = {
  set: string;
  tries: readonly TrainerAttempt[];
  /** Kept in turn: ticked in an older build, or tried or marked since. */
  inTurn: ReadonlySet<string>;
  said: ReadonlyMap<string, Said>;
  fluent: boolean;
  know: Knowledge;
};

/**
 * A person whose usual 3×3 solve is this quick makes a cross and every pair without
 * thinking of it, whatever they have or have not tried here: the cross and F2L, which
 * are understood and not memorised, start as Known for them. Algorithms to memorise never do.
 */
export const FLUENT_MS = 25_000;
const PACE_OF = 50;
const FLUENT_SETS = ["f2l", "f2l-left", "f2l-back", "f2l-back-left", CROSS_SET];

export const storeOf = (view: AppView): Store | null =>
  view.dbState && "store" in view.dbState ? view.dbState.store : null;

/**
 * The median of about the last fifty 3×3 solves, of the sessions last used; null under
 * twelve. A session begun today does not make a beginner of anybody.
 */
async function readPace(store: Store): Promise<number | null> {
  const rows = await store.sessions.switchRows();
  const used = rows
    .filter((row) => row.event === "333" && row.last)
    .sort((a, b) => (b.last?.startedAt ?? 0) - (a.last?.startedAt ?? 0));
  const times: number[] = [];
  for (const { id } of used) {
    if (times.length >= PACE_OF) break;
    const solves = await store.solves.page(id, {
      limit: PACE_OF - times.length,
    });
    for (const solve of solves)
      if (!solve.dnf) times.push(solve.timeMs + solve.plus2 * 2000);
  }
  times.sort((a, b) => a - b);
  return times.length < 12 ? null : (times[times.length >> 1] as number);
}

/** Every timed 3×3 solve there is, of all sessions: when it was made and its time (ms). */
export async function solvesOf333(
  view: AppView,
): Promise<{ at: number; ms: number }[]> {
  const store = storeOf(view);
  if (!store) return [];
  const rows = await store.sessions.switchRows();
  const all = await Promise.all(
    rows
      .filter((row) => row.event === "333" && row.last)
      .map((row) => store.solves.series(row.id)),
  );
  return all.flatMap(({ values, startedAt }) =>
    Array.from(startedAt, (at, i) => ({ at, ms: values[i] ?? Number.NaN })),
  );
}

let pace: { store: Store; at: number; ms: Promise<number | null> } | null =
  null;
function paceNow(store: Store | null): Promise<number | null> {
  if (!store) return Promise.resolve(null);
  if (pace?.store !== store || Date.now() - pace.at > 60_000)
    pace = {
      store,
      at: Date.now(),
      ms: readPace(store).catch(() => null),
    };
  return pace.ms;
}
const under = (limit: number) => async (store: Store | null) =>
  ((await paceNow(store)) ?? Number.POSITIVE_INFINITY) <= limit;
export const isFluent = under(FLUENT_MS);
/**
 * Whether the solves alone say the beginner's path is long behind: nobody solves this fast
 * on it. The first screen is then for practising, though nothing was ever tried here.
 */
export const isSwift = under(15_000);

/** What the person knows of a set, from what is stored of it. */
export function knowSet(
  set: string,
  tries: readonly TrainerAttempt[],
  inTurn: ReadonlySet<string>,
  said: ReadonlyMap<string, Said> | undefined,
  fluent: boolean,
): SetKnow {
  const words = said ?? new Map<string, Said>();
  return {
    set,
    tries,
    inTurn,
    said: words,
    fluent,
    know: knowledge(tries, words, fluent && FLUENT_SETS.includes(set), inTurn),
  };
}

/** Whether a case's id is of this set: `f2l` holds `f2l-0120` and not `f2l-left-0120`. */
export const setHolds = (set: string, id: string) =>
  id.startsWith(`${set}-`) && /^\d/.test(id.slice(set.length + 1));

/** The F2L trainer keeps its cases' attempts in a log of its own (trainers/log.ts). */
const CASES = "cases:";

export async function readSets(
  app: App,
  view: AppView,
  sets: readonly string[],
): Promise<Map<string, SetKnow>> {
  const store = app.trainer();
  const stored = app.storedSettings();
  if (!store)
    return new Map(
      sets.map((set) => [set, knowSet(set, [], new Set(), undefined, false)]),
    );
  await replayDrillChanges(store);
  const inTrainer = sets.some((set) => set === "f2l" || set.startsWith("f2l-"))
    ? (await store.attempts(LOG.f2lParts)).filter((each) =>
        each.caseId.startsWith(CASES),
      )
    : [];
  const [words, fluent, rows] = await Promise.all([
    stored ? readWords(stored) : new Map<string, Map<string, Said>>(),
    isFluent(app.store()),
    Promise.all(
      sets.map(async (set) => {
        const [tries, cases] = await Promise.all([
          store.attempts(set),
          store.cases(set),
        ]);
        const also = inTrainer
          .map((each) => ({ ...each, caseId: each.caseId.slice(CASES.length) }))
          .filter((each) => setHolds(set, each.caseId));
        return {
          set,
          tries:
            also.length > 0
              ? [...tries, ...also].sort((a, b) => a.at - b.at)
              : tries,
          inTurn: new Set(cases.map((c) => c.caseId)),
        };
      }),
    ),
  ]);
  return new Map(
    rows.map(({ set, tries, inTurn }) => [
      set,
      knowSet(set, tries, inTurn, words.get(set), fluent),
    ]),
  );
}

/** The cross's steps read the cross trainer's attempts as well as their own. */
export async function readCross(app: App, view: AppView) {
  const sets = await readSets(app, view, [CROSS_SET, LOG.cross]);
  const own = sets.get(CROSS_SET) as SetKnow;
  return {
    own,
    tries: crossTries(own.tries, sets.get(LOG.cross)?.tries ?? []),
    fluent: await isFluent(app.store()),
  };
}

/**
 * Something read from the database, again whenever `key` changes; what was read before
 * stands until the new comes, and what was read on an earlier visit at once, so the
 * screen never opens empty.
 */
let kept = new Map<string, unknown>();
let keptOf: Store | null = null;
/** Another database (an account, a backup put back): nothing of the last one stands. */
function keepFor(store: Store | null) {
  if (!store || keptOf === store) return;
  keptOf = store;
  kept = new Map();
  early = new Map();
}

/** Reads begun by a finger going down on the way in, for the screen it is opening. */
let early = new Map<string, { at: number; of: Promise<unknown> }>();
const EARLY_MS = 1000;
/** The reads of the screens in view: one begun now would only be left over for later. */
const open = new Map<string, number>();
/** Something they tell of has changed: what was begun before that is not handed out. */
export function forgetAhead(): void {
  early.clear();
}
/** Begins a screen's read before the screen is there, so it comes in with its content. */
export function readAhead<T>(
  view: AppView,
  key: string,
  read: () => Promise<T>,
): void {
  const store = storeOf(view);
  if (!store) return;
  keepFor(store);
  // The code can come after the press it was asked for by: the screen has read by itself.
  if (open.has(key)) return;
  if (Date.now() - (early.get(key)?.at ?? 0) < EARLY_MS) return;
  const of = read().then((value) => {
    if (keptOf === store) kept.set(key, value);
    return value;
  });
  of.catch(() => {});
  early.set(key, { at: Date.now(), of });
}
/** The read just begun for this screen, once; an older one no longer says how things are. */
function begun<T>(key: string): Promise<T> | null {
  const found = early.get(key);
  early.delete(key);
  return found && Date.now() - found.at < EARLY_MS
    ? (found.of as Promise<T>)
    : null;
}
export function useRead<T>(
  app: App,
  view: AppView,
  key: string,
  read: () => Promise<T>,
): [T | null, () => void] {
  const opening = view.dbState === null;
  const store = storeOf(view);
  keepFor(store);
  const [value, setValue] = useState<{ key: string; of: T } | null>(() =>
    kept.has(key) ? { key, of: kept.get(key) as T } : null,
  );
  const [again, setAgain] = useState(0);
  const refused = useRefusal();
  useEffect(() => {
    open.set(key, (open.get(key) ?? 0) + 1);
    return () => {
      const left = (open.get(key) ?? 1) - 1;
      if (left > 0) open.set(key, left);
      else open.delete(key);
    };
  }, [key]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` names what `read` reads.
  useEffect(() => {
    if (opening) return;
    let stale = false;
    void (begun<T>(key) ?? read()).then(
      (of) => {
        if (stale) return;
        kept.set(key, of);
        setValue({ key, of });
      },
      (error: unknown) => {
        // What was read before stands.
        if (!stale && !kept.has(key)) refused(error);
      },
    );
    return () => {
      stale = true;
    };
  }, [opening, store, key, again]);
  return [
    value?.key === key ? value.of : null,
    () => setAgain((count) => count + 1),
  ];
}
