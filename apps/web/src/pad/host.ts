import { newId, type Solve } from "@cubehaus/core";
import { createTimerState, type TimerState } from "@cubehaus/timer";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { PadLink } from "./link";
import {
  type Config,
  newCode,
  newToken,
  type PhoneMessage,
  parseMessage,
  validCode,
} from "./protocol";
import { finishPhoneSolve } from "./timing";

/**
 * The open code and this tab's token, kept for the tab's life: a reload resumes the same
 * pairing, a closed tab forgets it (the worker ends the code a minute later).
 */
const HOST_KEY = "cubehaus.pad.host";
type Kept = { code: string; token: string };

function kept(): Kept | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(HOST_KEY) ?? "null");
    return value &&
      typeof value.code === "string" &&
      validCode(value.code) &&
      typeof value.token === "string"
      ? value
      : null;
  } catch {
    return null;
  }
}

function keep(value: Kept | null) {
  try {
    if (value) sessionStorage.setItem(HOST_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(HOST_KEY);
  } catch {
    // Without storage a reload starts without a code, as before.
  }
}

export function useHostPad() {
  const [state, setState] = useState<PadLink<"computer">["state"] | null>(null);
  const link = useRef<PadLink<"computer"> | null>(null);
  const receiver = useRef<((message: PhoneMessage) => void) | null>(null);
  const received = useRef(0);
  const attempt = useRef<Attempt | null>(null);
  const last = useRef<{ seq: number; solve: Solve } | null>(null);
  const reset = () => {
    received.current = 0;
    attempt.current = null;
    last.current = null;
  };
  const [connect] = useState(
    () => (code: string, token: string, resume: boolean) => {
      let answered = false;
      const next = new PadLink(
        "computer",
        token,
        code,
        (state) => {
          if (link.current !== next) return;
          if (state.status === "ended") {
            keep(null);
            // A code that ended while this page was away is simply not there any more.
            if (resume && !answered) {
              link.current = null;
              setState(null);
              return;
            }
          } else keep({ code: state.code, token });
          if (state.status !== "connecting" && state.status !== "dropped")
            answered = true;
          setState(state);
        },
        (raw) => {
          const message = parseMessage(raw, "phone");
          if (message) receiver.current?.(message);
        },
        resume,
      );
      link.current = next;
      setState(next.state);
    },
  );
  useEffect(() => {
    const restored = kept();
    if (restored && !link.current) connect(restored.code, restored.token, true);
    return () => {
      link.current?.close();
      link.current = null;
    };
  }, [connect]);
  return {
    state,
    link,
    receiver,
    received,
    attempt,
    last,
    open() {
      link.current?.close();
      reset();
      connect(newCode(), newToken(), false);
    },
    close() {
      link.current?.send({ type: "end" });
      link.current?.close();
      link.current = null;
      keep(null);
      reset();
      setState(null);
    },
  };
}
export type HostPad = ReturnType<typeof useHostPad>;

type Destination = Pick<Solve, "sessionId" | "event" | "scramble">;
type Attempt = {
  seq: number;
  displayStart: number;
  solve: Destination & Pick<Solve, "id" | "startedAt">;
};

export function useHostTimer(
  host: HostPad,
  options: {
    config: Config | null;
    destination: Destination | null;
    onSolve(solve: Solve): void;
    onPenalty(solve: Solve, action: "plus2" | "dnf"): void;
    /** The running time is hidden (Settings): nothing follows the clock while it runs. */
    hidden?: boolean;
  },
) {
  const latest = useRef(options);
  const { link, receiver, received, attempt, last } = host;
  const [state, setState] = useState<TimerState | null>(() =>
    attempt.current
      ? {
          ...createTimerState(),
          phase: "running",
          startedAt: attempt.current.displayStart,
        }
      : null,
  );
  const [elapsed, setElapsed] = useState(0);
  const shown = useRef(state);
  shown.current = state;
  const code = host.state?.code;
  const status = host.state?.status;
  const { config } = options;

  useLayoutEffect(() => {
    latest.current = options;
  });

  useLayoutEffect(() => {
    if (status !== "ended" && status !== undefined) return;
    attempt.current = null;
    setState(null);
  }, [attempt, status]);

  useLayoutEffect(() => {
    if (host.state?.status === "connected")
      link.current?.send({ type: "config", config });
  }, [config, host.state, link]);

  useLayoutEffect(() => {
    const current = code ? link.current : null;
    receiver.current = (message) => {
      const { destination, config, onSolve, onPenalty } = latest.current;
      if (message.type === "active") return;
      if (message.type === "hold") {
        // The phone's hold, shown as the keyboard's: holding, then ready once held long
        // enough. Inspection, when it runs, goes on underneath.
        if (attempt.current || !destination || !config) return;
        const { phase } = message;
        const inspectionStartedAt = shown.current?.inspectionStartedAt ?? null;
        if (inspectionStartedAt === null) setElapsed(0);
        setState(
          phase !== "none"
            ? {
                ...createTimerState(),
                phase,
                inspectionStartedAt,
                holdStartedAt: performance.now(),
              }
            : inspectionStartedAt === null
              ? null
              : {
                  ...createTimerState(),
                  phase: "inspecting",
                  inspectionStartedAt,
                },
        );
        return;
      }
      if (message.type === "inspection") {
        if (attempt.current) return;
        if (message.elapsed === null) setState(null);
        else if (destination && config?.inspectionMs) {
          setElapsed(message.elapsed);
          setState({
            ...createTimerState(),
            phase: "inspecting",
            inspectionStartedAt: performance.now() - message.elapsed,
          });
        }
        return;
      }
      if (message.seq > received.current) {
        if (message.type === "start") {
          if (!destination || !config) return;
          const wall = Date.now();
          const displayStart = performance.now();
          attempt.current = {
            seq: message.seq,
            displayStart,
            solve: { ...destination, id: newId(wall), startedAt: wall },
          };
          setElapsed(0);
          setState({
            ...createTimerState(),
            phase: "running",
            startedAt: displayStart,
          });
        } else if (message.type === "penalty") {
          if (last.current?.seq === message.attempt)
            onPenalty(last.current.solve, message.action);
        } else if (attempt.current?.seq === message.attempt) {
          if (message.type === "stop") {
            const solve = finishPhoneSolve(attempt.current.solve, message);
            last.current = { seq: message.attempt, solve };
            setState({
              ...createTimerState(),
              phase: "stopped",
              resultMs: solve.timeMs,
            });
            onSolve(solve);
          } else setState(null);
          attempt.current = null;
        }
        received.current = message.seq;
      }
      link.current?.send({ type: "ack", seq: message.seq });
    };
    return () => {
      receiver.current = null;
      current?.send({ type: "config", config: null });
    };
  }, [link, receiver, received, attempt, last, code]);

  const start = state?.startedAt ?? state?.inspectionStartedAt ?? null;
  const unseen = state?.phase === "running" && options.hidden === true;
  useEffect(() => {
    if (start === null || unseen) return;
    let frame = 0;
    const display = (now: number) => {
      setElapsed(Math.max(0, now - start));
      frame = requestAnimationFrame(display);
    };
    frame = requestAnimationFrame(display);
    return () => cancelAnimationFrame(frame);
  }, [start, unseen]);

  return { state, displayMs: state?.resultMs ?? elapsed };
}
