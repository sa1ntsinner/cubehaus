import {
  type CrossFace,
  crossColourOfFace,
  type EventId,
  eventInfo,
  formatAverage,
  formatMoves,
  formatMultiValue,
  formatTime,
} from "@cubehaus/core";
import { holdingFaces } from "@cubehaus/cube/holding";
import { type SplitStanding, splitSummary } from "@cubehaus/stats";
import type { ColourSeries, ProgressScope } from "@cubehaus/storage";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { AccountRow } from "../account/AccountRow";
import type { AccountClient } from "../account/client";
import {
  formatOfficial,
  useOfficialRecords,
  wcaPersonUrl,
} from "../account/wca-records";
import type { AppState, AppView } from "../app-state";
import type { Coach } from "../coach";
import { ProgressCompetition } from "../competition/ProgressCompetition";
import { type Run, roundsOf } from "../competition/run";
import { readRuns } from "../competition/store";
import { competitionWords } from "../competition/words";
import { localDayKey } from "../day";
import { DbFailure } from "../db/DbFailure";
import { focusControl } from "../input/focus-intent";
import { actionKey } from "../keys/keymap";
import { backToTimer } from "../navigation";
import {
  formatProgressDifference,
  laterAtSameStart,
  type ProgressStat,
  progressEvents,
} from "../progress-data";
import { recentForm } from "../progress-form";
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
  ProgressRecords,
  ProgressSpread,
  ProgressSteady,
  ProgressVolume,
  ProgressWarm,
  ProgressWeekdays,
} from "./ProgressViews";
import { Segmented } from "./Segmented";
import { SolveWindow } from "./SolveWindow";
import { Tabs } from "./Tabs";
import "../design/progress.css";
import { dateFormat, numberFormat } from "../intl";
import type { SocialClient } from "../social/client";
import { ProfileChip } from "../social/ProfileChip";
import type { LocalStats } from "../social/stats";
import { Back } from "./Back";

const AverageWindow = lazy(() =>
  import("./AverageWindow").then(({ AverageWindow }) => ({
    default: AverageWindow,
  })),
);

