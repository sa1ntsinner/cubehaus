import { afterPenaltyKey, formatTime } from "@cubehaus/core";
import {
  createTimerState,
  OFFICIAL_TIMER_CONFIG,
  reduceTimer,
  type TimerInput,
  type TimerState,
} from "@cubehaus/timer";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { browserLanguage } from "../browser-language";
import { onTimeRow } from "../input/ground";
import { watchSleep } from "../input/slept";
import { bindTouch } from "../input/touch";
import { DEFAULT_SWIPE, useSwipe } from "../input/use-swipe";
import { inPhoneApp, wakeLockHost } from "../phone-app";
import { inspectionDisplay } from "../running";
import { Back } from "../screens/Back";
import { InspectionCancel } from "../screens/InspectionCancel";
import { textFor } from "../text";
import { keepAwake } from "../wake-lock";
import { PadLink } from "./link";
import {
  type Config,
  newToken,
  type PhoneMessage,
  parseMessage,
  type Refusal,
  validCode,
} from "./protocol";
import { padWords } from "./words";

const PAD_LANGUAGE = "cubehaus.pad.language";

/**
 * The pad's language: one chosen on the pad, then the app's on this phone (it keeps the
 * language it shows, chosen or the browser's), then the browser's, as the app's first run.
 */
export function padLanguage(): "en" | "ru" {
  const query = new URLSearchParams(location.search).get("lang");
  if (query === "ru" || query === "en") return query;
  try {
    const chosen = localStorage.getItem(PAD_LANGUAGE);
    if (chosen === "ru" || chosen === "en") return chosen;
    const app = localStorage.getItem("cubehaus.language");
    if (app === "ru" || app === "en") return app;
  } catch {
    // Storage may be refused; the phone's languages still answer.
  }
  return browserLanguage();
}

function chooseLanguage(language: "en" | "ru") {
  try {
    localStorage.setItem(PAD_LANGUAGE, language);
  } catch {
    // Kept for this page only.
  }
}

function forgetToken(code: string) {
  try {
    sessionStorage.removeItem(`cubehaus.pad.${code}`);
  } catch {
    // Nothing kept.
  }
}

function tokenFor(code: string): string {
  const fresh = newToken();
  try {
    const key = `cubehaus.pad.${code}`;
    const token = sessionStorage.getItem(key) ?? fresh;
    sessionStorage.setItem(key, token);
    return token;
  } catch {
    return fresh;
  }
}

type Result = {
  timeMs: number;
  inspectionMs: number | null;
  plus2: number;
  dnf: boolean;
};
type Reliable = Extract<PhoneMessage, { seq: number }>;
/** How long a code may go unanswered before the pad says so. */
const NO_ANSWER_MS = 10_000;

/** Why the pad went back to the code: the code's answer, or the person disconnected. */
export type Ending = Refusal | "left";
const holdOf = (state: TimerState) =>
  state.phase === "holding" || state.phase === "ready" ? state.phase : "none";

