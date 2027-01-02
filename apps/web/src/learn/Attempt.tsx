import {
  type MouseEvent as Click,
  type PointerEvent as Press,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type FingerPress,
  hearPress,
  secondPress,
} from "../input/double-press";
import { strayControl } from "../input/focus-intent";
import { useAttemptScreen } from "../input/held-screen";
import { watchSleep } from "../input/slept";
import { DrillDigits } from "../screens/DrillDigits";
import type { Settings } from "../settings";
import { type Drill, drillStep, showCase } from "../train-state";
import type { LearnWords } from "./words";

/** What the person is doing with a case: looking at it, or trying it on their cube. */
export type Act = "see" | "try";
export type Attempt = {
  act: Act;
  drill: Drill;
  running: boolean;
  /** Stopped: the time stands, and the person says how it went. */
  stopped: boolean;
  /** A first try has no clock: it is made, and the person says so. */
  timed: boolean;
  /** Just missed: the case is shown again and then asked for again. */
  missed: boolean;
  /** The set-up is on the screen, so the try can start. */
  ready: boolean;
  see(): void;
  try(): void;
  /** The try was left by Back: the case is on the screen again, and nothing plays. */
  leave(): void;
  /** The start plate, let go: `down` is when the finger landed on it. */
  start(at: number, down: number): void;
  say(worked: boolean): void;
};

/** A hand coming down after the stop is not an answer. */
const SETTLE_MS = 350;
/** Made without the clock: there is no time to keep. */
const made = (): Drill => ({
  ...showCase(false),
  phase: "stopped",
  result: { recogMs: null, execMs: 0, split: false },
});

/** The last plate a finger pressed. Kept over the change of case, which draws new plates. */
let finger: FingerPress = null;

/**
 * One try of a case on the person's own cube (DESIGN.md section 14c, *Three acts*): the
 * moves go, a hold and a letting go start the clock as on the timer (on a phone the plate
 * does), anything stops it, and the person says how it went. A case that never went right
 * yet is tried without the clock. After a miss the case is seen again before it is asked
 * for again. The case page and the short set hear the same keys.
 */
