import {
  afterPenaltyKey,
  countedSeries,
  type EventId,
  eventInfo,
  type Folder,
  hasTimePenalty,
  marksFor,
  nextPlus2,
  type Penalty,
  packComment,
  resultValue,
  type Session,
  type Solve,
  type SolveMark,
} from "@cubehaus/core";
import { parseStat, type StatId, shownAverage } from "@cubehaus/stats";
import {
  HistoryChangedError,
  type HistoryOwner,
  KEPT_OUT,
  type Layout,
  MergeError,
  type MergeReceipt,
  MoveError,
  RepeatError,
  SplitError,
  type SplitReceipt,
  type Store,
  sessionRecordsKey,
  sessionRecordsPrefix,
  type TrashEntry,
} from "@cubehaus/storage";
import { createActivityRecorder } from "./activity/recorder";
import { forgetAnalysis } from "./advice/advice-client";
import type { ExportFileResult, RestoreFileResult } from "./backup-file";
import {
  createDefaultSession,
  currentSessionKey,
  flushPending,
  loadSessions,
  noRoom,
  previousSessionKey,
  RefusedSolveError,
} from "./db/flow";
import { createNoteJournal, type NoteJournal } from "./db/notes";
import type { DbState } from "./db/open";
import {
  memoryStorage,
  type PendingJournal,
  type SolveOwner,
  type WaitingSolve,
} from "./db/pending";
import { writeWaitingOwn } from "./db/personal-algs";
import type { DbRecovery } from "./db/recovery";
import { shownDb } from "./db/shown-db";
import { ownerSilent } from "./db/tabs";
import { withWaiting } from "./db/waiting-solves";
import type {
  ImportFileResult,
  ImportInput,
  ImportPreviewResult,
} from "./import";
import {
  type Keymap,
  keymapKey,
  parseKeymap,
  validateBindings,
} from "./keys/keymap";
import { isMacPlatform } from "./keys/label";
import { cleanName } from "./session-grid";
import {
  type LayoutItem,
  listed,
  type Place,
  sessionOrder,
  tree,
} from "./session-order";
import {
  createSessionStats,
  type SessionStats,
  selectedSlots,
  sessionWindows,
  slotKey,
  supportsStat,
} from "./session-stats";
import {
  applies,
  changeSetting,
  defaultSettings,
  loadSettings,
  migrateSessionScope,
  resetAllSettings,
  type Settings,
  sessionIsApart,
  sessionSettingsKey,
  setSessionApart,
} from "./settings";
import { text } from "./text";
import {
  loadTheme,
  saveTheme,
  type ThemeBase,
  type ThemeDocument,
} from "./theme-document";
import { createUndoStack, type UndoEntry, type UndoOfferKind } from "./undo";
import { count, countSetting, countSolve, countTimer } from "./usage/count";

const defaultPageSize = 200;
/**
 * How long a solve's write may go unanswered before the history counts as failed. A
 * write lands in 4 to 40 ms; a database that has not answered in 10 s is wedged, and
 * the person is told while the solve still waits in the journal.
 */
const WRITE_MS = 10_000;

export interface SolveRow {
  solve: Solve;
  no: number;
  ao5: number;
  ao12: number;
  // The newest solve equals or beats every earlier single (9i1a: equal counts).
  record?: boolean;
}

const windowSize = { ao5: 5, ao12: 12, mo3: 3, ao100: 100 } as const;

// Which of the newest numbers equal or beat every earlier one of their kind.
// A number with nothing earlier to compare with is not a record.
export type Records = { best: boolean } & Partial<Record<StatId, boolean>>;

export interface AppView {
  dbState: DbState | null;
  current: Session | null;
  sessions: readonly Session[];
  rows: readonly SolveRow[];
  /**
   * The solve the timer and the edits stand on when no other is on show: the first of the
   * rows not dated ahead of now. A solve brought in with such a date stands over the one
   * just made, and Delete took that one.
   */
  newest: SolveRow | undefined;
  stats: SessionStats;
  newestIsBest: boolean;
  records: Records;
  canUndo: boolean;
  undoDeletedAt: number | undefined;
  /** The newest delete or penalty, which a phone offers to undo for a few seconds. */
  undoOffer: { at: number; kind: UndoOfferKind } | undefined;
  settings: Settings;
  /** The open session keeps its own settings of solving (settings.ts `scopedSettings`). */
  apart: boolean;
  /** Sessions whose solves are in no best but their own (storage records.ts). */
  keptOut: ReadonlySet<string>;
  keymap: Keymap;
  /** The custom theme as stored, or null when none was made. */
  customTheme: ThemeDocument | null;
  /** Pending solves held only in memory: neither the database nor storage has them. */
  unsaved: number;
  /** No room left on the device: what is here reads, and new solves wait. */
  full: boolean;
  /** Includes durable entries when history cannot open. */
  rescueCount: number;
  /** The session open before this one, for S then Enter. */
  previousId: string | null;
  /** Folders of sessions; `sessions` is in list order, folders opened. */
  folders: readonly Folder[];
  /**
   * A past solve shown in place of the newest (↑ ↓, or picked in the file): its number
   * and the numbers as they stood then. Null while the newest is shown.
   */
  shown: ShownSolve | null;
  browsing: boolean;
  /** Solves of the open session picked together (Shift or Mod with a click or arrow). */
  selected: ReadonlySet<string>;
  /**
   * R: the timer takes the scramble of a past solve (the root) again. Every attempt on it
   * is listed, the root first; edits go to the attempt on show.
   */
  repeat: RepeatView | null;
  /** Solves of the open session since local midnight. */
  today: number;
}

export interface RepeatView {
  root: Solve;
  /** The root's number in the session. */
  no: number;
  /** The root, then its repeats, oldest first. */
  attempts: readonly Solve[];
  /** The attempt on show: the newest, or one picked from the list. */
  shown: Solve;
}

/** What a move did: how many went where, or why none did. */
export type MoveResult =
  | { moved: number; to: Session }
  | { error: MoveError["reason"] | "nothing" };

/** What a split did: the new session and how many solves it took, or why none moved. */
export type SplitResult =
  | { moved: number; into: Session }
  | { error: SplitError["reason"] | "nothing" };

/** What a merge did: the session the others went into, or why nothing changed. */
export type MergeResult =
  | { into: Session }
  | { error: MergeError["reason"] | "nothing" };

type PenaltyState = { plus2: number; dnf: boolean };

/** What a penalty edit did, in the words a phone says beside its Undo. */
function penaltyOffer(
  action: Penalty,
  before: PenaltyState,
  after: PenaltyState,
): NonNullable<UndoEntry["offer"]> {
  const at = performance.now();
  if (action === "ok") return { at, kind: "clean" };
  if (action === "dnf") return { at, kind: after.dnf ? "dnf" : "dnf-off" };
  // From DNF to +2 by the choice: the solve is now a +2, whatever its count was.
  const on = after.plus2 > before.plus2 || (before.dnf && !after.dnf);
  return { at, kind: on ? "plus2" : "plus2-off" };
}

export interface ShownSolve {
  solve: Solve;
  no: number;
  stats: ReturnType<ReturnType<typeof createSessionStats>["upTo"]>;
}

/** The newest solve but for those dated ahead of now; of nothing else, the newest there is. */
const latestOf = (rows: readonly Solve[], now = Date.now()) =>
  rows.find(({ startedAt }) => startedAt <= now) ?? rows[0];

function recordsOf(stats: SessionStats, newestIsBest: boolean): Records {
  const records = {
    best: stats.count >= 2 && newestIsBest,
  } as Records;
  for (const [name, n] of Object.entries(windowSize) as [
    keyof typeof windowSize,
    number,
  ][]) {
    const current = stats[name];
    records[name] =
      stats.count > n &&
      Number.isFinite(current) &&
      current === stats[`${name}-best`];
  }
  for (const name of Object.keys(stats) as StatId[]) {
    if (!name.startsWith("ao") || Object.hasOwn(records, name)) continue;
    const stat = parseStat(name);
    if (stat)
      records[name] =
        stats.count > stat.n &&
        Number.isFinite(stats[name]) &&
        stats[name] === stats[`${name as `ao${number}`}-best`];
  }
  return records;
}

type PenaltyFields = Pick<Solve, "plus2" | "dnf">;

function compare(a: Solve, b: Solve): number {
  return a.startedAt - b.startedAt || (a.id < b.id ? -1 : Number(a.id > b.id));
}

function dateBound(dates: Float64Array, at: number, upper = false): number {
  let low = 0;
  let high = dates.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    const date = dates[mid] as number;
    if (date < at || (upper && date === at)) low = mid + 1;
    else high = mid;
  }
  return low;
}

class NoAnswerError extends Error {
  constructor() {
    super("The solve history did not answer a write.");
  }
}

