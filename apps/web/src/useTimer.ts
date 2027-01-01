import {
  type EventId,
  eventInfo,
  type InputKind,
  newId,
  type Session,
  type Solve,
} from "@cubehaus/core";
import {
  createTimerState,
  OFFICIAL_TIMER_CONFIG,
  reduceTimer,
  type TimerConfig,
  type TimerEffect,
  type TimerInput,
  type TimerState,
} from "@cubehaus/timer";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { browserCallOutputs, createCaller } from "./calls";
import { haptic } from "./feel/haptics";
import { sliding } from "./feel/screens";
import { linkState, listenLink, stopLink } from "./hardware/link";
import { useTimerButton } from "./input/activation";
import { attemptStage, setAttempt } from "./input/attempt";
import { endHandBack } from "./input/focus-intent";
import { useAttemptScreen } from "./input/held-screen";
import { bindKeyboard } from "./input/keyboard";
import { watchSleep } from "./input/slept";
import { timerCube } from "./input/smart-cube";
import { bindTouch } from "./input/touch";
import { type Action, createKeyEngine, type KeyState } from "./keys/engine";
import { type Keymap, keysFor } from "./keys/keymap";
import { guardAppRoutes, inPhoneApp } from "./phone-app";
import { nextDigit } from "./running";
import { activeSplitNames, type Settings } from "./settings";
import type { TimerSeed } from "./testing/seed";
import { beat, readyByPress } from "./trainers/beat-audio";

type SolveEffect = Extract<TimerEffect, { type: "solve" }>;
type Source = Exclude<InputKind, "manual">;
type Attempt = {
  sessionId: string;
  event: EventId;
  scramble: string;
  input: InputKind;
};

/**
 * Whether an input may wake the audio for the inspection calls. A press, and its release
 * too: iOS Safari lets audio start only from the end of a touch (touchend), so a context
 * resumed at the press alone stayed suspended and the 8 s tick was never heard.
 */
function unlocks(input: TimerInput): boolean {
  return (
    input.type === "activate" ||
    input.type === "press" ||
    input.type === "release"
  );
}

export function sessionTimerConfig(
  event: EventId,
  settings: Pick<Settings, "inspection" | "holdMs"> &
    Partial<Pick<Settings, "entry" | "splits">>,
): TimerConfig {
  const splitNames = activeSplitNames(event, {
    entry: settings.entry ?? "timer",
    splits: settings.splits ?? null,
  });
  return {
    ...OFFICIAL_TIMER_CONFIG,
    inspectionMs:
      settings.inspection === "official" ? eventInfo(event).inspectionMs : null,
    holdMs: settings.holdMs,
    ...(splitNames ? { splitNames } : {}),
  };
}

export function solveFromEffect(
  effect: SolveEffect,
  context: Attempt & { wallNow: number; perfNow: number },
): Solve {
  return {
    id: newId(context.wallNow),
    sessionId: context.sessionId,
    event: context.event,
    timeMs: effect.timeMs,
    plus2: effect.plus2,
    dnf: effect.dnf,
    scramble: context.scramble,
    // The wall clock dates the solve. Its duration is already final.
    startedAt: Math.round(
      context.wallNow - (context.perfNow - effect.startedAt),
    ),
    inspectionMs: effect.inspectionMs,
    ...(effect.splits ? { splits: effect.splits } : {}),
    comment: null,
    input: context.input,
  };
}

function isHeld(state: TimerState): boolean {
  return state.holdStartedAt !== null;
}

export interface TimerController {
  readonly state: TimerState;
  readonly runningInput: InputKind | null;
  dispatch(input: TimerInput, source?: Source): void;
}