export function useAttempt({
  key,
  first,
  timed,
  missed = false,
  answered,
  paused = false,
  ready = true,
  onSaid,
  onPlay,
  onStep,
  onSkip,
  onTry,
  onSee,
}: {
  /** The case on the screen: another one starts anew. */
  key: string;
  first: Act;
  timed: boolean;
  /** The case was missed just before it came on the screen. */
  missed?: boolean;
  /** The answer was taken back: the try stands made, with its time, to be told again. */
  answered?: number | undefined;
  paused?: boolean;
  /** The set-up is there: without one there is nothing to start. */
  ready?: boolean;
  onSaid(worked: boolean, ms: number): void;
  onPlay?: (() => void) | undefined;
  /** One move back or on, on the cube over the moves. */
  onStep?: ((by: -1 | 1) => void) | undefined;
  onSkip?: (() => void) | undefined;
  /** The case is asked for, and shown again. */
  onTry?: (() => void) | undefined;
  onSee?: (() => void) | undefined;
}): Attempt {
  const begins = () => ({
    key,
    act: answered === undefined ? first : ("try" as const),
    drill:
      answered === undefined
        ? showCase(false)
        : {
            ...made(),
            result: { recogMs: null, execMs: answered, split: false },
          },
    missed,
  });
  const [state, setState] = useState<{
    key: string;
    act: Act;
    drill: Drill;
    missed: boolean;
  }>(begins);
  let now = state;
  if (state.key !== key) {
    now = begins();
    setState(now);
  }
  const live = useRef(now);
  live.current = now;
  const put = useCallback((next: Partial<typeof state>) => {
    live.current = { ...live.current, ...next };
    setState(live.current);
  }, []);
  const said = useRef(onSaid);
  said.current = onSaid;
  const hears = useRef({ onPlay, onStep, onSkip, onTry, onSee });
  hears.current = { onPlay, onStep, onSkip, onTry, onSee };
  const stoppedAt = useRef(Number.NEGATIVE_INFINITY);

  const step = useCallback(
    (event: Parameters<typeof drillStep>[1]) => {
      const was = live.current.drill;
      const drill = drillStep(was, event);
      if (drill === was) return;
      if (drill.phase === "stopped") stoppedAt.current = performance.now();
      put({ drill });
    },
    [put],
  );
  useEffect(() => watchSleep((ms) => step({ type: "slept", ms })), [step]);
  const leave = useCallback(
    () => put({ act: "see", drill: showCase(false) }),
    [put],
  );
  const see = useCallback(() => {
    leave();
    hears.current.onSee?.();
  }, [leave]);
  const begin = useCallback(() => {
    put({ act: "try", drill: showCase(false) });
    hears.current.onTry?.();
  }, [put]);
  const start = useCallback(
    (at: number, down: number) => {
      if (!ready) return;
      if (timed) step({ type: "start", down, at });
      else {
        stoppedAt.current = performance.now();
        put({ drill: made() });
      }
    },
    [step, put, timed, ready],
  );
  const say = useCallback(
    (worked: boolean) => {
      const { result } = live.current.drill;
      if (!result || performance.now() - stoppedAt.current < SETTLE_MS) return;
      put({ missed: !worked });
      said.current(worked, result.execMs);
    },
    [put],
  );

  const { act, drill } = now;
  const running = act === "try" && drill.phase === "running";
  const stopped = act === "try" && drill.phase === "stopped";
  useAttemptScreen(running);

  // Anything stops the clock, and what it lands on is not pressed.
  useLayoutEffect(() => {
    if (!running) return;
    let mouse = false;
    const stop = (event: PointerEvent | MouseEvent) => {
      event.stopPropagation();
      const pointer = event.type === "pointerdown";
      // Which press of a double one it is, a mouse says with its own event, right after.
      if (pointer) mouse = (event as PointerEvent).pointerType === "mouse";
      // What a browser makes up for a mouse after a finger is no press of its own.
      if (pointer === mouse) return;
      event.preventDefault();
      if (
        !secondPress(
          {
            timeStamp: event.timeStamp,
            detail: pointer ? 0 : event.detail,
            clientX: event.clientX,
            clientY: event.clientY,
          },
          pointer && (event as PointerEvent).pointerType === "touch"
            ? finger
            : null,
          // A clock just started hears no second tap anywhere.
          true,
        )
      )
        step({ type: "down", at: event.timeStamp });
      const swallow = (click: Event) => {
        click.preventDefault();
        click.stopPropagation();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(
        () => window.removeEventListener("click", swallow, true),
        SETTLE_MS,
      );
    };
    window.addEventListener("pointerdown", stop, true);
    window.addEventListener("mousedown", stop, true);
    return () => {
      window.removeEventListener("pointerdown", stop, true);
      window.removeEventListener("mousedown", stop, true);
    };
  }, [running, step]);

  useLayoutEffect(() => {
    if (paused) return;
    /** A control the keyboard is on keeps Space and Enter. */
    const keeps = (target: EventTarget | null) =>
      target instanceof Element &&
      !strayControl(target) &&
      // The open case's own tile has nothing left to press: the next step is the case's.
      !target.closest('[data-part="train-case-list"] [aria-current="true"]') &&
      target.closest(
        "button, a[href], input, select, textarea, [data-part=mark-many]",
      ) !== null;
    const down = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const { act, drill } = live.current;
      if (act === "try" && drill.phase === "running") {
        if (event.key === "Shift") return;
        event.preventDefault();
        event.stopImmediatePropagation();
        step({ type: "down", at: event.timeStamp });
        return;
      }
      if (
        document.querySelector('dialog[open], [data-menu="levels"]') ||
        (event.target instanceof Element &&
          event.target.closest('input, textarea, [role="combobox"]'))
      )
        return;
      const go = event.code === "Space" || event.key === "Enter";
      if (go) strayControl(event.target)?.blur();
      if (go && keeps(event.target)) return;
      const done = () => event.preventDefault();
      if (act === "see") {
        if (event.code === "KeyT" || go) {
          done();
          begin();
        } else if (event.code === "KeyP") {
          done();
          hears.current.onPlay?.();
        } else if (event.code === "Comma" || event.code === "Period") {
          done();
          hears.current.onStep?.(event.code === "Comma" ? -1 : 1);
        } else if (
          event.code === "KeyN" &&
          live.current.missed &&
          hears.current.onSkip
        ) {
          done();
          hears.current.onSkip();
        }
        return;
      }
      if (drill.phase === "stopped") {
        if (go) {
          done();
          say(true);
        } else if (event.code === "KeyM") {
          done();
          say(false);
        }
        return;
      }
      if (event.code === "Space" && timed) {
        done();
        if (ready) step({ type: "down", at: event.timeStamp });
      } else if (go) {
        done();
        start(event.timeStamp, event.timeStamp);
      } else if (event.code === "KeyH") {
        done();
        see();
      } else if (event.key === "Escape" && drill.phase === "holding") {
        done();
        step({ type: "cancel" });
      }
    };
    const up = (event: KeyboardEvent) => {
      if (event.code !== "Space" || live.current.drill.phase !== "holding")
        return;
      event.preventDefault();
      step({ type: "up", at: event.timeStamp });
    };
    const away = () => step({ type: "cancel" });
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", away);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", away);
    };
  }, [paused, ready, step, begin, see, say, start, timed]);

  return {
    act,
    drill,
    running,
    stopped,
    timed,
    missed: now.missed,
    ready,
    see,
    try: begin,
    leave,
    start,
    say,
  };
}

