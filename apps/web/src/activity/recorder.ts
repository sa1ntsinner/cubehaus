import { puzzleOf, type SetId } from "@cubehaus/algs/trainer";
import {
  type ActivityKind,
  type ActivitySection,
  type ActivityStretch,
  createActivity,
  newId,
  PREP_CAP_MS,
  ROUND_CAP_MS,
  RUN_CAP_MS,
  type Solve,
  type TimingMode,
} from "@cubehaus/core";
import type { Store, TrainerAttempt } from "@cubehaus/storage";
import { learnRoute } from "../learn/routes";
import { LOG } from "../trainers/log";
import { SETS } from "../trainers/practice-stack";
import { cubeSetOf, parseTrainersRoute } from "../trainers/route";
import { runOf } from "../trainers/slow-coach";

/**
 * The activity recorder (packages/core activity.ts holds the rules). It is fed by the
 * route, the page's visibility and input, and by the few places that already save
 * something: a solve, a trainer attempt (both through app-state), the timer's phase and a
 * handful of notes. Nothing here runs on the timer's stop: a solve is one counter bump,
 * and rows reach the database on a ten-second checkpoint, when the page is hidden and
 * when the section changes.
 */

type Context = { section: ActivitySection; event: string | null };
/**
 * How often the stretch in progress is written and other tabs' changes are read. Only
 * while something happens: a page at rest is not woken.
 */
const CHECKPOINT_MS = 10_000;
/** Pointer moves are many; one a second is enough evidence of someone there. */
const INPUT_SAMPLE_MS = 1_000;
/** The wall clock this far ahead of the recorder's: the device slept (below, `epoch`). */
const SLEPT_MS = 5_000;
/** Solves kept while the database opens; more is not a cold start. */
const EARLY_MAX = 50;

/** The section a route belongs to (App.tsx routes). */
export function activityScreen(hash: string, event: string | null): Context {
  const [, page, item, mode] = hash.split("/");
  if (!page) return { section: "timer", event };
  if (page === "trainers") {
    if (!item) return { section: "other", event: null };
    // Practice's own screens (learn/routes.ts), and the page of sets it had.
    if (learnRoute(hash) || hash === SETS)
      return { section: "other", event: null };
    // An algorithm set drilled on the real cube is the algorithm drill's, wherever it
    // is opened: the same attempts, counted the same way.
    const cube = cubeSetOf(hash);
    if (cube) return { section: "drill", event: puzzleOf(cube as SetId) };
    // The F2L trainer's own parts count with the first pair's practice, the F2L
    // section the activity record has.
    const { id: named } = parseTrainersRoute(hash);
    const id = named === "f2l" ? "pair" : named;
    if (Object.hasOwn(LOG, id))
      return {
        section: id as Exclude<
          keyof typeof LOG,
          "pllAttack" | "ollAttack" | "pllPredict" | "f2lParts"
        >,
        event: "333",
      };
    return { section: "other", event: null };
  }
  if (page === "train") {
    if (item === "cross")
      return {
        section: mode === "drill" ? "cross" : "algorithms",
        event: "333",
      };
    const puzzle = item ? puzzleOf(item as SetId) : event;
    return mode === "drill" || mode === "review"
      ? { section: "drill", event: puzzle }
      : { section: "algorithms", event: puzzle };
  }
  // A competition run is timed on the timer's machine: its practice is the timer's.
  if (page === "competition") return { section: "timer", event };
  if (page === "progress" || page === "settings")
    return { section: page, event: null };
  return { section: "other", event: null };
}

