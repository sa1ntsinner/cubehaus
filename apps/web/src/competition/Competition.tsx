import {
  type EventId,
  eventInfo,
  formatAverage,
  formatTime,
  newId,
} from "@cubehaus/core";
import { holdingFaces } from "@cubehaus/cube/holding";
import {
  createTimerState,
  OFFICIAL_TIMER_CONFIG,
  reduceTimer,
  type TimerConfig,
  type TimerInput,
  type TimerState,
} from "@cubehaus/timer";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AppView, createAppState } from "../app-state";
import { browserCallOutputs, type CallOutputs, createCaller } from "../calls";
import { haptic } from "../feel/haptics";
import { REST_MS } from "../input/attempt";
import {
  endHandBack,
  focusControl,
  giveKeysBack,
  strayControl,
  walkTo,
} from "../input/focus-intent";
import { useAttemptScreen, useAwake } from "../input/held-screen";
import { bindKeyboard } from "../input/keyboard";
import { useOver } from "../input/over";
import { watchSleep } from "../input/slept";
import { isTyping } from "../input/target";
import { bindTouch } from "../input/touch";
import { isTouchPhone, isTouchScreen } from "../input/touch-screen";
import { ScreenKeys } from "../keys/KeyLines";
import { actionKey, keysFor } from "../keys/keymap";
import { isMacPlatform, keyLabel } from "../keys/label";
import { goBack } from "../navigation";
import { formatRunning, inspectionDisplay } from "../running";
import { useLongScramble } from "../scramble/use-long-scramble";
import { Choice } from "../screens/Choice";
import { PossibleFacts } from "../screens/PossibleFacts";
import { useTarget } from "../screens/ProgressTarget";
import { eventMarks } from "../screens/PuzzleGlyph";
import { ScrambleReading } from "../screens/ScrambleReading";
import { Segmented } from "../screens/Segmented";
import { Moves } from "../screens/Timer";
import type { Text } from "../text";
import { useStored } from "../trainers/shared";
import { RoundTimes } from "./RoundTimes";
import {
  abandon,
  addScramble,
  begin,
  COMPETITION_EVENTS,
  callMode,
  countOf,
  createRun,
  declare,
  droppedOf,
  finish,
  moreRounds,
  nextRound,
  pauseLeadsOn,
  penaltyOpen,
  perRound,
  placeOf,
  ROUNDS,
  type Run,
  type RunLength,
  type RunSolve,
  readLength,
  record,
  resultText,
  resume,
  roundAverage,
  roundFormat,
  roundsOf,
  scrambleNow,
  scramblesWanted,
  summaryOf,
} from "./run";
import { liveRun, readRuns, saveRun } from "./store";
import { type CompetitionWords, competitionWords } from "./words";
import "../design/safe-area.css";
import "./competition.css";
import "./behavior.css";
import { WayBack } from "../screens/WayBack";

const TEST = import.meta.env.VITE_TEST_HOOKS === "1";

/** One round or five: a choice of this device's, not synced (the browser keeps it). */
const LENGTH_KEY = "cubehaus.competition.rounds";
const LENGTHS = ["1", "5"] as const;
function readKept(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function keep(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Then it is chosen for this visit only.
  }
}
/** Where the mouse may time as Space does: the large figure (DESIGN.md section 18). */
const FIGURE = '[data-part="competition"] [data-part="comp-figure"]';
/**
 * The stage it stands on, between the scramble and the foot, where the mouse holds as on
 * the figure. Not the page's edges: an attempt begun here by a stray click is not undone.
 */
const GROUND = '[data-part="comp-stage"]';
const isCompetitionEvent = (value: string): value is EventId =>
  (COMPETITION_EVENTS as readonly string[]).includes(value);

/**
 * A test build places the judge's calls on a stand-in output that only writes them down
 * (`window.cubehausCalls`), unless it is asked to sound (`?test-sound=1`): no test plays
 * through the speakers.
 */
function callOutputs(): CallOutputs & { unlock(): void } {
  if (!TEST || new URLSearchParams(location.search).get("test-sound") === "1")
    return browserCallOutputs();
  const host = window as unknown as { cubehausCalls?: string[] };
  host.cubehausCalls = [];
  return {
    unlock() {},
    voice: {
      play(clip) {
        host.cubehausCalls?.push(clip);
        return () => {};
      },
    },
  };
}

/** A scramble of the event: the official generator, or a test build's fixed one. */
async function drawScramble(event: EventId): Promise<string> {
  const fixed = TEST
    ? new URLSearchParams(location.search).get("test-scramble")
    : null;
  if (fixed && event === "333") return fixed;
  const { cubingGenerate } = await import("@cubehaus/scramble/cubing");
  return cubingGenerate(event);
}