/**
 * The time of a try, in the place the timer's own time has: an outline while there is
 * none, as the timer's zero is, and whole once it is a time.
 */
export function AttemptTime({
  drill,
  running,
  format,
}: {
  drill: Drill;
  running: Settings["running"];
  format(ms: number): string;
}) {
  const holding = drill.phase === "holding";
  const time = useRef<HTMLParagraphElement>(null);
  // Under moves longer than their room it stood cut by the buttons, the result as well.
  useLayoutEffect(() => {
    if (drill.phase !== "shown" && drill.phase !== "holding")
      time.current?.scrollIntoView({ block: "nearest" });
  }, [drill.phase]);
  return (
    <p
      ref={time}
      data-part="try-time"
      data-phase={drill.phase}
      data-hollow={drill.phase === "shown" || holding ? "" : undefined}
    >
      {drill.phase === "running" ? (
        <DrillDigits drill={drill} running={running} />
      ) : (
        format(drill.result?.execMs ?? 0)
      )}
    </p>
  );
}

/**
 * The plates of a try. Seen: the way to it, after a miss with the way past the case. On
 * the first try there is no clock: help and `Done`. With the clock: help and the start;
 * while it runs only the stop, in its place; then the two answers.
 */
export function AttemptFoot({
  attempt,
  t,
  onSkip,
}: {
  attempt: Attempt;
  t: LearnWords;
  /** After a miss in a set: on to the next case, when the person wants to. */
  onSkip?: (() => void) | undefined;
}) {
  const down = useRef<number | null>(null);
  const touch = useRef(false);
  /** One press, one step. */
  const once = (run: (press: Click) => void) => (press: Click) => {
    const { again, last } = hearPress(press, finger, touch.current);
    finger = last ?? finger;
    if (!again) run(press);
  };
  const pressed = (press: Press) => {
    touch.current = press.pointerType === "touch";
    down.current = press.timeStamp;
  };
  // Something else pressed in between: the next press of a plate is one of its own.
  useEffect(() => {
    const elsewhere = ({ target }: PointerEvent) => {
      if (
        !(target instanceof Element && target.closest('[data-action^="case-"]'))
      )
        finger = null;
    };
    window.addEventListener("pointerdown", elsewhere, true);
    return () => window.removeEventListener("pointerdown", elsewhere, true);
  }, []);
  const { stopped, running, timed } = attempt;
  // The plates change under the finger: the first press after a change is a new one.
  useEffect(() => {
    down.current = null;
  });
  if (attempt.act === "see")
    return (
      <>
        {attempt.missed && onSkip && (
          <button
            type="button"
            data-look="plate"
            data-action="case-skip"
            aria-keyshortcuts="N"
            onPointerDown={pressed}
            onClick={once(onSkip)}
          >
            {t.skip}
          </button>
        )}
        <button
          type="button"
          data-look="plate"
          data-weight="primary"
          data-action="case-try"
          aria-keyshortcuts="Space T"
          onPointerDown={pressed}
          onClick={once(attempt.try)}
        >
          {attempt.missed ? t.again : t.tryIt}
        </button>
      </>
    );
  return (
    <>
      <button
        type="button"
        data-look="plate"
        data-action={stopped ? "case-not-yet" : "case-show"}
        data-away={running ? "" : undefined}
        aria-keyshortcuts={stopped ? "M" : "H"}
        onPointerDown={pressed}
        onClick={once(() => {
          if (stopped) attempt.say(false);
          else attempt.see();
        })}
      >
        {stopped ? t.notYet : t.show}
      </button>
      <button
        type="button"
        data-look="plate"
        data-weight="primary"
        data-action={
          stopped
            ? "case-worked"
            : running
              ? "case-stop"
              : timed
                ? "case-start"
                : "case-done"
        }
        aria-keyshortcuts="Space"
        disabled={!attempt.ready && !stopped}
        onPointerDown={pressed}
        onClick={once((press) => {
          if (stopped) {
            attempt.say(true);
            return;
          }
          const at = press.timeStamp;
          attempt.start(at, Math.min(down.current ?? at, at));
        })}
      >
        {stopped ? t.worked : running ? t.stop : timed ? t.start : t.finished}
      </button>
    </>
  );
}