function localDay(at: number) {
  const date = new Date(at);
  return [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function nextLocalDay(at: number) {
  const date = new Date(at);
  date.setHours(24, 0, 0, 0);
  return +date;
}

type Phase = { phase: string; inspectionStartedAt: number | null };
function timingMode({ phase, inspectionStartedAt }: Phase): TimingMode {
  if (phase === "running") return "running";
  if (inspectionStartedAt !== null && phase !== "stopped") return "inspecting";
  return null;
}
const sourceOf = (section: ActivitySection) =>
  section === "slow"
    ? "slow"
    : section === "timer" || section === "drill"
      ? "timer"
      : null;

export function createActivityRecorder() {
  const fresh = () => createActivity(newId, localDay, nextLocalDay);
  let timeline: ReturnType<typeof fresh> | undefined;
  let writer: string | undefined;
  let store: Store["activity"] | undefined;
  let device: string | null = null;
  let status: boolean | null = null;
  let generation = 0;
  let route: Context = { section: "timer", event: null };
  let override: Context | null = null;
  let recon: Context | null = null;
  let shown = false;
  let pending: ActivityStretch[] = [];
  let draft: ActivityStretch | null = null;
  let written = "";
  /** Ids of rows this recorder wrote: one gone since was deleted, not to be rewritten. */
  let seen = new Set<string>();
  let queue = Promise.resolve();
  // Solves timed before the database has said whether recording is on (a cold start: the
  // timer works at once); counted when the answer is yes, dropped when it is no.
  let early: (() => void)[] = [];
  const modes: { timer: TimingMode; slow: TimingMode } = {
    timer: null,
    slow: null,
  };
  const listeners = new Set<() => void>();
  const context = () => recon ?? override ?? route;
  let mounted = false;
  let waiting: number | undefined;
  /** Something happened since the last checkpoint. */
  let touched = false;

  function wait() {
    if (mounted && shown && waiting === undefined)
      waiting = window.setTimeout(checkpoint, CHECKPOINT_MS);
  }
  function rest() {
    window.clearTimeout(waiting);
    waiting = undefined;
  }
  function touch() {
    // The first touch after a rest: another window or device may have cleared the record or
    // turned it on meanwhile, and what is done from here on belongs to the new one.
    const rested = mounted && shown && waiting === undefined;
    touched = true;
    wait();
    if (rested && store) void refresh(store).catch(() => {});
  }
  function checkpoint() {
    waiting = undefined;
    const before = written;
    const again = touched;
    touched = false;
    void flush();
    if (again && store) void refresh(store).catch(() => {});
    // A stretch still growing (a solve under way, the minute after the last input) is
    // written again; one that has stopped waits for the next touch.
    if (again || written !== before) wait();
  }
  // Epoch milliseconds from the monotonic clock, so a wall clock set back neither adds
  // nor repeats time. That clock stands still while the device sleeps (a phone locked
  // overnight, a closed lid), and a stretch dated by it would land on the day it fell
  // asleep: when the wall clock is found ahead, the recorder catches up with it, and the
  // page counts as hidden across the jump so the sleep earns nothing.
  let offset = Date.now() - performance.now();
  const clock = () => Math.floor(offset + performance.now());
  function epoch() {
    const at = clock();
    if (Date.now() - at <= SLEPT_MS) return at;
    const { section, event } = context();
    if (shown) timeline?.context(at, section, event, false);
    offset = Date.now() - performance.now();
    const next = clock();
    if (shown) timeline?.context(next, section, event, true);
    return next;
  }
  const writerLock = (id: string) => `cubehaus-activity:${id}`;

  function publish(value: boolean | null) {
    if (value === status) return;
    status = value;
    for (const listener of listeners) listener();
  }

  function scope(at: number) {
    const { section, event } = context();
    touch();
    timeline?.context(at, section, event, shown);
    const source = sourceOf(section);
    if (shown && source) timeline?.timing(at, modes[source]);
  }

  function reset() {
    pending = [];
    draft = null;
    written = "";
    seen = new Set();
    timeline = status ? fresh() : undefined;
    scope(epoch());
  }

  function collect(close = false) {
    const result = timeline?.checkpoint(epoch(), close);
    if (!result) return;
    pending.push(...result.closed);
    draft = result.open;
  }

  /** Writes what changed. `final`: the page is going away, the open row goes to sync too. */
  function flush(final = false): Promise<void> {
    collect();
    const db = store;
    const id = writer;
    const captured = generation;
    const key = draft ? JSON.stringify(draft) : "";
    if (
      !db ||
      !id ||
      (!pending.length && (!draft || (key === written && !final)))
    )
      return queue;
    const closed = pending;
    const open = draft;
    const origin = device;
    pending = [];
    written = key;
    queue = queue.then(async () => {
      if (db !== store || captured !== generation) return;
      // Earlier writes may still have been in flight when this checkpoint was queued.
      const known = seen;
      try {
        await db.write(id, captured, origin, closed, open, {
          seen: known,
          final,
        });
        if (open) {
          // Deleted on another device (or by a clear) since it was last written: the
          // stretch stops here and the next activity starts a new one.
          if (known.has(open.id) && !(await db.exists(open.id)))
            timeline?.discard(open.id);
          else known.add(open.id);
        }
      } catch {
        if (db !== store || captured !== generation) return;
        pending.unshift(...closed);
        if (written === key) written = "";
        touch();
      }
    });
    return queue;
  }

  function changed(before: Context) {
    const after = context();
    if (before.section === after.section && before.event === after.event)
      return;
    scope(epoch());
    void flush();
  }

  async function refresh(db: Store["activity"]) {
    const next = await db.state();
    if (store !== db) return;
    if (next.enabled === status && next.generation === generation) return;
    generation = next.generation;
    publish(next.enabled);
    reset();
    const held = early;
    early = [];
    if (next.enabled) for (const count of held) count();
  }

  return {
    /** Recording on (true), off (false), or not known yet (null, no database). */
    enabled: () => status,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Listens to the page; the returned function stops. */
    mount() {
      const id = newId();
      writer = id;
      mounted = true;
      const abort = new AbortController();
      // Held while this tab lives, so another tab can tell its draft is not abandoned.
      const hold = () =>
        new Promise<void>((done) =>
          abort.signal.addEventListener("abort", () => done(), { once: true }),
        );
      if (navigator.locks)
        void navigator.locks
          .request(writerLock(id), { signal: abort.signal }, hold)
          .catch(() => {});
      let last = -Infinity;
      const input = (event: Event) => {
        if (!event.isTrusted) return;
        // With recording off too: another tab may have turned it on.
        touch();
        if (!timeline) return;
        const at = epoch();
        if (event.type === "pointermove" && at - last < INPUT_SAMPLE_MS) return;
        last = at;
        timeline.input(at);
      };
      const visibility = () => {
        const now = document.visibilityState === "visible";
        if (now === shown) return;
        shown = now;
        if (!shown) rest();
        scope(epoch());
        if (!shown) void flush(true);
        else if (store) void refresh(store).catch(() => {});
      };
      const leave = () => {
        shown = false;
        rest();
        scope(epoch());
        void flush(true);
      };
      for (const type of [
        "pointerdown",
        "pointermove",
        "wheel",
        "keydown",
        "scroll",
      ])
        window.addEventListener(type, input, {
          capture: true,
          passive: true,
          signal: abort.signal,
        });
      document.addEventListener("visibilitychange", visibility, {
        signal: abort.signal,
      });
      document.addEventListener("freeze", leave, { signal: abort.signal });
      window.addEventListener("pagehide", leave, { signal: abort.signal });
      window.addEventListener("pageshow", visibility, { signal: abort.signal });
      visibility();
      return () => {
        leave();
        abort.abort();
        mounted = false;
      };
    },
    /** The open database (or none); a dead tab's stretch in progress is recovered. */
    async connect(db: Store["activity"] | undefined) {
      if (store === db) return;
      await flush(true);
      store = db;
      publish(null);
      reset();
      if (!db) return;
      const [origin, writers] = await Promise.all([db.device(), db.writers()]);
      await Promise.all(
        writers
          .filter((row) => row.writer !== writer)
          .map(({ writer: previous }) =>
            navigator.locks
              ? navigator.locks.request(
                  writerLock(previous),
                  { ifAvailable: true },
                  (lock) => (lock ? db.recover(previous) : undefined),
                )
              : db.recover(previous),
          ),
      );
      if (db !== store) return;
      device = origin;
      await refresh(db);
    },
    /** The route's section. */
    screen(next: Context) {
      const before = context();
      route = next;
      changed(before);
    },
    /** A section the route does not show (a drill on the timer); returns the undo. */
    override(next: Context) {
      const before = context();
      override = next;
      changed(before);
      return () => {
        if (override !== next) return;
        override = null;
        changed(next);
      };
    },
    /** A solve's reconstruction is being edited; returns the undo. */
    reconstruction(event: string) {
      const before = context();
      const next = { section: "reconstruction", event } as const;
      recon = next;
      changed(before);
      return () => {
        if (recon !== next) return;
        recon = null;
        changed(next);
      };
    },
    /** The timer's or the slow-turning run's phase. */
    timing(source: "timer" | "slow", state: Phase) {
      const mode = timingMode(state);
      if (modes[source] === mode) return;
      modes[source] = mode;
      touch();
      if (sourceOf(context().section) === source)
        timeline?.timing(epoch(), mode);
    },
    note(kind: ActivityKind, n = 1) {
      if (n <= 0) return;
      touch();
      timeline?.note(epoch(), { [kind]: n });
    },
    /** A solve saved from the timer (app-state add). Imports are not activity. */
    solve(solve: Pick<Solve, "input" | "timeMs">) {
      if (solve.input === "imported") return;
      const { section } = context();
      if (section !== "timer" && section !== "drill") return;
      const counts =
        section === "drill" ? { solves: 1, drillAttempts: 1 } : { solves: 1 };
      const count = () => {
        if (!timeline) return;
        touch();
        const at = epoch();
        // A typed time was solved away from the app: it earns its time and preparing it.
        if (solve.input === "manual")
          timeline.attempt(
            at,
            Math.min(Math.max(0, solve.timeMs ?? 0), RUN_CAP_MS) + PREP_CAP_MS,
            counts,
          );
        else timeline.note(at, counts);
      };
      if (timeline) count();
      else if (status === null && early.length < EARLY_MAX) early.push(count);
    },
    /** A trainer attempt saved (app-state's trainer store). */
    attempt(attempt: TrainerAttempt) {
      if (!timeline) return;
      const { section } = context();
      touch();
      const at = epoch();
      // A time attack is timed on the real cube: it earns its run and getting ready for
      // it, as a solve typed in by hand does, and counts as one drill attempt.
      if (
        (section === "pll" && attempt.setId === LOG.pllAttack) ||
        (section === "oll" && attempt.setId === LOG.ollAttack)
      )
        timeline.attempt(
          at,
          Math.min(Math.max(0, attempt.execMs), RUN_CAP_MS) + PREP_CAP_MS,
          { drillAttempts: 1 },
        );
      else if (section === "slow" && attempt.setId === LOG.slow) {
        const run = runOf(attempt);
        if (run) timeline.note(at, { slowRuns: 1, slowTicks: run.ticks });
      } else if (section === "drill")
        timeline.attempt(at, ROUND_CAP_MS, { drillAttempts: 1 });
      else if (
        (Object.hasOwn(LOG, section) &&
          LOG[section as keyof typeof LOG] === attempt.setId) ||
        // A PLL predicted is a PLL answered: right or wrong, as one named at a look.
        (section === "pll" && attempt.setId === LOG.pllPredict)
      )
        timeline.attempt(
          at,
          ROUND_CAP_MS,
          attempt.missed ? { wrong: 1 } : { right: 1 },
        );
    },
    flush,
    async setEnabled(on: boolean) {
      const db = store;
      if (!db) return;
      if (!on) {
        // What was recorded until now is kept (and offered for deletion).
        collect(true);
        await flush(true);
      }
      await db.enable(on);
      await refresh(db);
    },
    /** Deletes the whole record (on every synced device too). */
    async clear() {
      const db = store;
      if (!db) return;
      await db.clear();
      await refresh(db);
    },
  };
}

export type ActivityRecorder = ReturnType<typeof createActivityRecorder>;