function ConnectedPad({
  code,
  language,
  onEnd,
  onRetry,
}: {
  code: string;
  language: "en" | "ru";
  /** The code ended or refused; `paired` when the computer had answered it. */
  onEnd: (why: Ending, paired: boolean) => void;
  /** Connect again from the start, after no answer came. */
  onRetry: () => void;
}) {
  const words = padWords(language);
  const link = useRef<PadLink<"phone"> | null>(null);
  const config = useRef<Config | null>(null);
  const queue = useRef<Reliable[]>([]);
  const serial = useRef(Date.now() * 1000);
  const attempt = useRef(0);
  const [configured, setConfigured] = useState(false);
  const [settings, setSettings] = useState<Config | null>(null);
  const [status, setStatus] =
    useState<PadLink<"phone">["state"]["status"]>("connecting");
  const machine = useRef(createTimerState());
  const [state, setState] = useState(machine.current);
  const [result, setResult] = useState<Result | null>(null);
  const stage = useRef<HTMLElement>(null);
  const output = useRef<HTMLOutputElement>(null);
  const [inspectionMs, setInspectionMs] = useState(0);

  // Send one command at a time so reconnects and retries cannot apply a stop or
  // a swipe before the computer has processed the command it depends on.
  const flush = useCallback(() => {
    const first = queue.current[0];
    const connection = link.current;
    if (first && connection?.state.status === "connected")
      connection.send(first);
  }, []);
  const dispatchRef = useRef<(input: TimerInput) => void>(() => {});

  const ended = useRef(onEnd);
  ended.current = onEnd;
  const answered = useRef(false);
  useEffect(() => {
    const connection = new PadLink(
      "phone",
      tokenFor(code),
      code,
      (next) => {
        if (next.status === "ended") {
          ended.current(next.reason ?? "ended", answered.current);
          return;
        }
        if (next.status !== "connecting") answered.current = true;
        setStatus(next.status);
        if (next.status !== "connected") {
          config.current = null;
          setConfigured(false);
        }
        if (next.status === "connected") {
          connection.send({
            type: "inspection",
            elapsed:
              machine.current.inspectionStartedAt === null
                ? null
                : Math.max(
                    0,
                    Math.floor(
                      performance.now() - machine.current.inspectionStartedAt,
                    ),
                  ),
          });
          flush();
        }
      },
      (raw) => {
        const message = parseMessage(raw, "computer");
        if (message?.type === "config") {
          config.current = message.config;
          setConfigured(message.config !== null);
          setSettings((old) => message.config ?? old);
          // A start queued while the computer was showing Settings can go through now.
          if (message.config) flush();
        } else if (
          message?.type === "ack" &&
          queue.current[0]?.seq === message.seq
        ) {
          queue.current.shift();
          flush();
        } else if (
          message?.type === "cancel-inspection" &&
          machine.current.inspectionStartedAt !== null
        ) {
          dispatchRef.current({ type: "cancel", at: performance.now() });
        }
      },
    );
    link.current = connection;
    const resend = setInterval(flush, 1500);
    const active = setInterval(() => {
      if (
        machine.current.phase === "running" ||
        machine.current.inspectionStartedAt !== null
      )
        connection.send({ type: "active" });
    }, 30_000);
    return () => {
      clearInterval(resend);
      clearInterval(active);
      connection.close();
      link.current = null;
    };
  }, [code, flush]);

  useEffect(() => keepAwake(wakeLockHost(), document), []);

  // Nothing has answered the code at all: after 10 s say so, with a way to try again.
  const [noAnswer, setNoAnswer] = useState(false);
  useEffect(() => {
    if (status !== "connecting" || answered.current) return;
    const timeout = setTimeout(() => setNoAnswer(true), NO_ANSWER_MS);
    return () => clearTimeout(timeout);
  }, [status]);
  const silent = noAnswer && status === "connecting" && !answered.current;

  const leave = () => {
    link.current?.close();
    link.current = null;
    forgetToken(code);
    ended.current("left", answered.current);
  };

  const send = (message: Reliable) => {
    queue.current.push(message);
    if (queue.current.length === 1) flush();
  };

  // Clock reads drive the display only. The timer reducer calculates the result
  // exclusively from pointer event timestamps.
  dispatchRef.current = (input) => {
    const previous = machine.current;
    if (
      previous.phase !== "running" &&
      previous.phase !== "stopped" &&
      (input.type === "press" || input.type === "release") &&
      (link.current?.state.status !== "connected" ||
        !config.current ||
        queue.current.some(
          (pending) => pending.type === "stop" || pending.type === "discard",
        ))
    ) {
      if (previous.holdStartedAt !== null)
        dispatchRef.current({ type: "cancel", at: input.at });
      return;
    }
    const next = reduceTimer(previous, input, {
      ...OFFICIAL_TIMER_CONFIG,
      ...(config.current ?? settings),
    });
    if (next.state === previous) return;
    machine.current = next.state;
    setState(next.state);
    // The computer shows the same holding and ready as for keys (the start follows).
    const hold = holdOf(next.state);
    if (hold !== holdOf(previous) && next.state.phase !== "running")
      link.current?.send({ type: "hold", phase: hold });
    if (
      previous.inspectionStartedAt === null &&
      next.state.inspectionStartedAt !== null
    ) {
      setInspectionMs(0);
      link.current?.send({ type: "inspection", elapsed: 0 });
    } else if (
      previous.inspectionStartedAt !== null &&
      next.state.inspectionStartedAt === null &&
      next.state.phase !== "running"
    ) {
      link.current?.send({ type: "inspection", elapsed: null });
    }
    if (next.state.phase === "running" && previous.phase !== "running") {
      attempt.current = ++serial.current;
      send({ type: "start", seq: attempt.current });
    }
    for (const effect of next.effects) {
      if (effect.type === "solve") {
        setResult(effect);
        send({
          type: "stop",
          seq: ++serial.current,
          attempt: attempt.current,
          timeMs: effect.timeMs,
          inspectionMs: effect.inspectionMs,
        });
      } else if (effect.type === "tooShort" || effect.type === "discarded") {
        send({
          type: "discard",
          seq: ++serial.current,
          attempt: attempt.current,
        });
      }
    }
  };

  useEffect(() => {
    const unbind = bindTouch(
      window,
      (input) => {
        // An interrupted stop touch has already provided its stopping timestamp.
        if (input.type !== "cancel" || machine.current.phase !== "running")
          dispatchRef.current(input);
      },
      () => machine.current.phase,
      { holdMs: () => config.current?.holdMs ?? OFFICIAL_TIMER_CONFIG.holdMs },
    );
    const visibility = (event: Event) => {
      if (document.hidden)
        dispatchRef.current({ type: "hidden", at: event.timeStamp });
    };
    document.addEventListener("visibilitychange", visibility);
    const awake = watchSleep((ms) =>
      dispatchRef.current({ type: "slept", ms }),
    );
    return () => {
      awake();
      unbind();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  const inspecting = state.inspectionStartedAt;
  const ticking = inspecting !== null || state.phase === "holding";
  useEffect(() => {
    if (!ticking) return;
    let frame = 0;
    const tick = (at: number) => {
      dispatchRef.current({ type: "tick", at });
      if (inspecting !== null) setInspectionMs(Math.max(0, at - inspecting));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [inspecting, ticking]);

  const shown =
    state.phase === "stopped" || state.phase === "idle" ? result : null;
  // On the stage, not on the time: a second swipe comes while the time still springs back
  // from the first, away from under the finger.
  useSwipe(stage, {
    config: { ...DEFAULT_SWIPE, directions: ["right", "down"] },
    subject: (element, at) => {
      const time = output.current;
      if (!time || !stage.current) return null;
      return time.contains(element) ||
        (element === stage.current && onTimeRow(stage.current, time, at.y))
        ? time
        : null;
    },
    enabled: () => !!shown && status !== "ended" && queue.current.length < 32,
    word: (direction) => (direction === "right" ? "+2" : "DNF"),
    tone: (direction) => (direction === "right" ? "warn" : "error"),
    onCommit: (direction) => {
      if (!result) return;
      const action = direction === "right" ? "plus2" : "dnf";
      setResult({ ...result, ...afterPenaltyKey(result, action) });
      send({
        type: "penalty",
        seq: ++serial.current,
        attempt: attempt.current,
        action,
      });
    },
  });
  const inspection =
    inspecting === null ? null : inspectionDisplay(inspectionMs);
  const precision = settings?.precision ?? 2;
  const time = shown?.dnf
    ? "DNF"
    : shown
      ? formatTime(shown.timeMs + 2000 * shown.plus2, { precision })
      : (inspection?.text ??
        (state.phase === "running" ? "…" : formatTime(0, { precision })));
  const mark = shown?.dnf
    ? `(${formatTime(shown.timeMs, { precision })})`
    : "+".repeat(shown?.plus2 ?? 0);
  const resting =
    (state.phase === "idle" || state.phase === "stopped") &&
    inspecting === null &&
    state.holdStartedAt === null;
  const message = silent
    ? words.noAnswer
    : status === "waiting"
      ? words.waiting
      : status === "connected"
        ? configured || state.phase === "running"
          ? // Said once: from the first solve on the screen shows that it works.
            resting && !result
            ? words.connected
            : null
          : words.waiting
        : words[status];

  return (
    <main
      ref={stage}
      data-part="phone-pad"
      data-timer-surface
      data-phase={state.phase}
      data-link={status}
      data-configured={configured || undefined}
      style={{ "--hold": `${settings?.holdMs ?? 300}ms` } as CSSProperties}
    >
      <h1 data-heard>{words.title}</h1>
      {message && (
        <p role="status" data-part="pad-message">
          {message}
          {silent && (
            <>
              {" "}
              <button
                type="button"
                data-no-timer
                data-action="pad-retry"
                onClick={onRetry}
              >
                {words.retry}
              </button>{" "}
              <button
                type="button"
                data-no-timer
                data-action="pad-other-code"
                onClick={leave}
              >
                {words.otherCode}
              </button>
            </>
          )}
          {(status === "away" || status === "dropped") && (
            <>
              {" "}
              <button
                type="button"
                data-no-timer
                data-action="pad-other-code"
                onClick={leave}
              >
                {words.otherCode}
              </button>
            </>
          )}
        </p>
      )}
      <output
        ref={output}
        data-part="time"
        aria-live="off"
        aria-label={state.phase === "running" ? words.running : undefined}
        data-phase={inspection ? "inspecting" : undefined}
        data-band={inspection?.band}
        data-wide-time={time.length >= 7 || undefined}
        data-penalty={
          inspection?.penalty ??
          (shown
            ? shown.dnf
              ? "dnf"
              : shown.plus2
                ? "plus2"
                : "ok"
            : undefined)
        }
      >
        {time}
        {mark && (
          <span data-part={shown?.dnf ? "pad-raw" : "pad-penalty-mark"}>
            {mark}
          </span>
        )}
      </output>
      <p data-heard role="status">
        {shown ? `${time} ${mark}` : ""}
      </p>
      {inPhoneApp() && state.phase === "idle" && !inspection && (
        <Back href="#/" data-no-timer data-action="pad-back">
          {words.back}
        </Back>
      )}
      {status === "connected" && resting && (
        <button
          type="button"
          data-no-timer
          data-action="pad-disconnect"
          onClick={leave}
        >
          {words.disconnect}
        </button>
      )}
      <InspectionCancel
        label={textFor(language).cancel}
        onCancel={() =>
          dispatchRef.current({ type: "cancel", at: performance.now() })
        }
        holdMs={settings?.holdMs ?? OFFICIAL_TIMER_CONFIG.holdMs}
        shown={inspection !== null}
      />
    </main>
  );
}

export function PadScreen({ code }: { code: string }) {
  const [language, setLanguage] = useState(padLanguage);
  const words = padWords(language);
  // A code from the address that will not pair stays in the field, with why; one that
  // ended after pairing leaves the field empty for the next code.
  const [ending, setEnding] = useState<{
    code: string;
    why: Ending;
    paired: boolean;
  } | null>(null);
  const [entry, setEntry] = useState(code);
  const [tries, setTries] = useState(0);
  const [routed, setRouted] = useState(code);
  if (routed !== code) {
    setRouted(code);
    setEntry(code);
    setEnding(null);
  }
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `${words.title} · cubehaus`;
  }, [language, words.title]);
  if (validCode(code) && ending?.code !== code)
    return (
      <ConnectedPad
        key={`${code}-${tries}`}
        code={code}
        language={language}
        onEnd={(why, paired) => {
          setEnding({ code, why, paired });
          if (paired || why === "left") setEntry("");
        }}
        onRetry={() => setTries((count) => count + 1)}
      />
    );
  const why =
    ending?.code === code && (entry === code || entry === "")
      ? ending.why === "left"
        ? words.left
        : ending.why === "taken"
          ? words.codeTaken
          : ending.why === "unknown"
            ? words.codeUnknown
            : ending.paired
              ? words.endedByComputer
              : words.codeEnded
      : code !== "" && entry === code
        ? validCode(code)
          ? words.codeEnded
          : words.codeUnknown
        : null;
  return (
    <main data-part="phone-pad">
      <form
        data-part="pad-entry"
        onSubmit={(event) => {
          event.preventDefault();
          if (!validCode(entry)) return;
          if (entry === code) {
            // The same address again: no hashchange comes, so try it here.
            setEnding(null);
            setTries((count) => count + 1);
          } else location.hash = inPhoneApp() ? `/pad/${entry}` : entry;
        }}
      >
        {inPhoneApp() && <Back href="#/">{words.back}</Back>}
        <h1>{words.title}</h1>
        <label htmlFor="pad-code">
          {words.code}
          <input
            id="pad-code"
            value={entry}
            maxLength={6}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) =>
              setEntry(event.currentTarget.value.toUpperCase().trim())
            }
          />
        </label>
        {why && (
          <p data-part="pad-refused" role="status">
            {why}
          </p>
        )}
        <button
          type="submit"
          data-look="plate"
          data-weight="primary"
          disabled={!validCode(entry)}
        >
          {words.connect}
        </button>
        <button
          type="button"
          data-action="pad-language"
          lang={language === "ru" ? "en" : "ru"}
          onClick={() => {
            const next = language === "ru" ? "en" : "ru";
            chooseLanguage(next);
            setLanguage(next);
          }}
        >
          {words.language}
        </button>
      </form>
    </main>
  );
}