/**
 * The competition run (DESIGN.md section 14e, `#/competition`): one round or five of the
 * event's own format (an average of five, or a mean of three), timed as the timer times,
 * on the timer's own parts: its machine (`@cubehaus/timer`), its keys and touch
 * (`input/keyboard.ts`, `input/touch.ts`), the inspection count and the judge's calls.
 * Inspection is the official 15 seconds whatever the person's setting. A solve is timed
 * once: no delete, no re-solve, no skipped scramble; a +2 or a DNF is declared on the
 * newest solve until the next attempt begins. After a round its result stands until the
 * next round or the finish is chosen; each finished round is a result of its own. The run
 * is kept apart from the sessions (run.ts, store.ts); opened again, it goes on where it
 * stopped, or is abandoned on purpose.
 */
export function Competition({
  app,
  view,
  words,
}: {
  app: ReturnType<typeof createAppState>;
  view: AppView;
  words: Text;
}) {
  const language: "ru" | "en" = view.settings.language === "ru" ? "ru" : "en";
  const c = competitionWords[language];
  const precision = view.settings.precision;
  const settings = app.storedSettings();
  const opening = view.dbState === null;
  const [storedEvent, storeEvent] = useStored<EventId>(
    app,
    view,
    "competition.event",
    "333",
    isCompetitionEvent,
  );

  // One round or five: this device's own choice, kept for next time.
  const [length, setLength] = useState<RunLength>(() =>
    readLength(readKept(LENGTH_KEY)),
  );

  // The run on screen: going on, or just finished (its results stand until it is left).
  const [run, setRun] = useState<Run | null>(null);
  const [loaded, setLoaded] = useState(false);
  const current = useRef<Run | null>(null);
  current.current = run;
  const [asking, setAsking] = useState(false);
  const askingRef = useCallback((button: HTMLButtonElement | null) => {
    if (button) walkTo(button);
  }, []);
  const [failed, setFailed] = useState(false);
  const unsaved = useRef(false);
  // The run as last written: the page says when what it shows is kept (data-kept).
  const [kept, setKept] = useState<Run | null>(null);
  // The event's target (Progress › Target): the round's line says what the last solve
  // needs for it.
  const [target] = useTarget(
    run && eventInfo(run.event).kind === "time" ? run.event : undefined,
    settings ?? undefined,
  );
  // A long scramble, part by part (DESIGN.md section 18a): offered as on the timer, by the
  // lines it stands on here. While it is open the keys and touches are its own.
  const scrambleLine = useRef<HTMLParagraphElement>(null);
  const surface = useRef<HTMLElement>(null);
  const long = useLongScramble(
    scrambleLine,
    run && run.stage !== "pause" ? scrambleNow(run) : null,
  );
  const [reading, setReading] = useState<HTMLElement | null>(null);
  const readingNow = useRef(false);
  readingNow.current = reading !== null;
  const readingPlace = useRef<{ scramble: string; at: number } | null>(null);

  // The runs kept: the one going on is taken up again where it stopped.
  useEffect(() => {
    if (!settings) {
      if (!opening) setLoaded(true);
      return;
    }
    let stale = false;
    void readRuns(settings)
      .catch(() => [])
      .then((runs) => {
        if (stale) return;
        const going = liveRun(runs);
        if (going && !current.current) {
          const back = resume(going);
          unsaved.current = back !== going && back.begun !== going.begun;
          if (back.solves.length !== going.solves.length)
            unsaved.current = true;
          setRun(back);
        }
        setLoaded(true);
      });
    return () => {
      stale = true;
    };
  }, [settings, opening]);

  // Every change is kept as it happens, after the screen has drawn it: nothing is written
  // on the press or release that times a solve.
  useEffect(() => {
    if (!run || !unsaved.current) return;
    unsaved.current = false;
    if (settings)
      void saveRun(settings, run).then(
        () => setKept(run),
        () => {},
      );
  }, [run, settings]);
  /**
   * A change to the run. One that changes the screen (a start, the next round, Finish,
   * Abandon) is written before it is drawn, so a page left at once keeps it (store.ts
   * journals it synchronously); one made by the press or the release that times is
   * written once the screen has drawn it.
   */
  const change = (next: Run, at: "now" | "drawn" = "drawn") => {
    if (next === current.current) return;
    current.current = next;
    if (at === "now" && settings) {
      unsaved.current = false;
      void saveRun(settings, next).then(
        () => setKept(next),
        () => {},
      );
    } else unsaved.current = true;
    setRun(next);
  };

  // The scrambles are drawn ahead, one at a time, and kept in the run before they show.
  const drawing = useRef(false);
  const live =
    run !== null && (run.stage === "solving" || run.stage === "pause");
  const drawn = run?.scrambles.length ?? 0;
  const runId = run?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new scramble or run draws the next.
  useEffect(() => {
    const now = current.current;
    if (
      !now ||
      !live ||
      drawing.current ||
      drawn >= scramblesWanted(now) ||
      failed
    )
      return;
    drawing.current = true;
    void drawScramble(now.event).then(
      (scramble) => {
        drawing.current = false;
        const latest = current.current;
        if (latest?.id === now.id) change(addScramble(latest, scramble));
      },
      () => {
        drawing.current = false;
        setFailed(true);
      },
    );
  }, [runId, live, drawn, failed, run?.stage]);

  // The timer's machine, as the timer runs it.
  const [state, setState] = useState<TimerState>(createTimerState);
  const machine = useRef(state);
  const [shownMs, setShownMs] = useState(0);
  const [said, setSaid] = useState("");
  const latest = useRef<{
    dispatch(input: TimerInput): void;
    handle(key: KeyboardEvent, current: string): boolean;
  }>({ dispatch: () => {}, handle: () => false });

  // The judge's calls at 8 and 12: the person's own sound, or the judge's voice when the
  // calls are off (a competition has them).
  const [outputs] = useState(callOutputs);
  const callSettings = useRef({
    mode: callMode(view.settings.calls),
    language,
  });
  callSettings.current = { mode: callMode(view.settings.calls), language };
  const [caller] = useState(() =>
    createCaller(() => callSettings.current, outputs),
  );
  const callsNow = callSettings.current.mode;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new choice or language loads its clips.
  useEffect(() => {
    caller.prepare();
  }, [caller, callsNow, language]);
  useEffect(() => () => caller.quiet(), [caller]);

  const config = (event: EventId): TimerConfig => ({
    ...OFFICIAL_TIMER_CONFIG,
    inspectionMs: eventInfo(event).inspectionMs ?? 15_000,
    holdMs: view.settings.holdMs,
  });

  const stoppedAt = useRef(Number.NEGATIVE_INFINITY);
  const dispatch = (input: TimerInput) => {
    const now = current.current;
    const previous = machine.current;
    const idle = previous.phase === "idle" || previous.phase === "stopped";
    // An attempt starts only on a solve that is due and whose scramble is there.
    if (
      idle &&
      previous.inspectionStartedAt === null &&
      previous.holdStartedAt === null
    ) {
      if (
        input.type === "press" &&
        (!now || scrambleNow(now) === null || asking || readingNow.current)
      )
        return;
    }
    if (!now) return;
    if (
      (input.type === "press" || input.type === "release") &&
      callSettings.current.mode !== "off"
    )
      outputs.unlock();
    const { state: next, effects } = reduceTimer(
      previous,
      input,
      config(now.event),
    );
    machine.current = next;
    app.activity.timing("timer", next);
    if (next !== previous) setState(next);
    if (
      previous.inspectionStartedAt === null &&
      next.inspectionStartedAt !== null
    ) {
      setShownMs(0);
      setSaid("");
    }
    if (
      previous.inspectionStartedAt !== null &&
      next.inspectionStartedAt === null
    )
      caller.quiet();
    if (next.phase === "running" && previous.phase !== "running") {
      setShownMs(0);
      haptic("start");
    }
    if (previous.phase === "running" && next.phase !== "running")
      haptic("stop");
    for (const effect of effects) {
      if (effect.type === "inspectionStarted") {
        caller.inspect(effect.at);
        change(begin(now));
      } else if (effect.type === "call") {
        // Back from another tab the calls that were due there are not made late.
        const from = next.inspectionStartedAt;
        if (input.type === "slept") continue;
        if (from === null || input.at - from < effect.seconds * 1000 + 1000)
          caller.call(effect.seconds);
      } else if (effect.type === "solve") {
        const solve: RunSolve = {
          timeMs: effect.timeMs,
          plus2: effect.plus2,
          dnf: effect.dnf,
          inspectionMs: effect.inspectionMs,
          startedAt: Math.round(
            Date.now() - (performance.now() - effect.startedAt),
          ),
        };
        stoppedAt.current = performance.now();
        const after = record(current.current ?? now, solve);
        change(after);
        app.activity.solve({ input: "keyboard", timeMs: effect.timeMs });
        setSaid(c.said(resultText(solve, precision)));
      }
    }
  };

  /** Keys the timer's binding does not take: the judge's penalties, the next round. */
  const handle = (key: KeyboardEvent, state: string): boolean => {
    const now = current.current;
    if (
      !now ||
      state === "typing" ||
      state === "modal" ||
      state === "inspecting"
    )
      return false;
    if (key.metaKey || key.ctrlKey || key.altKey) return false;
    const phase = machine.current.phase;
    if (phase !== "idle" && phase !== "stopped") return false;
    if (asking) return false;
    if (
      now.stage === "pause" &&
      (key.code === "Space" || key.key === "Enter")
    ) {
      if (!key.repeat) goOn();
      return true;
    }
    for (const [id, penalty] of [
      ["solve.plus2", "plus2"],
      ["solve.dnf", "dnf"],
    ] as const)
      if (penaltyOpen(now) && actionKey(view.keymap, id, key)) {
        // A judge's next action ends any pending focus return from help.
        endHandBack();
        const after = declare(now, penalty);
        change(after);
        // The buttons are not under the focus: what the solve is now is said.
        const solve = after.solves.at(-1);
        if (solve) setSaid(c.said(resultText(solve, precision)));
        return true;
      }
    return false;
  };

  /** From the pause: `next` round, or `finish` here; the pause's primary when not said. */
  const goOn = (way?: "next" | "finish") => {
    const now = current.current;
    if (now?.stage !== "pause") return;
    // The other hand coming down with the stop, on a key or on a plate, does not end the
    // pause, and with it the chance to declare a penalty.
    if (performance.now() - stoppedAt.current < REST_MS) return;
    const next = way ? way === "next" && moreRounds(now) : pauseLeadsOn(now);
    // The new round starts from an empty figure; the stopped time was the last round's.
    machine.current = createTimerState();
    setState(machine.current);
    setSaid("");
    change(next ? nextRound(now, Date.now()) : finish(now, Date.now()), "now");
  };

  latest.current = { dispatch, handle };

  const { startMode, holdMs } = view.settings;
  const [startCode = null] = keysFor(view.keymap, "timer.start");
  const [leftCode = ""] = keysFor(view.keymap, "timer.handLeft");
  const [rightCode = ""] = keysFor(view.keymap, "timer.handRight");
  const holdRef = useRef(holdMs);
  holdRef.current = holdMs;
  const timing = live;
  useLayoutEffect(() => {
    if (!timing) return;
    const unbindKeyboard = bindKeyboard(
      window,
      (input) => latest.current.dispatch(input),
      () => machine.current.phase,
      {
        startMode,
        startCode,
        handCodes: [leftCode, rightCode],
        enterOnControl: true,
        get holdMs() {
          return holdRef.current;
        },
        inspecting: () => machine.current.inspectionStartedAt !== null,
        holding: () => machine.current.holdStartedAt !== null,
        modal: () =>
          readingNow.current ||
          document.querySelector('[data-part="keys-help"]') !== null,
        handle: (key, current) => latest.current.handle(key, current),
      },
    );
    const unbindTouch = bindTouch(
      window,
      (input) => latest.current.dispatch(input),
      () => machine.current.phase,
      {
        mouseOn: FIGURE,
        mouseGround: GROUND,
        holdMs: () => holdRef.current,
      },
    );
    // No Escape out of an attempt: a judge does not give the scramble back. Heard before
    // the timer's binding and the screen's own Escape, and kept from both.
    const keepRun = (event: KeyboardEvent) => {
      // WebKit otherwise goes back a page between solves.
      if (event.key === "Backspace" && !isTyping(event.target)) {
        event.preventDefault();
        return;
      }
      if (event.key !== "Escape") return;
      const now = machine.current;
      const busy =
        now.inspectionStartedAt !== null ||
        now.holdStartedAt !== null ||
        now.phase === "holding" ||
        now.phase === "ready" ||
        now.phase === "running";
      if (!busy) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", keepRun, true);
    const hidden = (event: Event) => {
      if (!document.hidden) {
        // The spoken calls still ahead are placed again; one gone by stays unsaid.
        const from = machine.current.inspectionStartedAt;
        if (from !== null) caller.inspect(from);
        return;
      }
      caller.quiet();
      unbindKeyboard.reset();
      // An inspection begun is an attempt begun: as at a table it goes on, looked at or
      // not. Only the hold is let go.
      latest.current.dispatch({ type: "blur", at: event.timeStamp });
    };
    document.addEventListener("visibilitychange", hidden);
    const awake = watchSleep((ms) =>
      latest.current.dispatch({ type: "slept", ms }),
    );
    return () => {
      awake();
      unbindKeyboard();
      unbindTouch();
      window.removeEventListener("keydown", keepRun, true);
      document.removeEventListener("visibilitychange", hidden);
      // Leaving in the middle of an attempt: the run keeps it as begun, and taken up
      // again it is a DNF (run.ts, resume).
      if (
        machine.current.phase !== "stopped" &&
        machine.current.phase !== "idle"
      )
        machine.current = createTimerState();
    };
  }, [timing, startMode, startCode, leftCode, rightCode, caller]);

  // The clock: inspection counted, the calls made, the running time shown.
  const phase = state.phase;
  const inspecting = state.inspectionStartedAt !== null;
  useEffect(() => {
    if (!inspecting && phase !== "holding" && phase !== "running") return;
    let frame = 0;
    const tick = (at: number) => {
      latest.current.dispatch({ type: "tick", at });
      const now = machine.current;
      const from = now.startedAt ?? now.inspectionStartedAt;
      if (from !== null) setShownMs(Math.max(0, at - from));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [inspecting, phase]);

  // The screen stays on through the run, its pauses too.
  useAwake(live);
  useAttemptScreen(inspecting || (phase !== "idle" && phase !== "stopped"));

  // Escape at rest goes back to the timer, the run kept; with the question open, it
  // closes the question.
  useLayoutEffect(() => {
    function close(event: KeyboardEvent) {
      if (event.defaultPrevented || event.key !== "Escape" || event.repeat)
        return;
      // The open scramble takes its own Escape (its window's cancel).
      if (readingNow.current) return;
      event.preventDefault();
      if (asking) setAsking(false);
      else goBack();
    }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [asking]);

  const start = (event: EventId) => {
    setFailed(false);
    machine.current = createTimerState();
    setState(machine.current);
    setSaid("");
    change(createRun(newId(Date.now()), event, Date.now(), length), "now");
  };

  // Before a run: Space or Enter starts it, as the plate does.
  const choosing = loaded && (run === null || run.stage === "abandoned");
  const chosen = storedEvent;
  // Bound with the start screen's commit, so a key the moment it shows is not lost.
  // biome-ignore lint/correctness/useExhaustiveDependencies: start reads the run through refs.
  useLayoutEffect(() => {
    if (!choosing || chosen === null) return;
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.code !== "Space" && event.key !== "Enter") return;
      const target = event.target as Element | null;
      if (
        target?.closest?.(
          '[role="combobox"], [role="listbox"], [data-part="choice-list"]',
        )
      )
        return;
      if (
        target?.closest?.("button, a") &&
        !target.closest('[data-action="competition-start"]') &&
        !strayControl(target)
      )
        return;
      strayControl(target)?.blur();
      event.preventDefault();
      if (chosen) start(chosen);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [choosing, chosen, length]);

  // The end: Space or Enter leaves, as Done does.
  const done = run?.stage === "done";
  useLayoutEffect(() => {
    if (!done) return;
    const from = performance.now();
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.code !== "Space" && event.key !== "Enter") return;
      if (
        (event.target as Element | null)?.closest?.("button, a") &&
        !strayControl(event.target)
      )
        return;
      strayControl(event.target)?.blur();
      event.preventDefault();
      // The press that brought the results, twice: they are to be seen first.
      if (event.timeStamp - from < REST_MS) return;
      goBack();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [done]);

  // The new round's figure and the start's: the focus is the page's, so Space times.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the stage changes.
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active.closest('[data-part="competition"] button')
    )
      active.blur();
  }, [run?.stage]);

  const line = (id: string, title: string, keys: readonly string[]) => ({
    id: `competition.${id}`,
    title,
    keys,
  });
  const startKeys =
    startMode === "two-hand" ? [leftCode, rightCode] : [startCode ?? "Space"];
  const lines = [
    ...(choosing ? [line("start", c.start, ["Space", "Enter"])] : []),
    ...(live
      ? [
          line("time", c.keyTimes, startKeys),
          line("plus2", c.keyPlus2, keysFor(view.keymap, "solve.plus2")),
          line("dnf", c.keyDnf, keysFor(view.keymap, "solve.dnf")),
          line("on", c.keyOn, ["Space", "Enter"]),
        ]
      : []),
    ...(done ? [line("done", c.done, ["Space", "Enter"])] : []),
    line("back", c.keyBack, ["Escape"]),
  ];
  const header = (
    <header data-part="comp-head" data-no-timer="">
      <WayBack data-action="competition-close" />
      <h1>{c.title}</h1>
      <ScreenKeys lines={lines} words={words} closeLabel={c.title} />
    </header>
  );

  useOver(surface, `${choosing} ${run?.stage}`);
  if (!loaded || (choosing && chosen === null))
    return (
      <main data-part="competition" data-look="page" data-stage="loading">
        {header}
      </main>
    );

  if (choosing && chosen !== null)
    return (
      <main data-part="competition" data-look="page" data-stage="start">
        {header}
        <section data-part="comp-start" data-no-timer="">
          <Choice
            value={chosen}
            data-look="menu"
            data-action="competition-event"
            aria-label={c.event}
            marks={eventMarks(
              COMPETITION_EVENTS,
              holdingFaces(view.settings.holding),
            )}
            onChange={(next) => {
              if (isCompetitionEvent(next)) storeEvent(next);
            }}
            // Opened with the mouse, the list leaves Space to the start, whatever was
            // pressed in it.
            onClose={() => {
              if (strayControl(document.activeElement)) giveKeysBack();
            }}
          >
            {COMPETITION_EVENTS.map((id) => (
              <option key={id} value={id}>
                {eventInfo(id).label}
              </option>
            ))}
          </Choice>
          <Segmented
            part="comp-length"
            options={LENGTHS}
            value={length === 5 ? "5" : "1"}
            label={c.rounds}
            name={(each) => (each === "1" ? c.one : c.five)}
            onChange={(each) => {
              const next = readLength(each);
              setLength(next);
              keep(LENGTH_KEY, String(next));
            }}
            item={(each) => ({
              "data-action": "competition-length",
              "data-length": each,
            })}
          />
          <button
            type="button"
            data-action="competition-start"
            data-look="plate"
            data-weight="primary"
            aria-keyshortcuts="Space Enter"
            onClick={() => start(chosen)}
          >
            {c.start}
          </button>
          {import.meta.env.VITE_ROOMS !== "0" && (
            <a data-look="plate" data-action="competition-rooms" href="#/rooms">
              {words.language === "ru" ? "Собирать вместе" : "Solve together"}
            </a>
          )}
        </section>
      </main>
    );

  if (!run) return null;

  if (run.stage === "done")
    return (
      <main
        data-part="competition"
        data-look="page"
        data-stage="done"
        data-kept={kept === run || undefined}
      >
        {header}
        <Results run={run} c={c} precision={precision} />
        <p data-part="comp-actions" data-no-timer="">
          <button
            type="button"
            data-action="competition-done"
            aria-keyshortcuts="Space Enter"
            data-look="plate"
            data-weight="primary"
            onClick={() => goBack()}
          >
            {c.done}
          </button>
        </p>
      </main>
    );

  const place = placeOf(run);
  const per = perRound(run.event);
  const format = roundFormat(run.event);
  const round = run.solves.slice(place.round * per, (place.round + 1) * per);
  const scramble = scrambleNow(run);
  const pause = run.stage === "pause";
  const average = pause ? roundAverage(round, precision, format) : Number.NaN;
  const leads = pause && pauseLeadsOn(run);
  const newest = round.at(-1);
  const settled = phase === "idle" || phase === "stopped";
  const open = settled && penaltyOpen(run);
  const touch = isTouchScreen();

  // The large figure: inspection's count, the held zero, the running time, the newest
  // solve of the round at rest, the round's average in its pause.
  const shownInspection =
    inspecting && phase !== "running" ? inspectionDisplay(shownMs) : null;
  const figure = shownInspection
    ? shownInspection.text
    : phase === "running"
      ? formatRunning(shownMs, view.settings.running, run.event)
      : phase === "holding" || phase === "ready"
        ? formatTime(0, { precision })
        : pause
          ? formatAverage(average, { precision })
          : newest && settled
            ? resultText(newest, precision)
            : formatTime(0, { precision });
  const look = shownInspection
    ? "inspecting"
    : phase === "holding"
      ? "holding"
      : phase === "ready"
        ? "ready"
        : phase === "running"
          ? "running"
          : pause
            ? Number.isFinite(average)
              ? "average"
              : "dnf"
            : newest
              ? newest.dnf
                ? "dnf"
                : newest.plus2 > 0
                  ? "plus2"
                  : "result"
              : "empty";
  const cue = (() => {
    if (phase === "ready") return touch ? "" : c.letGo;
    if (shownInspection?.penalty === "dnf") return c.over17;
    if (!settled) return "";
    if (pause) return format;
    if (scramble === null) return failed ? c.noScramble : c.preparing;
    if (run.solves.length === 0 && !touch) return c.pressSpace;
    return "";
  })();
  const dropped = droppedOf(round, precision, format);
  // The keys the person chose, as the timer prints them; one taken off is not printed.
  const keyOf = (id: string) => {
    const [key] = keysFor(view.keymap, id);
    return key && keyLabel(key, isMacPlatform(), words.language);
  };
  const keyTip = (name: string, id: string) =>
    [name, keyOf(id)].filter(Boolean).join(" · ");

  return (
    <main
      ref={surface}
      data-part="competition"
      data-look="page"
      data-stage={run.stage}
      data-kept={kept === run || undefined}
      data-phase={phase}
      data-inspecting={inspecting || undefined}
      data-event={run.event}
      data-calls={callsNow}
      data-touch-phone={isTouchPhone() || undefined}
      style={{ "--hold": `${holdMs}ms` } as CSSProperties}
    >
      {header}
      <p data-part="comp-place" data-no-timer="" data-round={place.round + 1}>
        {run.rounds === ROUNDS
          ? c.roundOf(place.round + 1, ROUNDS)
          : c.round(place.round + 1)}
      </p>
      <ol data-part="comp-times" aria-label={c.round(place.round + 1)}>
        {Array.from({ length: per }, (_, index) => {
          const solve = round[index];
          const due = !pause && index === round.length;
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: the round's fixed places.
              key={index}
              data-solve={index + 1}
              data-due={due || undefined}
              data-dropped={(solve && dropped.has(index)) || undefined}
              data-penalty={
                solve
                  ? solve.dnf
                    ? "dnf"
                    : solve.plus2 > 0
                      ? "plus2"
                      : "ok"
                  : undefined
              }
            >
              {solve ? resultText(solve, precision) : "–"}
            </li>
          );
        })}
      </ol>
      {/* One solve to go: what it can make of the round. It keeps its room through the
          attempt, out of sight with the times (competition.css). */}
      {!pause && round.length === per - 1 && (
        <PossibleFacts
          values={round.map((solve) => countOf(solve, precision))}
          stat={format === "mo3" ? { kind: "mo", n: 3 } : { kind: "ao", n: 5 }}
          target={target}
          precision={precision}
          words={words.averageWindow.possible}
          part="comp-possible"
        />
      )}
      <p data-heard data-part="scramble-heard" lang="en">
        {pause ? "" : (scramble ?? "")}
      </p>
      <p
        ref={scrambleLine}
        data-part="comp-scramble"
        data-no-timer="mouse"
        data-ready={scramble !== null || undefined}
      >
        {!pause && scramble !== null && (
          <span data-part="scramble-moves" aria-hidden="true">
            <Moves line={scramble} event={run.event} upto={null} />
          </span>
        )}
        {!pause && settled && long && scramble !== null && (
          // The timer's glyph, in the left margin by the moves (design/competition.css).
          <button
            type="button"
            data-no-timer
            data-action="scramble-read"
            aria-label={words.reading.open}
            title={words.reading.open}
            onClick={(press) => setReading(press.currentTarget)}
          />
        )}
      </p>
      {reading && !pause && scramble !== null && (
        <ScrambleReading
          scramble={scramble}
          event={run.event}
          words={words}
          opener={reading}
          start={
            readingPlace.current?.scramble === scramble
              ? readingPlace.current.at
              : 0
          }
          onPlace={(at) => {
            readingPlace.current = { scramble, at };
          }}
          onClose={() => {
            const opener = reading;
            setReading(null);
            requestAnimationFrame(() => {
              if (opener.isConnected) focusControl(opener);
            });
          }}
        />
      )}
      <div data-part="comp-stage">
        <output
          data-part="comp-figure"
          aria-live="off"
          data-look={look}
          data-band={shownInspection?.band}
          data-penalty={shownInspection?.penalty}
          data-armed={phase === "ready" || undefined}
        >
          {figure}
        </output>
        <p data-part="comp-line">{cue}</p>
        <p
          data-part="comp-penalties"
          data-no-timer=""
          data-shown={open || undefined}
        >
          <button
            type="button"
            data-action="competition-plus2"
            data-look="toggle"
            data-size="compact"
            data-tone="warn"
            data-label={c.plus2}
            aria-pressed={!!newest && !newest.dnf && newest.plus2 > 0}
            aria-keyshortcuts={keyOf("solve.plus2")}
            title={keyTip(c.plus2, "solve.plus2")}
            disabled={!open}
            onClick={() =>
              current.current && change(declare(current.current, "plus2"))
            }
          >
            {newest && newest.plus2 > 1 ? "+4" : c.plus2}
          </button>
          <button
            type="button"
            data-action="competition-dnf"
            data-look="toggle"
            data-size="compact"
            data-tone="error"
            data-label={c.dnf}
            aria-pressed={!!newest?.dnf}
            aria-keyshortcuts={keyOf("solve.dnf")}
            title={keyTip(c.dnf, "solve.dnf")}
            disabled={!open}
            onClick={() =>
              current.current && change(declare(current.current, "dnf"))
            }
          >
            {c.dnf}
          </button>
        </p>
      </div>
      <div data-part="comp-foot" data-no-timer="">
        {asking ? (
          <p data-part="comp-ask">
            <span>{c.abandonAsk}</span>
            <button
              type="button"
              data-action="competition-abandon-yes"
              data-look="plate"
              data-size="compact"
              data-tone="danger"
              onClick={() => {
                setAsking(false);
                if (current.current)
                  change(abandon(current.current, Date.now()), "now");
              }}
            >
              {c.abandon}
            </button>
            <button
              type="button"
              data-action="competition-abandon-no"
              data-look="plate"
              data-size="compact"
              // The button that asked is gone: the hand is on the answer that loses nothing.
              ref={askingRef}
              onClick={() => setAsking(false)}
            >
              {c.cancel}
            </button>
          </p>
        ) : (
          <>
            {pause && moreRounds(run) && (
              <button
                type="button"
                data-action="competition-next"
                data-look="plate"
                data-weight={leads ? "primary" : undefined}
                aria-keyshortcuts={leads ? "Space Enter" : undefined}
                onClick={() => goOn("next")}
              >
                {c.nextRound}
              </button>
            )}
            {pause && (
              <button
                type="button"
                data-action="competition-finish"
                data-look="plate"
                data-weight={leads ? undefined : "primary"}
                aria-keyshortcuts={leads ? undefined : "Space Enter"}
                onClick={() => goOn("finish")}
              >
                {c.finish}
              </button>
            )}
            {failed && scramble === null && !pause && (
              <button
                type="button"
                data-action="competition-retry"
                data-look="plate"
                onClick={() => setFailed(false)}
              >
                {c.retry}
              </button>
            )}
            {!pause && (
              <button
                type="button"
                data-action="competition-abandon"
                data-look="plate"
                data-size="compact"
                data-tone="quiet"
                onClick={() => setAsking(true)}
              >
                {c.abandon}
              </button>
            )}
          </>
        )}
      </div>
      <p data-part="time-said" data-heard aria-live="polite">
        {pause
          ? c.roundSaid(place.round + 1, formatAverage(average, { precision }))
          : failed && scramble === null
            ? c.noScramble
            : said}
      </p>
    </main>
  );
}

