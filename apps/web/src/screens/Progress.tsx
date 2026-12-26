import type { Coach } from "@cubehaus/coach/history";
import {
  type CrossFace,
  crossColourOfFace,
  type EventId,
  eventInfo,
  formatAverage,
  formatMoves,
  formatMultiValue,
  formatTime,
  shownParts,
} from "@cubehaus/core";
import { holdingFaces } from "@cubehaus/cube/holding";
import { type SplitStanding, splitSummary } from "@cubehaus/stats";
import type { ColourSeries, ProgressScope } from "@cubehaus/storage";
import {
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AccountRow } from "../account/AccountRow";
import type { AccountClient } from "../account/client";
import {
  formatOfficial,
  useOfficialRecords,
  wcaPersonUrl,
} from "../account/wca-records";
import type { AppState, AppView } from "../app-state";
import { ProgressCompetition } from "../competition/ProgressCompetition";
import { type Run, roundsOf } from "../competition/run";
import { readRuns } from "../competition/store";
import { competitionWords } from "../competition/words";
import { localDayKey } from "../day";
import { DbFailure } from "../db/DbFailure";
import type { ResultSolves } from "../event-solves";
import { focusControl } from "../input/focus-intent";
import { actionKey, keysFor } from "../keys/keymap";
import { goBack } from "../navigation";
import { PLOT_RIGHT } from "../progress-chart";
import {
  formatProgressDifference,
  type ProgressStat,
  progressEvents,
} from "../progress-data";
import {
  progressMemoryKey,
  recallProgress,
  rememberProgress,
} from "../progress-memory";
import {
  type ProgressRange,
  progressRangeKey,
  rangeOpen,
  shownRanges,
} from "../progress-range";
import { practiceSession, splitPractice } from "../progress-split-practice";
import { type ProgressPeriod, progressPeriods } from "../progress-views";
import { createProgressReader, type ProgressModel } from "../progress-worker";
import type { Text } from "../text";
import type { AverageRequest } from "./AverageWindow";
import { Choice } from "./Choice";
import { ProgressCoach } from "./ProgressCoach";
import { ProgressColours } from "./ProgressColours";
import { ProgressPractice } from "./ProgressPractice";
import { ProgressTarget, useTarget } from "./ProgressTarget";
import { ProgressTrend } from "./ProgressTrend";
import {
  ProgressHours,
  ProgressSpread,
  ProgressWarm,
  ProgressWeekdays,
} from "./ProgressViews";
import { eventMarks } from "./PuzzleGlyph";
import { Segmented } from "./Segmented";
import { SolveWindow } from "./SolveWindow";
import "../design/progress.css";
import type { CoachChart } from "@cubehaus/coach/history";
import { dateFormat, numberFormat, plainYear } from "../intl";
import { ACTIONS } from "../keys/actions";
import { ScreenKeys } from "../keys/KeyLines";
import { readyLazy } from "../ready-lazy";
import type { SocialClient } from "../social/client";
import { ProfileChip } from "../social/ProfileChip";
import type { LocalStats } from "../social/stats";
import { WayBack } from "./WayBack";

const AverageWindow = readyLazy(() =>
  import("./AverageWindow").then((m) => m.AverageWindow),
).Component;

/**
 * A best open in the solve window or the average window: the row it was opened from, and
 * the session and solve the timer showed before, which it goes back to.
 */
type OpenBest = {
  row: HTMLElement;
  back: { session: string | undefined; shown: string | undefined };
} & (
  | { kind: "single"; id: string }
  | { kind: "average"; request: AverageRequest }
);

const revisions = new WeakMap<AppView, number>();
let latestRevision = 0;

function revisionFor(view: AppView): number {
  const previous = revisions.get(view);
  if (previous !== undefined) return previous;
  revisions.set(view, ++latestRevision);
  return latestRevision;
}

/** What a read of the model was asked. */
type Question = {
  scope: unknown;
  stat: unknown;
  period: unknown;
  width: number;
  timeZone: string;
  precision: unknown;
};

/**
 * Whether two reads are of the same solves, shown the same way. The history's revision,
 * the average, the period and the width may differ: the page then keeps what it shows
 * until the new read is there.
 */
function sameSolves(a: Question, b: Question): boolean {
  return (
    a.timeZone === b.timeZone &&
    a.precision === b.precision &&
    JSON.stringify(a.scope) === JSON.stringify(b.scope)
  );
}

/**
 * The trend's plot in pixels: the page's column (controls.css, `data-look="page"`) less
 * its axis; from 1100 px the trend takes two thirds of it, the bests and the small charts
 * the rest (progress.css).
 */
function sampleWidth() {
  const viewport = document.documentElement.clientWidth;
  const pad = Math.min(96, Math.max(16, viewport * 0.05));
  const column = Math.min(1600, viewport - 2 * pad);
  const trend = viewport >= 1100 ? ((column - 48) * 2) / 3 : column;
  return Math.max(1, Math.round(trend) - PLOT_RIGHT);
}

const statWindows = { single: 1, ao5: 5, ao12: 12, ao100: 100 } as const;
const statNames = ["single", "ao5", "ao12", "ao100"] as const;
/** The periods as the segmented choice's values, and back. */
const periodIds = progressPeriods.map(String);
const periodOf = (id: string) =>
  progressPeriods.find((each) => String(each) === id) ?? "all";
/** The views of the "when" panel, one at a time behind its tabs. */
type When = "warm" | "hours" | "weekdays";
const scopeModes = ["session", "folder", "selection"] as const;

// A drill can start from a session other than the one the timer uses.
// Preserve that choice for one trip through the trainers, not on a later timer visit.
type SplitReturn = {
  id: string;
  stat: ProgressStat | null;
  period: ProgressPeriod | null;
};
let splitReturn: SplitReturn | null = null;
function openSplitDrill(route: string, from: SplitReturn) {
  splitReturn = from;
  function follow() {
    if (location.hash.startsWith("#/trainers/")) return;
    if (location.hash !== "#/progress") splitReturn = null;
    window.removeEventListener("hashchange", follow);
  }
  window.addEventListener("hashchange", follow);
  location.hash = route;
}

