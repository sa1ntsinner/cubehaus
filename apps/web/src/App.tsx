import { applyAccent } from "./accent";
import { type AccountAsk, AccountInvite } from "./account/AccountInvite";
import { AccountOffer } from "./account/AccountOffer";
import { type AccountClient, createAccountClient } from "./account/client";
import { SourceChoice } from "./account/SourceChoice";
import { signedIn, watchSignedIn } from "./account/signed-in";
import { accountWords } from "./account/words";
import { useActivityRoute, useTimerActivity } from "./activity/hooks";
import { captureTitle } from "./hardware/labels";
import { EarlyTyping } from "./keys/early";
import { type HostPad, useHostPad, useHostTimer } from "./pad/host";
import { PadLine } from "./pad/PadLine";
import { padWords } from "./pad/words";
import "./design/safe-area.css";
import {
  CROSS_COLOURS,
  type CrossColour,
  type EventId,
  eventInfo,
  faceOfCrossColour,
  formatSolve,
  formatTime,
  hasTimePenalty,
  SOLVE_MARKS,
  type Solve,
  toggleMark,
} from "@cubehaus/core";
import { createScrambleSource, defaultDepth } from "@cubehaus/scramble";
import { cubingGenerate } from "@cubehaus/scramble/cubing";
import {
  assignColour,
  type ColourEntry,
  parseStat,
  type StatId,
} from "@cubehaus/stats";
import {
  type ComponentType,
  type CSSProperties,
  type ReactNode,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { type AppState, type AppView, createAppState } from "./app-state";
import { formatSolveLine } from "./average-copy";
import { backupFileName, handOff } from "./backup-file";
import { isCompete } from "./competition/sections";
import { colourNews, createCrossAssigner, crossHistory } from "./cross-assign";
import { DesktopEndFoot, DesktopEndLine, useEndFoot } from "./DesktopEnd";
import { DbFailure } from "./db/DbFailure";
import { replayDrillChanges } from "./db/drill-journal";
import { backupDue } from "./db/native";
import { createNoteJournal, type Note } from "./db/notes";
import { openDatabase } from "./db/open";
import {
  createPendingJournal,
  type JournalStorage,
  memoryStorage,
} from "./db/pending";
import { SafetyLine, SaveCopy } from "./db/SafetyLine";
import { safetyMarks } from "./db/safety";
import { watchChanges, watchWaiting } from "./db/tabs";
import { clearWaiting } from "./db/waiting";
import { tellDesktopAppearance } from "./desktop-appearance";
import { desktopEnd, endShown, endStands } from "./desktop-end";
import { tellDesktopLanguage } from "./desktop-language";
import { followDesktopQuit } from "./desktop-quit";
import { inMacDesktopApp, writeDesktopWidgetSnapshot } from "./desktop-widgets";
import { allowHaptics } from "./feel/haptics";
import { leavePopover } from "./feel/popover";
import {
  changeScreen,
  heedPresses,
  onTooLate,
  openingUndone,
  screenArrived,
  screenLayer,
  screenShown,
  timerExposed,
  waitingWithBar,
  watchWaitingBar,
  wholeBehind,
} from "./feel/screens";
import { leaveSheet } from "./feel/sheet";
import type { Start } from "./feel/unfold";
import {
  firstCue,
  LEARN_SOLVES,
  readLearned,
  writeLearned,
} from "./first-minute";
import { firstScramble } from "./first-scramble";
import { type Box, freeGround } from "./free-ground";
import { canFullscreen, toggleFullscreen } from "./fullscreen";
import { GEAR, gearTitles, isGear, MINE } from "./gear/routes";
import type { GestureId } from "./gesture-hints";
import { DayAdvice, useDayAdvice } from "./goals/DayAdvice";
import { noteGoalRoute } from "./goals/goal-return";
import { useToday } from "./goals/useToday";
import { todayWords } from "./goals/words";
import {
  attemptOn,
  attemptStage,
  onAttempt,
  SWIPE_AFTER_STOP_MS,
  setAttempt,
  settled,
} from "./input/attempt";
import { dropDigits, holdDigits } from "./input/early-key";
import { focusControl, handBack, onListOf } from "./input/focus-intent";
import { keysShown } from "./input/hardware-keys";
import { learnGesture, nudge, takeHint } from "./input/hint-store";
import {
  deviceStorage,
  isTouchPhone,
  isTouchScreen,
  watchTouchPhone,
} from "./input/touch-screen";
import { DEFAULT_SWIPE, nearSystemEdge, useSwipe } from "./input/use-swipe";
import { ACTIONS, actionsForEvent, bindActions } from "./keys/actions";
import type { Action } from "./keys/engine";
import {
  actionKey,
  type Keymap,
  keysFor,
  resolveBindings,
} from "./keys/keymap";
import { isMacPlatform, keyLabel } from "./keys/label";
import { listsAhead } from "./learn/lists-ahead";
import { isLearns } from "./learn/routes";
import { DESTINATIONS, isActivity } from "./nav/destinations";
import { noteLeft } from "./nav/kept";
import { PlaceLink, Places, useTimerKey, watchHash } from "./nav/Places";
import { useSearchKey } from "./nav/search";
import { useRail } from "./nav/wide";
import { navWords } from "./nav/words";
import {
  backToTimer,
  goBack,
  leaveTour,
  noteRoute,
  noteTour,
  onTrail,
  openRoute,
  openStack,
  routesHere,
  type Screen,
  type Step,
  TIMER,
  type Trail,
  trailHere,
} from "./navigation";
import {
  CUBES,
  type OwnDraft,
  ownSolve,
  ownState,
  sessionSize,
} from "./own-recon";
import {
  copyOffered,
  copySettled,
  copySolves,
  inPhoneApp,
  keepBackupCopy,
  markCopyOffered,
  settlePhoneCopy,
  wakeLockHost,
  writeBackupCopy,
  writeWidgetSnapshot,
} from "./phone-app";
import { parentsOf, samePlace } from "./places";
import { later, readyLazy } from "./ready-lazy";
import { useSiteMove } from "./SiteMove";
import {
  aheadKey,
  keepAhead,
  readAheadKey,
  takeKept,
  warmEvents,
} from "./scramble/ahead";
import { type CrossLengths, createCrossClient } from "./scramble/cross-client";
import { fitNewScrambles } from "./scramble/fit-scramble";
import { createScrambleHistory } from "./scramble/history";
import { reducedMotion, type ZoomState } from "./scramble/PictureZoom";
import { pictureSupport } from "./scramble/picture";
import {
  createTrainingClient,
  drillName,
  isChoosing,
  pictureFaces,
  singleCase,
  type TrainingProfile,
  trainingReady,
  type WorkerLike,
} from "./scramble/training-client";
import { CrossCells } from "./screens/CrossCells";
import { Entry } from "./screens/Entry";
import { useFootApart, useFootMessages } from "./screens/foot-message";
import { InspectionCancel } from "./screens/InspectionCancel";
import { NavIcon } from "./screens/NavIcon";
import { Sessions } from "./screens/Sessions";
import { SolveList } from "./screens/SolveList";
import type { Practice, WindowScroll } from "./screens/SolveWindow";
import {
  type CrossLine,
  Timer,
  usePhoneCommentBar,
  usePhoneTimeLayout,
} from "./screens/Timer";
import { TourEntry } from "./screens/TourEntry";
import { Loaded, Unloaded } from "./screens/Unloaded";
import { UpdatePrompt } from "./screens/UpdatePrompt";
import { TrailContext } from "./screens/WayBack";
import { listed } from "./session-order";
import { selectedSlots } from "./session-stats";
import { activeSplitNames, coloursInPlay } from "./settings";
import { createSocialClient } from "./social/client";
import { profileLabels } from "./social/labels";
import { createSocialReader } from "./social/reader";
import { createLocalStats, type LocalStats } from "./social/stats";
import type { LoadedSeed } from "./testing/load";
import { gestureList, gestureMarks, type Text, textFor } from "./text";
import {
  readCustomMirror,
  readThemeMirror,
  showThemeImage,
  watchTheme,
} from "./theme";
import {
  markTourSeen,
  readTourEntry,
  readTourSeen,
  showTourAtStart,
  writeTourEntry,
} from "./tour";
import { tourWords } from "./tour-words";
import { setWord } from "./train-state";
import { routeSet, sectionAt } from "./trainers/practice-stack";
import { noteTrainersRoute } from "./trainers/trainers-return";
import { createUndoPress, type UndoTurn } from "./undo";
import { sessionTimerConfig, useTimer } from "./useTimer";
import {
  DEFAULT_SIZES,
  partOf,
  sizeTarget,
  stepSize,
  VIEW_PARTS,
  type ViewSizes,
} from "./view-size";
import { useArrivals, Waits } from "./waits";
import { keepAwake } from "./wake-lock";
import {
  notePracticeRoute,
  notePractised,
  takeComingBack,
  trainerOf,
} from "./weak/practice-return";
import type { NamedCase } from "./weak/spots";
import {
  keepWidgetSnapshot,
  WIDGET_SET_KEY,
  widgetSnapshot,
  widgetsChanged,
  widgetTimes,
} from "./widget-snapshot";
import "./input/behavior.css";

// A sheet a key opens (S, Mod+K, ?): its code is fetched right after the first paint and,
// once here, renders at once (ready-lazy.ts): the key typed straight after is not lost.
function warm<P extends object>(load: () => Promise<ComponentType<P>>) {
  const { Component, preload } = readyLazy(load);
  return [Component, preload] as const;
}
const [Help, warmHelp] = warm(() =>
  import("./keys/Help").then(({ Help }) => Help),
);
const [Palette, warmPalette] = warm(() =>
  import("./keys/Palette").then(({ Palette }) => Palette),
);
// Asked for again as a finger comes down on a phone's last times, so the sheet a pull
// raises is there by the time the pull is one (screens/SolveList.tsx).
const [SolveHistory, loadSolveHistory] = warm(() =>
  import("./screens/SolveHistory").then(({ SolveHistory }) => SolveHistory),
);
// A line of the file opens its solve at once: the window's code is there before a press.
const [SolveWindow, warmSolve] = warm(() =>
  import("./screens/SolveWindow").then(({ SolveWindow }) => SolveWindow),
);

import type { AverageRequest } from "./screens/AverageWindow";
import { count, countRoute } from "./usage/count";

// Warmed while a solve is open: its ao5 and ao12 swap to it with no frame of waiting.
const [AverageWindow, warmAverage] = warm(() =>
  import("./screens/AverageWindow").then(({ AverageWindow }) => AverageWindow),
);
/**
 * Every file the page asks for is on the device: in the iPhone app, or where the page came
 * from its offline copy.
 */
const keptHere = () =>
  inPhoneApp() ||
  (typeof navigator !== "undefined" && !!navigator.serviceWorker?.controller);
/** Reading code ahead takes the page a moment: never in an attempt or right after one. */
function whenAtRest(run: () => void): void {
  if (settled()) run();
  else setTimeout(() => whenAtRest(run), 500);
}
// A long scramble part by part, from the glyph under it.
const ScrambleReading = later(() =>
  import("./screens/ScrambleReading").then((m) => m.ScrambleReading),
);
// Opened from a key, a command or the session's menu: a solve's window with no solve yet.
const OwnRecon = later(() =>
  import("./screens/OwnRecon").then((m) => m.OwnRecon),
);
const [SessionGrid, warmGrid] = warm(() =>
  import("./screens/SessionGrid").then(({ SessionGrid }) => SessionGrid),
);
const sheets = () => {
  for (const start of [warmGrid, warmPalette, warmHelp])
    void start().catch(() => {});
};
// On the device already, they are asked for as soon as the timer is drawn (App below), so
// they are there for the first key. Not before: the first draw waits for every style sheet
// the page has asked for by then (main.tsx), and one of these lost would shut the app.
if (!keptHere()) void firstScramble.then(sheets);
// The timer's F2L case sheet: the cases' data and pictures load when it opens.
const F2lCases = later(() =>
  import("./screens/F2lCases").then((m) => m.F2lCases),
);
const Training = later(() =>
  import("./scramble/Training").then((m) => m.Training),
);
// Practice draws its first screen from the lists of cases: they are asked for with its
// code, not by it once it is here.
const learnScreen = readyLazy(() => {
  listsAhead();
  return import("./learn").then((m) => m.Learn);
});
const Learn = learnScreen.Component;
const loadLearn = learnScreen.warm;
// Many algorithms pasted at once (`#/train/paste`).
const pasteScreen = readyLazy(() =>
  import("./paste/Paste").then((m) => m.Paste),
);
const Paste = pasteScreen.Component;
// The trainers (xcross, first pair, PLL and OLL at one look) and their solver load when
// one is opened.
const trainersScreen = readyLazy(() =>
  import("./trainers/Trainers").then((m) => m.Trainers),
);
const Trainers = trainersScreen.Component;
const loadTrainers = trainersScreen.warm;
// Settings loads on its own like Progress: the timer's first load does not carry it, and
// its code starts loading when the page is idle, or sooner when the pointer or focus
// reaches the link.
const settingsScreen = readyLazy(() =>
  import("./screens/Settings").then(({ Settings }) => Settings),
);
const loadSettings = settingsScreen.warm;
const Tour = later(() => import("./screens/Tour").then((m) => m.Tour));

// The competition run (#/competition): loaded when it is opened.
import { cubeReach } from "./rooms/cube-known";
import { clearExpired as clearExpiredRooms } from "./rooms/recovery";

const roomScreen = readyLazy(() =>
  import("./rooms/RoomScreen").then((m) => m.default),
);
const RoomScreen = roomScreen.Component;
const roomRoute = /^#\/rooms(?:\/[^/]*)?$/;
const roomTitle = (route: string, words: Text): string =>
  route === "#/rooms/practice"
    ? words.settings.smartCube
    : words.language === "ru"
      ? "Собирать вместе"
      : "Solve together";
const competitionScreen = readyLazy(() =>
  import("./competition/Competition").then((m) => m.Competition),
);
const Competition = competitionScreen.Component;
const loadCompetition = competitionScreen.warm;
const resultsScreen = readyLazy(() =>
  import("./competition/Results").then((m) => m.Results),
);
const Results = resultsScreen.Component;
const moveScreen = readyLazy(() =>
  import("./screens/SiteMoveReceiver").then((m) => m.default),
);
const SiteMoveReceiver = moveScreen.Component;
const HardwareLine = later(() =>
  import("./hardware/HardwareLine").then((m) => m.HardwareLine),
);
const captureScreen = readyLazy(() =>
  import("./hardware/Capture").then((m) => m.Capture),
);
const Capture = captureScreen.Component;
const Settings = settingsScreen.Component;
const progressScreen = readyLazy(() =>
  import("./screens/Progress").then(({ Progress }) => Progress),
);
const loadProgress = progressScreen.warm;
const Progress = progressScreen.Component;
// Today, the day's goals: loaded like Progress, sooner when the dock's ring is reached.
const todayScreen = readyLazy(() =>
  import("./goals/Today").then(({ Today }) => Today),
);
const loadToday = todayScreen.warm;
const Today = todayScreen.Component;
const gearScreen = readyLazy(() => import("./gear/Gear").then((m) => m.Gear));
const Gear = gearScreen.Component;
// The profile, People and someone's profile: loaded when one is opened.
const socialScreen = readyLazy(() =>
  import("./social/Screens").then((m) => m.SocialScreens),
);
const SocialScreens = socialScreen.Component;

export function App({
  seed: fixture,
  applyUpdate,
  installFailed = false,
}: {
  seed?: LoadedSeed | undefined;
  applyUpdate?: (() => void) | undefined;
  installFailed?: boolean;
} = {}) {
  const seed = import.meta.env.VITE_TEST_HOOKS === "1" ? fixture : undefined;
  const [initialTheme] = useState(readThemeMirror);
  const hostPad = useHostPad();
  useEffect(() => {
    const sweep = () => clearExpiredRooms();
    sweep();
    window.addEventListener("pageshow", sweep);
    document.addEventListener("visibilitychange", sweep);
    return () => {
      window.removeEventListener("pageshow", sweep);
      document.removeEventListener("visibilitychange", sweep);
    };
  }, []);
  // Navigation shortcuts wake during Back. Timing waits for the slide to end.
  const [waking, setWaking] = useState(false);
  // The address the page came up on: a key can change it before it is marked.
  const [opened] = useState(() => location.hash);
  // The address and what it stands on go to the screen together (navigation.ts).
  const [{ route, trail, arrival = 0 }, setShown] = useState<{
    route: string;
    trail: Trail;
    /** Counts the addresses come to: the same one again is another arrival. */
    arrival?: number;
  }>(() => {
    const shown = (route: string) => ({ route, trail: trailHere() });
    const purpose = new URLSearchParams(location.search).get("account");
    if (
      location.hash.startsWith("#token=") &&
      (purpose === "verify" || purpose === "reset")
    )
      return shown(`#/settings/account/${purpose}/${location.hash.slice(7)}`);
    return shown(location.hash);
  });
  // A transfer window without an opener offers the file route before holding the
  // database lock. Taking that route or going to the timer then opens the database.
  const waitForRoute = route === "#/move" && !window.opener;
  const [snapshot, setSnapshot] = useState<AppView>();
  const [{ app, journal }] = useState(() => {
    // Accessing localStorage itself can throw in restricted contexts.
    const fixtureStorage = seed ? memoryStorage() : undefined;
    const storage: JournalStorage = {
      get length() {
        return (fixtureStorage ?? window.localStorage).length;
      },
      key: (index) => (fixtureStorage ?? window.localStorage).key(index),
      getItem: (key) => (fixtureStorage ?? window.localStorage).getItem(key),
      setItem: (key, value) =>
        (fixtureStorage ?? window.localStorage).setItem(key, value),
      removeItem: (key) =>
        (fixtureStorage ?? window.localStorage).removeItem(key),
    };
    const journal = createPendingJournal(storage);
    const notes = createNoteJournal(storage);
    let tab: JournalStorage;
    try {
      tab = fixtureStorage ?? window.sessionStorage;
    } catch {
      tab = memoryStorage();
    }
    const drafts = createNoteJournal(tab, "cubehaus.comment-draft.");
    return {
      app: createAppState(journal, setSnapshot, { notes, drafts, signedIn }),
      journal,
    };
  });
  const [account] = useState(() =>
    createAccountClient(
      () => app.syncChanged(),
      () => app.activity.flush(true),
      { write: () => app.flushPending(), clear: clearWaiting },
    ),
  );
  const syncDb = app.syncDb();
  useEffect(() => account.connect(syncDb), [account, syncDb]);
  // Whose the waiting solves on show are, once someone signs in or out in any tab.
  useEffect(() => {
    const changed = () => void app.accountChanged();
    const stops = [account.subscribe(changed), watchSignedIn(changed)];
    return () => {
      for (const stop of stops) stop();
    };
  }, [app, account]);
  // The profile on the account's server, and what this device counts for it.
  const [social] = useState(() => createSocialClient(account));
  const [localStats] = useState(() => createLocalStats());
  const [initialView] = useState(() => app.view);
  const baseView = snapshot ?? initialView;
  const view =
    seed && !baseView.current
      ? { ...baseView, settings: seed.settings }
      : baseView;
  const historyHere = view.current !== null;
  // What a line or an average opens is there as soon as there is one to press.
  const solvesHere = view.rows.length > 0;
  const windows = useCallback(() => {
    for (const start of [warmSolve, warmAverage, loadSolveHistory])
      void start().catch(() => {});
  }, []);
  useLayoutEffect(() => {
    if (!solvesHere) return;
    // Over a connection the first scramble comes before what nobody has asked for yet.
    if (keptHere()) windows();
    else void firstScramble.then(windows);
  }, [solvesHere, windows]);
  useEffect(() => {
    if (keptHere()) sheets();
  }, []);
  const warmProgress = !view.settings.minimalToolbar;
  const warmToday = !view.settings.minimalToolbar;
  // In the app, or on a page kept for offline use, the code is a file on the device: no
  // press waits for it. A page on the web the first time
  // fetches Practice when the finger reaches their pictures, or when one of
  // the two is open and the other may be next.
  const warmTrain =
    view.settings.algorithms && (keptHere() || screenOf(route) === "train");
  // Practice itself, and the lists its first screen is drawn from, come ahead everywhere
  // its picture stands: pressed, it opens whole.
  const warmPractice =
    warmTrain || (view.settings.algorithms && !view.settings.minimalToolbar);
  useEffect(() => {
    if (!warmPractice || !keptHere()) return;
    let gone = false;
    void firstScramble.then(() => whenAtRest(() => !gone && loadLearn()));
    return () => {
      gone = true;
    };
  }, [warmPractice]);
  useEffect(() => {
    // Nothing to open before the history is here, and on a slow connection it comes
    // later for every file fetched beside it.
    if (!historyHere) return;
    const load = () => {
      windows();
      loadSettings();
      if (warmProgress) loadProgress();
      if (warmToday) loadToday();
      if (warmPractice) loadLearn();
      if (warmTrain) loadTrainers();
    };
    const calm = () => whenAtRest(() => !gone && load());
    const idles = typeof requestIdleCallback === "function";
    let idle = 0;
    let gone = false;
    void firstScramble.then(() => {
      if (gone) return;
      if (idles) idle = requestIdleCallback(calm, { timeout: 10_000 });
      // No word for idle here: three seconds after the page opened, however long the
      // history and the scramble took of them.
      else
        idle = window.setTimeout(calm, Math.max(0, 3000 - performance.now()));
    });
    return () => {
      gone = true;
      if (idles) cancelIdleCallback(idle);
      else clearTimeout(idle);
    };
  }, [historyHere, windows, warmProgress, warmToday, warmPractice, warmTrain]);
  useEffect(() => {
    if (waitForRoute) return;
    let active = true;
    async function open() {
      if (seed) {
        const state = await seed.open();
        if (active) await app.open(state);
        return;
      }
      const { initial, ready, follow } = openDatabase({ journal });
      // Another tab holds the history: this one works on it through that tab, and again
      // whenever it reaches it after that tab went quiet (db/tabs.ts).
      const remotes = new Set<{ close(): void }>();
      // A newer build's tab has the history: nothing opened before that may come back.
      let gone = false;
      stopFollowing = follow(async (state) => {
        if (state.kind === "persistent" && state.remote)
          remotes.add(state.remote);
        if (state.kind === "failed") gone = true;
        if (active) await app.open(state);
      });
      const state = await initial;
      if (active) await app.open(state);
      if (
        state.kind === "busy" ||
        (state.kind === "persistent" && state.remote)
      ) {
        const settled = await ready;
        if (active && !gone) await app.open(settled);
        if (state.kind === "persistent" && state.remote)
          remotes.add(state.remote);
        for (const remote of remotes) remote.close();
      }
    }
    let stopFollowing = () => {};
    void open().catch((error: unknown) => {
      if (active) return app.open({ kind: "failed", reason: String(error) });
    });
    return () => {
      active = false;
      stopFollowing();
    };
  }, [app, journal, seed, waitForRoute]);

  // Another tab changed the history: this one reads it again, once a burst has passed.
  useEffect(() => {
    // A tab out of sight reads it when it is shown again.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stale = false;
    const read = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void app.otherTabChanged(), 120);
    };
    const changed = () => {
      if (document.visibilityState === "hidden") stale = true;
      else read();
    };
    const stops = [watchChanges(changed), watchWaiting(changed)];
    const shown = () => {
      if (document.visibilityState !== "visible" || !stale) return;
      stale = false;
      read();
    };
    document.addEventListener("visibilitychange", shown);
    return () => {
      clearTimeout(timer);
      for (const stop of stops) stop();
      document.removeEventListener("visibilitychange", shown);
    };
  }, [app]);

  // No room for a new solve: there may be some once the person comes back from making it.
  useEffect(() => {
    const shown = () => {
      if (document.visibilityState === "visible") void app.lookedAt();
    };
    window.addEventListener("focus", shown);
    document.addEventListener("visibilitychange", shown);
    return () => {
      window.removeEventListener("focus", shown);
      document.removeEventListener("visibilitychange", shown);
    };
  }, [app]);

  const siteMove = useSiteMove(app, view, textFor(view.settings.language));
  // Keep the previous site's trash available in the backup during the move.
  // Elsewhere the trash empties a while after the history opens.
  const stored =
    view.dbState?.kind === "persistent" || view.dbState?.kind === "memory";
  useEffect(() => {
    if (!stored || siteMove.moving) return;
    const timer = setTimeout(() => {
      const now = Date.now();
      if (safetyMarks.noteStart(now)) void app.expireTrash(now).catch(() => {});
    }, 4000);
    return () => clearTimeout(timer);
  }, [app, stored, siteMove.moving]);

  // Desktop: the day's automatic copy, at the first idle moment after the history opens
  // (and each hour, as the day may turn) once it has changed since the newest copy. The
  // copy runs on a native thread; nothing here waits for it.
  const backups =
    view.dbState?.kind === "persistent" ? view.dbState.backups : undefined;
  useEffect(() => {
    if (!backups) return;
    let busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        const [copies, changed] = await Promise.all([
          backups.list(),
          backups.lastChange(),
        ]);
        if (backupDue(copies[0]?.createdAt ?? null, changed, Date.now()))
          await backups.now();
      } finally {
        busy = false;
      }
    };
    const idle = () => {
      const go = () => void check().catch(() => {});
      if ("requestIdleCallback" in window)
        window.requestIdleCallback(go, { timeout: 10_000 });
      else go();
    };
    const first = setTimeout(idle, 10_000);
    const hourly = setInterval(idle, 3_600_000);
    return () => {
      clearTimeout(first);
      clearInterval(hourly);
    };
  }, [backups]);

  // Phone app: the history's copy in Documents, which the phone's backups keep (the
  // webview's own storage they leave out).
  const phoneCopy = inPhoneApp() && view.dbState?.kind === "persistent";
  // The app asks iOS for time in the background only once it has heard that a copy is kept.
  useEffect(() => {
    if (phoneCopy) void copySettled().catch(() => {});
  }, [phoneCopy]);
  useEffect(
    () =>
      phoneCopy
        ? keepBackupCopy(
            () => app.exportBackup(),
            writeBackupCopy,
            document,
            10_000,
            // What waits to sync goes up too before iOS suspends the app.
            (current) => settlePhoneCopy(() => account.flush(), current),
          )
        : undefined,
    [app, account, phoneCopy],
  );
  // Phone app and Mac desktop app: what the widgets show (widget-snapshot.ts), written a
  // moment after the open session's numbers or the trainer's cases change, and on leaving.
  const phoneWidgets =
    (inPhoneApp() || inMacDesktopApp()) &&
    (view.dbState?.kind === "persistent" || view.dbState?.kind === "memory");
  useEffect(
    () =>
      phoneWidgets
        ? keepWidgetSnapshot(
            async () => {
              const { current, settings, records, newest: row } = app.view;
              const newest = row?.solve;
              const values = await app.sessionSeries();
              const set = settings.algorithms
                ? await app.storedSettings()?.get(WIDGET_SET_KEY)
                : null;
              const trainer = app.trainer();
              return widgetSnapshot(
                set && trainer
                  ? await import("./widget-trainer").then((module) =>
                      module.readWidgetTrainer(trainer, set),
                    )
                  : null,
                current && values
                  ? widgetTimes({
                      name: current.name,
                      event: current.event,
                      values,
                      precision: settings.precision,
                      newest:
                        newest &&
                        formatSolve(newest, { precision: settings.precision }),
                      records,
                    })
                  : null,
                settings.language,
              );
            },
            inPhoneApp() ? writeWidgetSnapshot : writeDesktopWidgetSnapshot,
            document,
          )
        : undefined,
    [app, phoneWidgets],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are the signals.
  useEffect(() => {
    if (phoneWidgets) widgetsChanged();
  }, [
    phoneWidgets,
    view.current?.id,
    view.current?.name,
    view.stats,
    view.settings.precision,
    view.settings.language,
    view.settings.algorithms,
  ]);
  // A phone restored from a backup: the webview starts empty while the copy in Documents
  // came back. Said once, while the history is still empty.
  const looksEmpty =
    phoneCopy &&
    view.current !== null &&
    view.sessions.length <= 1 &&
    view.rows.length === 0;
  const [copyOffer, setCopyOffer] = useState(false);
  useEffect(() => {
    if (!looksEmpty || copyOffered()) return;
    let live = true;
    void copySolves()
      .then((solves) => {
        if (!live || solves === 0) return;
        markCopyOffered();
        setCopyOffer(true);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [looksEmpty]);

  // The first-paint mirror stays in force until device settings are available.
  const theme = snapshot?.current || seed ? view.settings.theme : initialTheme;
  const mirrorTheme = !seed && snapshot?.current != null;
  // A custom theme's colours: the stored theme once loaded, the first paint's until then.
  const customColours = useMemo(
    () =>
      view.customTheme
        ? { base: view.customTheme.base, tokens: view.customTheme.tokens }
        : theme === "custom"
          ? readCustomMirror()
          : null,
    [view.customTheme, theme],
  );
  useLayoutEffect(
    () => watchTheme(theme, mirrorTheme, customColours),
    [theme, mirrorTheme, customColours],
  );
  // The accent, once the settings are here; until then the first paint's stands.
  const settled = !!(snapshot?.current || seed);
  const accent = view.settings.accent;
  useLayoutEffect(() => {
    if (settled) applyAccent(accent, mirrorTheme);
  }, [settled, accent, mirrorTheme]);
  // The window's title bar in the page's theme; the System theme leaves it to the system.
  const windowTheme =
    theme === "system"
      ? null
      : theme === "custom"
        ? (customColours?.base ?? null)
        : theme;
  useEffect(() => tellDesktopAppearance(windowTheme), [windowTheme]);
  const themeImage =
    theme === "custom" ? (view.customTheme?.image ?? null) : null;
  useEffect(() => showThemeImage(themeImage), [themeImage]);
  const language = view.settings.language;
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    if (!seed && snapshot?.current) {
      try {
        localStorage.setItem("cubehaus.language", language);
      } catch {
        // The separate pad screen falls back to English when storage is unavailable.
      }
    }
  }, [language, seed, snapshot?.current]);
  useEffect(() => tellDesktopLanguage(language), [language]);

  // A direct visit needs its parent entries before the first visible frame.
  useLayoutEffect(() => {
    // Onto another screen, a transition: the one in view stays until the next is ready
    // (its code may still be loading), so no blank frame stands between them. Within a
    // screen the change is at once, so a key that follows it lands on what it shows.
    let shown = location.hash;
    // Pressed as the page came up, before this ran: the timer was on the screen first, and
    // the way back leads to it.
    if (layerOf(opened) === "timer" && layerOf(shown) !== "timer")
      shown = opened;
    const url = new URL(location.href);
    const purpose = url.searchParams.get("account");
    if (
      shown.startsWith("#token=") &&
      (purpose === "verify" || purpose === "reset")
    ) {
      url.searchParams.delete("account");
      url.hash = `#/settings/account/${purpose}/${shown.slice(7)}`;
      history.replaceState(history.state, "", url);
      shown = url.hash;
    }
    // Each entry a screen over the timer stands on knows the screens under it, so its way
    // back goes back in the history to the one it was opened from (navigation.ts).
    noteRoute(null, layerOf(shown), parentsOf(shown));
    const left = () => noteLeft(routesHere());
    left();
    let arrivals = 0;
    const setRoute = (next: string) => {
      const arrival = ++arrivals;
      setShown({ route: next, trail: trailHere(), arrival });
    };
    count("open");
    const update = () => {
      const next = location.hash;
      countRoute(next);
      const from = layerOf(shown);
      const to = layerOf(next);
      const same = screenOf(shown) === screenOf(next);
      noteRoute(from, to, [], window, samePlace);
      left();
      noteTrainersRoute(shown, next);
      noteTour(shown, next);
      notePracticeRoute(shown, next);
      noteGoalRoute(next);
      shown = next;
      if (openingUndone()) {
        // Something else was pressed before it came: the screen in view stays, and hears
        // the press.
        if (to === "timer") returnTo = true;
        setWaking(false);
        setRoute(next);
        return;
      }
      const back = from === "over" && to === "timer";
      if (back) {
        returnTo = true;
        const active = document.activeElement;
        if (
          active instanceof HTMLElement &&
          !active.closest('[data-part="timer-layer"]')
        )
          active.blur();
        setWaking(true);
      }
      changeScreen((overTimer) => {
        // Commit the uncovered timer before a replacement can suspend on its code.
        if (overTimer || back)
          flushSync(() => setRoute(to === "timer" ? next : TIMER));
        setWaking(false);
        if (back) return;
        if (same && codeHere(next)) setRoute(next);
        else startTransition(() => setRoute(next));
      }, back);
    };
    window.addEventListener("hashchange", update);
    update();
    // A level opened or closed, or a step named, at the same address.
    const off = onTrail(() =>
      setShown((was) => ({ ...was, trail: trailHere() })),
    );
    return () => {
      off();
      window.removeEventListener("hashchange", update);
    };
  }, [opened]);

  // A new person's first visit: the tour over the timer, once per device (tour.ts). It
  // comes back at #/tour (Settings, the command palette, the help sheet).
  const [tourFirst, setTourFirst] = useState(
    () => !seed && !readTourSeen(deviceStorage()) && !readStarted(),
  );
  // An attempt begun before the history opened: the tour never comes over it. It waits on
  // its plate, and the attempt may be over, and kept, by then.
  const [beganFirst, setBeganFirst] = useState(false);
  const newHere =
    tourFirst &&
    view.current !== null &&
    showTourAtStart({
      seen: false,
      started: false,
      // Those just timed are no history. A longer one was restored: nobody new.
      solves:
        beganFirst && view.rows.length < LEARN_SOLVES ? 0 : view.rows.length,
      sessions: view.sessions.length,
      // The tour points at the timer: over a typed entry it would only cover the field.
      typing: view.settings.entry === "typing",
      timed: eventInfo(view.current.event).kind === "time",
    });
  const firstRun = newHere && !beganFirst;
  const tourToCome = tourFirst && !firstRun;
  useEffect(
    () => (tourToCome ? onAttempt(() => setBeganFirst(true)) : undefined),
    [tourToCome],
  );
  const [tourLeft, setTourLeft] = useState(false);
  if (tourLeft && route !== "#/tour") setTourLeft(false);
  const touring =
    (route === "#/tour" && !tourLeft) ||
    (firstRun && (route === "" || route === "#/"));
  // Skipped at the start, the tour waits on the timer as a plate (screens/TourEntry.tsx)
  // until it is taken, finished or put away, or a few solves are timed. The empty test state shows it.
  const [tourEntry, setTourEntry] = useState(
    () =>
      seed?.state === "empty" ||
      (!seed &&
        readTourEntry(deviceStorage()) === "waiting" &&
        readLearned(readStarted()) < LEARN_SOLVES),
  );
  const endTourEntry = () => {
    if (!seed) writeTourEntry(deviceStorage(), "done");
    setTourEntry(false);
  };
  /** Skipped at the start, or put off: it waits on the timer, on its plate. */
  const keepTour = () => {
    writeTourEntry(deviceStorage(), "waiting");
    setTourEntry(true);
  };
  // Solves already here (a restored history, someone from before the tour): no tour by
  // itself, now or after they are gone.
  // biome-ignore lint/correctness/useExhaustiveDependencies: said once, as the history opens.
  useEffect(() => {
    if (!tourFirst || view.current === null || firstRun) return;
    if (newHere) {
      markTourSeen(deviceStorage());
      keepTour();
    }
    setTourFirst(false);
  }, [tourFirst, firstRun, newHere, view.current]);
  /** By its own controls: at its end, or skipped. */
  const closeTour = (finished = false) => {
    if (finished || (tourEntry && !tourFirst)) endTourEntry();
    else if (tourFirst) keepTour();
    leaveTheTour();
  };
  /** Before anything of it was seen, by a press for the timer: its plate stays or comes. */
  const putTourOff = () => {
    if (tourFirst) keepTour();
    leaveTheTour();
  };
  /** It did not come in time. Come after all, it opens for whoever only waited for it. */
  const tourLate = (_: unknown, coming?: Promise<unknown>) => {
    putTourOff();
    ifOnlyWaiting(coming, () => {
      const timer = layerOf(location.hash) === "timer";
      if (timer && !attemptOn() && !document.querySelector("dialog[open]"))
        location.hash = "#/tour";
    });
  };
  const leaveTheTour = () => {
    markTourSeen(deviceStorage());
    setTourFirst(false);
    // The address follows a moment later; the timer is awake at once.
    setTourLeft(true);
    leaveTour();
    // The keys are the timer's again at once: Space starts a solve.
    document
      .querySelector<HTMLElement>("main[data-timer-surface]")
      ?.focus({ preventScroll: true });
  };

  // The streak, bests and achievements are counted again a moment after the solves
  // change (never per keystroke of a running session), signed in or not; a public
  // profile is sent what changed.
  const summaryOwner = useSyncExternalStore(account.subscribe, () => {
    const s = account.snapshot();
    return s.status === "synced" && !s.question && !s.sources
      ? s.account?.id
      : null;
  });
  const socialDb = view.dbState;
  const socialRows = view.rows;
  const socialSessions = view.sessions;
  // The rows also change as the list is scrolled. That does not put a waiting count off,
  // so a long history is read soon after the start, before Progress asks for the same
  // solves (the store keeps what it read).
  const counts = useRef<{ waiting: ReturnType<typeof setTimeout> | null }>({
    waiting: null,
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: another database or account drops the count that waits and the one under way.
  useEffect(() => {
    const own: typeof counts.current = { waiting: null };
    counts.current = own;
    return () => {
      if (own.waiting !== null) clearTimeout(own.waiting);
      counts.current = { waiting: null };
    };
  }, [socialDb, localStats, social, summaryOwner]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rows and sessions say when to count again.
  useEffect(() => {
    if (socialDb?.kind !== "memory" && socialDb?.kind !== "persistent") return;
    const own = counts.current;
    if (own.waiting !== null) return;
    const reader = socialDb.social ?? createSocialReader(socialDb.store);
    own.waiting = setTimeout(
      () => {
        own.waiting = null;
        void reader.read(Date.now()).then(
          (stats) => {
            // Dropped for another database or account, or when a newer count waits.
            if (counts.current !== own || own.waiting !== null) return;
            localStats.set(stats);
            if (summaryOwner) social.offer(stats.summary, summaryOwner);
          },
          () => undefined,
        );
      },
      // A message on show is not left standing once its solve has changed.
      localStats.saying() ? 0 : 1200,
    );
  }, [socialDb, socialRows, socialSessions, localStats, social, summaryOwner]);

  const dbKind = view.dbState?.kind;
  // Also cover full-page routes (Capture and Move) that unmount the timer.
  const protectReload = dbKind === "memory" || view.unsaved > 0;
  useLayoutEffect(() => {
    if (!protectReload) return;
    const root = document.documentElement;
    root.setAttribute("data-protect-reload", "");
    return () => root.removeAttribute("data-protect-reload");
  }, [protectReload]);
  const words = textFor(language);
  useTimerKey();
  useSearchKey(view.keymap, isOver);
  const rail = useRail();
  const trainRoute = screenOf(route) === "train";
  // Settings › Timer › Vibration (the phone app's haptics).
  const vibration = view.settings.vibration;
  useLayoutEffect(() => allowHaptics(vibration), [vibration]);
  const routeScreen = screenOf(route);
  // A page of its own, without the timer: until its code is here the timer stays in sight.
  const apart =
    route === "#/capture"
      ? captureScreen
      : route === "#/move"
        ? moveScreen
        : null;
  const page = apart?.here() ?? false;
  useArrivals(apart !== null && !page);
  // An unrecognized address still displays the timer. The activity record follows
  // that screen, while the routes that open a sheet keep their own context.
  const timerScreen =
    routeScreen === "timer" &&
    !apart &&
    !touring &&
    route !== "#/commands" &&
    route !== "#/drills";
  useActivityRoute(
    app.activity,
    view.dbState && "store" in view.dbState
      ? view.dbState.store.activity
      : undefined,
    timerScreen ? "#/" : route,
    view.current?.event ?? null,
  );
  // The screen in view is on the page: a move waiting for it can play (feel/screens.ts).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs each time the screen or its level changes.
  useLayoutEffect(() => screenShown(), [routeScreen, trail, page]);
  const opening = useRef<Loaded>(null);
  useLayoutEffect(() => onTooLate(() => opening.current?.giveUp()), []);
  const keysNow = useRef(view.keymap);
  keysNow.current = view.keymap;
  useLayoutEffect(
    () =>
      heedPresses(
        (key) =>
          // On the way to Practice a digit names a part there (early-key.ts) and Enter is
          // its one filled button: neither is the timer's.
          !(
            /^(?:Digit\d|Enter)$/.test(key.code) &&
            screenOf(location.hash) === "train"
          ) && ACTIONS.some(({ id }) => actionKey(keysNow.current, id, key)),
        // The digit waits until Practice is in view (learn/Home.tsx); the search is one
        // more screen asked for.
        ({ key, code }) =>
          sectionAt(location.hash) !== undefined &&
          (key === "/" || /^(?:Digit\d|Slash)$/.test(code)),
        (key) => actionKey(keysNow.current, "palette", key),
        flushSync,
      ),
    [],
  );
  const heading =
    route === "#/capture"
      ? captureTitle[language]
      : isCompete(route)
        ? navWords[words.language === "ru" ? "ru" : "en"].name.compete
        : roomRoute.test(route)
          ? roomTitle(route, words)
          : routeScreen === "social"
            ? profileLabels(language).title
            : route.startsWith("#/settings/account")
              ? accountWords(language).title
              : routeScreen === "#/settings"
                ? words.settings.title
                : routeScreen === "#/progress"
                  ? words.progress.title
                  : routeScreen === "#/today"
                    ? todayWords[words.language === "ru" ? "ru" : "en"].title
                    : routeScreen === GEAR
                      ? gearTitles[language === "ru" ? "ru" : "en"].title
                      : routeScreen === "train"
                        ? words.train.trainers
                        : null;
  useLayoutEffect(() => {
    document.title = heading ? `${heading} · cubehaus` : "cubehaus";
  }, [heading]);
  // The browser's file store may never answer: the solves are kept meanwhile, but an empty
  // history without a word looks like a lost one.
  const [opensLate, setOpensLate] = useState(false);
  useEffect(() => {
    if (dbKind) return;
    const timer = setTimeout(() => setOpensLate(true), SLOW_OPEN_MS);
    return () => clearTimeout(timer);
  }, [dbKind]);
  const dbMessage =
    view.dbState?.kind === "persistent" &&
    view.dbState.handoff === "needs-recovery"
      ? words.dbEarlier
      : copyOffer && looksEmpty
        ? words.dbCopy
        : dbKind === "memory"
          ? words.dbMemory
          : dbKind === "busy"
            ? view.dbState?.kind === "busy" && view.dbState.older
              ? words.dbOlder
              : words.dbBusy
            : view.full
              ? words.dbFull
              : opensLate && !dbKind
                ? words.dbSlow
                : null;

  // One boundary for every screen, so a transition keeps the shown one in place. The
  // timer stays mounted under Settings, Progress and Practice, asleep: it keeps its
  // state (an attempt, inspection, the scramble) and a finger can pull the screen off it
  // (feel/screens.ts).
  const over = routeScreen !== "timer" || (apart !== null && !page);
  // Keys reach it again as soon as the screen starts to leave (see `waking`); the focus,
  // the dim and the layer's look follow the screen itself, so the slide is unchanged.
  const asleep = over && !waking;
  useEffect(() => {
    if (!over) setWaking(false);
  }, [over]);
  // The code of the levels under the screen in view is here before anyone goes back.
  useEffect(() => {
    for (const { route: under } of trail.steps)
      if (under.startsWith("#/trainers") && !isLearns(under)) loadTrainers();
      else if (under.startsWith("#/train")) loadLearn();
      else if (under.startsWith("#/settings")) loadSettings();
      else if (isGear(under)) gearScreen.warm();
      else if (under === "#/today") loadToday();
      else if (samePlace(under, "#/progress")) loadProgress();
      else if (isCompete(under)) loadCompetition();
  }, [trail]);
  const nameOf = (step: Step): string => {
    const ru = words.language === "ru";
    const { route: to } = step;
    if (to === TIMER) return words.backToTimer;
    if (to === MINE) return gearTitles[ru ? "ru" : "en"].mine;
    if (isGear(to)) return gearTitles[ru ? "ru" : "en"].title;
    if (to === "#/today") return todayWords[ru ? "ru" : "en"].title;
    if (samePlace(to, "#/progress")) return words.progress.title;
    if (isCompete(to)) return navWords[ru ? "ru" : "en"].name.compete;
    if (to.startsWith("#/rooms")) return roomTitle(to, words);
    if (to.startsWith("#/u/")) return `@${decodeURIComponent(to.slice(4))}`;
    if (to.startsWith("#/profile")) return profileLabels(language).title;
    if (to.startsWith("#/settings/account"))
      return accountWords(language).title;
    if (to.startsWith("#/settings")) {
      const at = to.split("/")[3];
      const { pages } = words.settings;
      return at && at in pages
        ? pages[at as keyof typeof pages]
        : words.settings.title;
    }
    if (sectionAt(to) !== undefined) return words.train.trainers;
    // A list by its set, a case by its name, an exercise by its own.
    if (step.name) return step.name;
    if (to.startsWith("#/train/paste")) return words.paste.title;
    const set = routeSet(to);
    // From the words that are here: the parts' own file is not for the first load.
    if (set === "cross") return words.mark.names.cross;
    if (!set) return words.train.trainers;
    return (
      (words.train.setWords as Partial<Record<string, string>>)[set] ??
      // A member of a family by the family: `F2L`, never its id.
      setWord(set.replace(/^(f2l|ls|oh-...)-.+/, "$1"))
    );
  };
  const below = trail.steps.at(-1);
  const navLanguage = language === "ru" ? "ru" : "en";
  const placeTips = Object.fromEntries(
    (
      [
        ["practice", "practice"],
        ["progress", "progress"],
        ["compete", "competition"],
        ["settings", "settings.open"],
      ] as const
    ).map(([place, id]) => {
      const [binding] = keysFor(view.keymap, id);
      const name = navWords[navLanguage].name[place];
      return [
        place,
        binding
          ? `${name} · ${keyLabel(binding, isMacPlatform(), language)}`
          : name,
      ];
    }),
  );
  // The finger goes down a tenth of a second before the screen is asked for: its code and
  // what it shows are on their way by then, so it does not come in empty.
  const ahead = {
    practice: {
      start: () => {
        loadLearn();
        void import("./learn")
          .then((m) => m.homeAhead(app, view))
          .catch(() => {});
      },
    },
    progress: { start: loadProgress },
    compete: { start: loadCompetition },
    settings: { start: loadSettings },
  };
  // On the timer the places leave with `Timer only`; on a phone they are its own row there,
  // and a screen where something is under way has its foot to itself.
  // The address changes before an exercise finishes loading. Hand the way back
  // to the header while the old screen is still taking presses.
  const activity = useSyncExternalStore(watchHash, () =>
    isActivity(location.hash),
  );
  const copiedBar = useSyncExternalStore(watchWaitingBar, waitingWithBar);
  const phoneBar =
    !rail && over && (copiedBar || (!isActivity(route) && !activity));
  const ways = { trail, nameOf, phoneBar, rail };
  const places =
    !page && (rail ? over || !view.settings.minimalToolbar : phoneBar);
  const bar = places && (
    <Places rail={rail} language={navLanguage} tips={placeTips} ahead={ahead} />
  );
  return (
    <Waits fallback={null}>
      {/* The rail comes before the screens, as it is read: Tab goes from it into them. */}
      {rail && bar}
      {!page && (
        <div
          data-part="timer-layer"
          data-covered={over ? "" : undefined}
          inert={over}
        >
          <TimerPage
            app={app}
            view={view}
            dbMessage={dbMessage}
            seed={seed}
            covered={over}
            asleep={asleep || touring}
            openCommands={route === "#/commands"}
            arrival={arrival}
            cameFrom={
              route === "#/commands" && below && below.route !== TIMER
                ? nameOf(below)
                : undefined
            }
            openDrills={route === "#/drills" && view.current?.event === "333"}
            applyUpdate={applyUpdate}
            installFailed={installFailed}
            moveLine={siteMove.line}
            rail={rail}
            places={{ language: navLanguage, tips: placeTips, ahead }}
            hostPad={hostPad}
            account={account}
            localStats={localStats}
            tourEntry={
              tourEntry && !touring
                ? {
                    open: () => {
                      location.hash = "#/tour";
                    },
                    hide: endTourEntry,
                  }
                : undefined
            }
          />
          {over && <div data-part="under-dim" aria-hidden="true" />}
          {touring && view.current === null && (
            <TourOnItsWay keymap={view.keymap} onPress={putTourOff} />
          )}
          {touring && view.current !== null && (
            <Loaded at="tour" onFail={tourLate}>
              {/* On its way it holds back nothing: the timer stands without it. */}
              <Waits
                fallback={
                  <TourOnItsWay keymap={view.keymap} onPress={putTourOff} />
                }
              >
                <Tour
                  words={tourWords[language]}
                  language={language}
                  input={isTouchScreen() ? "touch" : "keys"}
                  phone={isTouchPhone()}
                  inspection={view.settings.inspection !== "off"}
                  keymap={view.keymap}
                  onTimerOnly={
                    view.settings.minimalToolbar || !stored
                      ? undefined
                      : () => {
                          void app.setSetting("minimalToolbar", true);
                          closeTour(true);
                        }
                  }
                  onClose={closeTour}
                />
              </Waits>
            </Loaded>
          )}
        </div>
      )}
      {(page || over) && (
        <div
          ref={page ? undefined : screenLayer}
          data-part={page ? undefined : "screen-layer"}
        >
          <Waits fallback={null}>
            <TrailContext.Provider value={ways}>
              <Loaded
                ref={opening}
                at={route}
                whole={wholeBehind}
                instead={(why, again, asked) => (
                  <Unloaded
                    words={words}
                    why={why}
                    again={again}
                    asked={asked}
                  />
                )}
              >
                {screen()}
              </Loaded>
            </TrailContext.Provider>
            {!page && <Arrived />}
          </Waits>
        </div>
      )}
      {!rail && bar}
      <SourceChoice client={account} language={language} />
    </Waits>
  );
  function screen() {
    if (route === "#/capture") return <Capture language={language} />;
    if (route === "#/move")
      return <SiteMoveReceiver app={app} kind={dbKind} words={words} />;
    if (route === "#/today") return <Today app={app} view={view} />;
    if (roomRoute.test(route))
      return (
        <RoomScreen
          key={route}
          id={route.slice(8)}
          holdMs={view.settings.holdMs}
          running={view.settings.running}
          social={social}
          words={words}
          keymap={view.keymap}
        />
      );
    if (route === "#/competition/results")
      return <Results app={app} view={view} words={words} />;
    if (route === "#/competition")
      return <Competition app={app} view={view} words={words} />;
    if (routeScreen === GEAR)
      return <Gear view={view} words={words} route={route} />;
    if (routeScreen === "#/progress")
      return (
        <Progress
          section={route === "#/progress/days" ? "days" : "overview"}
          app={app}
          view={view}
          dbMessage={dbMessage}
          words={words}
          account={account}
        />
      );
    if (routeScreen === "social")
      return (
        <SocialScreens
          route={route}
          words={words}
          account={account}
          social={social}
          stats={localStats}
        />
      );
    if (trainRoute) {
      const code = practiceCode(route);
      return code === trainersScreen ? (
        <Trainers app={app} view={view} words={words} route={route} />
      ) : code === pasteScreen ? (
        <Paste app={app} view={view} words={words} />
      ) : (
        <Learn app={app} view={view} words={words} route={route} />
      );
    }
    return (
      <Settings
        app={app}
        view={view}
        words={words}
        route={route}
        hostPad={hostPad}
        account={account}
        social={social}
      />
    );
  }
}

/**
 * The tour's code, or the history under it, is still on its way: nothing of it is on the
 * screen, so a press is meant for the timer. It puts the tour off before the timer hears
 * the press.
 */
function TourOnItsWay({
  keymap,
  onPress,
}: {
  keymap: Keymap;
  onPress: () => void;
}) {
  const press = useRef(onPress);
  press.current = onPress;
  const keys = useRef(keymap);
  keys.current = keymap;
  useLayoutEffect(() => {
    const end = (event: Event) => {
      // Neither a key of the browser's (Cmd+R) nor one held since before is for the timer;
      // the app's own (Cmd+K) are.
      if (
        event instanceof KeyboardEvent &&
        (event.repeat ||
          ((event.metaKey || event.ctrlKey || event.altKey) &&
            !ACTIONS.some(({ id }) => actionKey(keys.current, id, event))) ||
          /^(?:Shift|Control|Alt|Meta|CapsLock|Tab)$/.test(event.key))
      )
        return;
      stop();
      flushSync(() => press.current());
    };
    const stop = () => {
      window.removeEventListener("pointerdown", end, true);
      window.removeEventListener("keydown", end, true);
    };
    window.addEventListener("pointerdown", end, true);
    window.addEventListener("keydown", end, true);
    return stop;
  }, []);
  return null;
}

/**
 * What did not open in time has come after all: `open` runs for whoever has done nothing
 * since. After any press the person is with something else, and nothing opens unasked.
 */
function ifOnlyWaiting(
  coming: Promise<unknown> | undefined,
  open: () => void,
): void {
  if (!coming) return;
  const off = () => {
    window.removeEventListener("pointerdown", off, true);
    window.removeEventListener("keydown", off, true);
    left = true;
  };
  let left = false;
  window.addEventListener("pointerdown", off, true);
  window.addEventListener("keydown", off, true);
  void coming.then(() => {
    if (left) return;
    off();
    open();
  }, off);
}

/** Says when the screen over the timer is on the page, its code loaded (feel/screens.ts). */
function Arrived() {
  useLayoutEffect(() => {
    screenArrived();
  }, []);
  return null;
}

/** An opening that takes longer than this is told of; it goes on all the same. */
const SLOW_OPEN_MS = 20_000;

/** The timer takes focus when it comes back from another screen, once. */
let returnTo = false;

/** Which screen a route shows. */
/**
 * The timer's actions that need nothing from the history: they run at once while it
 * opens. The others wait for it (TimerPage keeps the last one pressed).
 */
const withoutHistory: ReadonlySet<string> = new Set([
  "escape",
  "help",
  "palette",
  "progress",
  "today",
  "competition",
  "settings.open",
  "scramble.next",
  "scramble.previous",
  "scramble.copy",
  "solve.copy",
  "picture.zoom",
  "drill.solution",
  "cross.lengths",
  "view.fullscreen",
]);

const STARTED_KEY = "cubehaus.started";
/** Whether this device has timed a solve: the first-start hint is not shown again. */
function readStarted(): boolean {
  try {
    return window.localStorage.getItem(STARTED_KEY) === "1";
  } catch {
    return false;
  }
}
function markStarted() {
  try {
    window.localStorage.setItem(STARTED_KEY, "1");
  } catch {}
}

function capitalise(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Local storage, or a stand-in that keeps nothing where the page may not use it. */
function safeStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  }
}

/**
 * Test builds only: what became of each step to a scramble (the page's effect, a press,
 * the step and its end), so a spec that waits on a scramble in vain can say which part
 * held it (e2e/layout.spec.ts).
 */
function traceScramble(...parts: unknown[]) {
  if (import.meta.env.VITE_TEST_HOOKS !== "1") return;
  const host = window as unknown as { cubehausScrambleTrace?: string[] };
  host.cubehausScrambleTrace ??= [];
  host.cubehausScrambleTrace.push(
    [
      Math.round(performance.now()),
      ...parts.map((part) => JSON.stringify(part)),
    ].join(" "),
  );
  if (host.cubehausScrambleTrace.length > 200)
    host.cubehausScrambleTrace.shift();
}

/** Test builds only: every scramble asked of the source, by key, for the specs to count. */
function countScramble(key: string) {
  const host = window as unknown as { cubehausScrambles?: string[] };
  host.cubehausScrambles ??= [];
  host.cubehausScrambles.push(key);
}

/** Whether a route shows the timer, a screen over it, or a page of its own. */
function layerOf(route: string): Screen {
  if (route === "#/capture" || route === "#/move") return "other";
  return screenOf(route) === "timer" ? "timer" : "over";
}

const isOver = (route: string) => screenOf(route) !== "timer";

/** Which of Practice's three files a route is drawn from. */
const practiceCode = (route: string) =>
  route.startsWith("#/trainers") && !isLearns(route)
    ? trainersScreen
    : route === "#/train/paste"
      ? pasteScreen
      : learnScreen;
/** Whether what a route shows is here, for the screens that share a name (`screenOf`). */
function codeHere(route: string): boolean {
  if (screenOf(route) === "train") return practiceCode(route).here();
  if (roomRoute.test(route)) return roomScreen.here();
  if (route === "#/competition/results") return resultsScreen.here();
  // Of a place the address may be told twice, the second time with its file still coming.
  const files: Record<string, { here: () => boolean }> = {
    "#/competition": competitionScreen,
    "#/progress": progressScreen,
    "#/settings": settingsScreen,
    [GEAR]: gearScreen,
    "#/today": todayScreen,
    social: socialScreen,
  };
  return files[screenOf(route)]?.here() ?? true;
}

function screenOf(route: string) {
  if (isGear(route)) return GEAR;
  if (route === "#/progress/days") return "#/progress";
  if (roomRoute.test(route) || route === "#/competition/results")
    return "#/competition";
  if (route === "#/train" || route.startsWith("#/train/")) return "train";
  // The weak spots of an older build: Practice (learn/routes.ts, `aliasOf`).
  if (/^#\/weak(\/|$)/.test(route)) return "train";
  if (route === "#/trainers" || route.startsWith("#/trainers/")) return "train";
  if (route.startsWith("#/settings/")) return "#/settings";
  if (
    route === "#/profile" ||
    route === "#/profile/edit" ||
    route === "#/people" ||
    /^#\/u\/[^/]+$/.test(route)
  )
    return "social";
  if (
    route === "#/progress" ||
    route === "#/settings" ||
    route === "#/today" ||
    route === "#/competition"
  )
    return route;
  return "timer";
}

/** An xcross slot by the faces it sits between, as cubers write it: FR, BL, UF. */
function slotName(faces: readonly string[]): string {
  const order = "UDFBRL";
  return [...faces]
    .sort((a, b) => order.indexOf(a) - order.indexOf(b))
    .join("");
}

/** Saves pending solves as a JSON file the person can keep (DESIGN.md: never lose a solve). */
function RescueButton({
  app,
  words,
  count,
}: {
  app: AppState;
  words: ReturnType<typeof textFor>;
  count?: number;
}) {
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  async function save() {
    setFailed(false);
    setSaving(true);
    try {
      const solves = app.pendingSolves();
      if (!solves.length) return;
      await handOff(
        backupFileName(new Date(), "unsaved"),
        JSON.stringify(
          { format: "cubehaus-pending", version: 1, solves },
          null,
          2,
        ),
      );
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <button
        type="button"
        disabled={saving}
        data-no-timer
        data-action="download-unsaved"
        data-look="plate"
        data-size="compact"
        onClick={() => void save()}
      >
        {count
          ? (words.language === "ru" ? "Скачать сборки" : "Download solves") +
            " (" +
            count +
            ")"
          : words.unsavedDownload}
      </button>
      {failed && <span role="alert">{words.settings.backupFailed}</span>}
    </>
  );
}

function TimerPage({
  app,
  view,
  dbMessage,
  seed: fixture,
  covered,
  asleep,
  openCommands,
  arrival,
  cameFrom,
  rail,
  places,
  openDrills,
  applyUpdate,
  installFailed,
  moveLine,
  hostPad,
  account,
  localStats,
  tourEntry,
}: {
  app: AppState;
  view: AppView;
  dbMessage: string | null;
  /** What this device counted: a newly earned achievement is said once, on the line. */
  localStats: LocalStats;
  seed: LoadedSeed | undefined;
  /** A screen of its own stands over the timer: it keeps its state and takes no input. */
  covered: boolean;
  /** Keys and touches do not reach it: covered, and not already on its way back. */
  asleep: boolean;
  openCommands: boolean;
  /** Which arrival at an address this is (`openCommands`). */
  arrival: number;
  /** The name of the screen the commands were opened over, off the timer. */
  cameFrom?: string | undefined;
  /** The places stand in a rail beside the timer, not at its foot. */
  rail: boolean;
  /** What the places at the foot are called and what they load ahead. */
  places: Pick<Parameters<typeof Places>[0], "language"> &
    Required<Pick<Parameters<typeof Places>[0], "tips" | "ahead">>;
  openDrills: boolean;
  applyUpdate: (() => void) | undefined;
  installFailed: boolean;
  moveLine: ReactNode;
  hostPad: HostPad;
  account: AccountClient;
  /** The tour's way in, while it is offered (screens/TourEntry.tsx). */
  tourEntry?: { open(): void; hide(): void } | undefined;
}) {
  const seed = import.meta.env.VITE_TEST_HOOKS === "1" ? fixture : undefined;
  const dbKind = view.dbState?.kind;
  const event = view.current?.event ?? "333";
  const session = view.current;
  const sessionId = session?.id;
  const kind = eventInfo(event).kind;
  const isMulti = kind === "multi";
  const entry = kind !== "time" || view.settings.entry === "typing";
  const words = textFor(view.settings.language);
  // Each Multi-Blind session has its own count and its own time waiting for its result:
  // another session timed, saved or set to another count takes neither away.
  const [multiCounts, setMultiCounts] = useState<Record<string, number>>({});
  const cubes =
    (isMulti && sessionId ? multiCounts[sessionId] : undefined) ??
    (seed?.state === "mbld" ? 3 : 2);
  const setCubes = (id: string, count: number) =>
    setMultiCounts((all) => ({ ...all, [id]: count }));
  const [timedMultis, setTimedMultis] = useState<Record<string, Solve>>({});
  const timedMulti = (sessionId && timedMultis[sessionId]) || null;
  const keepMulti = useCallback(
    (solve: Solve) =>
      setTimedMultis((all) => ({ ...all, [solve.sessionId]: solve })),
    [],
  );
  const dropMulti = useCallback(
    (id: string) => setTimedMultis(({ [id]: _, ...others }) => others),
    [],
  );
  const [fixed] = useState(() =>
    import.meta.env.VITE_TEST_HOOKS === "1"
      ? new URLSearchParams(location.search).get("test-scramble")
      : null,
  );
  // Test builds only: `test-seed=N` makes every NxN and Megaminx scramble a seeded one
  // (testing/seeded-scramble.ts), so a layout spec can walk hundreds quickly.
  const [seededSource] = useState(() => {
    if (import.meta.env.VITE_TEST_HOOKS !== "1") return null;
    const seed = new URLSearchParams(location.search).get("test-seed");
    return seed === null
      ? null
      : import("./testing/seeded-scramble").then(
          ({ seededRandom, seededScramble }) => {
            const random = seededRandom(Number(seed));
            return (event: EventId) => seededScramble(event, random);
          },
        );
  });
  // Every scramble the timer shows comes from here, made ahead per puzzle (and per
  // Multi-Blind count), and none ahead while the page is hidden.
  const [source] = useState(() => {
    // Made ahead by the page before this one and never shown: used first, once each.
    const kept = takeKept(safeStorage());
    return createScrambleSource<string>(
      (key) => {
        const { event, cubes } = readAheadKey(key);
        if (import.meta.env.VITE_TEST_HOOKS === "1") countScramble(key);
        if (fixed && event === "333") return Promise.resolve(fixed);
        if (seededSource)
          return seededSource.then(
            (made) =>
              made(event) ??
              (cubes === null
                ? cubingGenerate(event)
                : cubingGenerate(event, { cubes })),
          );
        const before = kept.next(key);
        if (before !== null) return Promise.resolve(before);
        return cubes === null
          ? cubingGenerate(event)
          : cubingGenerate(event, { cubes });
      },
      {
        depth: (key) => defaultDepth(readAheadKey(key).event),
        active: () => document.visibilityState === "visible",
        // An iOS app can be terminated before the last visibility event is delivered.
        ...(inPhoneApp() && {
          onAhead: (ready) => keepAhead(safeStorage(), ready),
        }),
      },
    );
  });
  // Leaving the page (or hiding it, which may be the last thing it hears), the scrambles
  // made ahead are kept for the next one.
  useEffect(() => {
    const keep = () => {
      if (document.visibilityState === "hidden")
        keepAhead(safeStorage(), source.ahead());
    };
    const leave = () => keepAhead(safeStorage(), source.ahead());
    document.addEventListener("visibilitychange", keep);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", keep);
      window.removeEventListener("pagehide", leave);
    };
  }, [source]);
  const [prepared, setPrepared] = useState<{
    /** The scrambles it was made among (`historyKey`): the puzzle, drill and holding. */
    key: string;
    event: EventId;
    group: string;
    value: string | null;
    pending: boolean;
  }>();
  // Drill scrambles and cross solutions come from workers started on first use; one
  // sequence numbers every request, so a late answer for an older one is dropped.
  const [trainer] = useState(() =>
    createTrainingClient(
      () =>
        new Worker(new URL("./scramble/training-worker.ts", import.meta.url), {
          type: "module",
        }) as unknown as WorkerLike,
    ),
  );
  useEffect(() => () => trainer.close(), [trainer]);
  const [crossClient] = useState(() =>
    createCrossClient(
      () =>
        new Worker(new URL("./scramble/cross-worker.ts", import.meta.url), {
          type: "module",
        }) as unknown as WorkerLike,
    ),
  );
  useEffect(() => () => crossClient.close(), [crossClient]);
  const trainerSequence = useRef(0);
  // A drill is a 3×3 session's choice; every other puzzle keeps official scrambles.
  const profile: TrainingProfile =
    event === "333" ? view.settings.training : { request: null };
  const drill = profile.request;
  const drillBlocked = !trainingReady(profile);
  // The names of the cases the trainer drills in OLL or PLL: an empty drill starts there.
  const trainerDrills = async (set: "oll" | "pll") => {
    const store = app.trainer();
    if (!store) return [];
    const [rows, cases] = await Promise.all([
      replayDrillChanges(store).then(() => store.cases(set)),
      import("@cubehaus/algs/trainer").then((m) => m.loadTrainerSet(set)),
    ]);
    const ids = new Set(rows.map((row) => row.caseId));
    return cases.filter((c) => ids.has(c.id)).map((c) => c.label);
  };
  // A drill of one case names it on its line; the names load with the case catalogue.
  const oneCase = singleCase(profile);
  const [caseNames, setCaseNames] = useState<ReadonlyMap<string, string>>();
  useEffect(() => {
    if (!oneCase || caseNames) return;
    let live = true;
    void import("@cubehaus/scramble/last-layer").then(({ lastLayerCases }) => {
      const { oll, pll } = lastLayerCases();
      if (live)
        setCaseNames(new Map([...oll, ...pll].map((c) => [c.id, c.label])));
    });
    return () => {
      live = false;
    };
  }, [oneCase, caseNames]);
  // The empty session's hint is for a first start only: gone for good after a solve.
  const [started, setStarted] = useState(() => !seed && readStarted());
  const hasRows = view.rows.length > 0;
  useEffect(() => {
    if (!hasRows || started) return;
    if (!seed) markStarted();
    setStarted(true);
  }, [hasRows, started, seed]);
  // Colour neutrality (3×3, Settings › Cross colour): the colour each scramble's cross is
  // built on, from the colours in play; a cross drill is made for that colour.
  // Choosing the cross: official scrambles, inspection, a colour key; nothing is stored.
  const choosing = event === "333" && isChoosing(profile);
  const crossAssigned =
    event === "333" && view.settings.cross === "assigned" && !choosing;
  const inPlay = useMemo(
    () =>
      coloursInPlay({
        holding: view.settings.holding,
        crossColours: view.settings.crossColours,
      }),
    [view.settings.holding, view.settings.crossColours],
  );
  const [assigner] = useState(createCrossAssigner);
  // The drill each scramble was made for: kept by the scramble, so a solve says what it
  // was timed on, whatever is chosen by the time it is saved.
  const [drilled] = useState(() => new Map<string, string>());
  const crossNow = useRef<{
    on: boolean;
    colours: readonly CrossColour[];
    history: readonly ColourEntry<CrossColour>[];
  }>({ on: false, colours: [], history: [] });
  const group = isMulti ? `${sessionId}:${cubes}` : "";
  // The drill is part of the key: each keeps its own scrambles, and one asked for under
  // another drill never shows under this one.
  const multiKey = (count: number | null) =>
    JSON.stringify([
      event,
      count,
      drill ? JSON.stringify(drill) : null,
      // A Multi-Blind session keeps its own scrambles, whichever way the cube is held.
      isMulti ? sessionId : view.settings.holding,
    ]);
  const historyKey = multiKey(isMulti ? cubes : null);
  const currentKey = useRef(historyKey);
  currentKey.current = historyKey;
  // ← and → go back and forward through the scrambles of this puzzle (and Multi count).
  const [history] = useState(() => {
    const make = async (key: string) => {
      const [event, cubes, drill] = JSON.parse(key) as [
        EventId,
        number | null,
        string | null,
        string,
      ];
      if (drill) {
        let request = JSON.parse(drill) as TrainingProfile["request"];
        // A cross drill under an assigned colour is made for the colour the rule picks.
        const cross = crossNow.current;
        const colour =
          cross.on && request && "face" in request
            ? assignColour({
                colours: cross.colours,
                history: cross.history,
                seed: crypto.getRandomValues(new Uint32Array(1))[0] as number,
              }).colour
            : null;
        if (fixed) {
          if (colour) assigner.keep(fixed, colour);
          if (request) drilled.set(fixed, request.kind);
          return fixed;
        }
        if (colour && request && "face" in request)
          request = { ...request, face: faceOfCrossColour(colour) };
        // Superseded by a newer request: asked again while this drill is still on screen.
        while (currentKey.current === key) {
          const made = await trainer.requestTraining(
            { request } as TrainingProfile,
            ++trainerSequence.current,
          );
          if (made) {
            if (colour) assigner.keep(made.scramble, colour);
            if (request) drilled.set(made.scramble, request.kind);
            return made.scramble;
          }
        }
        throw new Error("The drill changed");
      }
      return source.next(aheadKey(event, cubes));
    };
    return createScrambleHistory(make, (key) => {
      const [event, cubes, drill] = JSON.parse(key) as [
        EventId,
        number | null,
        string | null,
        string,
      ];
      return drill ? null : source.take(aheadKey(event, cubes));
    });
  });
  const request = useRef(0);
  /** Whether an attempt is under way on the timer, by hand or on the phone's pad. */
  const underWay = useRef((): boolean => false);
  /** What came for the last step while an attempt was under way. */
  const heldBack = useRef<{ id: number; next: typeof prepared } | null>(null);
  /** The step a press has asked for whose scramble is still being made. */
  const pressed = useRef<number | null>(null);
  const failNext = useRef(seed?.state === "scramble-failed");
  const awaitingSeed = seed && dbKind === undefined;
  /** A scramble as the timer shows it, among those of what is asked now. */
  const as = useCallback(
    (value: string | null, pending = false) => ({
      key: historyKey,
      event,
      group,
      value,
      pending,
    }),
    [historyKey, event, group],
  );
  /**
   * Shows the scramble before or after this one; false when there is none before. A step
   * the person asked for (`keepShown`) leaves the scramble on screen until the next one
   * is made, instead of the waiting line; a solve takes the scramble shown when it starts,
   * and that one stays on screen under it: what comes meanwhile waits for its end. A press
   * made while the scramble of an earlier one is on its way is a step further still: the
   * scramble that comes is the one the hand stops at, and no other is drawn after it.
   */
  const stepScramble = useCallback(
    (direction: -1 | 1, keepShown = false): boolean => {
      history.reset(historyKey);
      if (direction === -1 && !history.canStepBack()) return false;
      if (
        direction === 1 &&
        keepShown &&
        pressed.current === request.current &&
        // One made before is shown at once, as by any step.
        !history.hasNext()
      ) {
        history.further();
        return true;
      }
      const came = heldBack.current;
      heldBack.current = null;
      // The step after a solve is to the scramble that came during it.
      if (
        direction === 1 &&
        came?.id === request.current &&
        came.next?.value != null
      ) {
        setPrepared(came.next);
        return true;
      }
      const id = ++request.current;
      const show = (value: string | null) => {
        const next = as(value);
        if (underWay.current()) heldBack.current = { id, next };
        // On screen before the next press is read: the timer takes what is shown.
        else flushSync(() => setPrepared(next));
      };
      if (direction === 1 && failNext.current) {
        failNext.current = false;
        setPrepared(as(null));
        return true;
      }
      // Made already, the next scramble is on show in the same frame as the step: at a
      // stop the line and the picture never go and come back.
      const ready = direction === 1 ? history.stepReady() : null;
      if (ready !== null) {
        traceScramble("step", id, direction);
        const next = as(ready);
        // A step that lands after the next hold has begun waits like any other.
        const held = underWay.current();
        traceScramble("stepped", id, held ? "held back" : "shown");
        if (held) heldBack.current = { id, next };
        else setPrepared(next);
        return true;
      }
      // A step within the kept scrambles is ready at once; a new one shows the wait,
      // unless a scramble of this puzzle is on screen and the step was asked for.
      if (direction === 1 && !history.hasNext())
        setPrepared((shown) =>
          keepShown &&
          shown?.key === historyKey &&
          shown.event === event &&
          shown.group === group &&
          shown.value !== null
            ? shown
            : as(null, true),
        );
      traceScramble("step", id, direction);
      if (direction === 1 && keepShown) pressed.current = id;
      const over = () => {
        if (pressed.current === id) pressed.current = null;
      };
      void history.step(direction).then(
        (value) => {
          traceScramble(
            "stepped",
            id,
            value === null
              ? "none"
              : id === request.current
                ? "shown"
                : `dropped for ${request.current}`,
          );
          over();
          if (id !== request.current || value === null) return;
          show(value);
        },
        () => {
          traceScramble("failed", id);
          over();
          if (id === request.current) show(null);
        },
      );
      return true;
    },
    [history, historyKey, event, group, as],
  );
  const nextScramble = useCallback(() => {
    stepScramble(1);
  }, [stepScramble]);

  // A puzzle opened again shows the scramble it was waiting on; a new one makes its first.
  useEffect(() => {
    traceScramble("context", historyKey, { awaitingSeed, drillBlocked });
    if (awaitingSeed || drillBlocked) return;
    history.reset(historyKey);
    const waiting = history.current();
    if (waiting !== null && !failNext.current) {
      request.current++;
      setPrepared(as(waiting));
    } else stepScramble(1);
    return () => {
      request.current++;
    };
  }, [awaitingSeed, drillBlocked, history, historyKey, as, stepScramble]);

  const [recent, setRecent] = useState<Solve | null>(null);
  // Read by the drill maker and by save, which run outside this render.
  crossNow.current = {
    on: crossAssigned,
    colours: inPlay,
    history: crossAssigned
      ? crossHistory(
          view.rows.map((row) => row.solve),
          recent,
          sessionId,
        )
      : [],
  };
  // The scramble timed again (R), read when a solve lands, not when the timer started.
  const repeatRoot = useRef<Solve | null>(null);
  repeatRoot.current = view.repeat?.root ?? null;
  // Today's advice is asked once a solve is written (goals/DayAdvice.tsx), never on the stop.
  const adviceSaved = useRef<(solve: Solve) => void>(() => {});
  const save = useCallback(
    (timed: Solve) => {
      const root = repeatRoot.current;
      // An attempt on the repeated scramble is saved as its repeat; the scramble stays.
      const again =
        root &&
        timed.repeatOf === undefined &&
        timed.scramble === root.scramble &&
        timed.sessionId === root.sessionId;
      const cross = crossNow.current;
      const drill =
        timed.event === "333" ? drilled.get(timed.scramble) : undefined;
      // The colour the mark showed for this scramble goes with the solve, and its drill.
      const solve: Solve = again
        ? { ...timed, repeatOf: root.id }
        : cross.on && timed.event === "333"
          ? {
              ...timed,
              ...(drill ? { drill } : {}),
              crossColour: assigner.colourFor(
                timed.scramble,
                cross.colours,
                cross.history,
              ),
            }
          : drill
            ? { ...timed, drill }
            : timed;
      if (solve.event === "333mbf") dropMulti(solve.sessionId);
      setRecent(solve);
      void app.add(solve).then(() => {
        setRecent((item) => (item?.id === solve.id ? null : item));
        if (solve.repeatOf === undefined) adviceSaved.current(solve);
      });
      if (solve.repeatOf !== undefined) return;
      if (event === solve.event && (!entry || sessionId === solve.sessionId))
        nextScramble();
    },
    [app, assigner, drilled, dropMulti, entry, event, nextScramble, sessionId],
  );

  // Back on screen, the queue made ahead fills again (nothing is made while hidden).
  // Once the scramble on show has come and the page is idle, the first scramble of
  // every other puzzle in use is made too, so opening its session finds it ready.
  const shownKey = drill ? null : aheadKey(event, isMulti ? cubes : null);
  const firstShown = prepared?.value != null;
  const warm = warmEvents(view.sessions, event).join(" ");
  useEffect(() => {
    const visible = () => document.visibilityState === "visible";
    let idle: number | undefined;
    const warmUp = () => {
      if (!visible() || !firstShown || idle !== undefined) return;
      const run = () => {
        if (!visible()) {
          idle = undefined;
          return;
        }
        for (const other of warm.split(" ").filter(Boolean))
          source.prefetch(other);
      };
      idle =
        typeof requestIdleCallback === "function"
          ? requestIdleCallback(run, { timeout: 2000 })
          : window.setTimeout(run, 500);
    };
    const shown = () => {
      if (!visible()) return;
      if (shownKey !== null) source.prefetch(shownKey);
      warmUp();
    };
    warmUp();
    document.addEventListener("visibilitychange", shown);
    return () => {
      document.removeEventListener("visibilitychange", shown);
      if (idle === undefined) return;
      if (typeof cancelIdleCallback === "function") cancelIdleCallback(idle);
      else clearTimeout(idle);
    };
  }, [source, shownKey, firstShown, warm]);

  // Only a scramble made for what is asked now: a drill or a holding just chosen shows
  // the wait, never the scramble before it under the new drill's name.
  const currentScramble =
    prepared?.key === historyKey &&
    prepared.event === event &&
    prepared.group === group
      ? prepared
      : undefined;
  // A drill with no case picked has no scramble, so the timer cannot start.
  const scramble = drillBlocked ? null : (currentScramble?.value ?? null);
  const pending = drillBlocked ? false : (currentScramble?.pending ?? true);
  // The colour of the cross on the scramble on screen; a scramble timed again keeps its own.
  const crossColour: CrossColour | null = !crossAssigned
    ? null
    : view.repeat
      ? (view.repeat.root.crossColour ?? null)
      : scramble === null
        ? null
        : assigner.colourFor(scramble, inPlay, crossNow.current.history);
  // One quiet line when the plan changes with this scramble: a new colour's block, or the
  // mix beginning. Said once per scramble, never for a scramble timed again.
  const newsShown = useRef<string | null>(null);
  useEffect(() => {
    if (!crossColour || view.repeat || scramble === null) return;
    if (newsShown.current === scramble) return;
    newsShown.current = scramble;
    const news = colourNews(crossNow.current.history, inPlay, crossColour);
    if (news)
      setNotice(
        news.kind === "mixed"
          ? words.cross.mixed
          : words.cross.nextBlock(
              words.cross.mark(words.cross.name[news.colour]),
            ),
      );
  }, [crossColour, scramble, view.repeat, inPlay, words]);
  const measuredMs =
    timedMulti && timedMulti.scramble === scramble
      ? timedMulti.timeMs
      : undefined;
  const quietCancel = useRef(false);
  // The choosing drill always inspects: the choice is made in inspection.
  const timerSettings = useMemo(
    () =>
      choosing
        ? { ...view.settings, inspection: "official" as const }
        : view.settings,
    [choosing, view.settings],
  );
  const onTimedSolve = useCallback(
    (solve: Solve) => {
      // A solve timed while choosing is not kept: the drill is the choice alone.
      if (choosing) {
        if (solve.scramble === scramble) nextScramble();
        return;
      }
      if (solve.event === "333mbf") {
        if (solve.sessionId === sessionId && solve.scramble === scramble)
          keepMulti(solve);
      } else {
        save(solve);
        // Its advice is worked out now, so its window opens with the summary. The window's
        // own code is loaded when it is first wanted; this is no sooner than that.
        const settings = view.settings;
        void import("./advice/SolveAdvice").then(({ warmAdvice }) =>
          warmAdvice(solve, settings, app.storedSettings()),
        );
      }
    },
    [
      app,
      choosing,
      keepMulti,
      nextScramble,
      save,
      scramble,
      sessionId,
      view.settings,
    ],
  );
  /**
   * A solve let go comes back. A Multi-Blind time goes to the form, which waits for its
   * count: its cubes and their scrambles come back with it, whatever is on show by now.
   */
  const bringBack = (solve: Solve) => {
    if (solve.event !== "333mbf") {
      onTimedSolve(solve);
      return;
    }
    if (solve.sessionId !== sessionId) return;
    const count = solve.scramble.split("\n").length;
    const key = multiKey(count);
    history.show(key, solve.scramble);
    request.current++;
    setCubes(sessionId, count);
    setPrepared({
      key,
      event: solve.event,
      group: `${sessionId}:${count}`,
      value: solve.scramble,
      pending: false,
    });
    keepMulti(solve);
  };
  const timerEnabled =
    !drillBlocked &&
    (!entry || (isMulti && scramble !== null && measuredMs === undefined));
  // How the whole session opens: out of the times under a finger or a press, or at once
  // for a key (feel/unfold.ts).
  const [historyStart, setHistoryStart] = useState<Start>("key");
  // An average opened from a solve in the list: the list stands under it, as it was.
  const [historyUnder, setHistoryUnder] = useState(false);
  const [modal, setModalNow] = useState<
    | "palette"
    | "help"
    | "switch"
    | "average"
    | "drills"
    | "history"
    | "solve"
    | "own"
    | "f2l"
    | "reading"
    | null
  >(
    openCommands || seed?.state === "palette"
      ? "palette"
      : openDrills ||
          seed?.state === "drills" ||
          seed?.state === "drills-oll" ||
          seed?.state === "drills-white"
        ? "drills"
        : seed?.state === "keys"
          ? "help"
          : seed?.state.startsWith("switch") || seed?.state === "move"
            ? "switch"
            : seed?.state === "own"
              ? "own"
              : null,
  );
  // Every window over the timer opens here, and none does while an attempt is under way,
  // whatever asked for it: a tap, a pull, or an answer that came late (input/attempt.ts).
  const setModal = useCallback((next: typeof modal) => {
    if (next === null || !attemptOn()) setModalNow(next);
  }, []);
  const [renameOnOpen, setRenameOnOpen] = useState(false);
  // The switch opened by M picks where solves go.
  const [moveOpen, setMoveOpen] = useState(seed?.state === "move");
  const timerPage = useRef<HTMLElement>(null);
  // Back from another screen, the keyboard is on the timer itself (not lost on the page),
  // so Space times the next solve at once.
  useLayoutEffect(() => {
    if (covered) return;
    const back = returnTo;
    returnTo = false;
    if (back) timerPage.current?.focus({ preventScroll: true });
  }, [covered]);
  /** The card of a solve beside the time, while it is drawn. */
  const cardOf = (id: string) =>
    timerPage.current?.querySelector<HTMLElement>(
      `[data-part="solves"] > li[data-solve-id="${CSS.escape(id)}"] [data-action="solve-show"]`,
    );
  const dialogOpener = useRef<HTMLElement | null>(null);
  // One average in its window (screens/AverageWindow.tsx), with its solves already read,
  // so the window opens whole.
  const [average, setAverage] = useState<AverageRequest | null>(null);
  const averageOpener = useRef<HTMLElement | null>(null);
  // Opened over the live timer, the timer behind it stays on the newest solve.
  const [averagePeek, setAveragePeek] = useState(false);
  // Opened from a solve's window (its ao5 or ao12): closing goes back to that window.
  const averageBack = useRef(false);
  // The solve's window still fading under the average that took its place.
  const [solveOut, setSolveOut] = useState(false);
  const solveGoing = useRef(false);
  // A new solve window, not the one still fading, when the average goes back to it.
  const [solveKey, setSolveKey] = useState(0);
  // The same, the other way: the average fading under the solve's window it went back to.
  const [averageOut, setAverageOut] = useState(false);
  const averageGoing = useRef(false);
  const [averageKey, setAverageKey] = useState(0);
  // One solve in its window (screens/SolveWindow.tsx): opened from the live timer, the
  // timer behind it stays on the newest solve and is live again when the window closes;
  // opened while a past solve is on show, the timer follows the window and stays there.
  const [solveFrom, setSolveFrom] = useState<"live" | "browsing">("live");
  const solveOpener = useRef<HTMLElement | null>(null);
  const solveByPointer = useRef(false);
  /** The card the whole session was opened from, not on a phone. */
  const historyCard = useRef<HTMLElement | null>(null);
  // Opened from the totals' `best` with a key: focus goes back to that row.
  const solveKeepOpener = useRef(false);
  const [solveLeaving, setSolveLeaving] = useState(false);
  /** A window on its way out: the page and its keys are the person's again already. */
  const windowGoing =
    solveLeaving &&
    (modal === "solve" || modal === "average" || modal === "own");
  // E opens the solve straight in its reconstruction editor.
  const solveEditing = useRef(false);
  const repeating = useRef(false);
  // From a solve's mark to its exercise (DESIGN.md section 8, *The solve window*): the
  // F2L cases in Mine by slot, read as the window opens; the case named for a solve with
  // `Which case?`; where the window stood when it was left for the cases or an exercise,
  // so it comes back as it was (the solve an exercise was opened from: weak/practice-return.ts).
  const [practiceMine, setPracticeMine] = useState<
    Readonly<Record<string, number>>
  >({});
  const [namedCase, setNamedCase] = useState<Practice["named"]>(null);
  const solveScroll = useRef<WindowScroll | undefined>(undefined);
  const casesFrom = useRef<WindowScroll | null>(null);
  const openDialog = (
    next:
      | "palette"
      | "help"
      | "switch"
      | "average"
      | "drills"
      | "history"
      | "solve"
      | "own"
      | "f2l"
      | "reading",
    opener?: HTMLElement,
  ) => {
    const focused = document.activeElement;
    dialogOpener.current =
      opener ??
      (focused instanceof HTMLElement && focused !== document.body
        ? focused
        : null);
    setModal(next);
  };
  // The status line's Move: the same sheet as M, focus back on the button after.
  const openMove = useCallback(
    (opener: HTMLElement) => {
      if (attemptOn()) return;
      dialogOpener.current = opener;
      setMoveOpen(true);
      setModal("switch");
    },
    [setModal],
  );
  // The address that opens the palette or the drills (Settings › Shortcuts' link): the
  // timer stays mounted under Settings, so it opens them when the address arrives.
  const routeSheet = openCommands ? "palette" : openDrills ? "drills" : null;
  // Asked for again before the screen it had been closed to was drawn, the address is the
  // same and the sheet is gone: every arrival opens it, not only another address.
  const previousRouteSheet = useRef({ routeSheet, arrival });
  useLayoutEffect(() => {
    const { routeSheet: previous, arrival: last } = previousRouteSheet.current;
    if (previous === routeSheet && last === arrival) return;
    previousRouteSheet.current = { routeSheet, arrival };
    if (routeSheet !== null) setModal(routeSheet);
    else if (previous !== null && modal === previous) closeNow.current();
  }, [routeSheet, arrival, modal, setModal]);
  // A screen of its own opened over a sheet (a command, a link): the sheet does not stay
  // on top of it.
  useLayoutEffect(() => {
    if (!covered) return;
    setModal(null);
    setMoveOpen(false);
    setAverage(null);
  }, [covered, setModal]);
  const openSession = useCallback(
    (id: string) => void app.selectSession(id),
    [app],
  );
  // The session whose own scrambles are being chosen (its menu in Sessions).
  const drillsOf = useRef<string | null>(null);
  /** `next`: what was chosen in the commands, done once they have closed. */
  const closeDialog = (next?: () => void) => {
    if (modal === "drills") drillsOf.current = null;
    setModal(null);
    setHistoryUnder(false);
    // Opened over another screen and left without a choice: that screen again.
    if (openCommands && cameFrom !== undefined)
      if (next) {
        // What was chosen starts from the timer: no two places lie in the history.
        window.addEventListener("hashchange", next, { once: true });
        backToTimer();
      } else goBack();
    else if (openCommands || openDrills) location.hash = "#/";
    setMoveOpen(false);
    setAverage(null);
    // Focus goes back once the sheet has left: a modal sheet keeps the page inert until
    // then, and an inert element takes no focus.
    const back = dialogOpener.current ?? timerPage.current;
    dialogOpener.current = null;
    if (modal !== null) focusBack.current = back;
    else
      (back?.isConnected ? back : timerPage.current)?.focus({
        preventScroll: true,
      });
    if (!(openCommands && cameFrom !== undefined)) next?.();
  };
  const [early] = useState(() => ({ text: "", entered: false }));
  // The tour again (the palette, the help sheet): it opens over the timer at its address.
  const openTour = () => {
    if (modal !== null) closeDialog();
    location.hash = "#/tour";
  };
  // For a close that waits for its sheet to go down: the close as it is by then.
  const closeNow = useRef(closeDialog);
  closeNow.current = closeDialog;
  /** The sessions go the way they came, and what was chosen in them comes after that. */
  const closeSwitch = (next?: () => void) => {
    // On a touch screen the sheet goes down the way it came, then closes (a touch beside
    // it, a session chosen, Back); a pointer's screen closes at once.
    const sheet = document.querySelector<HTMLDialogElement>(
      'dialog[open][data-part="switch"][data-layout="grid"]',
    );
    // Over the dock with a pointer, it goes back into the session plate.
    if (sheet?.hasAttribute("data-anchored"))
      leavePopover(sheet, () => flushSync(() => closeNow.current(next)));
    else if (sheet) leaveSheet(sheet, () => closeNow.current(next));
    else closeDialog(next);
  };
  const focusBack = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (modal !== null) return;
    const back = focusBack.current;
    focusBack.current = null;
    const to = back?.isConnected ? back : timerPage.current;
    if (back && to) focusControl(to);
  }, [modal]);
  // A press on the page while a window is on its way: the person has said no, as with
  // Escape before its code has loaded (the timer's Escape below). An average opened from a
  // solve's window comes up only once that window has gone and its code has loaded; a press
  // beside it in that gap met no window, so the average came up after it, stood over the
  // timer, and took the next Space and touch (2026-12-04, the sweeps). The press closes
  // what is coming, the solve it would have gone back to as well, and its click acts on
  // nothing on the page under it, as a press on a window's backdrop does not. It stops
  // listening as the window goes, not a paint later: a press right after a window has
  // closed is the page's own.
  useLayoutEffect(() => {
    if (modal === null) return;
    let swallow: ((click: MouseEvent) => void) | null = null;
    const press = (down: PointerEvent) => {
      if (down.button !== 0) return;
      // A window on show takes its own presses. A sheet that ran a command and is gone
      // can still stand open in the page, hidden by React while the next window's code
      // loads (the palette, monkey seed 74210): it is no window on show.
      const shown = [...document.querySelectorAll("dialog[open]")].some(
        (dialog) => dialog.getClientRects().length > 0,
      );
      if (shown) return;
      // One more press on the cards is no word against the window a card is opening: the
      // second of a double click, or a hand that has seen nothing come yet.
      const card =
        modal === "solve"
          ? solveOpener.current
          : modal === "history"
            ? historyCard.current
            : null;
      if (!onListOf(down, card)) {
        averageBack.current = false;
        closeNow.current();
      }
      if (swallow) document.removeEventListener("click", swallow, true);
      swallow = (click: MouseEvent) => {
        click.preventDefault();
        click.stopPropagation();
      };
      document.addEventListener("click", swallow, {
        capture: true,
        once: true,
      });
      // A touch that leaves no click behind must not keep the next one.
      setTimeout(() => {
        if (swallow) document.removeEventListener("click", swallow, true);
      }, 600);
    };
    document.addEventListener("pointerdown", press, true);
    return () => document.removeEventListener("pointerdown", press, true);
  }, [modal]);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeNow = useRef(notice);
  noticeNow.current = notice;
  // The web's line about keeping the history has something to say: the account's waits.
  const [safetySaid, setSafetySaid] = useState(false);
  // On a phone, which of the lines about where the solves are kept has its place.
  const [keptStanding, setKeptStanding] = useState<string | null>(null);
  // Which of the two asks to sign in this visit has: the first to be seen, and only it.
  const [accountAsk, setAccountAsk] = useState<AccountAsk | null>(null);
  const claimAsk = useCallback(
    (ask: AccountAsk) => setAccountAsk((now) => now ?? ask),
    [],
  );
  const [inviteUp, setInviteUp] = useState(false);
  // The computer app's last notice.
  const endDue = useSyncExternalStore(desktopEnd.subscribe, desktopEnd.due);
  // What is said to a screen reader and never drawn.
  const [heard, setHeard] = useState<string | null>(null);
  useEffect(() => {
    if (heard === null) return;
    const timeout = setTimeout(() => setHeard(null), 4000);
    return () => clearTimeout(timeout);
  }, [heard]);
  const hoveredPart = useRef<ReturnType<typeof partOf>>(null);
  const pendingSizes = useRef<ViewSizes | null>(null);
  const shownSizes = view.settings.sizes;
  useEffect(() => {
    const pending = pendingSizes.current;
    if (
      pending &&
      VIEW_PARTS.every((part) => pending[part] === shownSizes[part])
    )
      pendingSizes.current = null;
  }, [shownSizes]);
  // A cube can take the field off screen without a blur. Keep the words
  // and the solve they belong to together until the edit ends.
  const [commenting, setCommenting] = useState<Solve | null>(null);
  const draft = useRef<{ solve: Solve; note: Note } | null>(null);
  const changeComment = (text: string) => {
    if (!commenting) return;
    if (text === (commenting.comment ?? "")) {
      if (draft.current) app.drafts.confirm(draft.current.note);
      draft.current = null;
      return;
    }
    const note = {
      id: commenting.id,
      text: text.trim() || null,
      repeat: commenting.repeatOf !== undefined,
    };
    draft.current = { solve: commenting, note };
    app.drafts.add(note);
  };
  const finishComment = useCallback(
    (keep = true) => {
      const dirty = draft.current;
      draft.current = null;
      setCommenting(null);
      if (!dirty) return;
      if (keep) void app.setComment(dirty.solve, dirty.note.text);
      app.drafts.confirm(dirty.note);
    },
    [app],
  );
  useLayoutEffect(() => {
    if (!commenting) return;
    const hide = () => finishComment();
    const visibility = () => {
      if (document.visibilityState === "hidden") hide();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
    };
  }, [commenting, finishComment]);
  const [feedback, setFeedback] = useState<{
    reason: string;
    key: number;
  } | null>(null);
  useEffect(() => {
    if (!feedback) return;
    const timeout = setTimeout(() => setFeedback(null), 700);
    return () => clearTimeout(timeout);
  }, [feedback]);
  const newAchievement = profileLabels(words.language).newAchievement;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the words are read when it is said.
  useEffect(() => {
    const stop = localStats.subscribe(() => {
      const name = localStats.takeFresh(words.language);
      const back = localStats.takenBack(words.language);
      if (name) setNotice(newAchievement(name));
      else if (back)
        setNotice((now) => (now === newAchievement(back) ? null : now));
    });
    return () => void stop();
  }, [localStats, words.language]);
  useEffect(() => {
    if (
      notice === null ||
      (seed?.state === "too-short" && notice === words.tooShort)
    )
      return;
    const timeout = setTimeout(() => {
      setNotice(null);
      localStats.read();
    }, 4000);
    return () => clearTimeout(timeout);
  }, [notice, seed?.state, words.tooShort, localStats]);
  const actionsRef = useRef<readonly Action[]>([]);
  const [statPicker, setStatPicker] = useState(false);
  const pictureButton = useRef<HTMLButtonElement>(null);
  const [zoom, setZoom] = useState<ZoomState>(null);
  const restorePictureFocus = useRef(false);
  const zoomWas = useRef<ZoomState>(null);
  useLayoutEffect(() => {
    const was = zoomWas.current;
    zoomWas.current = zoom;
    if (zoom === "open") return;
    // The focus leaves the picture as it starts back, not once it has landed: Space is the
    // timer's from that moment.
    if (was === "open") timerPage.current?.focus({ preventScroll: true });
    // Landed after Escape: the focus goes on to the picture's button for the next Tab
    // (it takes none while its copy is in flight), marked as handed back, so Space
    // there still times a solve (input/focus-intent.ts).
    if (zoom !== null || !restorePictureFocus.current) return;
    restorePictureFocus.current = false;
    handBack();
    pictureButton.current?.focus({ preventScroll: true });
  }, [zoom]);
  const closePictureNow = useCallback(() => setZoom(null), []);
  const closePicture = useCallback(() => {
    setZoom((current) =>
      current === "open" ? (reducedMotion() ? null : "closing") : current,
    );
  }, []);
  const phonePaired =
    hostPad.state?.status === "connected" ||
    hostPad.state?.status === "dropped";
  // Escape during a solve: the solve as it stood then, with an undo for a few seconds.
  const [discarded, setDiscarded] = useState<Solve | null>(null);
  /** It was not let go: the timer outside went away in the middle of it. */
  const [cutOff, setCutOff] = useState(false);
  // The same solve past those seconds: until another is timed or something newer is edited,
  // it is what undo brings back.
  // One let go on a repeated scramble (`root`) comes back there alone: it is a repeat, and
  // once that scramble is left it would come back as a solve of its own.
  const repeated = view.repeat?.root.id;
  const [letGo, setLost] = useState<{
    solve: Solve;
    at: number;
    root: string | undefined;
  } | null>(null);
  const lost = letGo && letGo.root === repeated ? letGo : null;
  const letSolveGo = (solve: Solve | null, lost = false) => {
    setCutOff(lost);
    setDiscarded(solve);
    setLost(solve && { solve, at: performance.now(), root: repeated });
  };
  useEffect(() => {
    // Lost with its timer, the hands may still be on the cube: it is said until the next
    // attempt begins.
    if (!discarded || cutOff) return;
    const timeout = setTimeout(() => setDiscarded(null), 6000);
    return () => clearTimeout(timeout);
  }, [discarded, cutOff]);
  /** Something stands over the timer, and its keys are not the timer's. */
  const covering =
    (modal !== null && !windowGoing) || zoom === "open" || statPicker;
  const timer = useTimer({
    scramble: view.repeat?.root.scramble ?? scramble,
    onSolve: (solve) => {
      setDiscarded(null);
      setLost(null);
      onTimedSolve(solve);
    },
    onDiscarded: letSolveGo,
    onEffect: (effect) => {
      // A colour picked in the choosing drill ends inspection; that says nothing.
      if (effect.type === "inspectionCancelled" && quietCancel.current) {
        quietCancel.current = false;
        return;
      }
      if (effect.type === "tooShort") setNotice(words.tooShort);
      // Heard only: the screen back at rest says it to the eye (owner, 2026-12-02).
      else if (effect.type === "inspectionCancelled")
        setHeard(words.inspectionCancelled);
    },
    session,
    settings: timerSettings,
    keymap: view.keymap,
    enabled:
      timerEnabled && (!phonePaired || timerSettings.timerInput !== "keys"),
    modal: covering,
    writing: commenting !== null,
    asleep,
    // An address that has just changed takes the keys before its screen is drawn.
    actions: () =>
      hostPad.attempt.current || isOver(location.hash)
        ? []
        : actionsRef.current,
    seed: seed?.timer,
  });
  const padScramble = view.repeat?.root.scramble ?? scramble;
  const canUsePad =
    timerSettings.timerInput === "keys" &&
    !!session &&
    padScramble !== null &&
    !entry &&
    !choosing &&
    timerEnabled &&
    !modal &&
    !zoom &&
    !statPicker &&
    commenting === null;
  const padConfig = useMemo(
    () =>
      canUsePad
        ? {
            holdMs: timerSettings.holdMs,
            inspectionMs:
              sessionTimerConfig(event, timerSettings).inspectionMs === 15000
                ? (15000 as const)
                : null,
            precision: timerSettings.precision,
          }
        : null,
    [canUsePad, event, timerSettings],
  );
  const remote = useHostTimer(hostPad, {
    config: padConfig,
    destination:
      session && padScramble !== null
        ? {
            sessionId: session.id,
            event,
            scramble: padScramble,
          }
        : null,
    onSolve: onTimedSolve,
    onPenalty: (solve, action) => void app.penalty(solve, action),
    hidden: view.settings.running === "hidden",
  });
  const { hands, bindingsFor } = timer;
  const cancel = () => {
    if (remote.state?.inspectionStartedAt != null) {
      hostPad.link.current?.send({ type: "cancel-inspection" });
    } else timer.cancel();
  };
  const state = remote.state ?? timer.state;
  useTimerActivity(app.activity, {
    drill: !!drill || choosing,
    awake: !asleep,
    event,
    phase: state.phase,
    inspectionStartedAt: state.inspectionStartedAt,
  });
  // The phone pad's attempt is one too; the timer's own says so itself (useTimer.ts).
  const remoteStage = remote.state ? attemptStage(remote.state) : "rest";
  useLayoutEffect(() => {
    if (remoteStage === "rest" || asleep) return;
    setAttempt(remoteStage);
    return () => setAttempt("rest");
  }, [remoteStage, asleep]);
  underWay.current = () =>
    scramble !== null && (remoteStage !== "rest" || timer.underWay());
  // The attempt is over and nothing stepped on from it (a hold let go too soon): what came
  // meanwhile is shown now. A Multi-Blind attempt is over once its result is written.
  useLayoutEffect(() => {
    const came = heldBack.current;
    if (!came || measuredMs !== undefined || underWay.current()) return;
    heldBack.current = null;
    if (came.id === request.current) setPrepared(came.next);
  });
  // What is open as an attempt begins closes at once. A window already on its way out has
  // given the keys back, and goes on leaving.
  const overtake = useRef(() => {});
  overtake.current = () => {
    if (commenting) finishComment();
    if (modal !== null && !solveLeaving) closeNow.current();
    setZoom((current) => (current === "open" ? null : current));
  };
  useEffect(() => onAttempt(() => overtake.current()), []);
  // Lines picked for a move or a delete are let go: a pick made by a stray press is not
  // still waiting after the solve.
  useEffect(
    () =>
      onAttempt(() => {
        if (app.view.selected.size > 0) void app.clearSelection();
      }, "on"),
    [app],
  );
  const displayMs = remote.state ? remote.displayMs : timer.displayMs;
  const inspecting =
    state.inspectionStartedAt !== null &&
    state.phase !== "running" &&
    state.phase !== "stopped";
  // The first solves on a device: the count and the armed moment say what they are
  // (first-minute.ts). Each stop counts one; seeded test pages start as learnt.
  const [solvesTimed, setSolvesTimed] = useState(() =>
    seed ? LEARN_SOLVES : readLearned(readStarted()),
  );
  const phaseBefore = useRef(state.phase);
  useEffect(() => {
    const was = phaseBefore.current;
    phaseBefore.current = state.phase;
    if (seed || was !== "running" || state.phase !== "stopped") return;
    setSolvesTimed((count) => {
      if (count >= LEARN_SOLVES) return count;
      writeLearned(count + 1);
      return count + 1;
    });
  }, [state.phase, seed]);
  // Whoever has timed those needs no tour: its offer goes for good.
  const endTourOffer = !seed && solvesTimed >= LEARN_SOLVES && tourEntry?.hide;
  useEffect(() => {
    if (endTourOffer) endTourOffer();
  }, [endTourOffer]);
  const syncBusy =
    inspecting ||
    state.phase === "holding" ||
    state.phase === "ready" ||
    state.phase === "running";
  useLayoutEffect(() => {
    account.busy(syncBusy);
    return () => account.busy(false);
  }, [account, syncBusy]);
  const merged = useSyncExternalStore(
    account.subscribe,
    () => account.snapshot().merged,
  );
  useEffect(() => {
    if (!merged || syncBusy) return;
    const timeout = window.setTimeout(() => account.dismissMerged(), 6000);
    return () => window.clearTimeout(timeout);
  }, [account, merged, syncBusy]);
  // Choosing the cross: in inspection the colour's key (or its word) is the answer; the
  // shortest cross of every colour in play then says how near the pick came.
  const [choice, setChoice] = useState<{
    scramble: string;
    pick: CrossColour;
    lengths: CrossLengths | null;
  } | null>(null);
  const pickColour = (colour: CrossColour) => {
    if (!choosing || !inspecting || scramble === null) return;
    if (!inPlay.includes(colour)) return;
    const target = scramble;
    app.activity.note("drillAttempts");
    quietCancel.current = true;
    cancel();
    setChoice({ scramble: target, pick: colour, lengths: null });
    void crossClient
      .lengths(target, inPlay)
      .then((lengths) =>
        setChoice((current) =>
          current?.scramble === target ? { ...current, lengths } : current,
        ),
      );
    nextScramble();
  };
  const pickRef = useRef(pickColour);
  pickRef.current = pickColour;
  useLayoutEffect(() => {
    if (!choosing || !inspecting) return;
    const keys: Record<string, CrossColour> = {
      KeyW: "white",
      KeyY: "yellow",
      KeyG: "green",
      KeyB: "blue",
      KeyR: "red",
      KeyO: "orange",
    };
    const press = (event: KeyboardEvent) => {
      const colour = keys[event.code];
      if (!colour || event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) pickRef.current(colour);
    };
    window.addEventListener("keydown", press, { capture: true });
    return () =>
      window.removeEventListener("keydown", press, { capture: true });
  }, [choosing, inspecting]);
  // The lengths are counted while the scramble waits, so the answer is there at the pick.
  useEffect(() => {
    if (choosing && scramble !== null)
      void crossClient.lengths(scramble, inPlay);
  }, [choosing, scramble, inPlay, crossClient]);
  // A press that starts a solve brings back the newest: the live scramble is the one timed.
  // With inspection on, that is already the press its release will start inspection with.
  const settledPhase =
    !inspecting &&
    state.holdStartedAt === null &&
    (state.phase === "idle" || state.phase === "stopped");
  useEffect(() => {
    if (!settledPhase && view.browsing) void app.live();
  }, [settledPhase, view.browsing, app]);
  // The places a quick hand passed over get their scrambles while it rests, so the way back
  // is at once; none is begun during an attempt.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each scramble shown is a hand at work.
  useEffect(() => {
    if (!settledPhase) return;
    const fill = () => {
      if (!underWay.current() && !document.hidden)
        history.fill().then(
          (more) => more && fill(),
          () => {},
        );
    };
    const wait = setTimeout(fill, 200);
    return () => clearTimeout(wait);
  }, [prepared, settledPhase, history]);
  const editable = dbKind === "persistent" || dbKind === "memory";

  const passing = useRef(0);
  /**
   * A solve opened over the live timer is picked just before its window is there, and let
   * go just after it has gone, later still behind a write: its scramble never stands on the
   * timer in between, where a hold would begin on it and time the live one.
   */
  const pass = useCallback((going: Promise<unknown>) => {
    passing.current++;
    void going.finally(() => {
      passing.current--;
    });
  }, []);
  // A solve's or an average's window opens once storage has answered, and storage writes
  // what is waiting first. Until then an Escape, a start of the timer, another window or
  // another screen is the person's no to it, as with a sheet whose code is still loading:
  // it does not come up over what they did instead.
  const [coming, setComing] = useState<"solve" | "average" | null>(null);
  /** The solve asked for while a window goes: it opens once that one has gone. */
  const afterWindow = useRef<(() => void) | null>(null);
  /**
   * What was asked for last. It stands until its window is drawn: a press between the
   * answer and the draw is one more press for the same window, not for a second one.
   * `shows` is the solve it puts on show, `back` the one that stood there (null: live).
   */
  const asked = useRef<{
    shows: string | null;
    back: string | null;
    answered: boolean;
  } | null>(null);
  /** The timer as it stood before a solve still on its way was put on show. */
  const putBack = useCallback(
    (ask: { shows: string | null; back: string | null }) => {
      if (ask.shows === null) return;
      if (ask.back === null) pass(app.live());
      else void app.showSolve(ask.back);
    },
    [app, pass],
  );
  const whenRead = <T,>(
    name: "solve" | "average",
    shows: string | null,
    read: () => Promise<T>,
    /** False when no window comes of it. */
    open: (value: T) => boolean,
  ) => {
    const last = asked.current;
    if (last?.answered) return;
    // Asked for in place of a solve still on its way: that one leaves the timer first.
    if (last && shows === null) putBack(last);
    const ask = {
      shows,
      back: last?.shows ? last.back : (stageSolve?.id ?? null),
      answered: false,
    };
    asked.current = ask;
    setComing(name);
    const over = () => {
      asked.current = null;
      setComing(null);
    };
    void read().then(
      (value) => {
        if (asked.current !== ask) return;
        over();
        if (open(value)) asked.current ??= { ...ask, answered: true };
      },
      (error) => {
        if (asked.current === ask) over();
        throw error;
      },
    );
  };
  const refuseComing = useCallback(() => {
    const ask = asked.current;
    if (!ask || ask.answered) return;
    asked.current = null;
    setComing(null);
    solveScroll.current = undefined;
    putBack(ask);
  }, [putBack]);
  useLayoutEffect(() => {
    if (
      coming !== null &&
      // Asleep, not covered: on the way back to the timer its keys are its own already.
      (!settledPhase || modal !== null || zoom === "open" || asleep)
    )
      refuseComing();
  }, [coming, settledPhase, modal, zoom, asleep, refuseComing]);
  // Drawn, or taken away again before it was.
  useLayoutEffect(() => {
    if (coming === null && asked.current?.answered) asked.current = null;
  });
  const reloadSafe =
    !covered &&
    !asleep &&
    !syncBusy &&
    !view.repeat &&
    settledPhase &&
    modal === null &&
    zoom === null &&
    !statPicker &&
    commenting === null &&
    measuredMs === undefined;
  // Desktop: however the app is quit, a running clock stops at that moment, as a press
  // would stop it, and the app ends once the solve is written (desktop-quit.ts).
  const { stopForQuit } = timer;
  useEffect(
    () =>
      followDesktopQuit(async () => {
        stopForQuit();
        // What cannot be written waits in the journal for the next start.
        await app.flushPending().catch(() => {});
      }),
    [app, stopForQuit],
  );
  // Fixtures for the eyes: a past solve on show, or the comment field open.
  const seeded = useRef(false);
  const seedRows = view.rows.length;
  useEffect(() => {
    if (!seed || seeded.current || !editable || seedRows === 0) return;
    if (seed.state === "browsing") {
      seeded.current = true;
      void (async () => {
        for (let step = 0; step < 4; step++) await app.browse(-1);
      })();
    } else if (seed.state === "repeat" || seed.state === "repeat-long") {
      seeded.current = true;
      void (async () => {
        for (let step = 0; step < 3; step++) await app.browse(-1);
        await app.repeat();
      })();
    } else if (
      seed.state === "solve-window" ||
      seed.state === "recon" ||
      seed.state === "clean-solve" ||
      seed.state.startsWith("recon-")
    ) {
      // The solve four lines back (a +2 with a comment), open in its window; a `recon-`
      // state opens it as the reconstruction editor.
      seeded.current = true;
      void (async () => {
        const id = app.view.rows[4]?.solve.id;
        if (!id) return;
        await app.showSolve(id);
        solveEditing.current = seed.state.startsWith("recon-");
        setSolveFrom("live");
        setModal("solve");
      })();
    } else if (seed.state === "comment") {
      seeded.current = true;
      setCommenting(app.view.rows[0]?.solve ?? null);
    } else if (seed.state === "selection" || seed.state === "move") {
      // Three lines picked with Shift+↑ from the third newest.
      seeded.current = true;
      void (async () => {
        await app.browse(-1);
        await app.browse(-1);
        await app.extend(-1);
        await app.extend(-1);
      })();
    }
  }, [seed, editable, seedRows, app, setModal]);
  const pictureAvailable =
    dbKind !== undefined &&
    view.settings.picture &&
    scramble !== null &&
    pictureSupport(event) === "flat" &&
    state.phase !== "ready" &&
    state.phase !== "running";
  const pictureCanOpen =
    pictureAvailable &&
    modal === null &&
    !inspecting &&
    (state.phase === "idle" || state.phase === "stopped");

  // Today's count starts again at local midnight, and when the tab comes back.
  // The screen stays on while the app shows: a solve or a drill is not touched for a while.
  const awake = view.settings.awake;
  useEffect(
    () => (awake ? keepAwake(wakeLockHost(), document) : undefined),
    [awake],
  );
  const showToday = view.settings.today;
  useEffect(() => {
    if (!showToday) return;
    let timeout: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timeout);
      const midnight = new Date().setHours(24, 0, 0, 0);
      timeout = setTimeout(
        () => {
          void app.refreshDay();
          schedule();
        },
        midnight - Date.now() + 1000,
      );
    };
    const visible = () => {
      if (document.visibilityState !== "visible") return;
      void app.refreshDay();
      schedule();
    };
    schedule();
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [app, showToday]);
  const pictureEvent = useRef(event);
  useLayoutEffect(() => {
    if (!pictureAvailable || pictureEvent.current !== event) closePictureNow();
    pictureEvent.current = event;
  }, [pictureAvailable, event, closePictureNow]);
  useLayoutEffect(() => {
    const keydown = (key: KeyboardEvent) => {
      // Open only: on its way back the picture takes no key, they are the timer's.
      if (zoom !== "open" || key.defaultPrevented || key.repeat) return;
      const hide = editable && actionKey(view.keymap, "zoom.hide", key);
      if (!hide && !actionKey(view.keymap, "zoom.close", key)) return;
      key.preventDefault();
      key.stopImmediatePropagation();
      if (hide) {
        closePictureNow();
        void app.setSetting("picture", false);
      } else {
        restorePictureFocus.current = key.key === "Escape";
        closePicture();
      }
    };
    const click = (input: MouseEvent) => {
      if (zoom !== "open") return;
      input.preventDefault();
      input.stopImmediatePropagation();
      closePicture();
    };
    window.addEventListener("keydown", keydown, true);
    window.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("keydown", keydown, true);
      window.removeEventListener("click", click, true);
    };
  }, [zoom, app, editable, view.keymap, closePicture, closePictureNow]);
  const newestSolve = view.newest?.solve;
  // A past solve on show (↑ ↓, or picked in the file) takes every edit; else the newest.
  const shownSolve = view.shown?.solve;
  // What the timer itself shows of a past solve: nothing while that solve is only open
  // in its window over the live timer.
  const peeking =
    passing.current > 0 ||
    modal === "history" ||
    (modal === "solve" && solveFrom === "live") ||
    (modal === "average" && averagePeek);
  const stageSolve = peeking ? undefined : shownSolve;
  // R: the attempt on show takes the edits, and the timer its root's scramble.
  const repeat = view.repeat;
  // Its window has gone and the timer is live to the eye, but the way back waits behind a
  // write: the keys answer the newest already.
  const returning = passing.current > 0 && modal === null && coming === null;
  const target =
    repeat?.shown ?? (returning ? undefined : shownSolve) ?? newestSolve;
  // After a solve, each colour in play's shortest cross on its scramble: always with an
  // assigned colour, else while X has asked for it. Counted in a worker, so the result
  // never waits for it.
  const [crossAsked, setCrossAsked] = useState(false);
  const lineSolve =
    event === "333" && (crossAssigned || crossAsked)
      ? (repeat?.shown ?? stageSolve ?? newestSolve)
      : undefined;
  // With an assigned colour, the colours in play (and the solve's own, if it has left
  // play); with Any, X asks about every colour: which would have been the shortest.
  const lineColours = useMemo(
    () =>
      !crossAssigned
        ? CROSS_COLOURS
        : lineSolve?.crossColour && !inPlay.includes(lineSolve.crossColour)
          ? [...inPlay, lineSolve.crossColour]
          : inPlay,
    [crossAssigned, inPlay, lineSolve?.crossColour],
  );
  const [crossLengths, setCrossLengths] = useState<{
    key: string;
    lengths: CrossLengths | null;
  }>();
  const lineKey = lineSolve
    ? `${lineColours.join(",")}\n${lineSolve.scramble}`
    : null;
  useEffect(() => {
    if (!lineSolve || lineKey === null) return;
    let stale = false;
    void crossClient
      .lengths(lineSolve.scramble, lineColours)
      .then((lengths) => {
        if (!stale) setCrossLengths({ key: lineKey, lengths });
      });
    return () => {
      stale = true;
    };
  }, [crossClient, lineSolve, lineKey, lineColours]);
  const crossLine: CrossLine | null = !lineSolve
    ? null
    : crossLengths?.key !== lineKey
      ? {
          lengths: lineColours.map((colour) => ({ colour, length: 0 })),
          own: null,
          shortest: 0,
          pending: true,
        }
      : crossLengths.lengths
        ? (() => {
            const lengths = lineColours.flatMap((colour) => {
              const length = crossLengths.lengths?.[colour];
              return length === undefined ? [] : [{ colour, length }];
            });
            return {
              lengths,
              own: lineSolve.crossColour ?? null,
              shortest: Math.min(...lengths.map(({ length }) => length)),
            };
          })()
        : null;
  const openSolve = (
    id: string,
    opener?: HTMLElement | null,
    byPointer = false,
    editing = false,
    keepOpener = false,
  ) => {
    if (!editable || !settledPhase || repeat) return;
    if (windowGoing)
      afterWindow.current = () =>
        openSolveNow.current(id, opener, byPointer, editing, keepOpener);
    if (modal !== null || asked.current?.answered) return;
    // A held Enter presses its line again and again: the solve is on its way already.
    if (asked.current?.shows === id) {
      solveEditing.current ||= editing;
      return;
    }
    if (asked.current) solveScroll.current = undefined;
    solveKeepOpener.current = keepOpener;
    const from =
      stageSolve && !(asked.current?.shows && asked.current.back === null)
        ? "browsing"
        : "live";
    solveOpener.current = opener ?? null;
    solveByPointer.current = byPointer;
    solveEditing.current = editing;
    repeating.current = false;
    void warmAverage();
    whenRead(
      "solve",
      id,
      () => {
        const going = app.showSolve(id);
        if (from === "live") pass(going);
        return going;
      },
      () => {
        setSolveFrom(from);
        // A pressed line gave the keys back to the timer already; they return there.
        openDialog(
          "solve",
          (byPointer ? timerPage.current : opener) ?? undefined,
        );
        return true;
      },
    );
  };
  // A reconstruction of the person's own scramble becomes a solve of the session of its
  // cube (the open one when it is that cube), and opens in its window once it is stored.
  const ownSaved = useRef<string | null>(null);
  const saveOwn = async (draft: OwnDraft) => {
    const before = app.view.current;
    const { size } = ownState(draft, before?.event);
    if (sessionSize(before?.event) !== size) {
      const cube = CUBES[size] ?? "333";
      await app.openEvent(cube, eventInfo(cube).label);
    }
    const into = app.view.current;
    if (!into) throw new Error("No session to save into");
    const solve = ownSolve(draft, into, Date.now());
    await app.add(solve);
    ownSaved.current = solve.id;
    if (into.id !== before?.id) setNotice(words.own.added(into.name));
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once the own window has gone.
  useEffect(() => {
    const id = ownSaved.current;
    if (modal !== null || id === null) return;
    ownSaved.current = null;
    openSolve(id);
  }, [modal]);
  // The F2L cases in Mine, for the exercise of an F2L mark, read as a solve's window opens.
  useEffect(() => {
    if ((modal !== "solve" && modal !== "history") || !view.settings.algorithms)
      return;
    let stale = false;
    void import("./weak/open")
      .then(({ f2lMine }) => f2lMine(app))
      .then((counts) => {
        if (!stale) setPracticeMine(counts);
      });
    return () => {
      stale = true;
    };
  }, [modal, app, view.settings.algorithms]);
  // Back from the exercise to the timer (its way back, Escape or the browser's Back, as
  // the address change decided): the solve's window again, where it stood.
  const openSolveNow = useRef(openSolve);
  openSolveNow.current = openSolve;
  // Anything that takes the place meanwhile is the person's no to it.
  const placeTaken = covering || commenting !== null || asleep || !settledPhase;
  // biome-ignore lint/correctness/useExhaustiveDependencies: another window or session, too.
  useLayoutEffect(() => {
    const open = afterWindow.current;
    afterWindow.current = null;
    if (modal === null && !placeTaken) open?.();
  }, [modal, placeTaken, sessionId]);
  useEffect(() => {
    if (covered) return;
    const back = takeComingBack();
    if (!back) return;
    solveScroll.current = back.scroll;
    openSolveNow.current(back.id);
  }, [covered]);
  const practice: Practice | undefined =
    editable && view.settings.algorithms
      ? {
          mine: practiceMine,
          named: namedCase,
          onOpen: (exercise, solve, scroll) => {
            notePractised({
              ...solve,
              scroll,
              trainer: trainerOf(exercise.route),
            });
            void import("./weak/open").then(({ openExercise }) =>
              openExercise(app, exercise),
            );
          },
        }
      : undefined;
  // The solve whose window the F2L cases were opened from.
  const casesShown = view.shown ?? view.newest;
  const casesFor = casesShown
    ? { id: casesShown.solve.id, no: casesShown.no }
    : null;
  // `Which case?` from a solve's window: the cases go back to that window, where it stood.
  const backFromCases = () => {
    solveScroll.current = casesFrom.current ?? undefined;
    casesFrom.current = null;
    solveOpener.current = null;
    solveEditing.current = false;
    setSolveKey((key) => key + 1);
    setModal("solve");
  };
  const closeSolve = (id: string | undefined) => {
    solveScroll.current = undefined;
    // It faded under the average that took its place, which is open already.
    if (solveGoing.current) {
      solveGoing.current = false;
      setSolveOut(false);
      return;
    }
    // Focus goes back to the card of the solve the window ended on, when it is drawn.
    // Space there is still the timer's: after Esc it starts the next attempt and picks
    // nothing (owner, 2026-12-02). From a press on a figure, the keys go to the timer.
    const line =
      id && !solveByPointer.current && !solveKeepOpener.current
        ? cardOf(id)
        : null;
    // An attempt begun as the window went has the focus on the timer already.
    if (repeating.current || !settledPhase) dialogOpener.current = null;
    if (!repeating.current) {
      if (line && settledPhase) dialogOpener.current = line;
      if (solveFrom === "live") pass(app.live());
    }
    repeating.current = false;
    solveOpener.current = null;
    setSolveLeaving(false);
    closeDialog();
  };
  const openAverage = (
    name: StatId,
    best: boolean,
    opener: HTMLElement | null,
    byPointer = false,
  ) => {
    if (!target || !editable || !settledPhase || !parseStat(name)) return;
    // A window is open, or its answer is there and it is being drawn.
    if (modal !== null || asked.current?.answered) return;
    const solve = target;
    const live = !stageSolve;
    // The window opens once its solves are read. A press on the page before then met no
    // window and is the person's no to it: the window does not come up over that press
    // after all, which would leave it doing nothing (monkey seed 1001 step 291).
    const refuse = (down: PointerEvent) => {
      if (down.button === 0) refuseComing();
    };
    document.addEventListener("pointerdown", refuse, true);
    whenRead(
      "average",
      null,
      () =>
        app
          .averageWindow(solve, name, best)
          .finally(() =>
            document.removeEventListener("pointerdown", refuse, true),
          ),
      ({ solves, endNo }) => {
        if (solves.length === 0) {
          unavailable(words.averageDetail.unavailable);
          return false;
        }
        averageBack.current = false;
        averageOpener.current = opener;
        setAveragePeek(live);
        setAverage({
          name,
          best,
          solve,
          solves,
          endNo,
          // The session's average now: the next solve finishes the next one.
          next: !best && !repeat && solve.id === newestSolve?.id,
        });
        // A pressed row gave the keys back to the timer already; they return there.
        openDialog(
          "average",
          (byPointer ? timerPage.current : opener) ?? undefined,
        );
        return true;
      },
    );
  };
  // The fade can finish and clear solveGoing before React commits the removal.
  // Always give the returning window a fresh shell: the old one ignores Escape
  // once it has started leaving, even if it is still mounted.
  const restoreSolveWindow = () => {
    solveGoing.current = false;
    setSolveOut(false);
    setSolveKey((key) => key + 1);
    averageBack.current = false;
    solveOpener.current = null;
    solveEditing.current = false;
    setModal("solve");
  };
  const backToHistory = () => {
    setHistoryUnder(false);
    setModal("history");
  };
  const backToSolve = () => {
    averageGoing.current = true;
    setAverageOut(true);
    if (historyUnder) {
      backToHistory();
      return;
    }
    restoreSolveWindow();
  };
  const closeAverage = (again = false) => {
    // It faded under the solve's window it went back to, which is open already.
    if (averageGoing.current) {
      averageGoing.current = false;
      setAverageOut(false);
      return;
    }
    setSolveLeaving(false);
    if (historyUnder) {
      setAverage(null);
      backToHistory();
      return;
    }
    // A second Escape while it went back: the solve's window it came from closes too.
    if (again && averageBack.current && modal === "average") {
      averageBack.current = false;
      solveOpener.current = null;
      solveEditing.current = false;
      if (solveFrom === "live") {
        // The file goes back to the newest first: its stop moving after the focus came
        // back would take the focus along to a line Space then presses.
        void app.live().then(() => closeNow.current());
        return;
      }
    }
    if (averageBack.current && modal === "average") {
      setAverage(null);
      restoreSolveWindow();
      return;
    }
    closeDialog();
  };
  /**
   * An average pressed in a solve's window. The average's window opens at once, from the
   * figure pressed, as the solve's fades under it: one move, no empty frame (DESIGN.md
   * section 8). From the list of past solves (`own` false) the list stays under it with
   * that solve open, and the way back is there.
   */
  const averageOf =
    (own: boolean) => async (name: "ao5" | "ao12", solve: Solve) => {
      const [{ solves, endNo }] = await Promise.all([
        app.averageWindow(solve, name, false),
        warmAverage(),
      ]);
      if (solves.length === 0) return null;
      return (from: HTMLElement) => {
        // As in restoreSolveWindow, the previous shell may still be mounted.
        averageGoing.current = false;
        setAverageOut(false);
        setAverageKey((key) => key + 1);
        if (own) {
          solveGoing.current = true;
          setSolveOut(true);
        } else setHistoryUnder(true);
        averageBack.current = own;
        averageOpener.current = from;
        solveOpener.current = null;
        setSolveLeaving(false);
        setAveragePeek(!own || solveFrom === "live");
        setAverage({ name, best: false, solve, solves, endNo });
        setModal("average");
      };
    };
  /** The totals' `best`: the session's best single, in the solve window. */
  const openBest = (opener: HTMLElement, byPointer: boolean) => {
    if (repeat) return;
    whenRead(
      "solve",
      null,
      () => app.bestSolve(),
      (solve) => {
        if (solve) openSolve(solve.id, opener, byPointer, false, true);
        // The solve is asked for in its turn.
        return false;
      },
    );
  };
  const shownScramble =
    repeat?.root.scramble ?? stageSolve?.scramble ?? scramble;
  const canStepScramble =
    settledPhase && zoom === null && measuredMs === undefined;
  // The part read last of a long scramble: back there while the same scramble stands.
  const readingPlace = useRef<{ scramble: string; at: number } | null>(null);
  // The cross (or xcross) of a cross drill, shown on request beside the live scramble.
  const solveKind =
    drill?.kind === "easy-xcross"
      ? "xcross"
      : drill?.kind === "easy-cross" || drill?.kind === "cross-solved"
        ? "cross"
        : null;
  const [solution, setSolution] = useState<{
    scramble: string;
    state: "searching" | "found" | "none" | "failed";
    moves?: string[];
    pair?: string[];
  } | null>(null);
  const solutionSearch = useRef(0);
  const solutionFor = solution?.scramble === scramble ? solution : null;
  // A search still running when the scramble changes is ended.
  useEffect(() => {
    if (solution && solution.scramble !== scramble) {
      if (solution.state === "searching")
        trainer.reset(++trainerSequence.current);
      solutionSearch.current++;
      setSolution(null);
    }
  }, [solution, scramble, trainer]);
  const solverTimeout =
    import.meta.env.VITE_TEST_HOOKS === "1"
      ? Number(
          new URLSearchParams(location.search).get("solver-timeout") ?? 10_000,
        )
      : 10_000;
  const findSolution = () => {
    if (!solveKind || !drill || !("face" in drill) || scramble === null) return;
    const target = scramble;
    const search = ++solutionSearch.current;
    setSolution({ scramble: target, state: "searching" });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), solverTimeout);
    });
    void Promise.race([
      trainer.requestSolution(
        target,
        crossColour ? faceOfCrossColour(crossColour) : drill.face,
        solveKind,
        ++trainerSequence.current,
      ),
      late,
    ]).then(
      (found) => {
        clearTimeout(timer);
        if (search !== solutionSearch.current) return;
        if (found === "late") {
          // Too long: the search ends, so the next one starts on a fresh worker.
          trainer.reset(++trainerSequence.current);
          setSolution({ scramble: target, state: "failed" });
        } else if (found === null)
          setSolution({ scramble: target, state: "none" });
        else
          setSolution({
            scramble: target,
            state: "found",
            moves: found.moves,
            ...(found.pair ? { pair: found.pair } : {}),
          });
      },
      () => {
        clearTimeout(timer);
        if (search === solutionSearch.current)
          setSolution({ scramble: target, state: "failed" });
      },
    );
  };
  const toggleSolution = () => {
    if (!solveKind) {
      if (event === "333") unavailable(words.cross.solutionDrill);
      return;
    }
    if (!settledPhase || shownScramble !== scramble) return;
    if (solutionFor) {
      if (solutionFor.state === "searching")
        trainer.reset(++trainerSequence.current);
      solutionSearch.current++;
      setSolution(null);
    } else findSolution();
  };
  const hasTextSelection = () => window.getSelection()?.isCollapsed === false;
  const unavailable = (reason: string) =>
    setFeedback({ reason, key: performance.now() });
  /** + and −: the part with the focus, else under the pointer, one step (DESIGN §8). */
  const resize = (delta: -1 | 1) => {
    if (!editable) return;
    const focused = document.activeElement;
    const part = sizeTarget(
      focused && focused !== timerPage.current ? partOf(focused) : null,
      hoveredPart.current,
    );
    if (!part) {
      unavailable(words.sizes.where);
      return;
    }
    // Quick presses build on the last asked-for sizes, not on the last saved ones.
    const current = pendingSizes.current ?? view.settings.sizes;
    const next = stepSize(part, delta, current);
    if (next !== current) {
      pendingSizes.current = next;
      // Kept until the view shows it (below): a save can settle before the next render,
      // and a press in between must not build on the older sizes.
      void app.setSetting("sizes", next).catch(() => {
        if (pendingSizes.current === next) pendingSizes.current = null;
      });
    }
    setNotice(words.sizes.note(words.sizes.part[part], next[part]));
  };
  /** ↑ ↓ while repeating: the attempt before or after the one on show. */
  const stepAttempt = (by: -1 | 1) => {
    if (!repeat) return;
    const at = repeat.attempts.findIndex(({ id }) => id === repeat.shown.id);
    const next = repeat.attempts[at + by];
    if (next) void app.showAttempt(next.id);
    else unavailable(by < 0 ? words.repeat.first : words.repeat.last);
  };
  const navigateScramble = (direction: -1 | 1) => {
    // The timer itself is asked, not the last drawing: a quick swipe lets go before the
    // end of the hold its touch began is drawn, and was lost.
    const taken =
      !underWay.current() && zoom === null && measuredMs === undefined;
    traceScramble("press", direction, taken ? "taken" : "refused");
    if (!taken) return;
    // ← → leave the repeated scramble for the one that was waiting.
    if (repeat) {
      void app.leaveRepeat();
      return;
    }
    if (view.browsing) void app.live();
    if (!stepScramble(direction, true)) unavailable(words.noEarlierScramble);
  };

  // ---- touch gestures (DESIGN.md section 18a) ----
  // A gesture acts only between solves, and not in the moments after a stop, when the
  // second hand may still be coming down on the screen.
  const stoppedAt = useRef(Number.NEGATIVE_INFINITY);
  useEffect(() => {
    if (state.phase === "stopped") stoppedAt.current = performance.now();
  }, [state.phase]);
  const gestureReady = () =>
    settledPhase &&
    modal === null &&
    zoom === null &&
    !statPicker &&
    commenting === null &&
    performance.now() - stoppedAt.current > SWIPE_AFTER_STOP_MS;
  // A finger can reach this screen (a phone, a tablet, a laptop with a touch screen).
  const touches =
    typeof navigator !== "undefined" && navigator.maxTouchPoints > 0;
  const learned = learnGesture;
  // For the parts that bind their own gestures (the session name, the file's lines).
  const readyNow = useRef(gestureReady);
  readyNow.current = gestureReady;
  const gesturesReady = useCallback(() => readyNow.current(), []);
  const timePenalty = target ? hasTimePenalty(target.event) : false;
  const phone = useSyncExternalStore(watchTouchPhone, isTouchPhone);
  usePhoneTimeLayout(timerPage, phone);
  // In a narrow window and on a tablet the foot's messages stand apart from its row.
  const apart = useFootApart(phone);
  const [footStanding, setFootStanding] = useState<string | null>(null);
  useFootMessages(timerPage, apart, setFootStanding);
  usePhoneCommentBar(timerPage, phone && commenting !== null);
  const openComment = useCallback((solve: Solve) => {
    // iOS needs the input focused synchronously in the finger's release or tap.
    flushSync(() => setCommenting(solve));
  }, []);
  // On a phone a delete or a penalty, by swipe or by tap, says what it did with Undo
  // beside it for 6 s in the message place over the status row: the desktop's Undo in the
  // actions column is not on a phone's screen (DESIGN.md section 18b).
  const offer = view.undoOffer;
  const offeredAt = offer?.at;
  const [expiredOffer, setExpiredOffer] = useState<number>();
  useEffect(() => {
    if (!phone || offeredAt === undefined) return;
    const timeout = setTimeout(
      () => setExpiredOffer(offeredAt),
      Math.max(0, offeredAt + 6000 - performance.now()),
    );
    return () => clearTimeout(timeout);
  }, [offeredAt, phone]);
  const undoOffer =
    phone &&
    offer !== undefined &&
    offer.at !== expiredOffer &&
    performance.now() - offer.at < 6000
      ? offer
      : undefined;
  const undoDelete = undoOffer !== undefined;
  // The offer leaves as it came, with a short move: it stays drawn while it goes.
  const [leavingOffer, setLeavingOffer] = useState<typeof offer>();
  const standingOffer = useRef(undoOffer);
  const undoOfferAt = undoOffer?.at;
  // biome-ignore lint/correctness/useExhaustiveDependencies: one offer is one `at`.
  useEffect(() => {
    if (undoOffer) {
      standingOffer.current = undoOffer;
      setLeavingOffer(undefined);
      return;
    }
    const gone = standingOffer.current;
    standingOffer.current = undefined;
    if (!gone) return;
    setLeavingOffer(gone);
    const timeout = setTimeout(() => setLeavingOffer(undefined), 220);
    return () => clearTimeout(timeout);
  }, [undoOfferAt]);
  const drawnOffer = undoOffer ?? leavingOffer;
  useSwipe(timerPage, {
    slideOnCommit: phone,
    config: {
      ...DEFAULT_SWIPE,
      directions: [
        "left",
        "down",
        ...(timePenalty ? (["right"] as const) : []),
        ...(phone ? (["up"] as const) : []),
      ],
    },
    // The time and the row it stands in: a short result is narrow, and a finger starting
    // beside it on the ground means the time all the same.
    subject: (element, at) => {
      const time = timerPage.current?.querySelector<HTMLElement>(
        ':scope > output[data-part="time"]',
      );
      if (!time) return null;
      if (time.contains(element)) return time;
      if (element !== timerPage.current) return null;
      const box = time.getBoundingClientRect();
      return at.y >= box.top - 16 && at.y <= box.bottom + 16 ? time : null;
    },
    enabled: () =>
      gestureReady() && editable && !!target && view.selected.size === 0,
    limits: (at) => {
      const room = {
        up: Infinity,
        down: Infinity,
        left: Infinity,
        right: Infinity,
      };
      const leave = (direction: keyof typeof room, gap: number) => {
        // Ignore parts on the other side. Leave eight pixels clear, and
        // keep the time still if there isn't room for even a small dip.
        if (gap <= -at.height / 2) return;
        room[direction] = Math.min(room[direction], gap < 12 ? 0 : gap - 8);
      };
      const neighbours = timerPage.current?.querySelectorAll<HTMLElement>(
        ':scope > :is([data-part="scramble"], [data-part="scramble-picture"], [data-part="time-under"], [data-part="stats"], [data-part="file"], [data-part="focus-history"], [data-part="hand-keys"], [data-part="message-place"], footer)',
      );
      for (const part of neighbours ?? []) {
        const box = part.getBoundingClientRect();
        if (box.width < 2 || box.height < 2) continue;
        if (box.left < at.right && box.right > at.left) {
          leave("up", at.top - box.bottom);
          leave("down", box.top - at.bottom);
        }
        if (box.top < at.bottom && box.bottom > at.top) {
          leave("left", at.left - box.right);
          leave("right", box.left - at.right);
        }
      }
      return room;
    },
    word: (direction) => {
      if (direction === "up") return words.comment;
      if (direction === "left") return words.deleteSolve;
      if (direction === "right")
        return target?.plus2 ? words.penaltyOk : words.penaltyPlus2;
      return target?.dnf ? words.penaltyOk : words.penaltyDnf;
    },
    tone: (direction) => {
      if (direction === "up") return undefined;
      return direction === "right" ? "warn" : "error";
    },
    onCommit: (direction) => {
      if (!target) return;
      learned(`time-${direction}`);
      if (direction === "up") {
        openComment(target);
        return;
      }
      return direction === "left"
        ? app.deleteSolve(target)
        : app.penalty(target, direction === "right" ? "plus2" : "dnf");
    },
  });
  // Back leaves a repeated scramble or a past solve on show, else steps back.
  const canStepBackScramble =
    !!repeat || view.browsing || history.canStepBackIn(historyKey);
  useSwipe(timerPage, {
    // No word: the scramble's own steps under it say which way (design/gestures.css).
    turnOnCommit: true,
    config: {
      ...DEFAULT_SWIPE,
      directions: [
        "left",
        ...(canStepBackScramble ? (["right"] as const) : []),
      ],
    },
    subject: (element) =>
      element.closest<HTMLElement>('main > [data-part="scramble"]'),
    // The moves travel; the steps under them stay where a finger finds them.
    travels: (line) =>
      line.querySelector<HTMLElement>(':scope > [data-part="scramble-moves"]'),
    enabled: () => gestureReady() && canStepScramble,
    onCommit: (direction) => {
      navigateScramble(direction === "left" ? 1 : -1);
      learned("scramble");
    },
  });
  // After a stop, once the result has been seen: at most one quiet line naming a gesture
  // that works here, with the part showing the way once.
  const [hint, setHint] = useState<GestureId | null>(null);
  const solvesSinceHint = useRef(0);
  const lastPhase = useRef(state.phase);
  const hintContext = useRef({
    ready: gestureReady,
    available: [] as GestureId[],
  });
  hintContext.current = {
    ready: gestureReady,
    available: [
      ...(editable && target
        ? ([
            ...(timePenalty ? (["time-right"] as const) : []),
            "time-down",
            "time-left",
            ...(phone ? (["time-up"] as const) : []),
          ] as GestureId[])
        : []),
      ...(canStepScramble ? (["scramble"] as const) : []),
      ...(editable && view.settings.layout !== "focus" && view.rows.length > 1
        ? (["row-left"] as const)
        : []),
      ...(listed(view.sessions, view.current?.id).length > 1
        ? (["session"] as const)
        : []),
    ],
  };
  useEffect(() => {
    const before = lastPhase.current;
    lastPhase.current = state.phase;
    if (state.phase === "running") setHint(null);
    if (before === "running" && state.phase === "stopped")
      solvesSinceHint.current += 1;
    if (!(before === "stopped" && state.phase === "idle")) return;
    if (!isTouchScreen()) return;
    const timeout = setTimeout(() => {
      const { ready, available } = hintContext.current;
      if (!ready()) return;
      const id = takeHint(available, solvesSinceHint.current);
      if (!id) return;
      solvesSinceHint.current = 0;
      setHint(id);
    }, 900);
    return () => clearTimeout(timeout);
  }, [state.phase]);
  // The hint goes when its moment has passed: a new attempt, a sheet, or after a while.
  useEffect(() => {
    if (hint === null) return;
    if (!settledPhase || modal !== null) {
      setHint(null);
      return;
    }
    const timeout = setTimeout(() => setHint(null), 6000);
    return () => clearTimeout(timeout);
  }, [hint, settledPhase, modal]);
  useEffect(() => {
    if (hint === null) return;
    const page = timerPage.current;
    const [selector, direction] =
      hint === "scramble"
        ? ['[data-part="scramble"]', "left"]
        : hint === "row-left"
          ? ['[data-part="solves"] > li[data-newest]', "left"]
          : hint === "session"
            ? ['[data-action="session-switch"]', "left"]
            : ['output[data-part="time"]', hint.slice("time-".length)];
    return nudge(page?.querySelector(selector), direction);
  }, [hint]);
  // Everything before the solve goes to a new session named by its last day.
  const splitBefore = useCallback(
    (pivotId: string) =>
      void app
        .splitBefore(pivotId, (last, session) =>
          words.splitName(session.name, last.startedAt),
        )
        .then((result) => {
          if ("into" in result)
            setNotice(words.splitDone(result.moved, result.into.name));
          else if (result.error === "first")
            setFeedback({ reason: words.noEarlier, key: performance.now() });
          else if (result.error !== "nothing")
            setNotice(words.notSplit[result.error]);
        }),
    [app, words],
  );
  // [ ] and Alt+1–9 go through the list as it shows, the archived left out.
  const shownSessions = listed(view.sessions, sessionId);
  const goToSession = (index: number) => {
    const target = shownSessions[index];
    if (!target || !editable) return;
    if (target.id !== sessionId) setHeard(target.name);
    void app.selectSession(target.id);
  };
  const currentIndex = shownSessions.findIndex((item) => item.id === sessionId);
  // Read when a press has its turn, which may be after the one before it was written.
  const undoTurn = useRef<() => UndoTurn<NonNullable<typeof letGo>> | null>(
    () => null,
  );
  undoTurn.current = () =>
    editable
      ? {
          lost: lost?.solve.sessionId === session?.id ? lost : null,
          newestEditAt: app.newestEditAt,
          bringBack({ solve }) {
            setLost(null);
            setDiscarded(null);
            bringBack(solve);
            setHeard(words.spokenUndone);
          },
          undo: () =>
            app.undo().then((undone) => {
              if (undone) setHeard(words.spokenUndone);
            }),
        }
      : null;
  const [pressUndo] = useState(() => createUndoPress(() => undoTurn.current()));
  /** The last thing done, taken back: a solve let go by Escape too. */
  const undoLast = () => {
    if (!editable) return;
    // What was said of the edit goes with it.
    setNotice(null);
    pressUndo();
  };
  const handlers: Record<string, () => void> = {
    "solve.plus2": () => {
      if (!editable || !timerExposed()) return;
      if (!target) unavailable(words.noSolve);
      else if (hasTimePenalty(target.event)) void app.penalty(target, "plus2");
    },
    "solve.dnf": () => {
      if (!editable || !timerExposed()) return;
      if (!target) unavailable(words.noSolve);
      else void app.penalty(target, "dnf");
    },
    "solve.delete": () => {
      if (!editable || !timerExposed()) return;
      if (view.selected.size > 0) void app.deleteSelected();
      else if (!target) unavailable(words.noSolve);
      // A walk through the history by keys goes on to the solve before.
      else void app.deleteSolve(target, true);
    },
    "solve.move": () => {
      if (!editable || repeat) return;
      if (!target) unavailable(words.noSolve);
      else {
        setMoveOpen(true);
        openDialog("switch");
      }
    },
    "solve.split": () => {
      if (!editable || repeat) return;
      const [picked, ...more] = view.selected;
      const pivot = picked && more.length === 0 ? picked : target?.id;
      if (!pivot) unavailable(words.noSolve);
      else splitBefore(pivot);
    },
    "solve.selectEarlier": () => {
      if (!editable || repeat) return;
      if (!target) unavailable(words.noSolve);
      else
        void app.extend(-1).then((moved) => {
          if (!moved) unavailable(words.noEarlier);
        });
    },
    "solve.selectLater": () => {
      if (!editable || repeat) return;
      if (!target) unavailable(words.noSolve);
      else
        void app.extend(1).then((moved) => {
          if (!moved) unavailable(words.noLater);
        });
    },
    "solve.comment": () => {
      if (!editable) return;
      if (!target) unavailable(words.noSolve);
      else setCommenting(target);
    },
    ...Object.fromEntries(
      [...SOLVE_MARKS, "clear" as const].map((mark) => [
        `solve.mark.${mark}`,
        () => {
          if (!editable || repeat) return;
          if (!target) unavailable(words.noSolve);
          else {
            const next =
              mark === "clear" ? null : toggleMark(target.mark, mark);
            void app.setMark(target, next);
            setHeard(
              next
                ? `${words.mark.label}: ${words.mark.names[next]}`
                : words.spokenNoMistake,
            );
          }
        },
      ]),
    ),
    "solve.f2lCase": () => {
      if (editable && view.dbState) openDialog("f2l");
    },
    "solve.earlier": () => {
      if (!editable) return;
      if (repeat) stepAttempt(-1);
      else if (!target) unavailable(words.noSolve);
      else
        void app.browse(-1).then((moved) => {
          if (!moved) unavailable(words.noEarlier);
        });
    },
    "solve.later": () => {
      if (!editable) return;
      if (repeat) stepAttempt(1);
      else if (!target) unavailable(words.noSolve);
      else
        void app.browse(1).then((moved) => {
          if (!moved) unavailable(words.noLater);
        });
    },
    "solve.repeat": () => {
      if (!editable || repeat) return;
      if (!target) unavailable(words.noSolve);
      else {
        // A window still on its way gives way first, and so does what it put on show.
        refuseComing();
        void app.repeat();
      }
    },
    "solve.open": () => {
      if (!editable || repeat) return;
      if (!target) unavailable(words.noSolve);
      else openSolve(target.id, cardOf(target.id));
    },
    "session.history": () => {
      if (!editable) return;
      setHistoryStart("key");
      historyCard.current = null;
      openDialog("history");
    },
    "recon.own": () => {
      if (editable) openDialog("own");
    },
    "solve.reconstruct": () => {
      if (!editable || repeat) return;
      if (!target) unavailable(words.noSolve);
      else openSolve(target.id, cardOf(target.id), false, true);
    },
    undo: undoLast,
    "theme.system": () => {
      if (editable) void app.setSetting("theme", "system");
    },
    "theme.dark": () => {
      if (editable) void app.setSetting("theme", "dark");
    },
    "theme.light": () => {
      if (editable) void app.setSetting("theme", "light");
    },
    "theme.custom": () => {
      if (!editable) return;
      // With no custom theme yet, the editor in Settings makes one on the theme in view.
      if (view.customTheme) void app.setSetting("theme", "custom");
      else location.hash = "#/settings";
    },
    "size.larger": () => resize(1),
    "size.smaller": () => resize(-1),
    "size.reset": () => {
      if (!editable) return;
      pendingSizes.current = null;
      void app.setSetting("sizes", DEFAULT_SIZES);
      setNotice(words.sizes.resetDone);
    },
    "scramble.next": () => navigateScramble(1),
    "scramble.previous": () => navigateScramble(-1),
    "scramble.copy": async () => {
      if (!shownScramble) return;
      try {
        await navigator.clipboard.writeText(shownScramble);
        setNotice(words.scrambleCopied);
      } catch {
        setNotice(words.scrambleCopyFailed);
      }
    },
    // The solve on show (else the newest) as one line: its result, then its scramble.
    "solve.copy": async () => {
      if (!target) {
        unavailable(words.noSolve);
        return;
      }
      try {
        await navigator.clipboard.writeText(
          formatSolveLine(target, view.settings.precision),
        );
        setNotice(words.solveCopied);
      } catch {
        setNotice(words.solveCopyFailed);
      }
    },
    "average.inspect": () => {
      const stats = view.shown?.stats ?? view.stats;
      const name = selectedSlots(
        event,
        view.settings.statSlots,
        view.settings.layout,
      ).find((id) => parseStat(id) !== null && !Number.isNaN(stats[id] ?? NaN));
      if (name) openAverage(name, false, null);
      else unavailable(words.averageDetail.unavailable);
    },
    "picture.zoom": () => {
      if (pictureCanOpen) pictureButton.current?.click();
    },
    "drill.open": () => {
      if (editable && session && event === "333") openDialog("drills");
    },
    "drill.solution": toggleSolution,
    "cross.lengths": () => {
      if (event !== "333") return;
      if (crossAssigned) unavailable(words.cross.alwaysShown);
      else if (!target) unavailable(words.noSolve);
      else setCrossAsked((asked) => !asked);
    },
    "settings.open": () => {
      location.hash = "#/settings";
    },
    "picture.toggle": () => {
      if (editable) void app.setSetting("picture", !view.settings.picture);
    },
    "layout.lift": () => {
      if (editable) void app.setSetting("layout", "lift");
    },
    "layout.times": () => {
      if (editable) void app.setSetting("layout", "times");
    },
    "layout.focus": () => {
      if (editable) void app.setSetting("layout", "focus");
    },
    "record.toggle": () => {
      if (editable) void app.setSetting("recordCue", !view.settings.recordCue);
    },
    "session.switch": () => {
      if (!editable) return;
      setRenameOnOpen(false);
      openDialog("switch");
    },
    "session.rename": () => {
      if (!editable || !session) return;
      setRenameOnOpen(true);
      openDialog("switch");
    },
    "session.previous": () => goToSession(currentIndex - 1),
    "session.next": () => goToSession(currentIndex + 1),
    "inspection.toggle": () => {
      if (!session || !editable) return;
      const next = view.settings.inspection === "official" ? "off" : "official";
      void app.setSetting("inspection", next, session.id);
      setNotice(next === "off" ? words.inspectionOff : words.inspectionOn);
    },
    progress: () => {
      openStack(["#/progress"]);
    },
    today: () => {
      location.hash = "#/today";
    },
    competition: () => {
      location.hash = "#/competition";
    },
    help: () => openDialog("help"),
    palette: () => openDialog("palette"),
    tour: openTour,
    escape: () => {
      if (modal) closeDialog();
      else if (asked.current?.answered) {
        // Answered, and not drawn yet: it closes as it would on show.
        closeNow.current();
        putBack(asked.current);
      } else if (asked.current) refuseComing();
      else if (
        inspecting ||
        state.phase === "holding" ||
        state.phase === "ready"
      )
        cancel();
      else if (view.selected.size > 0) void app.clearSelection();
      else if (repeat) void app.leaveRepeat();
      else if (view.browsing) void app.live();
      else setNotice(null);
    },
  };
  for (let i = 0; i < 9; i++)
    handlers[`session.${i + 1}`] = () => goToSession(i);
  // With the sets and exercises off there is no Practice to go to: its keys go, and their
  // lines in Keys and in the commands, as its button does.
  if (view.settings.algorithms) {
    handlers.practice = () => {
      holdDigits("#/trainers");
      places.ahead.practice?.start();
      void learnScreen.preload().catch(dropDigits);
      location.hash = "#/trainers";
    };
  }
  // Only where the browser has a fullscreen: elsewhere the key and its line in Keys go.
  if (canFullscreen(document))
    handlers["view.fullscreen"] = () => toggleFullscreen(document);
  const historyOpening = dbKind === undefined && !seed;
  const keptAction = useRef<string | null>(null);
  const actions = bindActions(
    handlers,
    (spec) => setNotice(words.notYet(spec.title[view.settings.language])),
    resolveBindings(
      actionsForEvent(event).filter((spec) =>
        spec.input
          ? timerEnabled &&
            !phonePaired &&
            spec.input ===
              (view.settings.startMode === "two-hand" ? "hand" : "start")
          : Object.hasOwn(handlers, spec.id),
      ),
      view.keymap,
    ),
  ).map((action) => {
    if (action.id.startsWith("timer."))
      return { ...action, acceptsKey: () => false };
    if (action.id === "escape")
      return {
        ...action,
        // A sheet takes its own Escape once drawn. Until its code has loaded (a slow
        // device, a slow network) nothing would, and the sheet would come up after the
        // person had already said no: the timer's Escape closes it before it shows.
        acceptsKey: () =>
          modal === null ||
          modal === "help" ||
          document.querySelector("dialog[open]") === null,
      };
    if (action.id === "solve.open")
      return {
        ...action,
        // Enter on a control is that control's: a line of the file opens its own solve.
        acceptsKey: () => {
          const active = document.activeElement;
          return (
            !active || active === document.body || active === timerPage.current
          );
        },
      };
    if (action.id === "scramble.copy")
      return {
        ...action,
        acceptsKey: () => !!shownScramble && !hasTextSelection(),
      };
    // The history still opening (a reload: the page before lets go of the database a
    // moment after the timer shows): a key that needs it is kept, not lost, and runs
    // once it opens.
    if (historyOpening && !withoutHistory.has(action.id))
      return {
        ...action,
        // Asked again as it runs: the commands' list may have been drawn before the
        // history opened, and nothing would come back for what is kept after that.
        run: () => {
          if (stillOpening.current) keptAction.current = action.id;
          else runNow(action.id);
        },
      };
    return action;
  });
  const stillOpening = useRef(historyOpening);
  const runNow = (id: string) =>
    void actionsRef.current.find((action) => action.id === id)?.run();
  useLayoutEffect(() => {
    actionsRef.current = actions;
    stillOpening.current = historyOpening;
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as the history opens.
  useEffect(() => {
    if (historyOpening) return;
    const id = keptAction.current;
    keptAction.current = null;
    if (id) runNow(id);
  }, [historyOpening]);
  const handLabel = (
    id: "timer.handLeft" | "timer.handRight",
    fallback: string,
  ) => {
    const [binding] = keysFor(view.keymap, id);
    if (!binding) return words.settings.keysUnbound;
    if (binding === (id === "timer.handLeft" ? "ControlLeft" : "ControlRight"))
      return fallback;
    return keyLabel(binding, isMacPlatform(), view.settings.language);
  };
  // No words on an empty session: starting a timer needs none (owner, 2026-11-24).
  const emptyHint: string | undefined = undefined;
  // The first minute (DESIGN.md section 7): one quiet line under the count. On a keyboard
  // device before its first solve it walks the start (press, hold, let go); for the first
  // solves it names inspection and says when to let go. Never while running.
  // Only where the keys time the solve: not with a device chosen or a phone pad paired,
  // whose own way to start is not a key.
  const firstKeys =
    !started &&
    !seed &&
    !phone &&
    keysShown() &&
    view.settings.timerInput === "keys" &&
    !phonePaired;
  const startKey = (() => {
    if (view.settings.startMode === "two-hand") return words.cue.bothKeys;
    const [binding] = keysFor(view.keymap, "timer.start");
    if (!binding || binding === "Space") return words.cue.space;
    return keyLabel(binding, isMacPlatform(), view.settings.language);
  })();
  const cue = (() => {
    if (timer.buttonMode) return undefined;
    switch (
      firstCue({
        solvesTimed,
        free: !entry && modal === null && timerEnabled,
        phase: state.phase,
        inspecting,
        displayMs,
        keys: firstKeys,
        hasSolves: hasRows,
        inspectionOff:
          sessionTimerConfig(event, timerSettings).inspectionMs === null,
      })
    ) {
      case "letGo":
        return words.cue.letGo;
      case "overTime":
        return words.cue.overTime;
      case "hold":
        return capitalise(words.cue.hold(startKey));
      case "press":
        return words.cue.press(startKey);
    }
    return undefined;
  })();
  const helpState = state.phase === "stopped" ? "stopped" : "idle";
  const timerActive =
    state.phase === "holding" ||
    state.phase === "ready" ||
    state.phase === "running";
  const changePointer = useRef<Element | null>(null);
  const stoppingTouch = useRef(false);
  const recentInSession =
    recent !== null &&
    (!recent.sessionId
      ? event === recent.event
      : recent.sessionId === view.current?.id);

  // Today's ring: counted a moment after the solves change, again on coming back from a
  // screen (a trainer's rounds), never while a screen covers the timer.
  const { model: todayModel } = useToday(view, {
    history: false,
    delay: 1200,
    paused: covered,
  });
  const atRest =
    !covered &&
    !inspecting &&
    (state.phase === "idle" || state.phase === "stopped") &&
    state.holdStartedAt === null;
  const dayAdvice = useDayAdvice(view, todayModel, atRest);
  adviceSaved.current = dayAdvice.saved;
  // The pictures' native tip: the name, and the key where one is bound.
  const navTip = (name: string, id?: string) => {
    const [binding] = id ? keysFor(view.keymap, id) : [];
    return binding
      ? `${name} · ${keyLabel(binding, isMacPlatform(), view.settings.language)}`
      : name;
  };
  const statusNav = (
    <nav data-no-timer data-look="track" data-phone-nav={phone || undefined}>
      {drawnOffer && (
        // After a delete or a penalty on a phone: Undo for six seconds, as a picture
        // beside the screens' own, in no one's place (DESIGN.md section 18b).
        <button
          type="button"
          data-action="undo-delete"
          data-offer={drawnOffer.kind}
          data-leaving={undoOffer ? undefined : ""}
          data-no-timer
          aria-label={words.gestures.undo}
          aria-hidden={undoOffer ? undefined : true}
          tabIndex={undoOffer ? undefined : -1}
          onClick={() => {
            if (!undoOffer) return;
            // What the notice said of a divided session is no longer so.
            if (undoOffer.kind === "split") setNotice(null);
            void app.undo(undoOffer.at);
          }}
        >
          <NavIcon name="undo" />
        </button>
      )}
      {/* On a phone the other places stand here, where the bar has them elsewhere; with the
          rail there are none at the foot. `Timer only` leaves the way to Settings. */}
      {view.settings.minimalToolbar ? (
        <PlaceLink
          place="settings"
          on={false}
          language={places.language}
          tip={places.tips.settings}
          ahead={places.ahead.settings}
        />
      ) : (
        !rail &&
        DESTINATIONS.map(
          (place) =>
            place !== "timer" && (
              <PlaceLink
                key={place}
                place={place}
                on={false}
                language={places.language}
                tip={places.tips[place]}
                ahead={places.ahead[place]}
              />
            ),
        )
      )}
    </nav>
  );

  // Anything else going on keeps the row's offers and advice out of the way.
  const statusBusy =
    covered ||
    // The tour stands over the timer: nothing else asks for attention under it.
    asleep ||
    modal !== null ||
    timerActive ||
    inspecting ||
    (state.phase !== "idle" && state.phase !== "stopped") ||
    state.holdStartedAt !== null ||
    !!moveLine ||
    !!applyUpdate ||
    !!installFailed ||
    !!dbMessage ||
    view.unsaved > 0 ||
    !!undoDelete ||
    !!undoOffer;
  const { estimated } = timer.cube;
  useEffect(() => {
    if (estimated) setNotice(words.cubeEstimated);
  }, [estimated, words.cubeEstimated]);
  // What just happened, or a gesture's hint. On a phone they stand apart from the status
  // row, in no one's place (MessagePlace); elsewhere in the row's message place.
  const begun = state.phase === "running" || inspecting;
  useEffect(() => {
    if (begun && cutOff) setDiscarded(null);
  }, [begun, cutOff]);
  const discardShown =
    discarded !== null &&
    lost !== null &&
    !undoDelete &&
    // A Multi-Blind time comes back to its own session's form alone.
    (discarded.event !== "333mbf" || discarded.sessionId === sessionId);
  // Stands for as long as the clock waits for the person's own stop.
  const cubeLost =
    timer.cube.phase === "interrupted" && state.phase === "running";
  const noticeShown =
    cubeLost || !!notice || (merged > 0 && !syncBusy && !undoDelete);
  const hintShown = !notice && (merged === 0 || syncBusy) && hint !== null;
  const endUp = endShown(
    endDue,
    statusBusy ||
      discardShown ||
      noticeShown ||
      hintShown ||
      dbKind !== "persistent",
  );
  // On the screen, it is alone there; with no room for it, it passes once in the
  // row of the solve's actions.
  const endSeen = endStands(endUp, keptStanding);
  // Not after a solve, nor over picked lines.
  const endFoot = useEndFoot(
    endUp &&
      !endSeen &&
      !inviteUp &&
      state.phase === "idle" &&
      view.selected.size === 0,
    timerActive || inspecting || state.holdStartedAt !== null,
  );
  // The day's advice (goals/DayAdvice.tsx) is a message too, after what just happened;
  // it stands before the line about keeping the history, which waits.
  const adviceShown =
    !view.settings.minimalToolbar &&
    !!dayAdvice.advice &&
    !statusBusy &&
    !endSeen &&
    !endFoot &&
    !discardShown &&
    !noticeShown &&
    !hintShown;
  // Said once it is on the screen: in a small window it may wait for room out of sight.
  const adviceSeen = adviceShown && (!apart || footStanding === "advice");
  const sayAdvice = dayAdvice.seen;
  useEffect(() => {
    if (adviceSeen) sayAdvice();
  }, [adviceSeen, sayAdvice]);
  const messageShown =
    discardShown || noticeShown || hintShown || endFoot || adviceShown;
  const statusQuiet =
    statusBusy ||
    endSeen ||
    messageShown ||
    safetySaid ||
    dbKind !== "persistent";
  // Once up, the invitation is not cut short by a line that waits for it to leave.
  const inviteQuiet =
    statusBusy ||
    endSeen ||
    messageShown ||
    (safetySaid && !inviteUp) ||
    dbKind !== "persistent";
  // Elsewhere than on a phone it has a place of its own over the time: beside the dock it
  // would lie on a wide picture (FTO at 1024 px).
  const invite = (
    <AccountInvite
      client={account}
      language={view.settings.language}
      quiet={inviteQuiet}
      standing={keptStanding}
      ask={accountAsk}
      onAsk={claimAsk}
      onUp={setInviteUp}
    />
  );
  const endLine = endUp && (
    <DesktopEndLine
      app={app}
      words={words}
      onSaved={() => setNotice(words.settings.savedToDownloads)}
    />
  );
  // The two lines about where the solves are kept come a moment after the timer. On a
  // phone they stand with the messages, so nothing moves when they do (StandingPlace).
  const keptWhere = (
    <>
      <SafetyLine
        app={app}
        view={view}
        words={words}
        onLine={setSafetySaid}
        standing={phone ? keptStanding : apart ? footStanding : undefined}
        idle={
          !(phone ? messageShown : adviceShown) &&
          !inviteUp &&
          !moveLine &&
          !dbMessage &&
          view.unsaved === 0 &&
          (state.phase === "idle" || state.phase === "stopped") &&
          state.holdStartedAt === null
        }
      />
      {phone && invite}
      <AccountOffer
        app={app}
        client={account}
        language={view.settings.language}
        newest={view.rows[0]?.solve.id}
        sessions={view.sessions.length}
        quiet={statusQuiet || accountAsk === "invite"}
        standing={phone ? keptStanding : apart ? footStanding : undefined}
        onAsk={claimAsk}
      />
    </>
  );
  const messages = (
    <>
      {discardShown && (
        <p
          data-part="notice"
          data-kind="undo-discard"
          data-no-timer
          role="status"
        >
          {cutOff
            ? words.solveCutOff(
                formatTime(discarded.timeMs, {
                  precision: view.settings.precision,
                }),
              )
            : words.solveDiscarded}{" "}
          <button
            type="button"
            data-action="undo-discard"
            onClick={() => {
              setDiscarded(null);
              setLost(null);
              bringBack(discarded);
            }}
          >
            {words.undo}
          </button>
        </p>
      )}
      {noticeShown && (
        <p
          data-part="notice"
          data-kind={cubeLost ? "cube-lost" : undefined}
          data-no-timer={cubeLost ? undefined : ""}
          role="status"
        >
          {cubeLost
            ? words.cubeInterrupted
            : (notice ?? accountWords(words.language).merged(merged))}
        </p>
      )}
      {hintShown && (
        <p data-part="notice" data-kind="hint" data-no-timer>
          {words.gestures.hint[hint]}
          <button
            type="button"
            data-action="gestures-open"
            onClick={(input) => {
              if (modal === null) openDialog("help", input.currentTarget);
            }}
          >
            {words.gestures.title}
          </button>
        </p>
      )}
      {phone && endFoot && <DesktopEndFoot words={words} message />}
      {adviceShown && dayAdvice.advice && (
        <DayAdvice
          advice={dayAdvice.advice}
          language={view.settings.language === "ru" ? "ru" : "en"}
          precision={view.settings.precision}
          onClose={dayAdvice.close}
          onTrainers={() => {
            dayAdvice.close();
            location.hash = "#/trainers";
          }}
        />
      )}
    </>
  );

  return (
    <main
      ref={timerPage}
      data-cube-lost={noticeShown && cubeLost ? "" : undefined}
      data-timer-surface={timerEnabled ? "" : undefined}
      data-reload-safe={
        reloadSafe && view.unsaved === 0 && dbKind === "persistent"
          ? ""
          : undefined
      }
      data-no-timer={zoom === "open" ? "" : undefined}
      data-phase={state.phase}
      data-cube-phase={
        timer.cube.phase === "off" ? undefined : timer.cube.phase
      }
      data-inspecting={inspecting || undefined}
      data-commenting={commenting ? "" : undefined}
      data-arrangement="c"
      data-touch-phone={phone || undefined}
      data-picture-space={
        (phone &&
          (dbKind === undefined || (pending && shownScramble === null)) &&
          view.settings.picture &&
          pictureSupport(event) === "flat") ||
        undefined
      }
      data-empty-session={!hasRows && !recentInSession ? "" : undefined}
      data-no-solves={hasRows ? undefined : ""}
      data-layout={view.settings.layout}
      data-shown-solve={stageSolve?.id}
      data-shown-no={view.shown && !peeking ? view.shown.no : undefined}
      data-stat-picker-open={statPicker || undefined}
      data-modal={modal ?? coming ?? undefined}
      data-inspection={view.settings.inspection}
      style={
        {
          ...Object.fromEntries(
            VIEW_PARTS.map((part) => [
              `--size-${part}`,
              view.settings.sizes[part] / 100,
            ]),
          ),
          // The hold the person chose: the ink rises and the screen clears in that time.
          "--hold": `${view.settings.holdMs}ms`,
        } as CSSProperties
      }
      onPointerMove={(input) => {
        hoveredPart.current =
          input.pointerType === "mouse" && input.target instanceof Element
            ? partOf(input.target)
            : null;
      }}
      onPointerLeave={() => {
        hoveredPart.current = null;
      }}
      tabIndex={-1}
      onPointerDownCapture={(input) => {
        const target = input.target instanceof Element ? input.target : null;
        changePointer.current =
          target?.closest('select, input[type="file"]') ?? null;
        // A surface tap stops on pointerdown, but the no-hold button needs
        // its click to record the split or stop the clock.
        stoppingTouch.current =
          state.phase === "running" &&
          !target?.closest('[data-action="timer-activate"][data-visible]') &&
          (input.pointerType === "touch" || input.pointerType === "pen");
      }}
      onKeyDown={() => {
        changePointer.current = null;
      }}
      onClickCapture={(input) => {
        const stopsSolve = stoppingTouch.current && input.detail > 0;
        if (
          (stopsSolve || state.phase === "running") &&
          input.target instanceof Element &&
          input.target.closest("[data-place]")
        )
          input.preventDefault();
        if (stopsSolve) {
          if (changePointer.current instanceof HTMLInputElement)
            input.preventDefault();
          input.stopPropagation();
        }
      }}
      onClick={(input) => {
        if (
          input.detail > 0 &&
          input.target instanceof Element &&
          input.target.closest("button") &&
          !input.target.closest(
            '[data-action="keys"], [data-part="solve-window"], [data-action="dialog-close"], [data-part="stats-now"], [data-part="stat-picker"], [data-part="average-window"], [data-part="stats-totals"], [data-part="training"]',
          )
        )
          input.currentTarget.focus({ preventScroll: true });
      }}
      onChange={(input) => {
        if (input.target === changePointer.current) {
          changePointer.current = null;
          input.currentTarget.focus({ preventScroll: true });
        }
      }}
    >
      {/* Under another screen the page's one heading is that screen's. */}
      {!covered && <h1 data-heard>{words.timer}</h1>}
      {(hostPad.state?.status === "dropped" ||
        hostPad.state?.status === "ended") && (
        <p data-part="pad-message" role="status">
          {padWords(view.settings.language)[hostPad.state.status]}
        </p>
      )}
      {phone && (
        <InspectionCancel
          label={words.cancel}
          onCancel={cancel}
          holdMs={timerSettings.holdMs}
          shown={inspecting}
        />
      )}
      <Timer
        activation={timer.activate}
        buttonMode={timer.buttonMode}
        nextInspection={
          sessionTimerConfig(event, timerSettings).inspectionMs !== null
        }
        lastPart={
          !state.splitNames ||
          (state.splits?.length ?? 0) + 1 >= state.splitNames.length
        }
        scramble={shownScramble}
        event={event}
        pending={pending}
        retry={nextScramble}
        blocked={drillBlocked ? words.drill.pickOne : undefined}
        stepScramble={
          canStepScramble && (modal === null || windowGoing)
            ? navigateScramble
            : undefined
        }
        canStepBack={canStepBackScramble}
        onRead={
          canStepScramble && modal === null && !covered
            ? (opener) => openDialog("reading", opener)
            : undefined
        }
        stepTips={[
          navTip(words.previousScramble, "scramble.previous"),
          navTip(words.nextScramble, "scramble.next"),
        ]}
        deletedAt={view.undoDeletedAt}
        phase={state.phase}
        reserveSplits={activeSplitNames(event, timerSettings) !== undefined}
        markedSplits={state.splits}
        currentPart={
          state.phase === "running"
            ? state.splitNames?.[state.splits?.length ?? 0]
            : undefined
        }
        recentSplits={recentInSession ? recent?.splits : undefined}
        stopped={recentInSession ? (recent ?? undefined) : undefined}
        displayMs={
          state.phase === "running" || (!entry && recentInSession)
            ? displayMs
            : 0
        }
        newest={
          repeat?.shown ??
          stageSolve ??
          (isMulti && recentInSession ? (recent ?? newestSolve) : newestSolve)
        }
        justStopped={
          repeat
            ? recentInSession && recent?.id !== repeat.shown.id
            : !stageSolve &&
              !isMulti &&
              recentInSession &&
              newestSolve?.id !== recent?.id
        }
        showPicture={dbKind !== undefined && view.settings.picture}
        pictureFaces={
          shownScramble === scramble
            ? pictureFaces(drill, view.settings.holding)
            : undefined
        }
        pictureButton={pictureButton}
        pictureZoom={zoom}
        onPictureOpen={() => {
          if (pictureCanOpen) setZoom("open");
        }}
        onPictureClosed={closePictureNow}
        showTime={
          repeat !== null ||
          stageSolve !== undefined ||
          !entry ||
          (isMulti && measuredMs === undefined)
        }
        words={words}
        inspectionMs={inspecting ? displayMs : null}
        cue={cue}
        scrub={
          touches
            ? {
                active:
                  !covered &&
                  settledPhase &&
                  modal === null &&
                  zoom === null &&
                  !statPicker &&
                  commenting === null,
                ready: gestureReady,
                pages: (x, y) => canStepScramble && !nearSystemEdge(x, y),
              }
            : undefined
        }
        running={view.settings.running}
        precision={view.settings.precision}
        record={
          view.settings.recordCue &&
          !stageSolve &&
          !repeat &&
          view.newest?.record === true
        }
        {...(view.shown && !peeking ? { shownNo: view.shown.no } : {})}
        repeat={
          repeat
            ? {
                view: repeat,
                onShow: (id) => void app.showAttempt(id),
                onLeave: () => void app.leaveRepeat(),
              }
            : undefined
        }
        marks={
          editable && dbKind !== undefined
            ? {
                keymap: view.keymap,
                language: view.settings.language,
                onMark: (mark) => {
                  const solve = repeat?.shown ?? stageSolve ?? newestSolve;
                  if (solve) void app.setMark(solve, mark);
                },
                // On a phone the word under the time is no control: the middle is
                // the timer's, and the solve's window has `Which case?`.
                onCase: phone ? undefined : () => openDialog("f2l"),
              }
            : undefined
        }
        commenting={commenting ?? undefined}
        onCommentChange={changeComment}
        onCommentDone={(keep) => {
          finishComment(keep);
          timerPage.current?.focus({ preventScroll: true });
        }}
        feedback={feedback}
        sizes={view.settings.sizes}
        crossLine={crossLine}
      />
      {view.settings.startMode === "two-hand" &&
        timerEnabled &&
        !phonePaired &&
        state.phase !== "running" && (
          <p
            data-part="hand-keys"
            data-armed={state.phase === "ready" || undefined}
          >
            <kbd data-held={Boolean(hands & 1) || undefined}>
              {handLabel("timer.handLeft", words.leftHand)}
            </kbd>
            <kbd data-held={Boolean(hands & 2) || undefined}>
              {handLabel("timer.handRight", words.rightHand)}
            </kbd>
          </p>
        )}
      {(((drill || choosing) && !inspecting) ||
        (choosing && inspecting) ||
        crossColour) && (
        // The drill line, and the colour of the cross on the scramble on screen: one
        // quiet mark that stays through inspection, when the drill's words have gone.
        // Choosing the cross, inspection puts the colours to pick from in their place.
        <p
          data-part={drill || choosing ? "drill" : "cross"}
          data-no-timer
          data-inspecting={inspecting || undefined}
        >
          {crossColour && (
            <span data-part="cross-mark" data-colour={crossColour}>
              <span
                data-part="cross-swatch"
                data-face={faceOfCrossColour(crossColour)}
                aria-hidden="true"
              />
              {words.cross.mark(words.cross.name[crossColour])}
            </span>
          )}
          {choosing && inspecting && (
            <span data-part="cross-choice">
              {inPlay.map((colour) => (
                <button
                  key={colour}
                  type="button"
                  data-action="cross-pick"
                  data-attempt-control=""
                  data-colour={colour}
                  onClick={() => pickColour(colour)}
                >
                  <span
                    data-part="cross-swatch"
                    data-face={faceOfCrossColour(colour)}
                    aria-hidden="true"
                  />
                  {words.cross.name[colour]}
                  <kbd data-input="keys">{PICK_KEYS[colour]}</kbd>
                </button>
              ))}
            </span>
          )}
          {(drill || choosing) && !inspecting && (
            <>
              {/* What is drilled is itself the plate that opens the choice. */}
              <button
                type="button"
                data-action="drill-change"
                data-look="plate"
                data-size="compact"
                aria-haspopup="dialog"
                disabled={!editable || timerActive}
                onClick={(input) => openDialog("drills", input.currentTarget)}
              >
                <span>
                  {words.drill.line}:{" "}
                  {drillName(profile, words, crossColour !== null, caseNames)}
                </span>
              </button>
              {choosing && choice?.lengths && (
                <ChoiceResult
                  lengths={choice.lengths}
                  pick={choice.pick}
                  colours={inPlay}
                  words={words}
                />
              )}
              {solveKind &&
                scramble !== null &&
                shownScramble === scramble &&
                settledPhase && (
                  <>
                    {" "}
                    <button
                      type="button"
                      data-action="drill-solution"
                      data-look="plate"
                      data-size="compact"
                      aria-expanded={solutionFor !== null}
                      onClick={toggleSolution}
                    >
                      {solutionFor ? words.drill.hide : words.drill.solution}
                    </button>
                    <output
                      data-part={solutionFor ? "drill-solution" : undefined}
                      data-state={solutionFor?.state}
                      data-heard={solutionFor ? undefined : ""}
                    >
                      {solutionFor && (
                        <>
                          {solutionFor.state === "searching"
                            ? words.drill.searching
                            : solutionFor.state === "none"
                              ? words.drill.notFound
                              : solutionFor.state === "failed"
                                ? words.drill.failed
                                : solutionFor.moves?.length
                                  ? `${solutionFor.moves.join(" ")} (${solutionFor.moves.length})`
                                  : words.drill.solved}
                          {solutionFor.state === "found" &&
                            solutionFor.pair && (
                              <>
                                {" · "}
                                {words.drill.slotOf(slotName(solutionFor.pair))}
                              </>
                            )}
                          {solutionFor.state === "failed" && (
                            <>
                              {" "}
                              <button
                                type="button"
                                data-action="drill-retry"
                                data-look="plate"
                                data-size="compact"
                                onClick={findSolution}
                              >
                                {words.drill.retry}
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </output>
                  </>
                )}
            </>
          )}
        </p>
      )}
      <Loaded
        at={modal ?? ""}
        onFail={(why, coming) => {
          const said = why === "load" ? words.unloaded : words.notOpened;
          const opener = dialogOpener.current;
          closeDialog();
          setNotice(said);
          // Come while that still stands there, it opens as it was asked for.
          ifOnlyWaiting(coming, () => {
            if (noticeNow.current !== said) return;
            setNotice(null);
            dialogOpener.current = opener;
            setMoveOpen(moveOpen);
            setAverage(average);
            setHistoryUnder(historyUnder);
            setModal(modal);
          });
        }}
      >
        <Waits
          fallback={modal === "palette" ? <EarlyTyping into={early} /> : null}
        >
          {modal === "palette" && (
            <Palette
              byAddress={openCommands}
              timed={kind === "time"}
              algorithms={view.settings.algorithms}
              actions={actions.filter(
                (action) =>
                  action.id !== "palette" &&
                  !action.id.startsWith("timer.") &&
                  action.id !== "escape" &&
                  // Over another screen the solve they would change is out of sight.
                  !(
                    cameFrom &&
                    /^(solve\.|undo$|average\.inspect$)/.test(action.id)
                  ) &&
                  action.when.some((when) => when === helpState),
              )}
              language={view.settings.language}
              keymap={view.keymap}
              title={words.paletteTitle}
              placeholder={words.palettePlaceholder}
              closeLabel={cameFrom ?? words.backToTimer}
              emptyLabel={words.paletteEmpty}
              early={early}
              hidden={view.settings.hiddenMenus}
              sessions={view.sessions}
              onSession={openSession}
              onClose={closeDialog}
            />
          )}
          {modal === "switch" && (
            <SessionGrid
              app={app}
              view={view}
              words={words}
              renameCurrent={renameOnOpen}
              onScrambles={(id) => {
                // They are chosen in the session itself, and for it alone; their sheet
                // comes once this one has gone, or its going would take them along.
                dialogOpener.current = null;
                closeSwitch(() => {
                  drillsOf.current = id;
                  void app.selectSession(id).then(() => {
                    dialogOpener.current = null;
                    setModal("drills");
                  });
                });
              }}
              moving={
                moveOpen
                  ? {
                      count: Math.max(1, view.selected.size),
                      event,
                      onPick: (to: string | { name: string }) =>
                        void app.moveSolves(to).then((result) => {
                          if ("to" in result) {
                            if (result.moved > 0)
                              setNotice(
                                words.movedTo(result.moved, result.to.name),
                              );
                          } else if (result.error !== "nothing")
                            setNotice(words.notMoved[result.error]);
                        }),
                    }
                  : undefined
              }
              startIn={
                seed?.state === "switch-archive"
                  ? "archive"
                  : seed?.state === "switch-trash"
                    ? "trash"
                    : "list"
              }
              onClose={(picked) => {
                // A session picked: the keyboard is on the timer, so Space times at once.
                if (picked) dialogOpener.current = null;
                // The popover transition defers unmounting until its snapshot.
                // An immediate S would otherwise type into the previous grid.
                if (picked === "keyboard") return closeDialog();
                closeSwitch();
              }}
            />
          )}
          {modal === "help" && (
            <Help
              bindings={
                // A field takes the letters: beside it only what still works is listed.
                entry
                  ? [
                      ...bindingsFor("typing", actions),
                      ...bindingsFor(
                        helpState,
                        actions.filter(({ id }) => id === "undo"),
                      ),
                    ]
                  : bindingsFor(helpState, actions)
              }
              language={view.settings.language}
              title={keysShown() ? words.keysTitle : words.gestures.title}
              gestures={
                keysShown()
                  ? undefined
                  : gestureList(words, phone, view.settings.algorithms)
              }
              marks={gestureMarks(phone, view.settings.algorithms)}
              markGroups={words.gestures.on}
              closeLabel={words.backToTimer}
              commandsLabel={words.paletteTitle}
              onCommands={() => setModal("palette")}
              tourLabel={tourWords[view.settings.language].open}
              onTour={openTour}
              onClose={closeDialog}
            />
          )}
          {modal === "drills" && event === "333" && session && (
            <Training
              byAddress={openDrills}
              profile={profile}
              words={words}
              drilled={trainerDrills}
              holding={view.settings.holding}
              colourAssigned={view.settings.cross === "assigned"}
              onChange={(next) =>
                void (drillsOf.current === session.id
                  ? app.setSessionOption(session.id, "training", next)
                  : app.setSetting("training", next, session.id))
              }
              onClose={closeDialog}
            />
          )}
          {(modal === "solve" || solveOut) && (
            <SolveWindow
              key={`solve:${solveKey}`}
              app={app}
              view={view}
              words={words}
              onCase={
                editable
                  ? (scroll) => {
                      casesFrom.current = scroll;
                      openDialog("f2l");
                    }
                  : undefined
              }
              practice={practice}
              scroll={solveScroll.current}
              opener={solveOpener.current}
              onLeave={() => {
                setSolveLeaving(true);
                timerPage.current?.focus({ preventScroll: true });
              }}
              editing={solveEditing.current}
              onClose={closeSolve}
              onAverage={averageOf(true)}
              onRepeat={
                editable && kind === "time"
                  ? () => {
                      repeating.current = true;
                      void app.repeat();
                    }
                  : undefined
              }
              onSplit={editable ? splitBefore : undefined}
            />
          )}
          {modal === "f2l" && (
            <F2lCases
              app={app}
              view={view}
              words={words}
              onClose={casesFrom.current ? backFromCases : closeDialog}
              onAdded={setNotice}
              {...(casesFrom.current && casesFor
                ? {
                    back: words.mark.backTo(casesFor.no),
                    onNamed: (named: NamedCase, name: string) =>
                      setNamedCase({ solveId: casesFor.id, case: named, name }),
                  }
                : {})}
            />
          )}
          {modal === "reading" && shownScramble !== null && (
            <ScrambleReading
              scramble={shownScramble}
              event={event}
              words={words}
              opener={dialogOpener.current}
              start={
                readingPlace.current?.scramble === shownScramble
                  ? readingPlace.current.at
                  : 0
              }
              onPlace={(at) => {
                readingPlace.current = { scramble: shownScramble, at };
              }}
              onClose={closeDialog}
            />
          )}
          {modal === "own" && (
            <OwnRecon
              app={app}
              view={view}
              words={words}
              opener={dialogOpener.current}
              onLeave={() => {
                setSolveLeaving(true);
                timerPage.current?.focus({ preventScroll: true });
              }}
              onSave={saveOwn}
              onClose={() => {
                setSolveLeaving(false);
                closeDialog();
              }}
            />
          )}
          {(modal === "history" || historyUnder) && (
            <SolveHistory
              app={app}
              view={view}
              words={words}
              phone={phone}
              start={historyStart}
              practice={practice}
              onAverage={averageOf(false)}
              onCase={
                editable
                  ? (scroll) => {
                      casesFrom.current = scroll;
                      setSolveFrom("live");
                      openDialog("f2l");
                    }
                  : undefined
              }
              onClose={closeDialog}
              onRepeat={() => {
                dialogOpener.current = null;
                void app.repeat().then(() => closeDialog());
              }}
              onSplit={
                editable
                  ? (id) => {
                      closeDialog();
                      splitBefore(id);
                    }
                  : undefined
              }
            />
          )}
          {(modal === "average" || averageOut) && average && (
            <AverageWindow
              key={`average:${averageKey}`}
              request={average}
              app={app}
              view={view}
              words={words}
              opener={averageOpener.current}
              onBack={
                averageBack.current || historyUnder ? backToSolve : undefined
              }
              inPlace={averageBack.current}
              onLeave={() => {
                if (averageBack.current || historyUnder) return;
                setSolveLeaving(true);
                timerPage.current?.focus({ preventScroll: true });
              }}
              onClose={closeAverage}
              onRepeat={
                editable && kind === "time"
                  ? () => {
                      dialogOpener.current = null;
                      averageBack.current = false;
                      void app.repeat().then(() => closeDialog());
                    }
                  : undefined
              }
            />
          )}
        </Waits>
      </Loaded>
      {entry && session && !stageSolve && (
        <Entry
          key={`entry:${session.id}`}
          session={session}
          scramble={repeat?.root.scramble ?? scramble}
          words={words}
          keymap={view.keymap}
          onSave={save}
          onUndo={undoLast}
          awake={!covered && modal === null}
          multi={
            isMulti
              ? {
                  attempted: cubes,
                  setAttempted: (count) => setCubes(session.id, count),
                  locked: timerActive || measuredMs !== undefined,
                  measuredMs,
                  // Let go as a solve is with Escape: Undo brings it back.
                  discard: () => {
                    if (!timedMulti) return;
                    letSolveGo(timedMulti);
                    dropMulti(session.id);
                  },
                }
              : undefined
          }
        />
      )}
      <SolveList
        key={`solves:${view.current?.id}`}
        app={app}
        view={view}
        words={words}
        lost={lost !== null}
        onUndo={undoLast}
        onMove={openMove}
        onStatPicker={setStatPicker}
        onAverage={openAverage}
        onBest={openBest}
        emptyHint={emptyHint}
        gesturesReady={gesturesReady}
        onLearned={learned}
        onOpen={openSolve}
        onHistory={
          editable
            ? (opener, start) => {
                setHistoryStart(start);
                historyCard.current = phone ? null : opener;
                // Opened by a press, the keys go back to the timer: Space starts it.
                openDialog(
                  "history",
                  (start === "tap" && timerPage.current) || opener,
                );
              }
            : undefined
        }
        onHistoryNear={loadSolveHistory}
        phone={phone}
        peek={peeking}
      />
      {view.settings.layout === "focus" &&
        editable &&
        zoom === null &&
        !timerActive &&
        !inspecting &&
        view.stats.count > 1 && (
          <nav
            data-part="focus-history"
            data-no-timer
            aria-label={words.solveHistory}
          >
            <button
              type="button"
              data-action="solve-earlier"
              onClick={handlers["solve.earlier"]}
              disabled={view.shown?.no === 1}
              aria-label={words.earlierSolve}
            >
              ‹
            </button>
            <button
              type="button"
              data-action="solve-later"
              onClick={handlers["solve.later"]}
              disabled={!view.browsing}
              aria-label={words.laterSolve}
            >
              ›
            </button>
          </nav>
        )}
      {/* The status line: the session on the left, the rest to the right. */}
      <p data-heard role="status">
        {/* A notice is drawn in a status of its own, which says it. */}
        {undoOffer
          ? words.gestures.offer[undoOffer.kind]
          : (heard ?? (notice || !hint ? "" : words.gestures.hint[hint]))}
      </p>
      {phone && <MessagePlace present={messageShown}>{messages}</MessagePlace>}
      {phone && (
        <StandingPlace onStand={setKeptStanding}>
          {endLine}
          {keptWhere}
        </StandingPlace>
      )}
      {!phone && (
        <StandingPlace wide onStand={setKeptStanding}>
          {endLine}
          {invite}
        </StandingPlace>
      )}
      {!phone && endFoot && <DesktopEndFoot words={words} />}
      <footer data-part="status-line">
        <Sessions
          app={app}
          view={view}
          words={words}
          onOpen={(opener) => {
            setRenameOnOpen(false);
            openDialog("switch", opener);
          }}
          ready={gesturesReady}
          onLearned={learned}
          expanded={modal === "switch"}
          menu={
            editable
              ? {
                  history: (opener) => {
                    setHistoryStart("tap");
                    historyCard.current = null;
                    openDialog("history", opener);
                  },
                  own: (opener) => openDialog("own", opener),
                  rename: (opener) => {
                    setRenameOnOpen(true);
                    openDialog("switch", opener);
                  },
                  cube:
                    event === "333" && cubeReach()
                      ? () => openRoute("#/rooms/practice")
                      : undefined,
                  scrambles:
                    event === "333" && session
                      ? (opener) => openDialog("drills", opener)
                      : undefined,
                  picture:
                    pictureSupport(event) === "flat"
                      ? {
                          shown: view.settings.picture,
                          toggle: () =>
                            void app.setSetting(
                              "picture",
                              !view.settings.picture,
                            ),
                        }
                      : undefined,
                }
              : undefined
          }
        />
        {/* With the session's button, not before it: it stands over that line. */}
        {tourEntry &&
          view.current !== null &&
          !view.settings.minimalToolbar &&
          !timerActive &&
          !inspecting && (
            <TourEntry
              label={words.tourEntry}
              hide={words.tourEntryHide}
              onOpen={tourEntry.open}
              onHide={tourEntry.hide}
            />
          )}
        {moveLine &&
          !timerActive &&
          view.unsaved === 0 &&
          (dbKind === "persistent" || dbKind === "memory") &&
          moveLine}
        {applyUpdate &&
          !moveLine &&
          reloadSafe &&
          !undoDelete &&
          !discardShown &&
          !noticeShown &&
          !dbMessage &&
          !(safetySaid && (!phone || keptStanding !== null)) &&
          dbKind === "persistent" &&
          view.unsaved === 0 &&
          state.phase === "idle" &&
          state.holdStartedAt === null && (
            <UpdatePrompt label={words.updateAction} apply={applyUpdate} />
          )}
        {!moveLine && installFailed && state.phase === "idle" && (
          <p data-part="update" data-kind="failed">
            {words.updateFailed}
          </p>
        )}
        {view.dbState?.kind === "failed" && (
          <DbFailure
            state={view.dbState}
            words={words}
            update={reloadSafe && view.unsaved === 0 ? applyUpdate : undefined}
            rescue={
              view.rescueCount > 0 && view.unsaved === 0 ? (
                <RescueButton
                  app={app}
                  words={words}
                  count={view.rescueCount}
                />
              ) : null
            }
          />
        )}
        {dbKind !== "failed" &&
          (!moveLine || dbKind !== "memory" || timerActive) &&
          (dbKind !== "persistent" || dbMessage) &&
          view.unsaved === 0 && (
            <p
              data-part="db-state"
              data-kind={
                dbKind === "persistent" ? "earlier" : (dbKind ?? "opening")
              }
            >
              {dbMessage}
              {view.dbState?.kind === "memory" &&
                view.dbState.exportBackup &&
                (hasRows || view.sessions.length > 1) &&
                !timerActive &&
                !inspecting && (
                  <>
                    {" "}
                    <SaveCopy app={app} words={words} />
                  </>
                )}
            </p>
          )}
        {!phone && keptWhere}
        {view.unsaved > 0 && (
          <p data-part="db-state" data-kind="unsaved" role="alert">
            {words.unsaved(view.unsaved)}{" "}
            <RescueButton app={app} words={words} />
          </p>
        )}
        {timerEnabled &&
          !timerActive &&
          !inspecting &&
          !moveLine &&
          !applyUpdate &&
          !installFailed &&
          !dbMessage &&
          dbKind === "persistent" &&
          view.unsaved === 0 &&
          !undoDelete &&
          !notice &&
          !hint &&
          (view.settings.timerInput !== "keys" ? (
            <Loaded at="hardware">
              <Waits fallback={null}>
                <HardwareLine
                  input={view.settings.timerInput}
                  language={view.settings.language}
                />
              </Waits>
            </Loaded>
          ) : (
            <PadLine host={hostPad} language={view.settings.language} />
          ))}
        {!phone && messages}
        {statusNav}
      </footer>
    </main>
  );
}

const bottomOf = (part: HTMLElement) => part.offsetTop + part.offsetHeight;

/**
 * The figure of a phone's timer and where what stands over it ends, from layout: a swipe or
 * a nudge moves them by transforms.
 */
function phoneGround(main: HTMLElement) {
  const figure = main.querySelector<HTMLElement>(
    ':scope > output[data-part="time"], :scope > [data-part="entry"]:not(:has([data-part="cubes-solved"]))',
  );
  let above = 0;
  for (const part of main.querySelectorAll<HTMLElement>(
    ':scope > :is([data-part="scramble"], [data-part="drill"], [data-part="cross"], [data-part="hand-keys"], [data-part="entry"]:has([data-part="cubes-solved"]))',
  ))
    if (part.offsetHeight) above = Math.max(above, bottomOf(part));
  // The scramble's steps hang under its last line.
  const scramble = main.querySelector<HTMLElement>(
    ':scope > [data-part="scramble"]',
  );
  for (const step of scramble?.querySelectorAll<HTMLElement>(
    ":scope > button",
  ) ?? [])
    if (step.offsetHeight && scramble)
      above = Math.max(above, scramble.offsetTop + bottomOf(step));
  return { figure, above };
}

const sessionPlate = (main: HTMLElement) =>
  main.querySelector<HTMLElement>('[data-action="session-switch"]');

/** The clear ground a standing line keeps on either side, and what it keeps to the time. */
const LINE_GAP = 8;
const LINE_REST = 16;

/** The timer's parts as they lie, the foot too: what a line on free ground keeps clear of. */
function boxesOf(main: HTMLElement): Box[] {
  const page = main.getBoundingClientRect();
  return [
    ...main.querySelectorAll(
      ':scope > :is([data-part]:not([data-heard], [data-part="message-place"], [data-part="end-foot"]), [data-visible]), :scope > [data-part="scramble"] > button, :scope > footer > *',
    ),
  ]
    .map((part) => part.getBoundingClientRect())
    .filter((part) => part.width > 0 && part.height > 0)
    .map((part) => ({
      left: part.left - page.left,
      right: part.right - page.left,
      top: part.top - page.top + main.scrollTop,
      bottom: part.bottom - page.top + main.scrollTop,
    }));
}

/** On the time's axis, as near to under the averages as it is free (free-ground.ts). */
function groundFor(line: HTMLElement, main: HTMLElement, figure: HTMLElement) {
  const averages =
    main.querySelector<HTMLElement>(':scope > [data-part="stats"]') ??
    main.querySelector<HTMLElement>(':scope > [data-part="time"]');
  return freeGround(
    { width: line.offsetWidth + 1, height: line.offsetHeight },
    boxesOf(main),
    {
      left: LINE_REST,
      top: LINE_REST,
      right: main.clientWidth - LINE_REST,
      bottom: main.clientHeight - LINE_GAP,
    },
    {
      x: figure.offsetLeft + figure.offsetWidth / 2,
      y: averages ? bottomOf(averages) + LINE_REST : main.clientHeight / 2,
    },
    LINE_GAP,
  );
}

/**
 * A phone's place for a line that stays while the timer waits (where the solves are kept):
 * out of the flow, so the picture, the averages and the time keep theirs when it comes.
 * Upright it stands on the free ground over the time or, with a long scramble there, under
 * it; on its side on the foot's row, growing up towards the time, and only where all of it
 * fits between the session's plate and the pictures. With no room for it the
 * line waits out of sight, and is not said yet.
 *
 * Every line due is here all the time, out of sight, and the first that fits is shown. So
 * each is measured as it would stand, and what is measured never depends on what is shown:
 * the choice cannot go back and forth (an offer measured by a guessed width did, 2026-12-24).
 *
 * Not on a phone, a line marked `data-ground` may stand wherever the timer is free.
 */
function StandingPlace({
  wide = false,
  onStand,
  children,
}: {
  /** Not a phone: over the time (or under it) whichever way the window lies. */
  wide?: boolean;
  /** The kind of the line that stands there to be read, or null. */
  onStand: (kind: string | null) => void;
  children: ReactNode;
}) {
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = place.current;
    const main = element?.parentElement;
    if (!element || !main) return;
    const measure = () => {
      fitNewScrambles();
      const lines = [...element.children] as HTMLElement[];
      let stands: HTMLElement | undefined;
      if (lines.length === 0) {
        onStand(null);
        return;
      }
      const { figure, above } = phoneGround(main);
      const parts = ([...main.children] as HTMLElement[]).filter(
        (part) =>
          part.offsetHeight > 0 &&
          // Its buttons for the keyboard alone and its words for the ear are not seen.
          part.matches(
            '[data-part]:not(footer, [data-heard], [data-part="message-place"])',
          ),
      );
      if (!wide && matchMedia("(orientation: landscape)").matches) {
        element.style.removeProperty("top");
        element.style.removeProperty("grid-row-start");
        // Between the session's plate and the pictures, whatever the session is called:
        // the sides are counted from the row's own edges, as the place's are.
        const foot = main.querySelector<HTMLElement>(":scope > footer");
        const row = foot?.getBoundingClientRect();
        const plate = sessionPlate(main)?.getBoundingClientRect();
        const pictures = main
          .querySelector(":scope > footer > [data-phone-nav]")
          ?.getBoundingClientRect();
        const start =
          row && plate?.width
            ? Math.ceil(plate.right - row.left) + LINE_GAP
            : 0;
        const end =
          row && pictures?.width
            ? Math.ceil(row.right - pictures.left) + LINE_GAP
            : 0;
        const put = (left: number, right: number) => {
          element.style.setProperty("--phone-message-start", `${left}px`);
          element.style.setProperty("--phone-message-end", `${right}px`);
        };
        // A plate and a cross do not wrap: a line is as wide as the place only if all it
        // holds is. (A pixel for sizes rounded to whole ones.)
        const within = (part: HTMLElement) =>
          part.offsetLeft >= -1 &&
          part.offsetLeft + part.offsetWidth <= element.offsetWidth + 1;
        const fits = (line: HTMLElement) => {
          if (
            ![line, ...(line.children as Iterable<HTMLElement>)].every(within)
          )
            return false;
          // The words are narrower than the place: only what stands over them counts.
          const middle = element.offsetLeft + element.offsetWidth / 2;
          const half = line.offsetWidth / 2;
          const ends = parts
            .filter(
              (part) =>
                part.offsetLeft < middle + half &&
                part.offsetLeft + part.offsetWidth > middle - half,
            )
            .map(bottomOf);
          const room = bottomOf(element) - Math.max(0, ...ends) - LINE_GAP;
          return line.offsetHeight <= room;
        };
        // What stands beside the axis (the picture, the averages, the times) ends the
        // ground for a line taller than the row.
        const from = foot?.offsetLeft ?? 0;
        const width = foot?.offsetWidth ?? 0;
        const left = Math.max(
          start,
          ...parts
            .map((part) => part.offsetLeft + part.offsetWidth - from)
            .filter((edge) => edge < width / 2)
            .map((edge) => edge + LINE_GAP),
        );
        const right = Math.max(
          end,
          ...parts
            .map((part) => part.offsetLeft - from)
            .filter((edge) => edge > width / 2)
            .map((edge) => width - edge + LINE_GAP),
        );
        // On the screen's axis, under the time; only where a long name leaves no line room
        // there, in the middle of the free ground beside it.
        const side = Math.max(180, start, end);
        for (const [before, after] of [
          [side, side],
          [start, end],
          [left, right],
        ] as const) {
          put(before, after);
          stands = lines.find(fits);
          if (stands) break;
        }
      } else if (figure) {
        const over = figure.offsetTop - above - 2 * LINE_GAP;
        // What is said right under the time belongs to it; the next part is the limit.
        const under = Math.max(
          bottomOf(figure),
          ...parts
            .filter((part) => part.matches('[data-part="time-under"]'))
            .map(bottomOf),
        );
        const next = Math.min(
          ...[...parts, main.lastElementChild as HTMLElement]
            .map((part) => part.offsetTop)
            .filter((top) => top >= under),
        );
        const below = next - under - 2 * LINE_GAP;
        let ground: ReturnType<typeof freeGround> = null;
        stands = lines.find((line) => {
          if (!wide || line.dataset.ground === undefined)
            return line.offsetHeight <= Math.max(over, below);
          ground = groundFor(line, main, figure);
          return ground !== null;
        });
        const height = stands?.offsetHeight ?? 0;
        const spare = (free: number) =>
          LINE_GAP + Math.min(LINE_REST - LINE_GAP, Math.max(0, free - height));
        // The phone's grid gaps change as the bars move. Anchor to the time row
        // so the line follows even before the next resize measurement.
        const before = height <= over || over >= below;
        const follow = !wide && before && figure.tagName === "OUTPUT";
        element.style.gridRowStart = follow ? "time" : "";
        // The figure sits just below the row edge to centre its digits.
        const top = follow
          ? Number.parseFloat(getComputedStyle(figure).top) || 0
          : figure.offsetTop;
        element.style.top = before
          ? `${top - spare(over) - height}px`
          : `${under + spare(below)}px`;
        const free = ground as ReturnType<typeof freeGround>;
        if (free) {
          element.style.top = `${free.top}px`;
          element.style.setProperty("--line-left", `${free.left}px`);
        }
      }
      for (const line of lines)
        line.toggleAttribute("data-stands", line === stands);
      onStand(stands?.dataset.kind ?? null);
    };
    const resize = new ResizeObserver(measure);
    const watched = new WeakSet<Element>();
    const watch = () => {
      for (const part of [
        main,
        ...main.children,
        ...element.children,
        // Another name makes it wider or narrower, and the row around it stays as it is.
        sessionPlate(main),
      ]) {
        if (!part || watched.has(part)) continue;
        watched.add(part);
        resize.observe(part);
      }
      measure();
    };
    watch();
    // The time's place is written on the timer itself (`usePhoneTimeLayout`), after its
    // size changed: the phone turned, a browser's bars gone.
    const layout = new MutationObserver(watch);
    layout.observe(main, {
      attributes: true,
      attributeFilter: ["style"],
      childList: true,
    });
    layout.observe(element, { childList: true });
    return () => {
      resize.disconnect();
      layout.disconnect();
    };
  }, [onStand, wide]);
  return (
    <div
      ref={place}
      data-part="message-place"
      data-standing=""
      data-wide={wide || undefined}
    >
      {children}
    </div>
  );
}

/**
 * A phone's message (DESIGN.md section 5): out of the flow, so nothing moves when it comes
 * or goes. Upright it stands in the free ground over the time, 16 px above the figure;
 * where that ground is too short for it (a long scramble, the drill's line, Multi-Blind's
 * counts on a small phone) it stands under the averages instead and the file steps back
 * while it does. On its side it is the middle of the status row (CSS alone). It comes on
 * the message's own fade and leaves on one as short, keeping its last words while they go.
 */
function MessagePlace({
  present,
  children,
}: {
  present: boolean;
  children: ReactNode;
}) {
  const last = useRef<ReactNode>(null);
  if (present) last.current = children;
  const [gone, setGone] = useState(!present);
  useEffect(() => {
    if (present) {
      setGone(false);
      return;
    }
    const timeout = setTimeout(() => setGone(true), 140);
    return () => clearTimeout(timeout);
  }, [present]);
  const place = useRef<HTMLDivElement>(null);
  const shown = present || !gone;
  useLayoutEffect(() => {
    const element = place.current;
    const main = element?.parentElement;
    if (!shown || !element || !main) return;
    const measure = () => {
      if (matchMedia("(orientation: landscape)").matches) {
        element.style.removeProperty("top");
        main.removeAttribute("data-message-over-file");
        return;
      }
      const { figure, above } = phoneGround(main);
      const height = element.offsetHeight;
      if (figure && figure.offsetTop - 16 - height >= above + 8) {
        element.style.top = `${figure.offsetTop - 16 - height}px`;
        main.removeAttribute("data-message-over-file");
        return;
      }
      // The averages share the bottom band with the picture, below the file.
      let under = figure ? bottomOf(figure) : above;
      for (const part of main.querySelectorAll<HTMLElement>(
        ':scope > [data-part="time-under"]',
      ))
        if (part.offsetHeight) under = Math.max(under, bottomOf(part));
      const foot = main.querySelector("footer");
      const top = Math.min(
        under + 12,
        (foot?.offsetTop ?? main.clientHeight) - height - 12,
      );
      element.style.top = `${top}px`;
      const file = main.querySelector<HTMLElement>(
        ':scope > [data-part="file"]',
      );
      main.toggleAttribute(
        "data-message-over-file",
        !!file && top + height + 8 > file.offsetTop,
      );
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(main);
    resize.observe(element);
    const { figure } = phoneGround(main);
    if (figure) resize.observe(figure);
    return () => {
      resize.disconnect();
      main.removeAttribute("data-message-over-file");
    };
  }, [shown]);
  if (!shown) return null;
  const leaving = !present;
  return (
    <div
      ref={place}
      data-part="message-place"
      data-leaving={leaving ? "" : undefined}
      inert={leaving || undefined}
    >
      {present ? children : last.current}
    </div>
  );
}

/** Choosing the cross: the key of each colour, by its English name's first letter. */
const PICK_KEYS: Record<CrossColour, string> = {
  white: "W",
  yellow: "Y",
  green: "G",
  blue: "B",
  red: "R",
  orange: "O",
};

/**
 * After a pick: every colour in play with its shortest cross, the shortest in `pb`, the
 * pick in `ink` on the `line` fill with how many turns its cross is longer than the shortest.
 */
function ChoiceResult({
  lengths,
  pick,
  colours,
  words,
}: {
  lengths: CrossLengths;
  pick: CrossColour;
  colours: readonly CrossColour[];
  words: Text;
}) {
  const cells = colours.flatMap((colour) => {
    const length = lengths[colour];
    return length === undefined ? [] : [{ colour, length }];
  });
  const shortest = Math.min(...cells.map(({ length }) => length));
  const over = (lengths[pick] ?? shortest) - shortest;
  return (
    <output data-part="choice-result">
      <CrossCells
        cells={cells}
        words={words}
        pick={pick}
        over={over}
        overTip={words.cross.overTip(over)}
      />
    </output>
  );
}