export function createTimerController(deps: {
  clock: () => { wall: number; perf: number };
  scramble: () => string | null;
  session: () => Pick<Session, "id" | "event"> | null;
  config?: () => TimerConfig;
  onChange: (state: TimerState, previous: TimerState) => void;
  onSolve: (solve: Solve) => void;
  onEffect?: (effect: Exclude<TimerEffect, SolveEffect>) => void;
  /**
   * Escape during a solve: the solve as it stood then, for an undo. `lost`: it was not the
   * person, the timer outside went away.
   */
  onDiscarded?: (solve: Solve, lost: boolean) => void;
}): TimerController {
  let state = createTimerState();
  let owner: Source | null = null;
  let deviceStopped = false;
  let active: Attempt | null = null;
  let config: TimerConfig | undefined;
  const controller: TimerController = {
    get state() {
      return state;
    },
    get runningInput() {
      return state.phase === "running" ? (active?.input ?? null) : null;
    },
    dispatch(input, source) {
      const current = controller.runningInput;
      if (
        current &&
        (input.type === "deviceStop" || input.type === "deviceReset") &&
        source !== current
      )
        return;
      if (
        (current === "bluetooth" || current === "stackmat") &&
        (input.type === "stop" ||
          input.type === "press" ||
          input.type === "activate")
      )
        return;
      // No matching keyup follows a stop sent by a cube or a timer outside.
      if (
        (input.type === "activate" ||
          (deviceStopped && input.type === "press")) &&
        state.phase === "stopped"
      )
        controller.dispatch({ type: "release", at: input.at }, source);
      const previous = state;
      if (
        isHeld(previous) &&
        source !== undefined &&
        owner !== null &&
        source !== owner &&
        (input.type === "press" || input.type === "release")
      )
        return;
      // A device can start the next attempt straight from a stopped time, when its
      // reset went unseen; keys always pass through idle first.
      const device =
        input.type === "deviceReady" || input.type === "deviceStart";
      if (
        (previous.phase === "idle" ||
          (previous.phase === "stopped" && device)) &&
        (input.type === "press" || input.type === "activate" || device) &&
        !active
      ) {
        const scramble = deps.scramble();
        if (scramble === null) return;
        const session = deps.session();
        active = {
          scramble,
          sessionId: session?.id ?? "",
          event: session?.event ?? "333",
          input: source ?? "keyboard",
        };
        config = deps.config?.();
      }
      const result = reduceTimer(previous, input, config);
      state = result.state;
      if (previous.phase !== state.phase)
        deviceStopped =
          state.phase === "stopped" && input.type === "deviceStop";
      if (!isHeld(state)) owner = null;
      else if (!isHeld(previous)) owner = source ?? null;
      if (active && previous.phase !== "running" && state.phase === "running")
        active.input = source ?? "keyboard";
      if (state !== previous) deps.onChange(state, previous);
      for (const effect of result.effects) {
        if (effect.type === "discarded" && effect.kept && active) {
          const now = deps.clock();
          deps.onDiscarded?.(
            solveFromEffect(
              // Nobody knows how a solve that lost its timer ended: kept, it is a DNF, so
              // that the time up to the loss is never a best.
              {
                type: "solve",
                ...effect.kept,
                dnf: effect.kept.dnf || effect.lost === true,
              },
              { ...active, wallNow: now.wall, perfNow: now.perf },
            ),
            effect.lost === true,
          );
        }
        if (effect.type !== "solve") {
          deps.onEffect?.(effect);
        } else if (active) {
          const now = deps.clock();
          deps.onSolve(
            solveFromEffect(effect, {
              ...active,
              wallNow: now.wall,
              perfNow: now.perf,
            }),
          );
        }
      }
      if (
        state.phase === "stopped" ||
        (state.phase === "idle" && !isHeld(state))
      ) {
        active = null;
        config = undefined;
      }
    },
  };
  return controller;
}