/** Whether the page has its second column (progress.css draws it from the same width). */
const wideQuery = "(min-width: 1100px)";
function useWide() {
  return useSyncExternalStore(
    (changed) => {
      const query = matchMedia(wideQuery);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => matchMedia(wideQuery).matches,
  );
}

export function Progress({
  app,
  view,
  dbMessage,
  words: text,
  social,
  localStats,
  account,
}: {
  /** The windows a best opens in work on the timer's history. */
  app?: AppState;
  view: AppView;
  /** Signed out with no solves here: the way to bring them from another device. */
  account?: AccountClient;
  dbMessage: string | null;
  words: Text;
  /** The profile: its photo and the streak stand at the top, the way into it. */
  social: SocialClient;
  localStats: LocalStats;
}) {
  const labels = text.progress;
  const [back] = useState(() =>
    view.sessions.some((s) => s.id === splitReturn?.id && s.event === "333")
      ? splitReturn
      : null,
  );
  useEffect(() => {
    splitReturn = null;
  }, []);
  // The WCA's records of a linked WCA ID, beside the home ones (web accounts only).
  const officialRecords = useOfficialRecords();
  // Opens on what was looked at last on this device, while it still exists.
  const [recalled] = useState(() => {
    let text: string | null = null;
    try {
      text = localStorage.getItem(progressMemoryKey);
    } catch {}
    const memory = recallProgress(text, view.sessions, view.folders);
    // Progress opens on the session being timed; what was looked at last stands only
    // while the timer is still on the session it was recalled with.
    const timed = view.current?.id;
    return memory && timed && memory.selection !== timed
      ? {
          ...memory,
          mode: "session" as const,
          selection: timed,
          event: undefined,
          included: undefined,
        }
      : memory;
  });
  const [selection, setSelection] = useState(
    back?.id ?? recalled?.selection ?? "",
  );
  const [mode, setMode] = useState<ProgressScope["kind"]>(
    back ? "session" : (recalled?.mode ?? "session"),
  );
  const [folderId, setFolderId] = useState(recalled?.folderId ?? "");
  const [eventOverride, setEventOverride] = useState<EventId | undefined>(
    recalled?.event,
  );
  const [included, setIncluded] = useState<readonly string[] | undefined>(
    recalled?.included,
  );
  const [stat, setStat] = useState<ProgressStat | null>(back?.stat ?? null);
  // The days the habits are counted over; none until one is picked (the worker's pick).
  const [period, setPeriod] = useState<ProgressPeriod | null>(
    back?.period ?? null,
  );
  // The trend's range as this device last chose it; none: the default (progress-range.ts).
  const [range, setRange] = useState<string | null>(() => {
    try {
      return localStorage.getItem(progressRangeKey);
    } catch {
      return null;
    }
  });
  const [width, setWidth] = useState(sampleWidth);
  const [now] = useState(Date.now);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [counts, setCounts] = useState<{
    revision: number;
    values: Record<string, number>;
  }>();
  const [loaded, setLoaded] = useState<{
    request: Question;
    model: ProgressModel | null;
  }>();

  const db = view.dbState;
  const reader = useMemo(() => {
    if (db?.kind !== "memory" && db?.kind !== "persistent") return undefined;
    return db.progress ?? createProgressReader(db.store);
  }, [db]);
  const settingStore =
    db?.kind === "memory" || db?.kind === "persistent"
      ? db.store.settings
      : undefined;
  // A best open in its window holds the page's read: opening it shows its solve on the
  // timer, and the page reads its scope again only once the window has gone.
  const [held, setHeld] = useState<number | null>(null);
  const [open, setOpen] = useState<OpenBest | null>(null);
  // While a best opens or is open, Esc is its window's, not the page's.
  const windowUp = useRef(false);
  const bestsId = useId();
  const live = revisionFor(view);
  const revision = held ?? live;
  // Competition rounds, their own series apart from the sessions (DESIGN.md section 14e):
  // a plate at the end of the row while a round is finished.
  const [competitionRuns, setCompetitionRuns] = useState<readonly Run[]>([]);
  const competitionCount = competitionRuns.reduce(
    (sum, run) => sum + roundsOf(run).length,
    0,
  );
  const [competition, setCompetition] = useState(false);
  useEffect(() => {
    if (!settingStore) return;
    let stale = false;
    void readRuns(settingStore)
      .catch(() => [])
      .then((runs) => {
        if (!stale)
          setCompetitionRuns(runs.filter((run) => roundsOf(run).length > 0));
      });
    return () => {
      stale = true;
    };
  }, [settingStore]);
  const selected =
    view.sessions.find((session) => session.id === selection) ??
    view.sessions.find((session) => session.id === view.current?.id) ??
    view.sessions[0];
  const activeFolder =
    view.folders.find((folder) => folder.id === folderId) ??
    view.folders.find((folder) => folder.id === selected?.folderId) ??
    view.folders[0];
  const eligible =
    mode === "folder"
      ? view.sessions.filter((session) => session.folderId === activeFolder?.id)
      : view.sessions;
  const puzzles = [...new Set(eligible.map((session) => session.event))];
  const event =
    mode === "session"
      ? selected?.event
      : ((eventOverride && puzzles.includes(eventOverride)
          ? eventOverride
          : undefined) ??
        (selected && puzzles.includes(selected.event)
          ? selected.event
          : undefined) ??
        puzzles[0]);
  const scope = useMemo<ProgressScope | null>(() => {
    if (!event || !selected) return null;
    if (mode === "folder" && activeFolder)
      return { kind: "folder", id: activeFolder.id, event };
    if (mode === "selection") {
      // A selection counts one puzzle at a time; ticks of another puzzle are kept for
      // when it is chosen again.
      const ofEvent = (ids: readonly string[]) =>
        ids.filter(
          (id) =>
            view.sessions.find((session) => session.id === id)?.event === event,
        );
      return {
        kind: "selection",
        event,
        ids: included
          ? ofEvent(included)
          : selected.event === event
            ? [selected.id]
            : [],
      };
    }
    return { kind: "session", id: selected.id, event };
  }, [activeFolder, event, included, mode, selected, view.sessions]);
  // What is on show, as it resolved (the session and folder actually used), for next time.
  const shownSession = selected?.id ?? "";
  const shownFolder = activeFolder?.id ?? "";
  useEffect(() => {
    try {
      localStorage.setItem(
        progressMemoryKey,
        rememberProgress({
          mode,
          selection: shownSession,
          folderId: shownFolder,
          event: mode === "session" ? undefined : event,
          included,
        }),
      );
    } catch {}
  }, [mode, shownSession, shownFolder, event, included]);
  const precision = view.settings.precision;
  // A solve with no cross colour of its own was built on the colour held at the bottom.
  const crossColour = crossColourOfFace(
    holdingFaces(view.settings.holding).D as CrossFace,
  );
  const request = useMemo(
    () => ({
      scope,
      revision,
      stat,
      period,
      width,
      timeZone,
      now,
      precision,
      crossColour,
      range,
    }),
    [
      scope,
      revision,
      stat,
      period,
      width,
      timeZone,
      now,
      precision,
      crossColour,
      range,
    ],
  );

  // Ask the worker during render, not after the first paint: unmounting the
  // timer's file takes a few hundred milliseconds before effects run. The
  // chart's read goes first, the per-session counts after it.
  const pendingModel = useMemo(() => {
    if (!reader || !request.scope) return undefined;
    const pending = reader.readProgress(request.scope, request);
    pending.catch(() => {});
    return pending;
  }, [reader, request]);
  const pendingCounts = useMemo(() => {
    const pending = reader?.counts(revision);
    pending?.catch(() => {});
    return pending;
  }, [reader, revision]);
  useEffect(() => {
    if (!pendingCounts) return;
    let stale = false;
    void pendingCounts.then(
      (values) => {
        if (!stale) setCounts({ revision, values });
      },
      () => {
        if (!stale) setCounts({ revision, values: {} });
      },
    );
    return () => {
      stale = true;
    };
  }, [pendingCounts, revision]);
  useEffect(() => {
    if (!pendingModel) return;
    let stale = false;
    void pendingModel.then(
      (model) => {
        if (!stale) setLoaded({ request, model });
      },
      () => {
        if (!stale) setLoaded({ request, model: null });
      },
    );
    return () => {
      stale = true;
    };
  }, [pendingModel, request]);

  useLayoutEffect(() => {
    function resize() {
      setWidth(sampleWidth());
    }
    function close(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        windowUp.current ||
        event.repeat ||
        !actionKey(view.keymap, "progress.close", event)
      )
        return;
      event.preventDefault();
      goBack();
    }
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", close);
    };
  }, [view.keymap]);

  // 3×3 by cross colour: only the solves that were assigned one (none: nothing shown).
  const store =
    db?.kind === "memory" || db?.kind === "persistent" ? db.store : undefined;

  /** The timer back on the session and the solve it showed before a best opened. */
  const restore = async (back: OpenBest["back"]) => {
    if (app) {
      if (back.session && app.view.current?.id !== back.session)
        await app.visitSession(back.session);
      await (back.shown ? app.showSolve(back.shown) : app.live());
    }
    windowUp.current = false;
    setHeld(null);
  };
  /**
   * A best opens in the window the timer opens it in: a single in the solve window, an
   * average in the average window over its own solves. Those work on the session open on
   * the timer, so a best of another session opens that one there for the while.
   */
  const openBest = async (
    name: ProgressStat,
    find: () => Promise<ResultSolves | null>,
    row: HTMLElement,
    /** A personal best, or any average of the trend (a point picked on it). */
    isBest = true,
  ) => {
    if (!app || !store || !scope || windowUp.current) return;
    windowUp.current = true;
    setHeld(revision);
    const back = {
      session: app.view.current?.id,
      shown: app.view.shown?.solve.id,
    };
    let opened = false;
    try {
      const found = await find();
      if (!found) return;
      const solves = await store.solves.atRows(found.rows);
      const end = solves.at(-1);
      if (!end || solves.length < found.rows.length) return;
      if (end.sessionId !== app.view.current?.id)
        await app.visitSession(end.sessionId);
      await app.showSolve(end.id);
      const now = app.view;
      // The newest solve shows as the timer's own, not as a picked one.
      const no =
        now.current?.id !== end.sessionId
          ? 0
          : now.shown?.solve.id === end.id
            ? now.shown.no
            : now.rows[0]?.solve.id === end.id
              ? now.stats.count
              : 0;
      if (!no) return;
      opened = true;
      setOpen(
        name === "single"
          ? { kind: "single", id: end.id, row, back }
          : {
              kind: "average",
              row,
              back,
              request: {
                name,
                best: isBest,
                solve: end,
                solves,
                fixed: true,
                // With a drill's solve left out between them they do not count in a row.
                endNo: found.unbroken ? no : 0,
              },
            },
      );
    } catch {
      // Nothing opens; the page stays as it was.
    } finally {
      if (!opened) void restore(back);
    }
  };
  /** The window went: the timer as it was, and the keys back on the row. */
  const closeBest = () => {
    if (!open) return;
    setOpen(null);
    void restore(open.back);
    const { row } = open;
    requestAnimationFrame(() => {
      if (row.isConnected) focusControl(row);
    });
  };
  const [colours, setColours] = useState<{
    request: object;
    series: ColourSeries;
  }>();
  // Asked again only for other solves, not for another average, period or width.
  const colourRequest = useMemo(() => ({ scope, revision }), [scope, revision]);
  useEffect(() => {
    const asked = colourRequest.scope;
    if (!store || !asked || asked.event !== "333") return;
    let stale = false;
    void store.solves.colourSeries(asked).then(
      (series) => {
        if (!stale) setColours({ request: colourRequest, series });
      },
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [store, colourRequest]);
  const colourSeries =
    colours?.request === colourRequest && colours.series.colours.length > 0
      ? colours.series
      : null;

  const splitSession = scope?.kind === "session" ? scope.id : undefined;
  const splitRequest = useMemo(
    () => ({ sessionId: splitSession, revision }),
    [splitSession, revision],
  );
  const [loadedSplits, setLoadedSplits] = useState<{
    request: typeof splitRequest;
    parts: SplitStanding[];
  }>();
  useEffect(() => {
    if (!store || !splitRequest.sessionId) return;
    let stale = false;
    void store.solves.splitSeries(splitRequest.sessionId).then(
      (series) => {
        if (!stale)
          setLoadedSplits({
            request: splitRequest,
            // As each solve prints them, so a best here is one the solve shows.
            parts: splitSummary(
              series.map((each) => shownParts(each, precision)),
            ),
          });
      },
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [store, splitRequest, precision]);
  const parts =
    loadedSplits?.request === splitRequest ? loadedSplits.parts : undefined;
  // The last model stands while the same solves are read again (the history's revision
  // moved under an open screen, or another average, period or width was asked for):
  // dropping it put the whole page back to "loading" for a moment, which forgot the
  // picked day, redrew the chart and lost the place the page was scrolled to.
  const result =
    loaded &&
    (loaded.request === request ||
      (loaded.model !== null && sameSolves(loaded.request, request)))
      ? loaded
      : undefined;
  // splitSeries intentionally has no penalties. Read a bounded page with those
  // flags for the comparison.
  const practiceId = practiceSession(
    scope,
    view.settings.algorithms && !!parts?.length,
  );
  const [practiceRead, setPracticeRead] = useState<{
    request: typeof splitRequest;
    result: ReturnType<typeof splitPractice>;
  }>();
  useEffect(() => {
    if (!store || !practiceId) return;
    let stale = false;
    void store.solves.page(practiceId, { limit: 24 }).then(
      (rows) => {
        if (!stale)
          setPracticeRead({
            request: splitRequest,
            result: splitPractice(rows, practiceId),
          });
      },
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [store, practiceId, splitRequest]);
  const practice =
    practiceId && practiceRead?.request === splitRequest
      ? practiceRead.result
      : null;
  const drillButton = useRef<HTMLButtonElement>(null);
  const restored = useRef(false);
  useEffect(() => {
    if (
      !back ||
      restored.current ||
      !practice ||
      back.id !== practiceId ||
      !result?.model
    )
      return;
    const frame = requestAnimationFrame(() => {
      if (!drillButton.current) return;
      restored.current = true;
      focusControl(drillButton.current);
      drillButton.current.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [back, practice, practiceId, result]);
  const modelKey = result?.model?.key;
  // The coach is read after the chart (progress-worker.ts). The last one stands while the
  // same scope is read again, as the model does, so a resize does not take it away.
  const coachScope = JSON.stringify(scope);
  const [coached, setCoached] = useState<{
    key: string;
    scope: string;
    coach: Coach | null;
  }>();
  useEffect(() => {
    if (!reader || !modelKey) return;
    let stale = false;
    let settled = false;
    const settle = (coach: Coach | null) => {
      settled = true;
      if (!stale) setCoached({ key: modelKey, scope: coachScope, coach });
    };
    void reader.coach(modelKey).then(settle, () => settle(null));
    return () => {
      stale = true;
      // Left before it came: the database stops working it out, so the timer's next
      // save does not wait behind it.
      if (!settled) void reader.stopCoach(modelKey).catch(() => {});
    };
  }, [reader, modelKey, coachScope]);
  const coach =
    coached && (coached.key === modelKey || coached.scope === coachScope)
      ? coached.coach
      : null;
  const model = result?.model;
  const details = useMemo(
    () => (model ? { ...model, coach } : model),
    [model, coach],
  );
  const getPoint = useCallback(
    (index: number, direction?: -1 | 1) =>
      reader && modelKey
        ? reader.point(modelKey, index, direction)
        : Promise.resolve(null),
    [reader, modelKey],
  );
  // The last counts stand while newer ones are read: dropping them took the session row
  // and the scope line off the page for a moment, and a scope line opened before then
  // came back closed.
  const sessions = counts
    ? progressEvents(
        view.sessions.map((session) => ({
          session,
          count: counts.values[session.id] ?? 0,
        })),
        selected?.id,
      )
    : null;
  const { numbers, dates, days } = useMemo(
    () => ({
      numbers: numberFormat(text.locale),
      dates: plainYear(
        dateFormat(text.locale, {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone,
        }),
      ),
      days: dateFormat(text.locale, {
        day: "numeric",
        month: "short",
        timeZone,
      }),
    }),
    [text.locale, timeZone],
  );

  const kind = event ? eventInfo(event).kind : "time";
  const officialEntry = details
    ? officialRecords?.records[details.event]
    : undefined;
  const official =
    officialEntry &&
    (officialEntry.single !== undefined || officialEntry.average !== undefined)
      ? officialEntry
      : null;
  const wcaId = officialRecords?.wcaId ?? "";
  const current = details?.trend;
  const average = (value: number) =>
    kind === "moves"
      ? formatMoves(value, { mean: true })
      : formatAverage(value, { precision });
  const single =
    kind === "multi"
      ? formatMultiValue
      : kind === "moves"
        ? formatMoves
        : (value: number) => formatTime(value, { precision });

  const signed = (delta: number) =>
    formatProgressDifference(delta, kind, precision);
  // A target is for full solves: a line of drills is not measured against it.
  const aims = kind === "time" && !details?.drills;
  const views = details?.views;
  const charts = { keymap: view.keymap, numbers, labels };
  // What is counted in the scope: in a selection the row's own names are the ticks.
  const counted = (id: string) =>
    scope?.kind === "selection"
      ? scope.ids.includes(id)
      : scope?.kind === "folder"
        ? view.sessions.some(
            (session) =>
              session.id === id &&
              session.folderId === scope.id &&
              session.event === scope.event,
          )
        : id === selected?.id;
  const hasHabits =
    !!views &&
    (!!views.spread ||
      !!views.warm ||
      (views.hours !== null && kind === "time"));
  // The "when" panel: the warm-up, the hours and the weekdays, one at a time.
  const [whenPick, setWhenPick] = useState<When>("warm");
  const hoursShown =
    !!views?.hours &&
    !!views.weekdays &&
    kind === "time" &&
    views.periods[views.period] >= 30;
  const whens: When[] = [
    ...(views?.warm ? (["warm"] as const) : []),
    ...(hoursShown ? (["hours", "weekdays"] as const) : []),
  ];
  const when = whens.includes(whenPick) ? whenPick : whens[0];
  const [target, setTarget] = useTarget(
    kind === "time" ? details?.event : undefined,
    settingStore,
  );

  const whenChoice = whens.length > 1 && when && (
    <Choice
      data-look="menu"
      data-size="compact"
      data-action="progress-when"
      value={when}
      aria-label={labels.views.when}
      onChange={(each) => setWhenPick(each as When)}
    >
      {whens.map((each) => (
        <option key={each} value={each}>
          {labels[each]}
        </option>
      ))}
    </Choice>
  );
  const ru = text.language === "ru";
  // A best of this year says its day and month alone; an older one its year too.
  const shortDates = (at: number) =>
    new Date(at).getFullYear() === new Date(now).getFullYear()
      ? days.format(at)
      : dates.format(at);
  const ranged =
    !!details &&
    !!current?.record &&
    current.averages >= 2 &&
    shownRanges(current.ranges).filter((each) =>
      rangeOpen(current.ranges[each], details.count),
    ).length > 1;
  const wide = useWide();
  // What is asked for seldom waits behind the page's last line: the days, and the splits
  // and the cross colours of those who have them. Back from a drill it is open again.
  const [more, setMore] = useState(!!back);
  // The line's best against the person's: a session outside the folder or the selection
  // may beat it, and the figure of how far the average is from it says so, once for the
  // whole trend. An average that is that best has no such figure: the best on the line
  // says it then. With one session on show there is nothing to say.
  const scopeBest =
    scope &&
    scope.kind !== "session" &&
    current?.record &&
    details?.beaten.some((name) => name === current.name)
      ? scope.kind
      : null;
  const namedOver = current?.comparisons.some(
    ({ key, delta }) => key === "best" && signed(delta).sign !== "same",
  );
  const patterns = details?.coach && views && (
    <ProgressCoach
      coach={details.coach}
      language={text.language}
      format={{
        time: (ms) => formatAverage(ms, { precision }),
        count: (n) => numbers.format(n),
      }}
      trainers={view.settings.algorithms && !practice}
      reveal={(chart) => {
        if (chart === "warm" || chart === "hours" || chart === "weekdays")
          setWhenPick(chart);
        if (chart === "splits") setMore(true);
      }}
      charts={
        new Set<CoachChart>([
          ...(current?.record ? (["trend"] as const) : []),
          ...(views.spread ? (["spread"] as const) : []),
          ...whens,
          ...(parts?.length ? (["splits"] as const) : []),
        ])
      }
    />
  );
  // One session is nothing to choose from: the row comes with the second.
  const series = competitionWords[text.language === "ru" ? "ru" : "en"].series;
  // The one session beside the competitions: two values, the shared segmented choice.
  // More sessions can be counted together, so they stay plates of their own.
  const only =
    sessions?.length === 1 && view.folders.length === 0 && competitionCount > 0
      ? sessions[0]
      : undefined;
  const choosing =
    (sessions?.length ?? 0) > 1 ||
    view.folders.length > 0 ||
    competitionCount > 0;

  return (
    <main data-no-timer data-part="progress" data-look="page">
      <nav>
        <WayBack />
      </nav>
      <ScreenKeys
        lines={ACTIONS.filter(({ id }) =>
          /^(chart\.|progress\.close$)/.test(id),
        ).map(({ id, title }) => ({
          id,
          keys: keysFor(view.keymap, id),
          title: title[text.language === "ru" ? "ru" : "en"],
        }))}
        words={text}
        closeLabel={labels.title}
      />
      <header data-part="progress-heading">
        <h1>{labels.title}</h1>
        <ProfileChip
          social={social}
          stats={localStats}
          language={text.language}
        />
      </header>
      {db?.kind === "failed" && <DbFailure state={db} words={text} />}
      {db?.kind !== "persistent" && db?.kind !== "failed" && (
        <p data-part="db-state" data-kind={db?.kind ?? "opening"}>
          {dbMessage}
        </p>
      )}
      <p data-heard role="status">
        {!db || (reader && !result) ? labels.loading : ""}
      </p>
      {(!db || (reader && !result)) && (
        <p data-part="progress-loading">{labels.loading}</p>
      )}
      {result?.model === null && <p role="alert">{labels.failed}</p>}
      {sessions && choosing && (
        <div data-part="progress-bar">
          {only && (
            <Segmented
              part="progress-kinds"
              options={["session", "competition"] as const}
              value={competition ? "competition" : "session"}
              label={labels.solves}
              name={(each) =>
                each === "competition" ? series : only.session.name
              }
              onChange={(each) => setCompetition(each === "competition")}
              item={(each) => ({
                "data-action":
                  each === "competition"
                    ? "progress-competition"
                    : "progress-session",
                "aria-label":
                  each === "competition"
                    ? `${series}, ${competitionCount}`
                    : undefined,
              })}
            />
          )}
          {!only && (
            <nav data-part="progress-events" aria-label={labels.solves}>
              {sessions.map(({ session, count }) => (
                <button
                  key={session.id}
                  type="button"
                  data-part="progress-event"
                  data-look="toggle"
                  data-session-id={session.id}
                  aria-pressed={
                    mode === "folder" || competition
                      ? false
                      : counted(session.id)
                  }
                  data-counted={
                    (!competition && counted(session.id)) || undefined
                  }
                  // The bare count is read with its unit: "3×3, 60 solves".
                  aria-label={
                    count > 0
                      ? `${session.name}, ${labels.solveCount(count)}`
                      : undefined
                  }
                  onClick={() => {
                    setCompetition(false);
                    if (mode === "selection" && scope?.kind === "selection") {
                      // Several sessions: a name is a tick. One of another puzzle turns the
                      // view to that puzzle, whose own ticks are kept.
                      const ticked = scope.ids.includes(session.id);
                      if (session.event !== event) {
                        setEventOverride(session.event);
                        setStat(null);
                      }
                      setIncluded((now) => {
                        const all = [
                          ...new Set([...(now ?? []), ...scope.ids]),
                        ];
                        return ticked && session.event === event
                          ? all.filter((id) => id !== session.id)
                          : [...new Set([...all, session.id])];
                      });
                      return;
                    }
                    setSelection(session.id);
                    setMode("session");
                    setEventOverride(undefined);
                    setIncluded(undefined);
                  }}
                >
                  <span data-part="progress-event-body">
                    <span
                      data-part="progress-event-name"
                      data-label={session.name}
                    >
                      {session.name}
                    </span>
                  </span>
                </button>
              ))}
              {competitionCount > 0 && (
                <button
                  type="button"
                  data-part="progress-event"
                  data-look="toggle"
                  data-action="progress-competition"
                  aria-pressed={competition}
                  data-counted={competition || undefined}
                  aria-label={`${series}, ${competitionCount}`}
                  onClick={() => setCompetition(true)}
                >
                  <span data-part="progress-event-body">
                    <span data-part="progress-event-name" data-label={series}>
                      {series}
                    </span>
                  </span>
                </button>
              )}
            </nav>
          )}
          {!competition &&
            selected &&
            (sessions.length > 1 || view.folders.length > 0) && (
              <div data-part="progress-scope">
                <Segmented
                  part="progress-scope-modes"
                  size="compact"
                  options={scopeModes}
                  value={mode}
                  label={labels.scope.scope}
                  name={(each) => labels.scope[each]}
                  onChange={(each) => {
                    if (each === "folder" && view.folders.length === 0) return;
                    setMode(each);
                    setIncluded(undefined);
                    setEventOverride(undefined);
                  }}
                  item={(each) => {
                    const none = each === "folder" && view.folders.length === 0;
                    return {
                      "data-action": "progress-scope",
                      "aria-disabled": none ? "true" : undefined,
                      title: none ? labels.scope.noFolder : undefined,
                    };
                  }}
                />
                {mode === "folder" &&
                  activeFolder &&
                  view.folders.length > 1 && (
                    <Choice
                      data-action="progress-folder"
                      aria-label={labels.scope.folder}
                      value={activeFolder.id}
                      onChange={(picked) => {
                        setFolderId(picked);
                        setEventOverride(undefined);
                      }}
                    >
                      {view.folders.map((folder) => (
                        <option key={folder.id} value={folder.id}>
                          {folder.name}
                        </option>
                      ))}
                    </Choice>
                  )}
                {mode === "folder" && event && puzzles.length > 1 && (
                  <Choice
                    data-action="progress-puzzle"
                    aria-label={labels.scope.puzzle}
                    marks={eventMarks(
                      puzzles,
                      holdingFaces(view.settings.holding),
                    )}
                    value={event}
                    onChange={(picked) => {
                      setEventOverride(puzzles.find((item) => item === picked));
                      setStat(null);
                    }}
                  >
                    {puzzles.map((id) => (
                      <option key={id} value={id}>
                        {eventInfo(id).label}
                      </option>
                    ))}
                  </Choice>
                )}
              </div>
            )}
        </div>
      )}
      {competition && (
        <ProgressCompetition
          runs={competitionRuns}
          language={text.language === "ru" ? "ru" : "en"}
          locale={text.locale}
          precision={precision}
          keymap={view.keymap}
        />
      )}
      {!competition && details?.count === 0 && (
        <div data-part="progress-blank">
          <p data-part="progress-empty">
            {scope?.kind === "selection" && scope.ids.length === 0
              ? labels.scope.noneTicked
              : labels.none}
          </p>
          {account && view.rows.length === 0 && view.sessions.length <= 1 && (
            <AccountRow
              client={account}
              language={text.language}
              from="#/progress"
              text="elsewhere"
              as="p"
            />
          )}
        </div>
      )}
      {!competition && details && details.count > 0 && (
        <>
          {/* Am I getting faster, and what are my bests: the average on show over its
              trend at the left, the bests and the smaller lines at the right. */}
          <div data-part="progress-top" data-count={details.count}>
            <div data-part="progress-lead">
              <section
                data-part="progress-now"
                aria-label={labels.scope.average}
              >
                {current ? (
                  <>
                    {kind === "time" ? (
                      <Segmented
                        part="progress-stats"
                        size="compact"
                        options={statNames}
                        value={current.name as (typeof statNames)[number]}
                        label={labels.scope.average}
                        name={(name) => text[name]}
                        onChange={(name) => {
                          if (details.current[name] !== undefined)
                            setStat(name);
                        }}
                        item={(name) => {
                          const none = details.current[name] === undefined;
                          return {
                            "data-action": "progress-stat",
                            "aria-disabled": none ? "true" : undefined,
                            title: none
                              ? labels.scope.needs(
                                  name,
                                  statWindows[name],
                                  mode !== "session",
                                )
                              : undefined,
                          };
                        }}
                      />
                    ) : (
                      <span data-part="progress-average-name">
                        {text[current.name]}
                      </span>
                    )}
                    <div data-part="progress-head">
                      <data data-part="progress-average" value={current.value}>
                        {average(current.value)}
                      </data>
                      <dl data-part="progress-deltas">
                        {current.comparisons.map(({ key, delta }) => {
                          const { sign, label } = signed(delta);
                          // No difference is nothing to read: the ring on the line says
                          // that this one is the best.
                          if (sign === "same") return null;
                          return (
                            <div
                              key={key}
                              data-key={key}
                              data-sign={sign}
                              title={labels.against(
                                key,
                                text[current.name],
                                average(current.value - delta),
                              )}
                            >
                              <dt>
                                {key === "best" && scopeBest
                                  ? labels.fromScopeBest[scopeBest]
                                  : labels.since[key]}
                              </dt>
                              <dd>{label}</dd>
                            </div>
                          );
                        })}
                      </dl>
                    </div>
                    {details.drills && (
                      <p data-part="progress-drills">{labels.drills}</p>
                    )}
                  </>
                ) : (
                  kind !== "multi" && (
                    <p data-part="progress-needs">
                      {labels.needs(kind === "moves" ? 3 : 5)}
                    </p>
                  )
                )}
              </section>
              <div data-part="progress-main">
                {/* One average is one dot in an empty plot: until there are two, say when
                  the line starts. */}
                {current?.record && current.averages < 2 && (
                  <p data-part="progress-needs">
                    {labels.trendNeeds(
                      Math.max(current.first + 2, details.count + 1),
                    )}
                  </p>
                )}
                {current?.record && current.averages >= 2 && (
                  <ProgressTrend
                    keymap={view.keymap}
                    // What the model on show was asked, not the model's key: that holds the
                    // history's revision, and a second read of the same chart would draw it
                    // anew under the pointer.
                    key={`${JSON.stringify(result?.request.scope)}-${result?.request.width}-${current.name}-${current.range}-${details.count}`}
                    name={text[current.name]}
                    series={details.series}
                    trend={current}
                    count={details.count}
                    moves={kind === "moves"}
                    precision={precision}
                    getPoint={getPoint}
                    dates={dates}
                    shortDate={shortDates}
                    numbers={numbers}
                    labels={labels}
                    goal={aims ? target : null}
                    bestName={
                      scopeBest && !namedOver
                        ? labels.scopeBest[scopeBest]
                        : undefined
                    }
                    onOpen={
                      app
                        ? (point, from) =>
                            void openBest(
                              current.name,
                              async () =>
                                (reader &&
                                  modelKey &&
                                  (await reader.solves(
                                    modelKey,
                                    point.index,
                                  ))) ||
                                null,
                              from,
                              false,
                            )
                        : undefined
                    }
                  />
                )}
                {/* Under the line, by the thumb: how much of the history it takes, and the
                    time to beat, which the line draws as a level. One range that can
                    draw (a short history) is no choice. */}
                {(ranged || (aims && settingStore)) && (
                  <div data-part="progress-foot">
                    {ranged && current && (
                      <span data-part="progress-range">
                        <Choice
                          data-look="menu"
                          data-size="compact"
                          data-action="progress-range"
                          value={current.range}
                          aria-label={labels.range.label}
                          onChange={(value) => {
                            const each = value as ProgressRange;
                            setRange(each);
                            try {
                              localStorage.setItem(progressRangeKey, each);
                            } catch {}
                          }}
                        >
                          {/* A range that would draw the same solves as another is not
                              offered. */}
                          {shownRanges(current.ranges).map((each) => (
                            <option
                              key={each}
                              value={each}
                              disabled={
                                !rangeOpen(current.ranges[each], details.count)
                              }
                            >
                              {labels.range[each]}
                            </option>
                          ))}
                        </Choice>
                      </span>
                    )}
                    {aims && settingStore && (
                      <ProgressTarget
                        target={target}
                        onTarget={setTarget}
                        current={current?.value ?? null}
                        single={current?.name === "single"}
                        recent={details.recent}
                        today={details.today}
                        dates={dates}
                        labels={labels.target}
                        precision={precision}
                      />
                    )}
                  </div>
                )}
              </div>
            </div>
            <div data-part="progress-aside">
              {(details.records.length > 0 || official) && (
                <section
                  data-part="progress-bests"
                  aria-label={labels.views.bests}
                >
                  <h2>{labels.views.bests}</h2>
                  {details.records.length > 0 && (
                    <dl data-part="progress-pbs">
                      {details.records.map((best) => {
                        const { name, value, at } = best;
                        const figure = (
                          <>
                            <data value={value}>
                              {name === "single"
                                ? single(value)
                                : average(value)}
                            </data>{" "}
                            <time dateTime={localDayKey(at, timeZone)}>
                              {shortDates(at)}
                            </time>
                          </>
                        );
                        const word = `${bestsId}-${name}`;
                        return (
                          <div key={name} data-name={name}>
                            <dt id={word}>
                              {name === "single" ? labels.single : text[name]}
                            </dt>
                            <dd>
                              {/* The whole row is the press (progress.css): it opens
                                the solve, or the average over its solves. */}
                              {app ? (
                                <button
                                  type="button"
                                  id={`${word}-figure`}
                                  data-action="progress-best"
                                  aria-haspopup="dialog"
                                  aria-labelledby={`${word} ${word}-figure`}
                                  onClick={(click) =>
                                    void openBest(
                                      name,
                                      async () => best,
                                      click.currentTarget,
                                    )
                                  }
                                >
                                  {figure}
                                </button>
                              ) : (
                                figure
                              )}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  )}
                  {official && (
                    <dl data-part="progress-official">
                      {(["single", "average"] as const).map((name) => {
                        const value = official[name];
                        const word = `${bestsId}-wca-${name}`;
                        return value === undefined ? null : (
                          <div key={name} data-name={name}>
                            <dt id={word}>{labels.official[name]}</dt>
                            <dd>
                              {/* The person's results on the WCA site, opened as the
                                app's other outside links are. */}
                              <a
                                id={`${word}-figure`}
                                href={wcaPersonUrl(wcaId, details.event)}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-action="progress-wca"
                                aria-labelledby={`${word} ${word}-figure`}
                              >
                                <data value={value}>
                                  {formatOfficial(details.event, name, value)}
                                </data>
                              </a>
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  )}
                </section>
              )}
              {wide && patterns}
            </div>
          </div>
          {/* Where the time goes, over the period chosen above the two panels. */}
          {views && hasHabits && (
            <>
              {views.periods.all > views.periods[30] && (
                <div data-part="progress-period">
                  <Choice
                    data-look="menu"
                    data-size="compact"
                    data-action="progress-period"
                    value={String(views.period)}
                    aria-label={labels.period.name}
                    onChange={(id) => setPeriod(periodOf(id))}
                  >
                    {periodIds.map((id) => (
                      <option
                        key={id}
                        value={id}
                        disabled={views.periods[periodOf(id)] === 0}
                      >
                        {labels.period[periodOf(id)]}
                      </option>
                    ))}
                  </Choice>
                </div>
              )}
              <div data-part="progress-row">
                {views.spread && (
                  <ProgressSpread
                    {...charts}
                    spread={views.spread}
                    moves={kind === "moves"}
                    format={kind === "moves" ? formatMoves : single}
                    average={average}
                  />
                )}
                {when && (
                  // The choice stays while its charts change under it, so the keys stay on
                  // it.
                  <div
                    data-part="progress-panel"
                    data-chosen={whenChoice ? "" : undefined}
                  >
                    {whenChoice}
                    {when === "warm" && views.warm && (
                      <ProgressWarm
                        {...charts}
                        lead={!!whenChoice}
                        warm={views.warm}
                        signed={signed}
                      />
                    )}
                    {when === "hours" && views.hours && (
                      <ProgressHours
                        {...charts}
                        lead={!!whenChoice}
                        slots={views.hours}
                        fastest={views.fastest.hour}
                        format={average}
                      />
                    )}
                    {when === "weekdays" && views.weekdays && (
                      <ProgressWeekdays
                        {...charts}
                        lead={!!whenChoice}
                        slots={views.weekdays}
                        fastest={views.fastest.weekday}
                        format={average}
                        locale={text.locale}
                      />
                    )}
                  </div>
                )}
              </div>
            </>
          )}
          {/* Beside the bests where the page is wide. On a phone after the charts: it is read
              after them (progress-worker.ts), so arriving it moves nothing on screen. */}
          {!wide && patterns}
          <section data-part="progress-more" data-open={more || undefined}>
            <h2>
              <button
                type="button"
                data-action="progress-more"
                aria-expanded={more}
                aria-controls={`${bestsId}-more`}
                onClick={() => setMore(!more)}
              >
                <span>
                  {[
                    labels.views.days,
                    ...(colourSeries ? [labels.colours] : []),
                    ...(parts?.length ? [text.splits.title] : []),
                  ]
                    .map((name, index) =>
                      index
                        ? name.charAt(0).toLocaleLowerCase(text.locale) +
                          name.slice(1)
                        : name,
                    )
                    .join(", ")}
                </span>{" "}
                {/* Open, the days say it themselves. */}
                <span data-part="progress-more-says">
                  {!more &&
                    `${numbers.format(details.days.size)} ${labels.practice.days(details.days.size)}`}
                </span>
                <span data-part="progress-chevron" aria-hidden="true" />
              </button>
            </h2>
            {more && (
              <div id={`${bestsId}-more`} data-part="progress-more-body">
                <ProgressPractice
                  days={details.days}
                  today={details.today}
                  locale={text.locale}
                  numbers={numbers}
                  dates={dates}
                  labels={labels}
                  totals={details.totals}
                  mean={kind === "multi" ? null : average}
                  best={single}
                />
                {(colourSeries || !!parts?.length) && (
                  <div data-part="progress-row">
                    {colourSeries && (
                      <section data-part="progress-chart" data-chart="colours">
                        <header>
                          <h2>{labels.colours}</h2>
                        </header>
                        <ProgressColours
                          series={colourSeries}
                          words={text}
                          precision={precision}
                        />
                      </section>
                    )}
                    {!!parts?.length && (
                      <section data-part="progress-chart" data-chart="splits">
                        <header>
                          <h2>{text.splits.title}</h2>
                        </header>
                        <table
                          data-part="progress-splits"
                          aria-label={text.splits.title}
                        >
                          <thead>
                            <tr>
                              <td />
                              <th scope="col">{text.mean}</th>
                              <th scope="col">{text.ao12}</th>
                              <th scope="col">{text.best}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {parts.map((part) => (
                              <tr key={part.key}>
                                <th scope="row">{part.name}</th>
                                <td>
                                  {formatAverage(part.mean, { precision })}
                                </td>
                                <td>
                                  {formatAverage(part.ao12, { precision }) ||
                                    "–"}
                                </td>
                                <td>{formatTime(part.best, { precision })}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {practice && practiceId && (
                          <div data-part="progress-split-practice">
                            <p>
                              {practice.name === "Cross" && ru
                                ? "Крест"
                                : practice.name}{" "}
                              ·{" "}
                              {ru
                                ? "медиана за предыдущие 12 и последние 12"
                                : "median, previous 12 vs latest 12"}{" "}
                              · {average(practice.previous)} →{" "}
                              {average(practice.current)}
                            </p>
                            <button
                              ref={drillButton}
                              data-look="plate"
                              type="button"
                              data-action="progress-split-practice"
                              onClick={() =>
                                openSplitDrill(practice.route, {
                                  id: practiceId,
                                  stat,
                                  period,
                                })
                              }
                            >
                              {ru
                                ? practice.name === "Cross"
                                  ? "Тренировать крест"
                                  : `Тренировать ${practice.name}`
                                : `Practice ${practice.name}`}
                            </button>
                          </div>
                        )}
                      </section>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </>
      )}
      {app && open?.kind === "single" && (
        <SolveWindow
          app={app}
          view={view}
          words={text}
          opener={open.row}
          find={(id) => (id === open.id ? open.row : null)}
          onClose={closeBest}
        />
      )}
      {app && open?.kind === "average" && (
        <Suspense fallback={null}>
          <AverageWindow
            request={open.request}
            app={app}
            view={view}
            words={text}
            opener={open.row}
            onClose={closeBest}
          />
        </Suspense>
      )}
    </main>
  );
}