export function createAppState(
  journal: PendingJournal,
  onChange: (view: AppView) => void,
  /**
   * `pageSize`: newest solves held in memory (tests use a small one). `notes`: where a
   * comment waits for its write. `signedIn`: the account whose a solve timed now is.
   */
  {
    pageSize = defaultPageSize,
    notes = createNoteJournal(memoryStorage()),
    drafts = createNoteJournal(memoryStorage()),
    signedIn = () => null,
  }: {
    pageSize?: number;
    notes?: NoteJournal;
    drafts?: NoteJournal;
    signedIn?: () => string | null;
  } = {},
) {
  // Only a new page recovers unfinished edits. Another tab opening its
  // history must not commit what is still being typed in this tab.
  for (const draft of drafts.all()) {
    notes.add(draft);
    drafts.confirm(draft);
  }
  const history = createUndoStack<Store>();
  const activity = createActivityRecorder();
  let trackedTrainer: Store["trainer"] | undefined;
  let trainerSource: Store["trainer"] | undefined;
  // Told once a trainer attempt is kept or marked: a goal's count shown over a trainer.
  const attemptWatchers = new Set<() => void>();
  const attemptsChanged = <T>(value: T) => {
    for (const watcher of attemptWatchers) watcher();
    return value;
  };
  const knownSessions = new Set<string>();
  // The solves written to a history that lives in memory only (db/flow.ts, flushPending).
  let inMemory: Set<string> | undefined;
  /** The way out of a history that opened and turned out to be damaged. */
  let recovery: DbRecovery | undefined;
  /** The last write was refused for want of room: what is here still reads. */
  let full = false;
  let refused = false;
  // Solves the history has not taken (no room, or refused for what is in them): on show,
  // read with the stored ones (db/waiting-solves.ts), and in the journal.
  const waitingRoom = new Map<string, WaitingSolve>();
  /** Whose the open history is, as last read; none where nothing here syncs. */
  let owner: HistoryOwner | undefined;
  /** Another history is here than the one whose sessions this tab knows: read them first. */
  let outdated = false;
  /** The account the solves on show were last chosen for. */
  let seenFor = signedIn();
  /** The history as it was opened, and `store` with what waits for it (db/waiting-solves.ts). */
  let stored: Store | undefined;
  /** Waiting solves the history will not take as they are; asked once a visit. */
  const unwritable = new Set<string>();
  // The dropped-write hook can leave a solve visible before replay. The cache
  // already contains these solves, so their eventual insert only confirms them.
  let staged: Solve | null = null;
  let stagedInSeries = false;
  let unwrittenIndex: number | undefined;
  let dbState: DbState | null = null;
  let shownState: { of: DbState; as: DbState } | null = null;
  let current: Session | null = null;
  let previousId: string | null = null;
  // The open session and the one before it as the database has them.
  let choiceKept: { current: string | null; previous: string | null } = {
    current: null,
    previous: null,
  };
  /** The open session when a full device refused to write which it is. */
  let unkept: string | null = null;
  // The same, asked of the database and not yet answered. A history taken over from another
  // tab may never have got it, and the person's choice is then made again.
  let landing: { current: string; previous: string | null } | null = null;
  let settings = defaultSettings();
  let apart = false;
  let keptOut: ReadonlySet<string> = new Set();
  // Settings stored the earlier way are moved over once, and looked at again whenever
  // the history is read anew (a restore, another device's changes).
  let scopeSettled = false;
  let keymap: Keymap = {};
  let customTheme: ThemeDocument | null = null;
  let sessions: Session[] = [];
  let folders: Folder[] = [];
  let rows: Solve[] = [];
  let series = createSessionStats();
  let limit = pageSize;
  let store: Store | undefined;
  let lastFile: { token: string; name: string } | null = null;
  // The past solve on show, by its row; null: the newest, live. Its index is kept with it.
  let shown: Solve | null = null;
  let shownIndex = 0;
  // Solves picked together, by ID, and the solve a range is counted from.
  let selected = new Set<string>();
  let anchor: Solve | null = null;
  let queue = Promise.resolve();
  let published: AppView | undefined;
  // R: the solve whose scramble is timed again, its repeats, the one on show.
  let again: {
    root: Solve;
    no: number;
    repeats: Solve[];
    shownId: string;
  } | null = null;

  function solveRow(solve: Solve, offset: number, stats = series): SolveRow {
    const index = stats.count - 1 - offset;
    return {
      solve,
      no: index + 1,
      ao5: stats.at("ao5", index),
      ao12: stats.at("ao12", index),
    };
  }

  /** The averages of an event as they are shown, which is how they are compared too. */
  function shownFor(event: EventId) {
    const { precision } = settings;
    return eventInfo(event).kind === "time"
      ? (average: number) => shownAverage(average, precision)
      : undefined;
  }

  function markOpenStep(name: string) {
    if (
      import.meta.env.VITE_TEST_HOOKS === "1" &&
      new URLSearchParams(globalThis.location?.search).has("seed")
    )
      performance.mark(`cubehaus:${name}`);
  }

  /** The history as the screens have it, with what waits in its store (db/shown-db.ts). */
  function onShow(): DbState | null {
    if (
      !store ||
      (dbState?.kind !== "persistent" && dbState?.kind !== "memory")
    )
      return dbState;
    if (shownState?.of !== dbState)
      shownState = {
        of: dbState,
        as: shownDb(dbState, store, () => waitingRoom.size > 0),
      };
    return shownState.as;
  }

  function snapshot(): AppView {
    const waiting = store ? [] : notDeleted();
    const fallback = waiting
      .filter((solve) => solve.repeatOf === undefined)
      .sort(compare);
    const stats = store
      ? series
      : createSessionStats(
          Float64Array.from(fallback, (solve) =>
            resultValue(solve, settings.precision),
          ),
          undefined,
          undefined,
          shownFor(current?.event ?? "333"),
        );
    const visible = store ? rows : fallback.slice(-pageSize).reverse();
    const summary = stats.stats();
    const newest = visible[0];
    const value = newest ? resultValue(newest, settings.precision) : NaN;
    const newestIsBest = Number.isFinite(value) && value === summary.best;
    const records = recordsOf(summary, newestIsBest);
    const drawn = visible.map((solve, i) => {
      const row = solveRow(solve, i, stats);
      if (i === 0 && records.best) row.record = true;
      return row;
    });
    const latest = latestOf(visible);
    return {
      dbState: onShow(),
      current,
      sessions,
      rows: drawn,
      newest: drawn.find(({ solve }) => solve === latest),
      stats: summary,
      newestIsBest,
      records,
      canUndo: history.size > 0,
      undoDeletedAt: history.deletedAt,
      undoOffer: history.offer,
      settings,
      apart,
      keptOut,
      keymap,
      customTheme,
      full,
      rescueCount: dbState?.kind === "failed" ? waiting.length : 0,
      unsaved: journal.durability() === "memory" ? unsaved().length : 0,
      previousId,
      folders,
      shown:
        store && shown
          ? { solve: shown, no: shownIndex + 1, stats: series.upTo(shownIndex) }
          : null,
      browsing: store !== undefined && shown !== null,
      selected: new Set(selected),
      repeat: again && repeatView(again),
      today: store
        ? dateBound(series.dates, new Date().setHours(24, 0, 0, 0)) -
          dateBound(series.dates, new Date().setHours(0, 0, 0, 0))
        : 0,
    };
  }

  function repeatView(state: NonNullable<typeof again>): RepeatView {
    const attempts = [state.root, ...state.repeats];
    return {
      root: state.root,
      no: state.no,
      attempts,
      shown:
        attempts.find((attempt) => attempt.id === state.shownId) ??
        attempts.at(-1) ??
        state.root,
    };
  }

  /** The root's row and the shown copy keep the count of its repeats. */
  function countRepeats(rootId: string, repeats: number) {
    const mark = (solve: Solve): Solve => {
      if (solve.id !== rootId) return solve;
      const { repeats: _, ...rest } = solve;
      return repeats ? { ...rest, repeats } : rest;
    };
    rows = rows.map(mark);
    if (shown) shown = mark(shown);
    if (again?.root.id === rootId) again = { ...again, root: mark(again.root) };
  }

  /** Whose a solve is that is timed now. */
  function under(): SolveOwner | undefined {
    const account = signedIn();
    // The history of another account, still here, is not this one's: only the account
    // says where the solve belongs.
    if (owner && (account === null || account === owner.account))
      return {
        ...(owner.name && { history: owner.name }),
        ...(owner.account !== null && { account: owner.account }),
      };
    // Nobody's history yet: a first sign-in brings it along whole. Not known to be so by a
    // tab that has not looked since someone signed in.
    if (owner?.account === null && owner.name && account === seenFor)
      return { history: owner.name };
    return account === null ? undefined : { account };
  }

  /** Whether a waiting solve belongs in the open history. No other one is written to it. */
  function belongs({ under }: WaitingSolve): boolean {
    if (!under) return true;
    if (!owner) {
      const account = signedIn();
      return (
        under.account === undefined ||
        under.account === account ||
        (account === null && under.history !== undefined)
      );
    }
    if (under.history !== undefined && under.history === owner.name)
      return true;
    // Nobody's yet, and timed by the one signed in before anything was known of it.
    if (
      owner.account === null &&
      under.history === undefined &&
      under.account === signedIn()
    )
      return true;
    return (under.account ?? null) === owner.account;
  }

  /**
   * Another account is signed in over the history here, which may be removed at a press:
   * what still waits for it waits on, and is there when its own account comes back.
   */
  function heldBack(): boolean {
    const account = signedIn();
    return !!owner?.account && account !== null && account !== owner.account;
  }

  /**
   * It waited for a history that was removed since, and what its account holds has not come
   * back yet: neither has its session, or the solve it is a further attempt of.
   */
  const early = ({ under }: WaitingSolve) =>
    !!owner?.account &&
    !owner.attached &&
    under?.history !== undefined &&
    under.history !== owner.name;

  /** Whether a waiting solve is written into the open history now. */
  const goesIn = (solve: WaitingSolve) =>
    belongs(solve) && !heldBack() && !early(solve);

  /**
   * Whether a waiting solve is on show: it belongs here, or it is of the account signed in
   * while the history is not yet that account's. Another account's are not: they wait in
   * the journal until that account has its history here again.
   */
  const visible = (solve: WaitingSolve): boolean => {
    if (belongs(solve)) return true;
    const account = signedIn();
    return account === null
      ? owner?.account === null
      : solve.under?.account === account;
  };

  const notDeleted = (): WaitingSolve[] =>
    journal
      .all()
      .filter((solve) => solve.deletedAt === undefined && visible(solve));

  /** What goes with this tab, whoever's it is, and what waits beside it. */
  const unsaved = (): WaitingSolve[] =>
    journal
      .all()
      .filter(
        (solve) =>
          solve.deletedAt === undefined &&
          (visible(solve) || journal.unstored(solve.id)),
      );

  /** What a copy has to hold beside what is stored: solves there was no room for. */
  const unstored = () => (inMemory ? [] : journal.all().filter(visible));

  /**
   * Reads whose the open history is. True when it is another one than before: the one
   * that was here has been removed for another account.
   */
  async function readOwner(db: Store): Promise<boolean> {
    claim();
    const before = owner;
    owner = await db.owner();
    seenFor = signedIn();
    const another = !!before && !!owner && before.name !== owner.name;
    if (another) {
      outdated = true;
      history.clear();
      lastFile = null;
    }
    claim();
    return another;
  }

  /**
   * A solve timed before anything was known of the history here, or before it became an
   * account's, is of it: said while it is still the same one.
   */
  function claim() {
    if (!owner) return;
    const under = {
      ...(owner.name && { history: owner.name }),
      ...(owner.account !== null && { account: owner.account }),
    };
    for (const solve of journal.all())
      if (
        belongs(solve) &&
        (!solve.under ||
          (owner.account === null
            ? solve.under.history === undefined && signedIn() === seenFor
            : solve.under.account === undefined))
      )
        journal.add({ ...solve, under });
  }

  function publish() {
    published = snapshot();
    onChange(published);
  }

  /**
   * A solve's write, given up when the database has not answered it in time: the solve
   * stays in the journal (written again on the next open, once), the history counts
   * as failed and says so, and the changes queued behind it are not held for good.
   */
  async function landed(write: Promise<void>, id?: string): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      // Through another tab the way there keeps the time (db/tabs.ts): a long job of that
      // tab's is waited for.
      if (dbState?.kind === "persistent" && dbState.remote) return;
      timer = setTimeout(() => reject(new NoAnswerError()), WRITE_MS);
    });
    try {
      await Promise.race([write, late]);
    } catch (error) {
      if (!id || !/constraint|cannot store/i.test(String(error))) throw error;
      unwritable.add(id);
      throw new RefusedSolveError(String(error));
    } finally {
      clearTimeout(timer);
    }
  }

  function fail(error: unknown) {
    // The tab holding the history went quiet: this one shows its own solves from the
    // journal until it reaches the history again (db/tabs.ts); nothing is broken.
    const reason = String(error);
    // A damaged history is put aside for a backup; one that only refused a write is not.
    const { restoreFile, saveReadable } = recovery ?? {};
    const damaged = /malformed|corrupt|not a database/i.test(reason);
    dbState = ownerSilent(error)
      ? { kind: "busy" }
      : {
          kind: "failed",
          reason,
          ...(recovery && {
            recovery: {
              ...(saveReadable && { saveReadable }),
              ...(damaged && restoreFile && { restoreFile }),
            },
          }),
        };
    store = undefined;
    full = false;
    waitingRoom.clear();
    series = createSessionStats();
    publish();
  }

  function run(operation: () => Promise<void>): Promise<void> {
    queue = queue
      .then(async () => {
        refused = false;
        await operation();
        full =
          refused ||
          [...waitingRoom.values()].some(
            (solve) => !unwritable.has(solve.id) && goesIn(solve),
          );
        publish();
      })
      .catch(async (error) => {
        if (await stillReads(error)) {
          full = true;
          publish();
        } else fail(error);
      });
    return queue;
  }

  /** Whether only a write was refused for want of room, and the history can be read. */
  async function stillReads(error: unknown): Promise<boolean> {
    if (!store || !current || !noRoom(error)) return false;
    // A history still being opened has nothing on show to keep.
    if (dbState?.kind !== "persistent" && dbState?.kind !== "memory")
      return false;
    if (dbState.store !== stored) return false;
    return store.solves
      .page(current.id, { limit: 1 })
      .then(() => true)
      .catch(() => false);
  }

  /**
   * Work whose failure is its caller's to tell: a copy that could not be made says nothing
   * about the history, which stays open.
   */
  async function answer<T>(operation: () => Promise<T>): Promise<T> {
    let outcome: { value: T } | undefined;
    let failure: unknown = new Error("The database is not open");
    await run(async () => {
      try {
        outcome = { value: await operation() };
      } catch (error) {
        failure = error;
        // Another tab holds the history and went quiet.
        if (ownerSilent(error)) throw error;
      }
    });
    if (!outcome) throw failure;
    return outcome.value;
  }

  /** A write that may be left out for want of room: it is said, and what follows goes on. */
  async function ifRoom(write: Promise<unknown>) {
    await write.catch((error) => {
      if (!noRoom(error)) throw error;
      refused = true;
    });
  }

  /** Writes what waits; without room it goes on waiting, and what follows may read. */
  const flushIfRoom = (db: Store) => ifRoom(flush(db));

  async function rereadRestored(db: Store) {
    outdated = false;
    void forgetAnalysis();
    scopeSettled = false;
    keymap = parseKeymap(await db.settings.get(keymapKey));
    customTheme = await loadTheme(db.settings);
    ({
      sessions,
      folders,
      current,
      previous: previousId,
      stored: choiceKept,
    } = await loadSessions(db));
    await readKeptOut(db);
    knownSessions.clear();
    for (const session of sessions) knownSessions.add(session.id);
    // The session picked while there was no room to write that is still the one open.
    const keep = sessions.find(({ id }) => id === unkept) ?? current;
    if (keep) await select(db, keep);
  }

  /**
   * Another tab changed the history: read it again, writing nothing (a write would send
   * the other tabs reading in turn). This tab keeps its own open session.
   */
  async function rereadForTab(db: Store) {
    outdated = false;
    keymap = parseKeymap(await db.settings.get(keymapKey));
    customTheme = await loadTheme(db.settings);
    const open = current?.id;
    const loaded = await loadSessions(db);
    await readKeptOut(db);
    choiceKept = loaded.stored;
    sessions = loaded.sessions;
    folders = loaded.folders;
    knownSessions.clear();
    for (const session of sessions) knownSessions.add(session.id);
    const keep = sessions.find(({ id }) => id === open) ?? loaded.current;
    await select(db, keep, limit, false);
  }

  async function select(
    db: Store,
    session: Session,
    pageLimit = pageSize,
    /** Stores it as the session open last; a reread for another tab's change does not. */
    remember = true,
  ) {
    const loaded = await db.solves.series(session.id);
    markOpenStep("series-read");
    const page = await db.solves.page(session.id, { limit: pageLimit });
    if (!scopeSettled || !remember) {
      await ifRoom(migrateSessionScope(db.settings, sessions));
      scopeSettled = true;
    }
    const loadedSettings = await loadSettings(
      db.settings,
      session.id,
      session.event,
    );
    const loadedApart = await sessionIsApart(db.settings, session.id);
    // The one open before is kept with the current one, in one write.
    const previous =
      current && current.id !== session.id ? current.id : previousId;
    if (remember) {
      previousId = previous;
      // Written only when it says something new, and not waited for: the solves show
      // while it lands, in its turn before anything asked of the database after it.
      if (
        choiceKept.current !== session.id ||
        (previous && choiceKept.previous !== previous)
      ) {
        const choice = {
          current: session.id,
          previous: previous ?? choiceKept.previous,
        };
        const before = choiceKept;
        choiceKept = choice;
        landing = choice;
        unkept = null;
        void db.settings
          .setAll({
            [currentSessionKey]: session.id,
            ...(previous ? { [previousSessionKey]: previous } : {}),
          })
          .then(
            () => {
              if (landing === choice) landing = null;
            },
            (error: unknown) => {
              if (choiceKept === choice) choiceKept = before;
              if (landing === choice && noRoom(error)) landing = null;
              // Lost with a tab that held the history: this one has it another way by now.
              if (store !== db) return;
              if (!noRoom(error)) fail(error);
              else {
                // A step still under way has it said at its end (`run`).
                refused = true;
                full = true;
                unkept = session.id;
                publish();
              }
            },
          );
      }
    }
    settings = loadedSettings;
    apart = loadedApart;
    current = session;
    // Another session: back to its newest, nothing picked, no repeat.
    shown = null;
    again = null;
    unselect();
    series = createSessionStats(
      // The store hands raw times; every statistic counts them as shown (countedMs).
      eventInfo(session.event).kind === "time"
        ? countedSeries(loaded.values, settings.precision)
        : loaded.values,
      loaded.startedAt,
      sessionWindows(session.event, settings.statSlots, settings.layout),
      shownFor(session.event),
    );
    markOpenStep("statistics-ready");
    rows = page;
    limit = pageLimit;
    stagedInSeries = false;
    unwrittenIndex = undefined;
    if (staged?.sessionId === session.id) await stage(db, staged);
  }

  /**
   * A puzzle's default name, numbered when a session already has it: the second 3×3
   * session is `3×3 2`, the next free number after that (digits read the same in every
   * language the app speaks).
   */
  function freeName(name: string): string {
    const taken = new Set(sessions.map((session) => session.name));
    if (!taken.has(name)) return name;
    for (let n = 2; ; n++)
      if (!taken.has(`${name} ${n}`)) return `${name} ${n}`;
  }

  async function position(db: Store, solve: Solve) {
    const dates = series.dates;
    const first = dateBound(dates, solve.startedAt);
    const end = dateBound(dates, solve.startedAt, true);
    if (first === end) return { index: first, exists: false };
    const ties = await db.solves.page(solve.sessionId, {
      atOrBefore: solve.startedAt,
      limit: end - first,
    });
    const ids = new Set(
      ties
        .filter((item) => item.startedAt === solve.startedAt)
        .map((item) => item.id),
    );
    if (stagedInSeries && staged?.startedAt === solve.startedAt)
      ids.add(staged.id);
    let index = first;
    for (const id of ids) if (id < solve.id) index++;
    return { index, exists: ids.has(solve.id) };
  }

  async function insert(solve: Solve, index: number) {
    await series.change(index, false, {
      value: resultValue(solve, settings.precision),
      at: solve.startedAt,
    });
    const offset = series.count - 1 - index;
    if (offset < limit) {
      rows.splice(offset, 0, solve);
      if (rows.length > limit) rows.pop();
    }
  }

  async function stage(db: Store, solve: Solve) {
    const location = await position(db, solve);
    if (!location.exists) {
      await insert(solve, location.index);
      unwrittenIndex = location.index;
    }
    stagedInSeries = true;
  }

  async function sessionForPending(
    db: Store,
    solve: WaitingSolve,
    selected: Session,
  ): Promise<WaitingSolve> {
    if (knownSessions.has(solve.sessionId)) return solve;
    // The journal is every tab's: a session another tab has just made is read first,
    // so its solve is not moved to one this tab knows.
    if (solve.sessionId) {
      await readOwner(db);
      if (outdated || !belongs(solve)) throw new RefusedSolveError();
      await readLayout(db);
      for (const session of sessions) knownSessions.add(session.id);
      if (knownSessions.has(solve.sessionId)) return solve;
      const home = await db.sessions.home(solve.sessionId);
      if (home) {
        // Merged into another one, here or on another device.
        if (home.deletedAt === null) return { ...solve, sessionId: home.id };
        // Deleted with this solve in it: into the trash with it, and back with it. One
        // finished after that is a new solve, and the open session has it.
        if (solve.startedAt + solve.timeMs <= home.deletedAt)
          return { ...solve, sessionId: home.id };
      }
    }
    // A pre-open attempt used the startup puzzle. Replaying it into a
    // different event would pair that event with the wrong scramble.
    let session =
      selected.event === solve.event
        ? selected
        : (sessions.find(
            (item) => item.event === solve.event && !item.archived,
          ) ?? sessions.find((item) => item.event === solve.event));
    if (!session) {
      session =
        solve.event === "333"
          ? await createDefaultSession(db)
          : await db.sessions.create({
              event: solve.event,
              name:
                text.events.find((item) => item.id === solve.event)?.name ??
                solve.event,
            });
      knownSessions.add(session.id);
      sessions = [...sessions, session];
    }
    return { ...solve, sessionId: session.id };
  }

  /**
   * A waiting solve as it is shown: one that is not written here, and whose session is
   * not here either, stands in the open one or another of its puzzle. Only on the screen:
   * in the journal it keeps its own.
   */
  function placed(solve: WaitingSolve): WaitingSolve {
    if (goesIn(solve) || knownSessions.has(solve.sessionId)) return solve;
    const session =
      current?.event === solve.event
        ? current
        : sessions.find(({ event }) => event === solve.event);
    return session ? { ...solve, sessionId: session.id } : solve;
  }

  async function flush(db: Store, update = true): Promise<void> {
    // Someone signed in since, or a solve is not to be written here: the history may have
    // become another's.
    if (
      update &&
      owner &&
      (signedIn() !== seenFor || journal.all().some((solve) => !goesIn(solve)))
    )
      await readOwner(db);
    if (update && outdated) await rereadForTab(db);
    const selected = current;
    if (!selected) return;
    // What another tab has written waits here no more; what it has changed or deleted is
    // drawn anew.
    const drawAgain = async () => {
      const showing = shown;
      await select(db, selected, limit, false);
      if (showing) await show(db, showing);
    };
    let changed = false;
    for (const [id, was] of waitingRoom) {
      const kept = journal.get(id);
      const now = kept && placed(kept);
      const here = !now || visible(now);
      if (now && here && JSON.stringify(now) === JSON.stringify(was)) continue;
      if (now && here && now.deletedAt === undefined) waitingRoom.set(id, now);
      else waitingRoom.delete(id);
      changed ||= now !== undefined;
    }
    if (changed && update) await drawAgain();
    // A device that has just refused a few is not asked again for each of the others.
    let refusals = 0;
    let refusal: unknown;
    const write = async (solve: Solve) => {
      if (refusals >= 3) throw refusal;
      try {
        await (owner ? db.solves.add(solve, owner) : db.solves.add(solve));
      } catch (error) {
        if (error instanceof HistoryChangedError) {
          // Removed for another account since this tab last looked: it is not written.
          await readOwner(db);
          // The same one, become an account's in between: it is this solve's still.
          if (owner && !outdated && goesIn(solve))
            return await db.solves.add(solve, owner);
          throw new RefusedSolveError();
        }
        if (noRoom(error)) {
          refusals++;
          refusal = error;
        }
        throw error;
      }
    };
    let amended = false;
    const dropped = await flushPending(
      journal,
      async (solve) => {
        if (outdated) throw new RefusedSolveError();
        if (goesIn(solve)) return sessionForPending(db, solve, selected);
        // Another account's stays out of sight.
        if (!visible(solve)) throw new RefusedSolveError();
        return solve;
      },
      async (solve) => {
        if (unwritable.has(solve.id)) throw new RefusedSolveError();
        if (!goesIn(solve)) {
          if (
            solve.repeatOf === undefined &&
            solve.deletedAt === undefined &&
            !waitingRoom.has(solve.id)
          ) {
            // Written just before the page closed: it is on show as a stored one.
            if (await stored?.solves.get(solve.id))
              throw new RefusedSolveError();
            const shown = placed(solve);
            if (update && shown.sessionId === selected.id) {
              const { index, exists } = await position(db, shown);
              if (!exists) await insert(shown, index);
            }
            waitingRoom.set(solve.id, shown);
          }
          throw new RefusedSolveError();
        }
        const before = waitingRoom.get(solve.id);
        if (before && before.sessionId !== solve.sessionId)
          waitingRoom.delete(solve.id);
        if (solve.repeatOf !== undefined) {
          // Its solve waits too: it goes after it, and not in as one of its own. Someone
          // else's never comes.
          const root = journal.get(solve.repeatOf);
          if (!inMemory && root && belongs(root)) throw new RefusedSolveError();
          try {
            await landed(write(solve), solve.id);
          } catch (error) {
            if (!(error instanceof RepeatError)) throw error;
            if (solve.deletedAt !== undefined) return;
            // Its solve went for good meanwhile: the time is kept as a solve of its own.
            const { repeatOf: _, ...plain } = solve;
            await landed(write(plain), solve.id);
            amended = true;
          }
          if (solve.deletedAt !== undefined && stored)
            await landed(stored.repeats.remove(solve.id));
          return;
        }
        // Deleted while it waited: stored, and straight into the trash.
        if (solve.deletedAt !== undefined && stored) {
          await landed(write(solve), solve.id);
          await landed(stored.solves.remove(solve.id));
          return;
        }
        // A new solve of the open session stands in the list and the figures while its
        // write is under way, not after it: the write's round trip to the database's
        // worker took 15 to 40 ms, two frames and more on a slow phone (2026-12-15,
        // measured on 5000 and 20000 solves). The write starts first, as early as it
        // did before; the solve is held as staged until it lands, so a write that fails
        // keeps it on show and in the journal, retried at the next change.
        if (
          update &&
          solve.sessionId === selected.id &&
          !staged &&
          !waitingRoom.has(solve.id)
        ) {
          const location = await position(db, solve);
          if (!location.exists) {
            const writing = write(solve);
            // Its failure is met below, once the solve is on show.
            writing.catch(() => {});
            staged = solve;
            stagedInSeries = true;
            await insert(solve, location.index);
            unwrittenIndex = location.index;
            publish();
            try {
              await landed(writing, solve.id);
            } catch (error) {
              if (!(error instanceof RefusedSolveError) && !noRoom(error))
                throw error;
              // It stays on show; the ones after it are not held up behind it.
              waitingRoom.set(solve.id, solve);
              staged = null;
              stagedInSeries = false;
              unwrittenIndex = undefined;
              throw error;
            }
            staged = null;
            stagedInSeries = false;
            unwrittenIndex = undefined;
            return;
          }
        }
        const wasStaged =
          (staged?.id === solve.id && stagedInSeries) ||
          waitingRoom.has(solve.id);
        const location =
          update && solve.sessionId === selected.id && !wasStaged
            ? await position(db, solve)
            : null;
        try {
          await landed(write(solve), solve.id);
        } catch (error) {
          if (
            (noRoom(error) || error instanceof RefusedSolveError) &&
            !location?.exists
          ) {
            if (location) await insert(solve, location.index);
            // Of another session: there when that one opens.
            waitingRoom.set(solve.id, solve);
          }
          throw error;
        }
        waitingRoom.delete(solve.id);
        if (staged?.id === solve.id) {
          staged = null;
          stagedInSeries = false;
          unwrittenIndex = undefined;
        }
        if (location && !location.exists) await insert(solve, location.index);
      },
      async (from, to) => {
        if (stored) await amendStored(stored, from, to);
        if (from !== to) amended = true;
      },
      inMemory,
    ).finally(async () => {
      if (amended && update) await drawAgain();
    });
    // The history changed under this: its sessions first, then what goes into them.
    if (outdated && update) return flush(db, update);
    if (dropped) {
      const alreadyVisible = staged?.id === dropped.id && stagedInSeries;
      staged = dropped;
      if (
        !alreadyVisible &&
        update &&
        dropped.sessionId === selected.id &&
        dropped.repeatOf === undefined
      )
        await stage(db, dropped);
    }
  }

  /** The stored solve as the journal has it by now. */
  async function amendStored(
    history: Store,
    from: WaitingSolve,
    to: WaitingSolve,
  ) {
    const { id } = to;
    if (to.repeatOf !== undefined) {
      await history.repeats.setPenalty(id, to);
      await history.repeats.setComment(id, to.comment);
      if (to.deletedAt !== undefined) await history.repeats.remove(id);
      else if (from.deletedAt !== undefined) await history.repeats.restore(id);
      return;
    }
    await history.solves.setPenalty(id, to);
    await history.solves.setReconstruction(
      id,
      to.solution ?? null,
      packComment(to.comment, to.mark ?? null),
    );
    if (from.sessionId !== to.sessionId)
      await history.solves.move([id], to.sessionId).catch((error) => {
        if (!(error instanceof MoveError)) throw error;
      });
    if (to.deletedAt !== undefined) await history.solves.remove(id);
    else if (from.deletedAt !== undefined) await history.solves.restore(id);
  }

  function edit(operation: (db: Store) => Promise<void>): Promise<void> {
    return run(async () => {
      if (!store) return;
      await flushIfRoom(store);
      if (!staged) await operation(store);
    });
  }

  async function readKeptOut(db: Store) {
    const rows = await db.settings.entries(sessionRecordsPrefix);
    keptOut = new Set(
      rows
        .filter(({ value }) => value === KEPT_OUT)
        .map(({ key }) => key.slice(sessionRecordsPrefix.length)),
    );
  }

  /** Sessions and folders as stored, sessions in list order. */
  async function readLayout(db: Store) {
    const [list, held] = await Promise.all([
      db.sessions.list(),
      db.folders.list(),
      readKeptOut(db),
    ]);
    folders = held;
    sessions = sessionOrder(tree(list, held));
    const open = current?.id;
    current = sessions.find(({ id }) => id === open) ?? current;
  }

  /**
   * Before the open session leaves the list: its neighbour as the list shows it opens,
   * or, with none left, a new session.
   */
  async function leave(db: Store, id: string) {
    const shown = listed(sessions, current?.id);
    const index = shown.findIndex((session) => session.id === id);
    const next =
      shown[index - 1] ?? shown[index + 1] ?? (await createDefaultSession(db));
    knownSessions.add(next.id);
    await select(db, next);
  }

  function layoutNow(): Layout {
    return {
      sessions: sessions.map(({ id, folderId, orderKey }) => ({
        id,
        folderId,
        orderKey,
      })),
      folders: folders.map(({ id, orderKey, collapsed }) => ({
        id,
        orderKey,
        collapsed,
        deleted: false,
      })),
    };
  }

  /** One change of order, undone by putting every row back where it stood. */
  async function relayout(
    db: Store,
    change: () => Promise<string | null | undefined>,
  ) {
    const before = layoutNow();
    const known = new Set(folders.map(({ id }) => id));
    const made = await change();
    await readLayout(db);
    const created = folders.filter(({ id }) => !known.has(id));
    history.push({
      label: text.undoOrder,
      async undo(db) {
        await db.folders.restoreLayout({
          sessions: before.sessions,
          folders: [
            ...before.folders,
            ...created.map(({ id, orderKey, collapsed }) => ({
              id,
              orderKey,
              collapsed,
              deleted: true,
            })),
          ],
        });
        await readLayout(db);
      },
    });
    return made;
  }

  /** Sessions into the trash, with one undo; the open one gives way to a neighbour. */
  function removeSessions(ids: readonly string[]): Promise<void> {
    return edit(async (db) => {
      const removed = ids.flatMap(
        (id) => sessions.find((session) => session.id === id) ?? [],
      );
      if (removed.length === 0) return;
      const before = layoutNow();
      const going = new Set(removed.map(({ id }) => id));
      const open = current;
      const wasCurrent = open !== null && going.has(open.id);
      if (wasCurrent) {
        // The neighbour that stays opens, or a new session when none does.
        const shown = listed(sessions, open.id);
        const index = shown.findIndex(({ id }) => id === open.id);
        const next =
          shown
            .slice(0, index)
            .reverse()
            .find(({ id }) => !going.has(id)) ??
          shown.slice(index + 1).find(({ id }) => !going.has(id)) ??
          (await createDefaultSession(db));
        knownSessions.add(next.id);
        await select(db, next);
      }
      for (const { id } of removed) await db.sessions.remove(id);
      void forgetAnalysis();
      await readLayout(db);
      history.push({
        label: text.undoSession,
        async undo(db) {
          for (const { id } of removed) await db.sessions.restore(id);
          await db.folders.restoreLayout(before);
          await readLayout(db);
          if (wasCurrent) {
            const back = sessions.find(({ id }) => id === open.id);
            if (back) await select(db, back);
          }
        },
      });
    });
  }

  /** Where the shown solve stands now; with it gone, the newest shows again. */
  async function locateShown(db: Store) {
    if (!shown) return;
    if (shown.sessionId !== current?.id) {
      shown = null;
      return;
    }
    const { index, exists } = await position(db, shown);
    if (exists) shownIndex = index;
    else shown = null;
  }

  function unselect() {
    selected = new Set();
    anchor = null;
  }

  /** The solve the arrows and edits answer for: the one on show, else the newest. */
  function lead(): Solve | undefined {
    return shown ?? latestOf(rows);
  }

  /** One step from the solve on show; false when there is none that way. */
  async function step(db: Store, by: 1 | -1): Promise<boolean> {
    const session = current?.id;
    const from = lead();
    if (!session || !from) return false;
    const next = await beside(db, from, by);
    // A session changed meanwhile keeps its own view.
    if (current?.id !== session || !next) return false;
    await show(db, next);
    return true;
  }

  /** Shows the open session again from the database, then the given solve. */
  async function reread(db: Store, then: Solve | null) {
    if (!current) return;
    await select(db, current, limit);
    if (then) await show(db, then);
  }

  /** Shows a solve; the newest one is the live view. */
  async function show(db: Store, solve: Solve | null) {
    again = null;
    shown = solve && solve.id !== latestOf(rows)?.id ? solve : null;
    await locateShown(db);
  }

  /** The solve before (-1) or after (1) another, from the newest page when it is there. */
  function beside(db: Store, from: Solve, step: 1 | -1) {
    const at = rows.findIndex((row) => row.id === from.id);
    const next = at >= 0 ? rows[at - step] : undefined;
    return next
      ? Promise.resolve(next)
      : db.solves.near(from.sessionId, from, step);
  }

  /** A solve on screen (the newest page or the shown one) by its row. */
  function onScreen(id: string): Solve | undefined {
    return (
      rows.find((row) => row.id === id) ??
      (shown?.id === id ? shown : undefined) ??
      (again?.root.id === id ? again.root : undefined)
    );
  }

  /**
   * The solve a press was made on. A step that was already under way may have put it out
   * of sight, and out of the loaded page: the edit is still that solve's.
   */
  async function pressed(db: Store, target: Solve): Promise<Solve | undefined> {
    if (target.sessionId !== current?.id) return onScreen(target.id);
    return onScreen(target.id) ?? (await db.solves.get(target.id));
  }

  /** The comments an earlier history did not take. */
  async function writeNotes(db: Store) {
    for (const note of notes.all()) {
      if (note.repeat) {
        await db.repeats.setComment(note.id, note.text);
        notes.confirm(note);
        continue;
      }
      const solve = await db.solves.get(note.id);
      if (solve && solve.comment !== note.text)
        await db.solves.setComment(
          note.id,
          packComment(note.text, solve.mark ?? null),
        );
      notes.confirm(note);
    }
  }

  async function writePenalty(db: Store, solve: Solve, penalty: PenaltyFields) {
    const location =
      solve.sessionId === current?.id ? await position(db, solve) : null;
    await db.solves.setPenalty(solve.id, penalty);
    if (location?.exists) {
      await series.change(location.index, true, {
        value: resultValue({ ...solve, ...penalty }, settings.precision),
        at: solve.startedAt,
      });
      rows = rows.map((row) =>
        row.id === solve.id ? { ...row, ...penalty } : row,
      );
    }
    if (shown?.id === solve.id) shown = { ...shown, ...penalty };
    if (again?.root.id === solve.id)
      again = { ...again, root: { ...again.root, ...penalty } };
  }

  /**
   * The person's words and the solve's mark, stored together as its comment (the mark on
   * the comment's last line, @cubehaus/core mark.ts): changing one keeps the other.
   */
  async function writeComment(
    db: Store,
    id: string,
    comment: string | null,
    mark: SolveMark | null,
  ) {
    await db.solves.setComment(id, packComment(comment, mark));
    const change = { comment, mark: mark ?? undefined };
    rows = rows.map((row) => (row.id === id ? { ...row, ...change } : row));
    if (shown?.id === id) shown = { ...shown, ...change };
    if (again?.root.id === id)
      again = { ...again, root: { ...again.root, ...change } };
  }

  async function writeReconstruction(
    db: Store,
    id: string,
    solution: string | null,
    comment?: string | null,
    mark: SolveMark | null = null,
  ) {
    // The words move into the reconstruction; the mark stays on the comment.
    await db.solves.setReconstruction(
      id,
      solution,
      comment === undefined ? undefined : packComment(comment, mark),
    );
    void forgetAnalysis([id]);
    const change = comment === undefined ? { solution } : { solution, comment };
    rows = rows.map((row) => (row.id === id ? { ...row, ...change } : row));
    if (shown?.id === id) shown = { ...shown, ...change };
    if (again?.root.id === id)
      again = { ...again, root: { ...again.root, ...change } };
  }
  /** The undo of the reconstruction being written: one for a whole sitting. */
  let reconUndo: { id: string; entry: UndoEntry<Store> } | null = null;

  /** A repeat's fields changed: in the store, and in the list when it is open. */
  async function writeRepeat(
    db: Store,
    repeat: Solve,
    change: Partial<Pick<Solve, "plus2" | "dnf" | "comment">>,
  ) {
    if ("comment" in change)
      await db.repeats.setComment(repeat.id, change.comment ?? null);
    if ("plus2" in change || "dnf" in change)
      await db.repeats.setPenalty(repeat.id, {
        plus2: change.plus2 ?? repeat.plus2,
        dnf: change.dnf ?? repeat.dnf,
      });
    if (again)
      again = {
        ...again,
        repeats: again.repeats.map((item) =>
          item.id === repeat.id ? { ...item, ...change } : item,
        ),
      };
  }

  /** The repeats of the open root as stored, after a delete or its undo. */
  async function rereadRepeats(db: Store, rootId: string, shownId?: string) {
    const repeats = await db.repeats.list(rootId);
    countRepeats(rootId, repeats.length);
    if (again?.root.id === rootId)
      again = {
        ...again,
        repeats,
        shownId: shownId ?? repeats.at(-1)?.id ?? rootId,
      };
  }

  function changePenalty(
    target: Solve,
    action: Penalty,
    next: (solve: Pick<Solve, "plus2" | "dnf" | "inspectionMs">) => {
      plus2: number;
      dnf: boolean;
    },
  ): Promise<void> {
    return edit(async (db) => {
      if (target.repeatOf !== undefined) {
        const repeat = again?.repeats.find((item) => item.id === target.id);
        if (!repeat) return;
        const before = { plus2: repeat.plus2, dnf: repeat.dnf };
        const after = next(repeat);
        if (before.plus2 === after.plus2 && before.dnf === after.dnf) return;
        await writeRepeat(db, repeat, after);
        history.push({
          label: text.undoPenalty,
          offer: penaltyOffer(action, before, after),
          undo: (db) => writeRepeat(db, repeat, before),
        });
        return;
      }
      const solve = await pressed(db, target);
      if (!solve) return;
      if (action === "plus2" && !hasTimePenalty(solve.event)) return;
      const before = { plus2: solve.plus2, dnf: solve.dnf };
      const after = next(solve);
      if (before.plus2 === after.plus2 && before.dnf === after.dnf) return;
      await writePenalty(db, solve, after);
      history.push({
        label: text.undoPenalty,
        offer: penaltyOffer(action, before, after),
        undo: (db) => writePenalty(db, solve, before),
      });
    });
  }

  return {
    drafts,
    /**
     * The solves of an average, oldest first, and the number of the last of them (0 when
     * it is not known): the one ending at `solve`, or the session's best of that length.
     */
    async averageWindow(
      solve: Solve,
      name: StatId,
      best: boolean,
    ): Promise<{ solves: readonly Solve[]; endNo: number }> {
      const none = { solves: [], endNo: 0 };
      const stat = parseStat(name);
      await queue;
      const db = store;
      if (!stat || !db || current?.id !== solve.sessionId) return none;
      let end: Solve | undefined = solve;
      // Zero when the solve is neither on show nor among the loaded lines.
      const loaded = rows.findIndex(({ id }) => id === solve.id);
      let endNo =
        shown?.id === solve.id
          ? shownIndex + 1
          : loaded >= 0
            ? series.count - loaded
            : 0;
      if (best) {
        const index = series.bestWindowEnd(name);
        if (index < 0) return none;
        const offset = series.count - 1 - index;
        endNo = index + 1;
        end =
          rows[offset] ??
          (await db.solves.page(solve.sessionId, { limit: 1, offset }))[0];
      }
      if (!end) return none;
      return {
        solves: await db.solves.getStatWindow(solve.sessionId, end, stat.n),
        endNo,
      };
    },
    /** The session's best single, for the totals' `best` (the earliest of equals). */
    async bestSolve(): Promise<Solve | undefined> {
      await queue;
      const db = store;
      const index = series.bestIndex();
      if (!db || !current || index < 0) return undefined;
      const offset = series.count - 1 - index;
      return (
        rows[offset] ??
        (await db.solves.page(current.id, { limit: 1, offset }))[0]
      );
    },
    get view() {
      return published ?? snapshot();
    },
    session: () => current,
    syncDb: () => (dbState?.kind === "persistent" ? dbState.sync : undefined),
    syncChanged() {
      return run(async () => {
        if (!store) return;
        await readOwner(store);
        await rereadRestored(store);
        // What this account timed while the history was not yet its own.
        if (journal.all().length) await flushIfRoom(store);
      });
    },
    /** Someone signed in or out, here or in another tab: whose waiting solves are shown. */
    accountChanged() {
      if (signedIn() === seenFor) return queue;
      return run(async () => {
        if (!store) return;
        if (await readOwner(store)) await rereadForTab(store);
        if (journal.all().length) await flushIfRoom(store);
      });
    },
    /** The page is looked at again: with room by now, what waited for it is written. */
    lookedAt() {
      if (!full) return queue;
      return run(async () => {
        if (store) await flushIfRoom(store);
      });
    },
    /** Another tab changed the history (db/tabs.ts): read it again. */
    otherTabChanged() {
      return run(async () => {
        if (!store) return;
        // Its sessions are read before a solve goes into one.
        if (await readOwner(store)) await rereadForTab(store);
        await flushIfRoom(store);
        if (!staged) await rereadForTab(store);
      });
    },
    /** The open session's whole series, oldest first (a DNF is Infinity); null without a database. */
    sessionSeries: async () =>
      store && current ? (await store.solves.series(current.id)).values : null,
    /**
     * The open database, null until there is one. It is here a moment before the view says
     * so: what is read as soon as the trainer's storage is there asks this, not the view.
     */
    store: (): Store | null => store ?? null,
    /** The algorithm trainer's storage, once a database is open. */
    activity,
    trainer() {
      const trainer = store?.trainer;
      if (!trainer) return null;
      if (trainer !== trainerSource) {
        trainerSource = trainer;
        trackedTrainer = {
          ...trainer,
          addAttempt(attempt) {
            activity.attempt(attempt);
            return trainer.addAttempt(attempt).then(attemptsChanged);
          },
          markAttempt(id, change) {
            return trainer.markAttempt(id, change).then(attemptsChanged);
          },
          rewriteAttempt(id, change) {
            return trainer.rewriteAttempt(id, change).then(attemptsChanged);
          },
        };
      }
      return trackedTrainer ?? null;
    },
    /** Calls `watcher` each time a trainer attempt is kept or marked; returns the stop. */
    watchAttempts(watcher: () => void): () => void {
      attemptWatchers.add(watcher);
      return () => attemptWatchers.delete(watcher);
    },
    /** Stored settings (in the backup), for screens that keep their own choices. */
    storedSettings: () => store?.settings ?? null,
    /** Every pending solve, for an emergency download. */
    pendingSolves: (): Solve[] =>
      unsaved().map(({ under: _, ...solve }) => solve),
    open(next: DbState): Promise<void> {
      return run(async () => {
        // Busy never replaces an open history, except one held by another tab. A wait
        // can still learn that the other tab is an older build.
        const remote = dbState?.kind === "persistent" && !!dbState.remote;
        const learnt =
          dbState?.kind === "busy" && next.kind === "busy" && !!next.older;
        if (
          next === dbState ||
          (next.kind === "busy" && dbState && !remote && !learnt)
        )
          return;
        lastFile = null;
        markOpenStep("db-open");
        if (next.kind === "failed" || next.kind === "busy") {
          dbState = next;
          store = undefined;
          series = createSessionStats();
          return;
        }
        stored = next.store;
        store = withWaiting(next.store, journal, {
          inMemory: () => inMemory !== undefined,
          shown: () => waitingRoom.values(),
          visible,
          belongs,
          placed,
          onChange(solve) {
            if (inMemory || solve.repeatOf !== undefined) return;
            if (solve.deletedAt !== undefined) waitingRoom.delete(solve.id);
            else waitingRoom.set(solve.id, placed(solve));
          },
        });
        recovery = next.recovery;
        inMemory = next.kind === "memory" ? new Set() : undefined;
        if (next.kind === "persistent") await readOwner(store);
        else owner = undefined;
        // Not into a history that goes with the page: there they wait on.
        if (next.kind === "persistent") await writeWaitingOwn(store.settings);
        const chosen = landing;
        landing = null;
        keymap = parseKeymap(await store.settings.get(keymapKey));
        customTheme = await loadTheme(store.settings);
        ({
          sessions,
          folders,
          current,
          previous: previousId,
          stored: choiceKept,
        } = await loadSessions(store));
        const wanted = sessions.find(({ id }) => id === chosen?.current);
        if (chosen && wanted) {
          current = wanted;
          previousId = chosen.previous;
        }
        knownSessions.clear();
        staged = null;
        stagedInSeries = false;
        unwrittenIndex = undefined;
        for (const session of sessions) knownSessions.add(session.id);
        outdated = false;
        // What cannot be written now waits in the journal: it must not close what reads.
        const wait = (error: unknown) => {
          if (error instanceof NoAnswerError || ownerSilent(error)) throw error;
          if (noRoom(error)) refused = true;
        };
        await flush(store, false).catch(wait);
        if (refused || unwritable.size)
          // A further attempt stands with its solve, not in the list.
          for (const solve of notDeleted())
            if (
              solve.repeatOf === undefined &&
              knownSessions.has(solve.sessionId)
            )
              waitingRoom.set(solve.id, solve);
        await writeNotes(store).catch(wait);
        await select(store, current);
        dbState = next;
      });
    },
    add(solve: Solve): Promise<void> {
      // Journal in the same input turn, before any async database work.
      const mark = under();
      const own: WaitingSolve = mark ? { ...solve, under: mark } : solve;
      journal.add(own);
      // Time spent is kept with the history: not in one that is another account's.
      if (belongs(own)) activity.solve(solve);
      countSolve(current?.event);
      if (settings.entry === "timer") countTimer(settings.timerInput);
      if (solve.repeatOf !== undefined) {
        // Another attempt on the repeated scramble: listed and on show at once.
        if (again?.root.id === solve.repeatOf) {
          again = {
            ...again,
            repeats: [...again.repeats, solve],
            shownId: solve.id,
          };
          countRepeats(solve.repeatOf, again.repeats.length);
        }
        return run(async () => {
          if (store) await flush(store);
        });
      }
      // A new solve is the newest: the view is live again, nothing picked.
      shown = null;
      again = null;
      unselect();
      return run(async () => {
        if (store) await flush(store);
      });
    },
    /** What a file holds; nothing is written. */
    async previewImport(file: ImportInput): Promise<ImportPreviewResult> {
      const next = dbState;
      if (
        (next?.kind !== "memory" && next?.kind !== "persistent") ||
        !next.previewImport
      )
        throw new Error("The database is not open");
      return next.previewImport(file);
    },
    lastImport: () => (store ? lastFile : null),
    async undoImport() {
      const receipt = lastFile;
      if (!receipt) return false;
      let done = false;
      await run(async () => {
        if (!store || receipt !== lastFile) return;
        const db = store;
        await flushIfRoom(db);
        // Another tab can replace the receipt. A refused undo leaves this history open.
        lastFile = null;
        try {
          await db.undoImport(receipt.token);
        } catch {
          return;
        }
        await rereadRestored(db);
        done = true;
      });
      return done;
    },
    async importFile(file: ImportInput): Promise<ImportFileResult> {
      const next = dbState;
      if (
        (next?.kind !== "memory" && next?.kind !== "persistent") ||
        !next.importFile
      )
        throw new Error("The database is not open");
      const importFile = next.importFile;
      let outcome: ImportFileResult | undefined;
      await run(async () => {
        const db = store;
        if (!db || stored !== next.store) return;
        // Pending solves land first, so a solve in the starter keeps it.
        await flushIfRoom(db);
        const result = await importFile(file).catch(() => undefined);
        outcome = result;
        if (!result || "formatError" in result) return;
        count("import");
        if ("backup" in result) {
          lastFile = null;
          await rereadRestored(db);
          return;
        }
        if (result.undoToken)
          lastFile = {
            token: result.undoToken,
            name:
              file instanceof File
                ? file.name
                : file.files.map((f) => f.name).join(", "),
          };
        await readLayout(db);
        knownSessions.clear();
        for (const session of sessions) knownSessions.add(session.id);
        const shown =
          sessions.find((session) => session.id === current?.id) ??
          sessions.find((session) => session.id === result.firstSession) ??
          sessions[0];
        if (shown) await select(db, shown, limit);
      });
      if (!outcome) throw new Error("The import failed");
      return outcome;
    },
    /** The whole database as native backup JSON, pending solves written first. */
    async exportBackup(): Promise<string> {
      const next = dbState;
      if (
        (next?.kind !== "memory" && next?.kind !== "persistent") ||
        !next.exportBackup
      )
        throw new Error("The database is not open");
      const exportBackup = next.exportBackup;
      const text = await answer(async () => {
        if (store) await flushIfRoom(store);
        await activity.flush();
        const waiting = unstored();
        return waiting.length ? exportBackup(waiting) : exportBackup();
      });
      count("export");
      return text;
    },
    /** The history as another timer's file, pending solves written first. */
    /** Another timer's file of every session, or of the one given. */
    async exportFile(
      format: "cstimer" | "csv",
      sessionId?: string,
    ): Promise<ExportFileResult> {
      const next = dbState;
      if (
        (next?.kind !== "memory" && next?.kind !== "persistent") ||
        !next.exportFile
      )
        throw new Error("The database is not open");
      const exportFile = next.exportFile;
      const result = await answer(async () => {
        if (store) await flushIfRoom(store);
        const waiting = unstored();
        return waiting.length
          ? exportFile(format, sessionId, settings.precision, waiting)
          : exportFile(format, sessionId, settings.precision);
      });
      count("export");
      return result;
    },
    /** Restores a native backup and reloads what is on screen from the result. */
    async restoreBackup(file: File): Promise<RestoreFileResult> {
      const next = dbState;
      if (
        (next?.kind !== "memory" && next?.kind !== "persistent") ||
        !next.restoreBackup
      )
        throw new Error("The database is not open");
      const restoreBackup = next.restoreBackup;
      let outcome: RestoreFileResult | undefined;
      await run(async () => {
        const db = store;
        if (!db || stored !== next.store) return;
        await flushIfRoom(db);
        // It is written whole or not at all, so a failure leaves the history as it was.
        outcome = await restoreBackup(file).catch(() => undefined);
        if (!outcome || "problem" in outcome) return;
        lastFile = null;
        count("import");
        await rereadRestored(db);
      });
      if (!outcome) throw new Error("The restore failed");
      return outcome;
    },
    /**
     * Writes every pending solve before the page or the history goes. Refused while one
     * still waits. Those of a history that is removed for the account signed in are not
     * written into it: they wait for its own account, once they are safe outside this tab.
     */
    async flushPending(): Promise<void> {
      await run(async () => {
        if (!store) return;
        claim();
        await flush(store);
      });
      // One the database will not take, and deleted since, has nowhere left to go.
      const left = () =>
        journal
          .all()
          .filter(
            (solve) =>
              belongs(solve) && (!heldBack() || journal.unstored(solve.id)),
          );
      for (const { id, deletedAt } of left())
        if (deletedAt !== undefined && unwritable.has(id)) journal.confirm(id);
      // Those of the account signed in are not this history's, and stay when it goes.
      if (left().length) throw new Error("Solves still wait");
    },
    /**
     * Desktop, when the file had history of its own: merges the earlier version's solves
     * in (as a restore merges) and reloads what is on screen. False: not readable.
     */
    async mergeEarlier(): Promise<boolean> {
      const next = dbState;
      if (next?.kind !== "persistent" || !next.mergeEarlier)
        throw new Error("The database is not open");
      const merge = next.mergeEarlier;
      let merged = false;
      await run(async () => {
        const db = store;
        if (!db || stored !== next.store) return;
        await flush(db);
        merged = await merge();
        if (!merged) return;
        ({
          sessions,
          folders,
          current,
          previous: previousId,
          stored: choiceKept,
        } = await loadSessions(db));
        knownSessions.clear();
        for (const session of sessions) knownSessions.add(session.id);
        if (current) await select(db, current);
        const { mergeEarlier: _, ...rest } = next;
        dbState = { ...rest, handoff: "migrated" };
      });
      return merged;
    },
    setEntry(id: string, entry: Settings["entry"]): Promise<void> {
      return edit(async (db) => {
        if (current?.id !== id) return;
        await changeSetting(db.settings, "entry", entry, id, current.event);
        settings = { ...settings, entry };
      });
    },
    statPreview(ids: readonly StatId[]) {
      return Object.fromEntries(
        ids.map((id) => [
          id,
          series.preview(id, shown ? shownIndex : undefined),
        ]),
      ) as Partial<Record<StatId, number>>;
    },
    resetStatSlots(): Promise<void> {
      return edit(async (db) => {
        if (!current) return;
        const prefs = { ...settings.statSlots };
        delete prefs[slotKey(current.event, settings.layout)];
        await changeSetting(db.settings, "statSlots", prefs);
        settings = { ...settings, statSlots: prefs };
        series.request(sessionWindows(current.event, prefs, settings.layout));
      });
    },
    setStatSlot(index: number, stat: StatId): Promise<void> {
      return edit(async (db) => {
        if (!current || !supportsStat(current.event, stat)) return;
        const slots = [
          ...selectedSlots(current.event, settings.statSlots, settings.layout),
        ];
        const slot = slots[index];
        if (!slot || slot === stat) return;
        const other = slots.indexOf(stat);
        slots[index] = stat;
        if (other >= 0) slots[other] = slot;
        const prefs = {
          ...settings.statSlots,
          [slotKey(current.event, settings.layout)]: slots,
        };
        await changeSetting(db.settings, "statSlots", prefs);
        settings = { ...settings, statSlots: prefs };
        series.request(sessionWindows(current.event, prefs, settings.layout));
      });
    },
    /**
     * Saves a custom theme (validated) or clears its colours and picture (null: the
     * base's colours, no picture). False when it was refused or could not be written;
     * the stored theme is then the one before.
     */
    async setCustomTheme(next: ThemeDocument): Promise<boolean> {
      let saved = false;
      await edit(async (db) => {
        try {
          customTheme = await saveTheme(db.settings, next);
          saved = true;
        } catch {
          // Keep the theme in force when this one was refused or storage is full.
        }
      });
      return saved;
    },
    /** Creates and selects the first custom theme in the same queued edit. */
    selectCustomTheme(base: ThemeBase): Promise<void> {
      return edit(async (db) => {
        if (!customTheme) {
          try {
            customTheme = await saveTheme(db.settings, {
              version: 1,
              base,
              tokens: {},
              image: null,
            });
          } catch {
            return;
          }
        }
        await changeSetting(db.settings, "theme", "custom");
        settings = { ...settings, theme: "custom" };
      });
    },
    async setKeymap(next: Keymap): Promise<boolean> {
      if (validateBindings(next, isMacPlatform() ? "mac" : "other").length)
        return false;
      let saved = false;
      await edit(async (db) => {
        try {
          await db.settings.set(keymapKey, JSON.stringify(next));
          keymap = next;
          saved = true;
        } catch {
          // Keep the active bindings when the preference could not be saved.
        }
      });
      return saved;
    },
    /** Settings › Reset all settings (settings.ts `resetAllSettings`); keys included. */
    resetSettings(): Promise<Record<string, string> | null> {
      let before: Record<string, string> | null = null;
      return edit(async (db) => {
        before = await resetAllSettings(
          db.settings,
          sessions.map((session) => session.id),
          { [keymapKey]: "{}" },
        );
        keymap = {};
        if (current) {
          settings = await loadSettings(db.settings, current.id, current.event);
          apart = false;
        }
      }).then(() => before);
    },
    /** Undo of the reset: the stored settings as `resetSettings` found them. */
    restoreSettings(before: Readonly<Record<string, string>>): Promise<void> {
      return edit(async (db) => {
        await db.settings.setAll(before);
        scopeSettled = false;
        keymap = parseKeymap(await db.settings.get(keymapKey));
        if (current) {
          settings = await loadSettings(db.settings, current.id, current.event);
          await select(db, current, limit, false);
        }
      });
    },
    /** Sets the session apart with its own settings of solving, or back with the rest. */
    setApart(sessionId: string, on: boolean): Promise<void> {
      return edit(async (db) => {
        const session = sessions.find((item) => item.id === sessionId);
        if (!session) return;
        // A choice about the session: it stays after an import.
        await db.sessions.adopt(sessionId);
        await setSessionApart(db.settings, sessionId, session.event, on);
        if (current) {
          settings = await loadSettings(db.settings, current.id, current.event);
          apart = await sessionIsApart(db.settings, current.id);
        }
      });
    },
    /** How a session is solved, whether it is the open one or not. */
    async sessionOptions(
      id: string,
    ): Promise<Pick<Settings, "entry" | "training"> | null> {
      const session = sessions.find((item) => item.id === id);
      if (!session || !store) return null;
      const { entry, training } = await loadSettings(
        store.settings,
        id,
        session.event,
      );
      return { entry, training };
    },
    /**
     * One option chosen for one session (its menu in Sessions): where other sessions share
     * the setting, it is set apart first, so theirs stays as it was.
     */
    setSessionOption<K extends "entry" | "training">(
      id: string,
      key: K,
      value: Settings[K],
    ): Promise<void> {
      return edit(async (db) => {
        const session = sessions.find((item) => item.id === id);
        if (!session) return;
        // The choice it has already: nothing changes, and it is not set apart for it.
        const now = await loadSettings(db.settings, id, session.event);
        if (JSON.stringify(now[key]) === JSON.stringify(value)) return;
        await db.sessions.adopt(id);
        if (
          !(await sessionIsApart(db.settings, id)) &&
          sessions.some((item) => item.id !== id && applies(key, item.event))
        )
          await setSessionApart(db.settings, id, session.event, true);
        await changeSetting(db.settings, key, value, id, session.event);
        if (!current) return;
        settings = await loadSettings(db.settings, current.id, current.event);
        apart = await sessionIsApart(db.settings, current.id);
      });
    },
    // A setting of the device, or one of solving: the session's own when it is set
    // apart, otherwise every session's (settings.ts `changeSetting`).
    setSetting<K extends keyof Settings>(
      key: K,
      value: Settings[K] | ((current: Settings[K]) => Settings[K]),
      sessionId?: string,
    ): Promise<void> {
      return edit(async (db) => {
        // A setting of solving changed in a session is a choice made in it: the
        // session stays after an import.
        if (sessionId) await db.sessions.adopt(sessionId);
        const next = typeof value === "function" ? value(settings[key]) : value;
        if (next !== settings[key]) countSetting(key, next);
        await changeSetting(
          db.settings,
          key,
          next,
          sessionId,
          sessions.find((session) => session.id === sessionId)?.event,
        );
        if (current) {
          settings = await loadSettings(db.settings, current.id, current.event);
          if (key === "precision") await select(db, current, limit, false);
          else if (key === "statSlots" || key === "layout")
            series.request(
              sessionWindows(
                current.event,
                settings.statSlots,
                settings.layout,
              ),
            );
        }
      });
    },
    selectSession(id: string): Promise<void> {
      return edit(async (db) => {
        const session = sessions.find((item) => item.id === id);
        if (session && current?.id !== id) {
          await ifRoom(db.sessions.adopt(id));
          await select(db, session);
        }
      });
    },
    /**
     * Opens a session on the timer for a while without keeping it as the one open (no
     * session open last, no session before it is stored): Progress shows a best of
     * another session in the solve and average windows, which work on the open one, and
     * comes back to the session it left.
     */
    visitSession(id: string): Promise<void> {
      return edit(async (db) => {
        const session = sessions.find((item) => item.id === id);
        if (session && current?.id !== id)
          await select(db, session, limit, false);
      });
    },
    /** Live solves in every session, archived ones too. */
    async solveTotal(): Promise<number> {
      return answer(async () => {
        let total = 0;
        if (!store) return total;
        for (const session of await store.sessions.switchRows())
          total += await store.solves.count(session.id);
        return total;
      });
    },
    /**
     * How many live solves each session holds, for its card in the switch (DESIGN.md
     * section 10). One query for all of them.
     */
    async sessionCounts(): Promise<Map<string, number>> {
      let counts: Record<string, number> = {};
      await run(async () => {
        if (store) counts = await store.solves.progressCounts();
      });
      return new Map(Object.entries(counts));
    },
    /**
     * Opens the puzzle's session, making one named `name` if it has none. A second pick
     * before the first lands finds the session the first made.
     */
    openEvent(event: EventId, name: string): Promise<void> {
      return edit(async (db) => {
        // An archived session is put away: its puzzle gets a new one.
        let session = sessions.find(
          (item) => item.event === event && !item.archived,
        );
        if (!session) {
          session = await db.sessions.create({ name: freeName(name), event });
          knownSessions.add(session.id);
          sessions = [...sessions, session];
        }
        if (current?.id !== session.id) await select(db, session);
      });
    },
    newSession(name: string, event: EventId): Promise<void> {
      return edit(async (db) => {
        if (!name.trim()) return;
        const created = await db.sessions.create({ name: name.trim(), event });
        knownSessions.add(created.id);
        sessions = [...sessions, created];
        await select(db, created);
      });
    },
    /**
     * A new session in the list, last, without opening it (the grid's picker opens it
     * next), its puzzle's name numbered when taken. Resolves to its id, or null for an
     * empty name.
     */
    createSession(name: string, event: EventId): Promise<string | null> {
      let id: string | null = null;
      return edit(async (db) => {
        const clean = cleanName(name);
        if (!clean) return;
        const created = await db.sessions.create({
          name: freeName(clean),
          event,
        });
        knownSessions.add(created.id);
        await readLayout(db);
        id = created.id;
      }).then(() => id);
    },
    renameSession(id: string, name: string): Promise<void> {
      return edit(async (db) => {
        const session = sessions.find((item) => item.id === id);
        name = name.trim();
        if (!session || !name || session.name === name) return;
        await db.sessions.rename(id, name);
        const renamed = { ...session, name };
        sessions = sessions.map((item) => (item.id === id ? renamed : item));
        if (current?.id === id) current = renamed;
      });
    },
    /**
     * Whether a session's solves count for the records: off, its bests are its own and no
     * figure over several sessions holds them.
     */
    setCountsForRecords(id: string, choice?: boolean): Promise<void> {
      return edit(async (db) => {
        if (!sessions.some((session) => session.id === id)) return;
        const counted = !keptOut.has(id);
        const on = choice ?? !counted;
        if (counted === on) return;
        // A choice about the session: it stays after an import.
        await db.sessions.adopt(id);
        const say = async (db: Store, counts: boolean) => {
          await db.settings.set(
            sessionRecordsKey(id),
            counts ? "on" : KEPT_OUT,
          );
          await readLayout(db);
        };
        await say(db, on);
        history.push({
          label: text.undoRecords,
          undo: (db) => say(db, counted),
        });
      });
    },
    /** A folder where the first session stands, holding them in order; resolves to its id. */
    groupSessions(
      sessionIds: readonly string[],
      name: string,
    ): Promise<string | null> {
      let id: string | null = null;
      return edit(async (db) => {
        id =
          (await relayout(db, async () => {
            // First of the groups, next to the sessions it is mostly made of: at the
            // end of a long list it would be made out of sight.
            const first = tree(listed(sessions, current?.id), folders).find(
              (node) => node.kind === "folder",
            );
            const { id } = await db.folders.create(name, sessionIds);
            if (first?.kind === "folder")
              await db.folders.place(
                { kind: "folder", id },
                null,
                first.folder.id,
              );
            return id;
          })) ?? null;
      }).then(() => id);
    },
    /** Moves a session or folder, or several sessions in their order; one undo puts all
     * back. */
    placeItem(
      item: LayoutItem | readonly LayoutItem[],
      place: Place,
    ): Promise<void> {
      return edit(async (db) => {
        await relayout(db, async () => {
          for (const each of "id" in item ? [item] : item)
            await db.folders.place(each, place.parent, place.before);
          return null;
        });
      });
    },
    /** Every session out of a group, in order, last of those outside any; the group goes.
     * One undo. */
    ungroupFolder(id: string): Promise<void> {
      return edit(async (db) => {
        const host = tree(listed(sessions, current?.id), folders).find(
          (node) => node.kind === "folder" && node.folder.id === id,
        );
        if (host?.kind !== "folder") return;
        await relayout(db, async () => {
          for (const session of host.sessions)
            await db.folders.place(
              { kind: "session", id: session.id },
              null,
              null,
            );
          return null;
        });
      });
    },
    renameFolder(id: string, name: string): Promise<void> {
      return edit(async (db) => {
        name = name.trim();
        const folder = folders.find((item) => item.id === id);
        if (!folder || !name || folder.name === name) return;
        await db.folders.rename(id, name);
        folders = folders.map((item) =>
          item.id === id ? { ...item, name } : item,
        );
      });
    },
    /** One session or several out of the list (`value`) or back; one undo reverses it. */
    archiveSession(
      which: string | readonly string[],
      value: boolean,
    ): Promise<void> {
      return edit(async (db) => {
        const asked = typeof which === "string" ? [which] : which;
        const ids = sessions.flatMap(({ id, archived }) =>
          asked.includes(id) && archived !== value ? [id] : [],
        );
        if (!ids.length) return;
        const left = ids.find((id) => id === current?.id);
        const before = layoutNow();
        // The open one last: it gives way to a session that stays.
        for (const id of ids)
          if (id !== left) await db.sessions.setArchived(id, value);
        if (value && left !== undefined) {
          if (ids.length > 1) await readLayout(db);
          await leave(db, left);
        }
        if (left !== undefined) await db.sessions.setArchived(left, value);
        await readLayout(db);
        history.push({
          label: text.undoArchive,
          async undo(db) {
            for (const id of ids) await db.sessions.setArchived(id, !value);
            await db.folders.restoreLayout(before);
            await readLayout(db);
            const back = sessions.find((item) => item.id === left);
            if (value && back) await select(db, back);
          },
        });
      });
    },
    /** Several sessions into the trash at once, with one undo. */
    deleteSessions: removeSessions,
    more(): Promise<void> {
      return edit(async (db) => {
        const last = rows.at(-1);
        if (!current || !last || rows.length >= series.count) return;
        const page = await db.solves.page(current.id, {
          limit: pageSize,
          before: last,
        });
        rows.push(...page);
        limit += pageSize;
      });
    },
    /**
     * The days of the open session, newest first, each by its newest solve: read from the
     * dates held in memory, so the whole list can be laid out before any of it is asked for.
     */
    days(view: AppView): readonly { first: number; at: number }[] {
      const { count } = view.stats;
      const dates =
        store && series.count === count
          ? series.dates
          : Float64Array.from(
              view.rows,
              ({ solve }) => solve.startedAt,
            ).reverse();
      const days: { first: number; at: number }[] = [];
      let end = dates.length;
      while (end > 0) {
        const at = dates[end - 1] as number;
        days.push({ first: dates.length - end, at });
        end = Math.min(
          end - 1,
          dateBound(dates, new Date(at).setHours(0, 0, 0, 0)),
        );
      }
      return days;
    },
    page(view: AppView, first: number, last: number) {
      if (last <= view.rows.length || !view.current)
        return Promise.resolve(view.rows.slice(first, last));

      const read = queue.then(async () => {
        const db = store;
        const session = current;
        if (!db || !session || view !== published) return;
        const dates = series.dates;
        const at = dates[dates.length - 1 - first];
        if (at === undefined) return [];
        const limit = last - first;

        // The chronological series lets a deep jump seek into the SQL index.
        // OFFSET normally skips only solves tied at the first timestamp.
        let page: Solve[];
        if (staged && unwrittenIndex !== undefined) {
          const offset = dates.length - 1 - unwrittenIndex;
          const includesStaged = offset >= first && offset < last;
          page = await db.solves.page(session.id, {
            limit: limit - Number(includesStaged),
            offset: first - Number(offset < first),
          });
          if (includesStaged) page.splice(offset - first, 0, staged);
        } else {
          page = await db.solves.page(session.id, {
            atOrBefore: at,
            offset: dateBound(dates, at, true) - dates.length + first,
            limit,
          });
        }
        return page.map((solve, i) => solveRow(solve, first + i));
      });
      const result = read.catch((error: unknown) => {
        fail(error);
        return undefined;
      });
      queue = result.then(() => {});
      return result;
    },
    /**
     * A penalty key on the solve: `ok` clears, D turns DNF on or off, 2 adds a +2 of the
     * person's own (or takes it off). `choose` is the three-way choice (OK, +2, DNF) on
     * the screen: the one pressed is what the solve becomes, so +2 from DNF clears the
     * DNF and keeps or makes one +2, and DNF keeps a +2 under it as a key does.
     */
    penalty(target: Solve, action: Penalty, choose = false): Promise<void> {
      return changePenalty(target, action, (solve) =>
        action === "ok"
          ? { plus2: 0, dnf: false }
          : choose
            ? action === "dnf"
              ? { plus2: solve.plus2, dnf: true }
              : {
                  plus2: solve.plus2 > 0 ? solve.plus2 : nextPlus2(solve),
                  dnf: false,
                }
            : afterPenaltyKey(solve, action),
      );
    },
    /**
     * A press on a penalty's own cell: that penalty on, or off where it is on. Each press
     * is of the solve as the presses before it leave it, not as it was last drawn, so two
     * quick ones are on and off whatever the history's pace. A DNF taken off leaves the +2
     * under it.
     */
    pressPenalty(target: Solve, cell: "plus2" | "dnf"): Promise<void> {
      return changePenalty(target, cell, (solve) =>
        cell === "dnf"
          ? { plus2: solve.plus2, dnf: !solve.dnf }
          : solve.plus2 > 0 && !solve.dnf
            ? { plus2: 0, dnf: false }
            : {
                plus2: solve.plus2 > 0 ? solve.plus2 : nextPlus2(solve),
                dnf: false,
              },
      );
    },
    /**
     * Keeps a solve's comment; false where the history did not take it. The words then wait
     * (db/notes.ts) and are written when it opens again.
     */
    async setComment(target: Solve, comment: string | null): Promise<boolean> {
      const next = comment === "" ? null : comment;
      const repeated = target.repeatOf !== undefined;
      const note = { id: target.id, text: next, repeat: repeated };
      notes.add(note);
      let taken = false;
      await edit(async (db) => {
        if (repeated) {
          const repeat = again?.repeats.find((item) => item.id === target.id);
          if (repeat && repeat.comment !== next) {
            await writeRepeat(db, repeat, { comment: next });
            history.push({
              label: text.undoComment,
              undo: (db) =>
                writeRepeat(db, repeat, { comment: repeat.comment }),
            });
          }
          notes.confirm(note);
          taken = true;
          return;
        }
        // Whatever is on screen by now, the words are that solve's.
        const solve = onScreen(target.id) ?? (await db.solves.get(target.id));
        if (solve && solve.comment !== next) {
          const mark = solve.mark ?? null;
          await writeComment(db, solve.id, next, mark);
          history.push({
            label: text.undoComment,
            undo: (db) => writeComment(db, solve.id, solve.comment, mark),
          });
        }
        notes.confirm(note);
        taken = true;
      });
      return taken;
    },
    /** A comment the history has not taken yet; null where it was to be erased. */
    unkeptComment: (id: string): string | null | undefined =>
      notes.get(id)?.text,
    /**
     * What cost a solve its time (DESIGN.md section 7, *The mark*): `mark` set, or taken
     * off with null. The comment's words stay as they are. Repeats carry no mark.
     */
    setMark(target: Solve, mark: SolveMark | null): Promise<void> {
      return edit(async (db) => {
        if (target.repeatOf !== undefined || !marksFor(target.event)) return;
        const solve = onScreen(target.id) ?? (await db.solves.get(target.id));
        if (!solve) return;
        const before = solve.mark ?? null;
        if (before === mark) return;
        await writeComment(db, solve.id, solve.comment, mark);
        history.push({
          label: text.undoMark,
          undo: (db) => writeComment(db, solve.id, solve.comment, before),
        });
      });
    },
    /**
     * Keeps a solve's reconstruction: how it was solved, as text (stored as the solve's
     * `solution`). `comment`, when given, is written with it: a comment that was the
     * moves themselves moves over in the same edit. The editor saves as it is typed in,
     * so one sitting is one undo, back to what stood before it.
     */
    setReconstruction(
      target: Solve,
      moves: string | null,
      comment?: string | null,
    ): Promise<void> {
      return edit(async (db) => {
        if (target.repeatOf !== undefined) return;
        if (target.sessionId !== current?.id) return;
        if (eventInfo(target.event).kind !== "time") return;
        const solve = onScreen(target.id) ?? (await db.solves.get(target.id));
        if (!solve) return;
        const next = moves === null || moves.trim() === "" ? null : moves;
        const note = comment === "" ? null : comment;
        const before = solve.solution ?? null;
        if (before === next && (note === undefined || note === solve.comment))
          return;
        await writeReconstruction(db, solve.id, next, note, solve.mark ?? null);
        if (reconUndo?.id === solve.id && history.top === reconUndo.entry)
          return;
        const entry: UndoEntry<Store> = {
          label: text.undoReconstruction,
          undo: (db) =>
            writeReconstruction(
              db,
              solve.id,
              before,
              note === undefined ? undefined : solve.comment,
              solve.mark ?? null,
            ),
        };
        reconUndo = { id: solve.id, entry };
        history.push(entry);
      });
    },
    /**
     * Takes a solve away. A solve on show closes, so the timer is live again; walking the
     * history by keys (`walk`), the one before it shows instead, else the one after.
     */
    deleteSolve(target: Solve, walk = false): Promise<void> {
      return edit(async (db) => {
        if (target.repeatOf !== undefined) {
          const rootId = target.repeatOf;
          const index = again?.repeats.findIndex(({ id }) => id === target.id);
          if (!again || index === undefined || index < 0) return;
          // The attempt before it shows, or the root.
          const before = again.repeats[index - 1]?.id ?? rootId;
          await db.repeats.remove(target.id);
          await rereadRepeats(db, rootId, before);
          history.push({
            label: text.undoSolve,
            deletedAt: performance.now(),
            async undo(db) {
              await db.repeats.restore(target.id);
              await rereadRepeats(db, rootId, target.id);
            },
          });
          return;
        }
        // A root goes with its repeats; the timer leaves its scramble.
        if (again?.root.id === target.id) again = null;
        const offset = rows.findIndex((row) => row.id === target.id);
        const solve = await pressed(db, target);
        if (!solve || solve.sessionId !== current?.id) return;
        const { index } = await position(db, solve);
        // Deleting the solve on show closes it: the timer is live again, never a
        // neighbour's detail the person did not open. A walk by keys goes on to the one
        // before, else the one after.
        const wasShown = shown?.id === solve.id;
        const replacement = !wasShown
          ? undefined
          : walk
            ? ((await beside(db, solve, -1)) ??
              (await beside(db, solve, 1)) ??
              null)
            : null;
        const last = rows.at(-1);
        await db.solves.remove(solve.id);
        void forgetAnalysis([solve.id]);
        await series.change(index, true);
        if (offset >= 0) {
          rows.splice(offset, 1);
          if (last && rows.length < series.count) {
            rows.push(
              ...(await db.solves.page(solve.sessionId, {
                limit: 1,
                before: last,
              })),
            );
          }
        }
        if (replacement !== undefined) await show(db, replacement);
        else await locateShown(db);
        history.push({
          label: text.undoSolve,
          deletedAt: performance.now(),
          async undo(db) {
            const location =
              solve.sessionId === current?.id
                ? await position(db, solve)
                : null;
            await db.solves.restore(solve.id);
            if (location) await insert(solve, location.index);
            // Back the way it went: the restored solve shows again.
            if (wasShown && location) await show(db, solve);
          },
        });
      });
    },
    /**
     * ↑ (-1) or ↓ (1): the solve before or after the one shown; past the newest, live.
     * Resolves to whether there was one to go to.
     */
    browse(by: 1 | -1): Promise<boolean> {
      let moved = false;
      return edit(async (db) => {
        moved = await step(db, by);
        if (moved) unselect();
      }).then(() => moved);
    },
    /**
     * Shift+↑ ↓: a step that picks the solves from where the picking started to the one
     * now on show, so going back un-picks.
     */
    extend(by: 1 | -1): Promise<boolean> {
      let moved = false;
      return edit(async (db) => {
        const start = anchor ?? lead();
        if (!start || !current) return;
        moved = await step(db, by);
        const end = lead();
        if (!moved || !end) return;
        anchor = start;
        selected = new Set(await db.solves.ids(current.id, start, end));
      }).then(() => moved);
    },
    /** Mod+click: one solve in or out of the picked ones, with the one on show. */
    toggleSelected(id: string): Promise<void> {
      return edit(async (db) => {
        const solve = onScreen(id) ?? (await db.solves.get(id));
        if (!solve || solve.sessionId !== current?.id) return;
        const next = new Set(selected);
        if (next.size === 0 && shown && shown.id !== id) next.add(shown.id);
        if (next.has(id)) next.delete(id);
        else {
          next.add(id);
          anchor = solve;
        }
        selected = next;
        if (next.size === 0) anchor = null;
      });
    },
    /** Shift+click: the solves from where the picking started to this one. */
    selectRange(id: string): Promise<void> {
      return edit(async (db) => {
        const session = current?.id;
        const start = anchor ?? lead();
        const solve = onScreen(id) ?? (await db.solves.get(id));
        if (!session || !start || !solve || solve.sessionId !== session) return;
        anchor = start;
        selected = new Set(await db.solves.ids(session, start, solve));
      });
    },
    clearSelection(): Promise<void> {
      return run(async () => {
        unselect();
      });
    },
    /**
     * The picked solves, else the one on show, else the newest, into another session of
     * their puzzle, or into a new one by name; the open session stays open.
     */
    moveSolves(to: string | { name: string }): Promise<MoveResult> {
      let result: MoveResult = { error: "nothing" };
      return edit(async (db) => {
        const session = current;
        const first = lead();
        if (!session || !first) return;
        const ids = selected.size > 0 ? [...selected] : [first.id];
        const made =
          typeof to === "string"
            ? null
            : await db.sessions.create({
                name: freeName(to.name),
                event: session.event,
              });
        // A new session's solves are as much, or as little, records as they were.
        if (made && keptOut.has(session.id))
          await db.settings.set(sessionRecordsKey(made.id), KEPT_OUT);
        const target = made?.id ?? (to as string);
        let moved: Array<{ id: string; from: string }>;
        try {
          moved = await db.solves.move(ids, target);
        } catch (error) {
          if (!(error instanceof MoveError)) throw error;
          result = { error: error.reason };
          if (made) await readLayout(db);
          return;
        }
        await readLayout(db);
        if (made) knownSessions.add(made.id);
        const destination = sessions.find(({ id }) => id === target);
        if (!destination) return;
        result = { moved: moved.length, to: destination };
        if (moved.length === 0) return;
        // A shown solve that went gives its place to the one before it, else after it.
        const gone = new Set(moved.map(({ id }) => id));
        const wasShown = shown && gone.has(shown.id) ? shown : null;
        const after = wasShown
          ? ((await db.solves.near(session.id, wasShown, -1)) ??
            (await db.solves.near(session.id, wasShown, 1)) ??
            null)
          : shown;
        await reread(db, after);
        history.push({
          label: text.undoMove,
          async undo(db) {
            const back = new Map<string, string[]>();
            for (const { id, from } of moved) {
              const list = back.get(from);
              if (list) list.push(id);
              else back.set(from, [id]);
            }
            for (const [from, list] of back) {
              try {
                await db.solves.move(list, from);
              } catch (error) {
                // Its session went meanwhile: those stay where they are.
                if (!(error instanceof MoveError)) throw error;
              }
            }
            const returned = wasShown && (await db.solves.get(wasShown.id));
            await reread(
              db,
              returned && returned.sessionId === current?.id ? returned : shown,
            );
          },
        });
      }).then(() => result);
    },
    /**
     * Sessions of one puzzle into another of it, every solve with them, with one undo.
     * An open session that went gives way to the one it went into; undo opens it again.
     */
    mergeSessions(
      sourceIds: readonly string[],
      targetId: string,
    ): Promise<MergeResult> {
      let result: MergeResult = { error: "nothing" };
      return edit(async (db) => {
        if (sourceIds.length === 0) return;
        const openId = current?.id ?? null;
        let receipt: MergeReceipt;
        try {
          receipt = await db.sessions.merge(sourceIds, targetId);
        } catch (error) {
          if (!(error instanceof MergeError)) throw error;
          result = { error: error.reason };
          return;
        }
        await readLayout(db);
        const into = sessions.find(({ id }) => id === targetId);
        if (!into) return;
        result = { into };
        const absorbed = new Set(receipt.sources);
        if (previousId !== null && absorbed.has(previousId))
          previousId = openId === targetId ? null : targetId;
        const wasOpen = openId !== null && absorbed.has(openId);
        if (wasOpen) {
          knownSessions.add(into.id);
          await select(db, into);
        } else if (openId === targetId) await reread(db, shown);
        history.push({
          label: text.undoMerge,
          async undo(db) {
            try {
              await db.sessions.undoMerge(receipt);
            } catch (error) {
              // Its sessions are gone for good: there is nothing to put back.
              if (!(error instanceof MergeError)) throw error;
              return;
            }
            await readLayout(db);
            const back = sessions.find(({ id }) => id === openId);
            if (wasOpen && back && current?.id === targetId)
              await select(db, back);
            else if (current?.id === targetId) await reread(db, shown);
          },
        });
      }).then(() => result);
    },
    /**
     * Everything in the open session before the given solve into a new session of its
     * puzzle, just above it in the list, named from the last solve that goes; the open
     * session keeps the solve and what follows, and stays open, with one undo.
     */
    splitBefore(
      pivotId: string,
      name: (last: Solve, session: Session) => string,
    ): Promise<SplitResult> {
      let result: SplitResult = { error: "nothing" };
      return edit(async (db) => {
        const session = current;
        const pivot = onScreen(pivotId) ?? (await db.solves.get(pivotId));
        if (!session || !pivot || pivot.sessionId !== session.id) return;
        const last = await db.solves.near(session.id, pivot, -1);
        if (!last) {
          result = { error: "first" };
          return;
        }
        let receipt: SplitReceipt;
        try {
          receipt = await db.sessions.splitBefore(
            session.id,
            pivot.id,
            name(last, session),
            { settingKey: sessionSettingsKey },
          );
        } catch (error) {
          if (!(error instanceof SplitError)) throw error;
          result = { error: error.reason };
          return;
        }
        // The part cut off is as much, or as little, a record as the whole was.
        if (keptOut.has(session.id))
          await db.settings.set(sessionRecordsKey(receipt.sessionId), KEPT_OUT);
        unselect();
        await readLayout(db);
        knownSessions.add(receipt.sessionId);
        const into = sessions.find(({ id }) => id === receipt.sessionId);
        // Hidden solves went too, but the count is of what the person sees.
        if (into)
          result = { moved: await db.solves.count(receipt.sessionId), into };
        // A solve on show that went gives way to the pivot, the first one left.
        const wasShown =
          shown && receipt.moved.includes(shown.id) ? shown : null;
        await reread(db, wasShown ? pivot : shown);
        history.push({
          label: text.undoSplit,
          offer: { at: performance.now(), kind: "split" },
          async undo(db) {
            try {
              await db.sessions.undoSplit(receipt);
            } catch (error) {
              // A session went meanwhile: there is nothing to put back.
              if (!(error instanceof SplitError)) throw error;
              return;
            }
            await readLayout(db);
            if (!sessions.some(({ id }) => id === receipt.sessionId))
              knownSessions.delete(receipt.sessionId);
            if (current?.id === receipt.sessionId) {
              const back = sessions.find(({ id }) => id === session.id);
              if (back) await select(db, back);
            } else if (current?.id === session.id) await reread(db, shown);
          },
        });
      }).then(() => result);
    },
    /** ⌫ with solves picked: all of them, with one undo. */
    deleteSelected(): Promise<void> {
      return edit(async (db) => {
        const session = current;
        const ids = [...selected];
        if (!session || ids.length === 0) return;
        const wasShown = shown && selected.has(shown.id) ? shown : null;
        await db.solves.removeAll(ids);
        void forgetAnalysis(ids);
        const after = wasShown
          ? ((await db.solves.near(session.id, wasShown, -1)) ??
            (await db.solves.near(session.id, wasShown, 1)) ??
            null)
          : shown;
        await reread(db, after);
        history.push({
          label: text.undoSolves,
          deletedAt: performance.now(),
          async undo(db) {
            await db.solves.restoreAll(ids);
            const returned = wasShown && (await db.solves.get(wasShown.id));
            if (current?.id === session.id) await reread(db, returned || shown);
          },
        });
      });
    },
    /** Shows a solve of the open session, picked by its row in the file. */
    showSolve(id: string): Promise<void> {
      return edit(async (db) => {
        const session = current?.id;
        const solve = onScreen(id) ?? (await db.solves.get(id));
        if (!solve || current?.id !== session || solve.sessionId !== session)
          return;
        unselect();
        await show(db, solve);
      });
    },
    /** Back to the newest solve. */
    live(): Promise<void> {
      return run(async () => {
        shown = null;
        again = null;
        unselect();
      });
    },
    /**
     * R: the scramble of the solve on show (else the newest) is timed again; each timed
     * attempt is saved as a repeat of it. Resolves to false when there is no such solve
     * or its puzzle is not timed.
     */
    repeat(): Promise<boolean> {
      let entered = false;
      return edit(async (db) => {
        const from = lead();
        if (!from || !current || from.sessionId !== current.id) return;
        if (eventInfo(from.event).kind !== "time") return;
        const no = shown ? shownIndex + 1 : series.count;
        const repeats = await db.repeats.list(from.id);
        shown = null;
        unselect();
        again = {
          root: from,
          no,
          repeats,
          shownId: repeats.at(-1)?.id ?? from.id,
        };
        entered = true;
      }).then(() => entered);
    },
    /** An attempt in the list goes on show; edits go to it. */
    showAttempt(id: string): Promise<void> {
      return run(async () => {
        if (
          again &&
          (again.root.id === id || again.repeats.some((item) => item.id === id))
        )
          again = { ...again, shownId: id };
      });
    },
    /** Shows the view again, for a new local day (midnight, or the tab coming back). */
    refreshDay(): Promise<void> {
      return run(async () => {});
    },
    /** Esc, ← → or a new session: the timer takes new scrambles again. */
    leaveRepeat(): Promise<void> {
      return run(async () => {
        again = null;
      });
    },
    /** What is in the trash now, newest first. */
    async trash(at = Date.now()): Promise<TrashEntry[]> {
      return answer(async () => (store ? store.trash.list(at) : []));
    },
    /** A session or solve out of the trash, back where it was. */
    restoreFromTrash(entry: TrashEntry): Promise<void> {
      return edit(async (db) => {
        await db.trash.restore(entry.kind, entry.id);
        if (entry.kind === "session") {
          await readLayout(db);
          knownSessions.add(entry.id);
        } else if (current && entry.solve.sessionId === current.id)
          await select(db, current, limit);
      });
    },
    /** Removes for good, now, the entries named or the whole trash (after a confirm). */
    purgeTrash(entries: readonly TrashEntry[] | "all"): Promise<number> {
      let removed = 0;
      return edit(async (db) => {
        removed = await db.trash.purge(
          entries === "all"
            ? "all"
            : entries.map(({ kind, id }) => ({ kind, id })),
          Date.now(),
        );
      }).then(() => removed);
    },
    /**
     * Removes for good what has been in the trash 30 days. Batches go straight to the
     * store, so the timer is never held behind them; nothing shown changes.
     */
    expireTrash(at = Date.now()): Promise<number> {
      return store ? store.trash.expire(at) : Promise.resolve(0);
    },
    /** When the newest edit Undo would take back was made. */
    get newestEditAt() {
      return history.newestAt;
    },
    /** Whether there was anything to take back. */
    undo(deletedAt?: number): Promise<boolean> {
      let undone = false;
      return edit(async (db) => {
        const before = history.size;
        await history.undo(db, deletedAt);
        undone = history.size < before;
        await locateShown(db);
        if (again && !(await db.solves.get(again.root.id))) again = null;
      }).then(() => undone);
    },
  };
}

export type AppState = ReturnType<typeof createAppState>;