export function useTimer(options: {
  scramble: string | null;
  onSolve: (solve: Solve) => void;
  onEffect: (effect: Exclude<TimerEffect, SolveEffect>) => void;
  onDiscarded?: (solve: Solve, lost: boolean) => void;
  session: Pick<Session, "id" | "event"> | null;
  settings: Settings;
  keymap: Keymap;
  enabled: boolean;
  modal: boolean;
  /** A comment is being written over the stage: a touch there leaves it, never a hold. */
  writing?: boolean;
  /** Another screen stands over the timer: no key or touch reaches it, an attempt goes on. */
  asleep?: boolean;
  actions: () => readonly Action[];
  seed?: TimerSeed | undefined;
}) {
  const buttonMode = useTimerButton() && options.settings.timerInput === "keys";
  const hardware =
    options.settings.timerInput === "keys" ? null : options.settings.timerInput;
  const [state, setState] = useState(createTimerState);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [hands, setHands] = useState(0);
  const seed =
    import.meta.env.VITE_TEST_HOOKS === "1" ? options.seed : undefined;
  const [frozen, setFrozen] = useState(seed !== undefined);
  const replayed = useRef(false);
  const replaying = useRef(false);
  const latest = useRef(options);
  const keyState = useRef<KeyState>("idle");
  const resetKeyboard = useRef<(() => void) | null>(null);
  const stoppedAt = useRef(-Infinity);
  const [outputs] = useState(browserCallOutputs);
  const [caller] = useState(() =>
    createCaller(() => {
      const { calls, language, vibration } = latest.current.settings;
      return { mode: calls, language, vibration };
    }, outputs),
  );
  const [engine] = useState(() =>
    createKeyEngine({
      state: () => keyState.current,
      actions: () => latest.current.actions(),
      blocked: () =>
        keyState.current !== "typing" &&
        keyState.current !== "modal" &&
        performance.now() - stoppedAt.current < 200,
    }),
  );

  useLayoutEffect(() => {
    latest.current = options;
  });

  // The spoken calls' clips load once the voice is chosen, ahead of the first inspection.
  const { calls, language } = options.settings;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new choice or language loads its clips.
  useEffect(() => {
    caller.prepare();
  }, [caller, calls, language]);
  // A smart cube starts inspection with no press here, and a browser lets nothing sound
  // before one: any tap or key in the app will do, the one that connects the cube too.
  useEffect(() => {
    if (calls === "off") return;
    const kinds = ["touchend", "click", "keydown"] as const;
    const wake = () => outputs.unlock();
    for (const kind of kinds) window.addEventListener(kind, wake, true);
    return () => {
      for (const kind of kinds) window.removeEventListener(kind, wake, true);
    };
  }, [calls, outputs]);
  // Leaving the timer mid-inspection says nothing more.
  useEffect(() => () => caller.quiet(), [caller]);

  const [timer] = useState(() =>
    createTimerController({
      clock: () => ({ wall: Date.now(), perf: performance.now() }),
      scramble: () => latest.current.scramble,
      session: () => latest.current.session,
      config: () =>
        sessionTimerConfig(
          latest.current.session?.event ?? "333",
          latest.current.settings,
        ),
      onChange: (next, previous) => {
        timerCube.changed(next, previous);
        // Said first: what waits to open over the timer ends before anything is drawn. A
        // fixture replayed as the page opens is no attempt of anyone's until it stands.
        if (!latest.current.asleep && !replaying.current)
          setAttempt(attemptStage(next));
        setState(next);
        if (
          next.phase !== previous.phase &&
          (next.phase === "running" || next.phase === "inspecting")
        )
          setElapsedMs(0);
        if (next.phase === "stopped") {
          // The quiet time is for the hand that stopped the clock: a fixture's stop,
          // replayed as the page opens, has none.
          if (!replaying.current) stoppedAt.current = performance.now();
          if (previous.phase === "running") endHandBack();
        }
        // The solve started or inspection ended: the voice says nothing more.
        if (
          previous.inspectionStartedAt !== null &&
          next.inspectionStartedAt === null
        )
          caller.quiet();
        // Felt in the phone app, after the input has been timed (feel/haptics.ts).
        if (next.phase !== previous.phase) {
          if (next.phase === "running") haptic("start");
          else if (next.phase === "stopped" && previous.phase === "running")
            haptic("stop");
        }
      },
      onSolve: (solve) => {
        // The fixture's stopped result is already in its seeded history.
        if (!replaying.current) latest.current.onSolve(timerCube.record(solve));
      },
      onDiscarded: (solve, lost) => {
        if (!replaying.current) latest.current.onDiscarded?.(solve, lost);
      },
      onEffect: (effect) => {
        if (effect.type === "inspectionStarted") caller.inspect(effect.at);
        if (effect.type === "call") caller.call(effect.seconds);
        if (effect.type === "tooShort" && !replaying.current)
          stoppedAt.current = performance.now();
        latest.current.onEffect(effect);
      },
    }),
  );

  // The clock stands still while a locked phone sleeps; a solve that runs on does not.
  useLayoutEffect(
    () => watchSleep((ms) => timer.dispatch({ type: "slept", ms })),
    [timer],
  );

  const routes = useRef<ReturnType<typeof guardAppRoutes> | null>(null);
  useEffect(() => {
    if (!inPhoneApp()) return;
    const gate = guardAppRoutes(
      window,
      () => {
        const state = timer.state;
        return (
          isHeld(state) || (state.phase !== "idle" && state.phase !== "stopped")
        );
      },
      (hash) => {
        location.hash = hash;
      },
    );
    routes.current = gate;
    return () => {
      gate.stop();
      routes.current = null;
    };
  }, [timer]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a release or a phase change can clear a pending route.
  useEffect(() => routes.current?.flush(), [state.phase, state.holdStartedAt]);

  const { enabled, modal, session } = options;
  /**
   * With a timer outside as the input, keys and touch only start inspection (one press
   * and release while idle) and clear a stopped time; the outside timer starts and stops.
   * Until that timer is connected, keys and touch time solves as they always do: someone
   * who chose a device and has not plugged it in yet is never left without a timer.
   */
  const [fromKeys] = useState(() => (input: TimerInput): boolean => {
    const { timerInput } = latest.current.settings;
    if (
      timerInput === "keys" ||
      timer.runningInput === "keyboard" ||
      timer.runningInput === "touch"
    )
      return true;
    const link = linkState();
    if (link.kind !== timerInput || link.status !== "connected") return true;
    if (input.type !== "press" && input.type !== "release") return true;
    const { phase } = timer.state;
    // A hold begun while the timer was away, let go after it came back. One the timer
    // outside armed is not this hand's to let go (`owner` in the controller).
    if (input.type === "release" && (phase === "holding" || phase === "ready"))
      return true;
    if (phase === "stopped") return input.type === "release";
    if (phase !== "idle") return false;
    const config = sessionTimerConfig(
      latest.current.session?.event ?? "333",
      latest.current.settings,
    );
    return config.inspectionMs !== null;
  });

  useEffect(() => {
    // The input changed some other way than its own row (settings reset, another tab):
    // let go of the microphone or the device, and of an attempt only it could end.
    const link = linkState();
    if (link.kind !== null && link.kind !== hardware && link.status !== "off")
      stopLink();
    const { phase } = timer.state;
    if (!hardware && (phase === "running" || phase === "ready"))
      timer.dispatch({ type: "cancel", at: performance.now() });
  }, [hardware, timer]);

  // Under another screen only the owner of an existing solve may finish it.
  // A diagnostic start or stop in Settings must never create a new result.
  useEffect(() => {
    if (!hardware || !enabled) return;
    return listenLink((event) => {
      if (linkState().kind !== hardware) return;
      if (
        latest.current.asleep &&
        (timer.runningInput !== hardware ||
          (event.type !== "stopped" &&
            event.type !== "disconnected" &&
            event.type !== "reset"))
      )
        return;
      // A dialog holds back what would start an attempt, as it does for keys; a stop,
      // a reset and a lost link still reach the timer, so it never misses the end of
      // a solve it is running or a reset the guard has already taken.
      if (
        latest.current.modal &&
        (event.type === "ready" ||
          event.type === "unready" ||
          event.type === "hands" ||
          event.type === "running")
      )
        return;
      const at = event.at;
      if (replayed.current) setFrozen(false);
      switch (event.type) {
        case "ready":
          timer.dispatch({ type: "deviceReady", at }, hardware);
          return;
        case "unready":
          timer.dispatch({ type: "deviceUnready", at }, hardware);
          return;
        case "running":
          setHands(0);
          timer.dispatch({ type: "deviceStart", at }, hardware);
          return;
        case "stopped":
          timer.dispatch(
            { type: "deviceStop", at, timeMs: event.timeMs },
            hardware,
          );
          return;
        case "reset":
          setHands(0);
          timer.dispatch({ type: "deviceReset", at }, hardware);
          return;
        case "disconnected":
          // A solve the timer can no longer report has no time of its own: it is not
          // recorded, and the person is told and may keep it as it stood.
          setHands(0);
          timer.dispatch({ type: "deviceReset", at, lost: true }, hardware);
          return;
        case "hands":
          setHands((event.left ? 1 : 0) + (event.right ? 1 : 0));
          return;
      }
    });
  }, [hardware, enabled, timer]);

  const { startMode } = options.settings;
  const [startCode = null] = keysFor(options.keymap, "timer.start");
  const [leftCode = ""] = keysFor(options.keymap, "timer.handLeft");
  const [rightCode = ""] = keysFor(options.keymap, "timer.handRight");
  const lastSession = useRef(session?.id);
  useLayoutEffect(() => {
    // Opening the first session resolves the pending attempt's destination.
    // Preserve its input latch so the release can still start or finish it.
    const changedSession =
      lastSession.current !== undefined && lastSession.current !== session?.id;
    if (modal || !enabled || changedSession) resetKeyboard.current?.();
    if (!enabled || (modal && isHeld(timer.state)) || changedSession)
      timer.dispatch({ type: "cancel", at: performance.now() });
    lastSession.current = session?.id;
  }, [enabled, modal, session?.id, timer]);

  const asleep = options.asleep === true;
  const writing = options.writing === true;
  const { scramble } = options;
  const cube = useSyncExternalStore(timerCube.subscribe, timerCube.read);
  const event = session?.event ?? "333";
  const inspection = options.settings.inspection === "official";
  useLayoutEffect(() => () => timerCube.detach(timer), [timer]);
  // A cube starts an exercise with no press, and WebKit lets sound begin only in one.
  useEffect(
    () => readyByPress(() => beat.cube || timerCube.read().phase !== "off"),
    [],
  );
  useLayoutEffect(() => {
    timerCube.configure({
      timer,
      scramble,
      event,
      inspection,
      enabled: !!session && enabled && !modal && !asleep,
    });
  }, [timer, scramble, event, inspection, session, enabled, modal, asleep]);
  useLayoutEffect(() => {
    if (!seed || !session || scramble === null || replayed.current) return;
    replayed.current = true;
    replaying.current = true;
    const now = Math.floor(performance.now());
    for (const step of seed.steps)
      timer.dispatch({ ...step, at: now + step.at });
    replaying.current = false;
    if (!latest.current.asleep) setAttempt(attemptStage(timer.state));
    setElapsedMs(seed.elapsedMs);
  }, [scramble, seed, session, timer]);

  useLayoutEffect(() => {
    const phase = () => timer.state.phase;
    const dispatch = (input: TimerInput, source: Source) => {
      if (!fromKeys(input)) return;
      if (replayed.current) setFrozen(false);
      if (unlocks(input) && latest.current.settings.calls !== "off")
        outputs.unlock();
      timer.dispatch(input, source);
    };
    const unbindKeyboard = bindKeyboard(
      window,
      (input) => dispatch(input, "keyboard"),
      phase,
      {
        buttonMode,
        // The card with the ring opens its own solve, also when a window that closed
        // gave the ring back; Space on it stays the timer's.
        enterOnControl: (control) =>
          control.matches(
            '[data-part="solves"] [data-action="solve-show"]:focus-visible:not([data-pointer-return])',
          ),
        startMode,
        startCode,
        handCodes: [leftCode, rightCode],
        get holdMs() {
          return latest.current.settings.holdMs;
        },
        onHands: setHands,
        enabled: () => latest.current.enabled && !sliding(),
        asleep: () =>
          latest.current.asleep === true ||
          (phase() === "running" && sliding()),
        modal: () => latest.current.modal,
        inspecting: () => timer.state.inspectionStartedAt !== null,
        holding: () => isHeld(timer.state),
        handle: (key, current) => {
          keyState.current = current;
          return engine.handle(key);
        },
      },
    );
    resetKeyboard.current = unbindKeyboard.reset;
    const visibility = (event: Event) => {
      if (document.hidden) {
        caller.quiet();
        unbindKeyboard.reset();
        timer.dispatch({ type: "hidden", at: event.timeStamp });
      }
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      resetKeyboard.current = null;
      unbindKeyboard();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [
    caller,
    engine,
    outputs,
    timer,
    buttonMode,
    startMode,
    startCode,
    leftCode,
    rightCode,
    fromKeys,
  ]);

  // Covered by another screen: a hold in progress lets go; a running clock runs on, its
  // stop is the next press back on the timer.

  // The screen over it opens what it likes meanwhile.
  useLayoutEffect(() => {
    setAttempt(asleep ? "rest" : attemptStage(timer.state));
    return () => setAttempt("rest");
  }, [asleep, timer]);
  useLayoutEffect(() => {
    if (!asleep) return;
    resetKeyboard.current?.();
    if (isHeld(timer.state))
      timer.dispatch({ type: "cancel", at: performance.now() });
  }, [asleep, timer]);
  useEffect(() => {
    if (!enabled || modal || writing || asleep || buttonMode) return;
    return bindTouch(
      window,
      (input) => {
        if (!fromKeys(input)) return;
        if (replayed.current) setFrozen(false);
        if (unlocks(input) && latest.current.settings.calls !== "off")
          outputs.unlock();
        timer.dispatch(input, "touch");
      },
      () => timer.state.phase,
      // A mouse's press on the large time or the empty ground around it works as Space
      // (DESIGN.md section 18).
      {
        mouseOn: 'main[data-timer-surface] > output[data-part="time"]',
        // Beside it the rail's empty ground, and what is there while the rail is away.
        mouseGround:
          'main[data-timer-surface], [data-part="timer-layer"], [data-part="rail"]',
        holdMs: () => latest.current.settings.holdMs,
        whole: true,
      },
    );
  }, [enabled, modal, writing, asleep, outputs, timer, fromKeys, buttonMode]);

  /** The app is quitting: a running clock stops now and its solve is handed on. */
  const stopForQuit = useCallback(
    () => timer.dispatch({ type: "stop", at: performance.now() }),
    [timer],
  );

  const running = state.phase === "running";
  const inspecting = state.inspectionStartedAt !== null;
  useAttemptScreen(
    !frozen &&
      (inspecting || (state.phase !== "idle" && state.phase !== "stopped")),
  );
  useEffect(() => {
    if (frozen || (!running && !inspecting && state.phase !== "holding"))
      return;
    if (running) {
      // Only repaint the next visible digit. The result always comes from
      // the stop event, even when the display has no scheduled work at all.
      let timeout: ReturnType<typeof setTimeout>;
      const update = () => {
        if (timer.state.phase !== "running" || timer.state.startedAt === null)
          return;
        const ms = Math.max(0, performance.now() - timer.state.startedAt);
        const delay = nextDigit(ms, options.settings.running);
        if (delay === null) return;
        setElapsedMs(ms);
        if (delay < 16) frame = requestAnimationFrame(update);
        else timeout = setTimeout(update, delay);
      };
      let frame = 0;
      update();
      return () => {
        clearTimeout(timeout);
        cancelAnimationFrame(frame);
      };
    }
    let frame = 0;
    const update = (at: number) => {
      timer.dispatch({ type: "tick", at });
      const start = timer.state.inspectionStartedAt;
      if (start !== null) setElapsedMs(Math.max(0, at - start));
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [
    frozen,
    running,
    inspecting,
    state.phase,
    timer,
    options.settings.running,
  ]);

  return {
    state,
    cube,
    hands,
    keyState,
    buttonMode,
    activate:
      enabled && !modal && !asleep && !hardware
        ? (at: number) => {
            if (replayed.current) setFrozen(false);
            if (latest.current.settings.calls !== "off") outputs.unlock();
            timer.dispatch({ type: "activate", at }, "touch");
          }
        : undefined,
    bindingsFor: engine.bindingsFor,
    /** Asked between draws: whether an attempt is under way at this moment. */
    underWay: () => attemptStage(timer.state) !== "rest",
    cancel: () => timer.dispatch({ type: "cancel", at: performance.now() }),
    stopForQuit,
    displayMs: running || inspecting ? elapsedMs : (state.resultMs ?? 0),
  };
}