/**
 * The end. One round: its result large, its times under it. More: the mean of the rounds'
 * results large, one row a round, and the worst solve.
 */
export function Results({
  run,
  c,
  precision,
}: {
  run: Run;
  c: CompetitionWords;
  precision: 2 | 3;
}) {
  const rounds = roundsOf(run, precision);
  const [only] = rounds;
  if (rounds.length === 1 && only)
    return (
      <section data-part="comp-results" data-no-timer="" data-rounds="1">
        <p data-part="comp-mean">
          <data data-part="comp-mean-value" value={only.average}>
            {formatAverage(only.average, { precision })}
          </data>
          <span data-part="comp-mean-name">{only.format}</span>
        </p>
        <RoundTimes round={only} precision={precision} />
      </section>
    );
  const summary = summaryOf(run, precision);
  const worst = summary.worst;
  const worstSolve = worst ? run.solves[worst.index] : undefined;
  return (
    <section data-part="comp-results" data-no-timer="">
      {/* Finished before the fifth round there is no mean, and nothing stands for it. */}
      {!Number.isNaN(summary.mean) && (
        <p data-part="comp-mean">
          <data data-part="comp-mean-value" value={summary.mean}>
            {formatAverage(summary.mean, { precision })}
          </data>
          <span data-part="comp-mean-name">{c.mean}</span>
        </p>
      )}
      <ul data-look="group" data-part="comp-averages" aria-label={c.averages}>
        {rounds.map((round) => (
          <li
            key={round.round}
            data-round={round.round + 1}
            data-dnf={round.average === Infinity || undefined}
          >
            <span>{c.round(round.round + 1)}</span>
            <data value={round.average}>
              {formatAverage(round.average, { precision })}
            </data>
          </li>
        ))}
        {worst && worstSolve && (
          <li data-part="comp-worst" data-dnf={worstSolve.dnf || undefined}>
            <span>{c.worst}</span>
            <data value={worst.value}>{resultText(worstSolve, precision)}</data>
          </li>
        )}
      </ul>
    </section>
  );
}