/** A best of the page, as the model gives it. */
type Best = ProgressModel["records"][number];
/** The solves a best spans. */
const bestSizes = { single: 1, mo3: 3, ao5: 5, ao12: 12, ao100: 100 } as const;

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
  return Math.max(1, Math.round(trend) - 52);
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

  useEffect(() => {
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
      backToTimer();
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
    best: Pick<Best, "name" | "at" | "later">,
    row: HTMLElement,
    /** A best of the scope, or any average of the trend (a point picked on it). */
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
      const n = bestSizes[best.name];
      const solves = await store.solves.scopedWindow(
        scope,
        { startedAt: best.at, later: best.later },
        n,
      );
      const end = solves.at(-1);
      if (!end || solves.length < n) return;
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
        best.name === "single"
          ? { kind: "single", id: end.id, row, back }
          : {
              kind: "average",
              row,
              back,
              request: {
                name: best.name,
                best: isBest,
                solve: end,
                solves,
                fixed: true,
                // Solves of several sessions have no one number to count from.
                endNo: solves.every(
                  ({ sessionId }) => sessionId === end.sessionId,
                )
                  ? no
                  : 0,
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
            parts: splitSummary(series),
          });
      },
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [store, splitRequest]);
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
  const [expanded, setExpanded] = useState(!!back);
  // splitSeries intentionally has no penalties. Read a bounded page with those
  // flags for the comparison, and only while its chart is requested.
  const practiceId = practiceSession(
    scope,
    expanded && view.settings.algorithms && !!parts?.length,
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
    if (!expanded || !reader || !modelKey) return;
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
  }, [reader, modelKey, coachScope, expanded]);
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
  const { numbers, dates } = useMemo(
    () => ({
      numbers: numberFormat(text.locale),
      dates: dateFormat(text.locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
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

  const whenTabs = whens.length > 1 && when && (
    <Tabs
      part="progress-when"
      ids={whens}
      selected={when}
      label={labels.views.when}
      name={(each) => labels[each]}
      choose={setWhenPick}
      item={(each) => ({ "data-action": "progress-when", "data-value": each })}
    />
  );
  const sideRecords =
    details && views && views.records.length >= 3 ? views.records : null;
  const hasSide = !!sideRecords || !!views?.steady;
  const ru = text.language === "ru";
  const form = useMemo(
    () => recentForm(details?.recentTimes ?? [], target),
    [details?.recentTimes, target],
  );
  const starts = details?.recentStarts ?? [];
  const reviewIndex = form?.review ? starts.length - form.review.fromEnd : -1;
  const reviewAt = starts[reviewIndex];

  return (
    <main data-no-timer data-part="progress" data-look="page">
      <nav>
        <Back href="#/">{text.backToTimer}</Back>
      </nav>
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
      {sessions && (
        <div data-part="progress-bar">
          <nav data-part="progress-events" aria-label={labels.solves}>
            {sessions.map(({ session, count }) => (
              <button
                key={session.id}
                type="button"
                data-part="progress-event"
                data-look="toggle"
                data-session-id={session.id}
                aria-pressed={
                  mode === "folder" || competition ? false : counted(session.id)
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
                      const all = [...new Set([...(now ?? []), ...scope.ids])];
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
                  {count > 0 && (
                    <>
                      {" "}
                      <data data-part="progress-event-count" value={count}>
                        {numbers.format(count)}
                      </data>
                    </>
                  )}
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
                aria-label={`${competitionWords[text.language === "ru" ? "ru" : "en"].series}, ${competitionCount}`}
                onClick={() => setCompetition(true)}
              >
                <span data-part="progress-event-body">
                  <span
                    data-part="progress-event-name"
                    data-label={
                      competitionWords[text.language === "ru" ? "ru" : "en"]
                        .series
                    }
                  >
                    {
                      competitionWords[text.language === "ru" ? "ru" : "en"]
                        .series
                    }
                  </span>{" "}
                  <data
                    data-part="progress-event-count"
                    value={competitionCount}
                  >
                    {numbers.format(competitionCount)}
                  </data>
                </span>
              </button>
            )}
          </nav>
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
                {details && details.count > 0 && mode !== "session" && (
                  <span data-part="progress-scope-count">
                    {labels.scope.count(details.count)}
                  </span>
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
          <div data-part="progress-top" data-side={hasSide || undefined}>
            <section data-part="progress-now" aria-label={labels.scope.average}>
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
                        if (details.current[name] !== undefined) setStat(name);
                      }}
                      item={(name) => {
                        const none = details.current[name] === undefined;
                        return {
                          "data-action": "progress-stat",
                          "aria-disabled": none ? "true" : undefined,
                          title: none
                            ? labels.scope.needs(name, statWindows[name])
                            : undefined,
                        };
                      }}
                    />
                  ) : (
                    <span data-part="progress-average-name">
                      {text[current.name]}
                    </span>
                  )}
                  <data data-part="progress-average" value={current.value}>
                    {average(current.value)}
                  </data>
                  {form && (
                    <div data-part="progress-form">
                      <span>
                        {ru ? "Последние" : "Last"} {form.count}
                        {form.dnf > 0 && <> · DNF {form.dnf}</>}
                      </span>
                      <dl>
                        <div>
                          <dt>{ru ? "Медиана" : "Median"}</dt>
                          <dd>{average(form.median)}</dd>
                        </div>
                        {form.delta !== null && (
                          <div data-sign={signed(form.delta).sign}>
                            <dt>{ru ? "К прошлым 50" : "vs. previous 50"}</dt>
                            <dd>{signed(form.delta).label}</dd>
                          </div>
                        )}
                        {target !== null && form.hits !== null ? (
                          <div>
                            <dt>
                              {ru ? "Быстрее" : "Under"} {single(target)}
                            </dt>
                            <dd>
                              {form.hits} {ru ? "из" : "of"} {form.count}
                            </dd>
                          </div>
                        ) : (
                          <div>
                            <dt>{ru ? "Средние 50 %" : "Middle 50%"}</dt>
                            <dd>
                              {single(form.low)}–{single(form.high)}
                            </dd>
                          </div>
                        )}
                      </dl>
                      {expanded && (
                        <details>
                          <summary>
                            {ru ? "Как считаем" : "How it’s calculated"}
                          </summary>
                          <p>
                            {ru
                              ? "Медиана берётся по последним 50 попыткам или меньше, если сессия короче. Нужно 12 результатов без DNF. В цели DNF считается промахом."
                              : "The median uses up to 50 recent attempts with at least 12 finishes. DNF counts as a miss for your target."}
                          </p>
                          <p>
                            {ru
                              ? "После 100 попыток сравниваем две группы по 50. Если DNF стало больше, разницу не показываем."
                              : "After 100 attempts we compare consecutive groups of 50. We hide the change if DNFs increased."}
                          </p>
                        </details>
                      )}
                    </div>
                  )}
                  {expanded && (
                    <dl data-part="progress-deltas">
                      {current.comparisons.map(({ key, delta }) => {
                        const { sign, label } = signed(delta);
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
                            <dt>{labels.since[key]}</dt>
                            <dd>{label}</dd>
                          </div>
                        );
                      })}
                    </dl>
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
            {details.totals.length > 1 && kind === "time" && (
              <ProgressVolume
                {...charts}
                totals={details.totals}
                locale={text.locale}
                ru={ru}
              />
            )}
            <div data-part="progress-main">
              {/* How much of the history the line takes; the average stays the same.
                  One range that can draw (a short history) is no choice. */}
              {current?.record &&
                details.count - current.first >= 2 &&
                shownRanges(current.ranges).filter((each) =>
                  rangeOpen(current.ranges[each], details.count),
                ).length > 1 && (
                  <Segmented
                    part="progress-range"
                    size="compact"
                    // A range that would draw the same solves as another is not offered.
                    options={shownRanges(current.ranges)}
                    value={current.range}
                    label={labels.range.label}
                    name={(each) => labels.range[each]}
                    onChange={(each) => {
                      if (!rangeOpen(current.ranges[each], details.count))
                        return;
                      setRange(each);
                      try {
                        localStorage.setItem(progressRangeKey, each);
                      } catch {}
                    }}
                    item={(each: ProgressRange) => ({
                      "data-action": "progress-range",
                      "aria-disabled": rangeOpen(
                        current.ranges[each],
                        details.count,
                      )
                        ? undefined
                        : "true",
                    })}
                  />
                )}
              {current?.start &&
                current.end &&
                current.start.index !== current.end.index && (
                  <div data-part="progress-journey">
                    <strong>{text[current.name]}</strong>
                    <span data-part="progress-change">
                      {average(current.start.value)}{" "}
                      <span aria-hidden="true">→</span>{" "}
                      <b>{average(current.end.value)}</b>
                    </span>
                    {Number.isFinite(current.median) && (
                      <span data-part="progress-center">
                        {labels.median} {average(current.median)}
                      </span>
                    )}
                  </div>
                )}
              {/* One average is one dot in an empty plot: until there are two, say when
                  the line starts. */}
              {current?.record && details.count - current.first < 2 && (
                <p data-part="progress-needs">
                  {labels.trendNeeds(current.first + 2)}
                </p>
              )}
              {current?.record && details.count - current.first >= 2 && (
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
                  numbers={numbers}
                  labels={labels}
                  goal={kind === "time" ? target : null}
                  onOpen={
                    app
                      ? (point, from) =>
                          void openBest(
                            {
                              name: current.name,
                              at: point.startedAt,
                              later: point.later,
                            },
                            from,
                            false,
                          )
                      : undefined
                  }
                />
              )}
            </div>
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
                            {name === "single" ? single(value) : average(value)}
                          </data>{" "}
                          <time dateTime={localDayKey(at, timeZone)}>
                            {dates.format(at)}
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
                                  void openBest(best, click.currentTarget)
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
            {hasSide && views && (
              <div data-part="progress-side">
                {sideRecords && (
                  <ProgressRecords
                    {...charts}
                    records={sideRecords}
                    now={now}
                    moves={kind === "moves"}
                    format={single}
                    dates={dates}
                    locale={text.locale}
                    height={views.steady && sideRecords ? 150 : 260}
                  />
                )}
                {views.steady && (
                  <ProgressSteady
                    {...charts}
                    steady={views.steady}
                    count={details.count}
                    format={average}
                    height={views.steady && sideRecords ? 150 : 260}
                  />
                )}
              </div>
            )}
          </div>
          {/* Where the time goes, over the period chosen above the two panels. */}
          {views && hasHabits && (
            <>
              {views.periods.all > views.periods[30] && (
                <div data-part="progress-period">
                  <Segmented
                    part="progress-periods"
                    size="compact"
                    options={periodIds}
                    value={String(views.period)}
                    label={labels.period.name}
                    name={(id) => labels.period[periodOf(id)]}
                    onChange={(id) => {
                      const each = periodOf(id);
                      if (views.periods[each] !== 0) setPeriod(each);
                    }}
                    item={(id) => {
                      const none = views.periods[periodOf(id)] === 0;
                      return {
                        "data-action": "progress-period",
                        "aria-disabled": none ? "true" : undefined,
                        title: none ? labels.noSolves : undefined,
                      };
                    }}
                  />
                </div>
              )}
              <div data-part="progress-row">
                {views.spread && (
                  <ProgressSpread
                    {...charts}
                    spread={views.spread}
                    moves={kind === "moves"}
                    format={kind === "moves" ? formatMoves : single}
                  />
                )}
                {when && (
                  // The tabs stay while their charts change under them, so the keys stay
                  // on the tab.
                  <div
                    data-part="progress-panel"
                    data-tabbed={whenTabs ? "" : undefined}
                  >
                    {whenTabs}
                    {when === "warm" && views.warm && (
                      <ProgressWarm
                        {...charts}
                        lead={!!whenTabs}
                        warm={views.warm}
                        signed={signed}
                      />
                    )}
                    {when === "hours" && views.hours && (
                      <ProgressHours
                        {...charts}
                        lead={!!whenTabs}
                        slots={views.hours}
                        format={average}
                      />
                    )}
                    {when === "weekdays" && views.weekdays && (
                      <ProgressWeekdays
                        {...charts}
                        lead={!!whenTabs}
                        slots={views.weekdays}
                        format={average}
                        locale={text.locale}
                      />
                    )}
                  </div>
                )}
              </div>
            </>
          )}
          <button
            type="button"
            data-action="progress-details"
            data-look="plate"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded
              ? ru
                ? "Свернуть"
                : "Show less"
              : ru
                ? "Календарь, цели и разбор"
                : "Calendar, goals & analysis"}
          </button>
          {expanded && (
            <>
              {app && form?.review && reviewAt !== undefined && (
                <button
                  data-look="plate"
                  data-action="progress-review"
                  type="button"
                  onClick={(e) =>
                    void openBest(
                      {
                        name: "single",
                        at: reviewAt,
                        later: laterAtSameStart(starts, reviewIndex),
                      },
                      e.currentTarget,
                      false,
                    )
                  }
                >
                  {ru ? "Разобрать сборку" : "Review solve"} ·{" "}
                  {Number.isFinite(form.review.value)
                    ? single(form.review.value)
                    : "DNF"}{" "}
                  · {dates.format(reviewAt)}
                </button>
              )}
              {/* How much, and toward what: the days practised beside the target. */}
              <div data-part="progress-row" data-shape="wide">
                <ProgressPractice
                  days={details.days}
                  // The run still going; the longest is in details.practice.longestRun.
                  run={details.practice.currentRun?.days ?? 0}
                  longest={details.practice.longestRun?.days ?? 0}
                  today={details.today}
                  locale={text.locale}
                  numbers={numbers}
                  dates={dates}
                  labels={labels}
                  totals={details.totals}
                  mean={kind === "multi" ? null : average}
                  best={single}
                />
                {kind === "time" && settingStore && (
                  <ProgressTarget
                    target={target}
                    onTarget={setTarget}
                    recent={details.recent}
                    today={details.today}
                    dates={dates}
                    labels={labels.target}
                    solveCount={labels.solveCount}
                    locale={text.locale}
                    keymap={view.keymap}
                    precision={precision}
                  />
                )}
              </div>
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
                              <td>{formatAverage(part.mean, { precision })}</td>
                              <td>
                                {formatAverage(part.ao12, { precision }) || "–"}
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
                                ? "Повторить крест"
                                : `Повторить ${practice.name}`
                              : `Practice ${practice.name}`}
                          </button>
                          <details>
                            <summary>
                              {ru ? "Почему этот этап?" : "Why this stage?"}
                            </summary>
                            {ru
                              ? "Сравниваем две серии по 12 сборок без штрафов. Этап дольше прежней медианы хотя бы 9 раз. Выбираем наибольший рост медианы в секундах, минимум 0,30 с и 20%. Медиана времени остальных этапов вместе выросла не более чем на 5%."
                              : "We compare two sets of 12 penalty-free solves. At least 9 recent stage times exceed the previous median. We pick the largest median increase in seconds, at least 0.30 s and 20%. The median time for the rest of the solve rose by at most 5%."}
                          </details>
                        </div>
                      )}
                    </section>
                  )}
                </div>
              )}
              {/* Patterns is read after the rest of the page (progress-worker.ts), so it comes
              last: arriving, it moves nothing a person is already looking at. */}
              {details.coach && views && (
                <ProgressCoach
                  coach={details.coach}
                  period={views.period}
                  language={text.language}
                  format={{
                    time: (ms) => formatAverage(ms, { precision }),
                    count: (n) => numbers.format(n),
                  }}
                  trainers={view.settings.algorithms && !practice}
                  reveal={(chart) => {
                    if (
                      chart === "warm" ||
                      chart === "hours" ||
                      chart === "weekdays"
                    )
                      setWhenPick(chart);
                  }}
                  charts={{
                    ...(views.steady ? { steady: labels.steady } : {}),
                    ...(views.spread ? { spread: labels.distribution } : {}),
                    ...(views.warm ? { warm: labels.warm } : {}),
                    ...(hoursShown
                      ? { hours: labels.hours, weekdays: labels.weekdays }
                      : {}),
                    ...(settingStore ? { target: labels.target.title } : {}),
                    ...(parts?.length ? { splits: text.splits.title } : {}),
                  }}
                />
              )}
            </>
          )}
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
