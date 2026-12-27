import { formatTime } from "@cubehaus/core";
import {
  createTimerState,
  OFFICIAL_TIMER_CONFIG,
  reduceTimer,
  type TimerInput,
} from "@cubehaus/timer";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { GanOptions } from "../hardware/gan-cube";
import { type CubeReading, connectCube } from "../hardware/smart-cube";
import { quietAfterStop, REST_MS } from "../input/attempt";
import { strayControl } from "../input/focus-intent";
import { useAttemptScreen, useAwake } from "../input/held-screen";
import { leaves } from "../input/keyboard";
import { watchSleep } from "../input/slept";
import { timerCube } from "../input/smart-cube";
import { ScreenKeys } from "../keys/KeyLines";
import { actionKey, type Keymap, keysFor } from "../keys/keymap";
import { inPhoneApp } from "../phone-app";
import { Moves } from "../screens/Timer";
import type { Text } from "../text";
import { beat } from "../trainers/beat-audio";
import { Ask } from "./Ask";
import "./behavior.css";
import { Breakdown } from "./Breakdown";
import type { Draft, roomMemory } from "./recovery";
import { Ticking } from "./Ticking";

export const time = (ms: number) => (ms === 0 ? "DNF" : formatTime(ms));
type Result = {
  rawMs?: number;
  penalty?: boolean;
  ms: number;
  moves?: readonly string[];
};
// Keep the connection between rounds. Only the current attempt receives readings.
/** A cube that dropped in the middle of a solve, while it is being called back. */
export const reconnecting = (ru: boolean) =>
  ru ? "Восстанавливаем связь с кубом…" : "Reconnecting to the cube…";

export function useRoomCube(done: boolean, practice = false) {
  const link = useRef<{
    controller: AbortController;
    device?: Awaited<ReturnType<typeof connectCube>>;
    receive: ((reading: CubeReading) => void) | undefined;
    /** The link is gone while no attempt reads it: a result is on show. */
    lost?: () => void;
  } | null>(null);
  useEffect(() => {
    if (done) return;
    return () => {
      if (
        practice &&
        link.current?.device &&
        (["", "#/"].includes(location.hash) ||
          location.hash.startsWith("#/trainers"))
      )
        timerCube.adopt(link.current.device.feed);
      else link.current?.controller.abort();
      link.current = null;
    };
  }, [done, practice]);
  return link;
}
/**
 * Hands the cube's readings to the attempt on screen: a cube already connected starts on
 * its scramble, and one still being chosen is let go when the attempt leaves. `idle`: no
 * attempt to read for (its result is kept, or its scramble is not there yet).
 */
export function useReadings(
  link: ReturnType<typeof useRoomCube>,
  scramble: string,
  receive: (reading: CubeReading) => void,
  idle: boolean,
  lost: () => void,
) {
  const gone = useRef(lost);
  gone.current = lost;
  // With the screen's commit: a press right after the scramble came would otherwise start a
  // link that the leaving of the empty scramble then lets go, and "Connecting…" would stay.
  useLayoutEffect(() => {
    const current = link.current;
    if (current?.device && !idle) {
      current.receive = receive;
      try {
        current.device.reset(scramble);
      } catch {
        current.controller.abort();
        link.current = null;
        gone.current();
      }
    }
    return () => {
      const current = link.current;
      if (current) {
        current.receive = undefined;
        if (!current.device) {
          current.controller.abort();
          link.current = null;
        }
      }
    };
  }, [scramble, link, receive, idle]);
}

/**
 * The clock by hand: Space, or a press on what it is given to (`input`), starts it. As on
 * the timer, any key and a touch anywhere stop it.
 */
export function useHandClock(
  manual: boolean,
  holdMs: number,
  solved: (ms: number) => void,
) {
  const [clock, setClock] = useState(createTimerState);
  const machine = useRef(clock);
  const running =
    clock.phase === "running" ? (clock.startedAt ?? undefined) : undefined;
  // Every attempt starts afresh: a stop let go after its result, or a hold left behind,
  // is not the next one's.
  const on = useRef(manual);
  on.current = manual;
  useLayoutEffect(() => {
    if (!manual) return;
    machine.current = createTimerState();
    setClock(machine.current);
  }, [manual]);
  const input = useCallback(
    (event: TimerInput) => {
      if (!on.current) return;
      const { state, effects } = reduceTimer(machine.current, event, {
        ...OFFICIAL_TIMER_CONFIG,
        inspectionMs: null,
        holdMs,
      });
      machine.current = state;
      setClock(state);
      for (const effect of effects)
        if (effect.type === "solve") solved(effect.timeMs);
    },
    [holdMs, solved],
  );
  useEffect(() => {
    if (!manual || clock.phase !== "holding") return;
    let frame = 0;
    const check = (at: number) => {
      input({ type: "tick", at });
      if (machine.current.phase === "holding")
        frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [input, manual, clock.phase]);
  useLayoutEffect(
    () =>
      manual ? watchSleep((ms) => input({ type: "slept", ms })) : undefined,
    [input, manual],
  );
  useLayoutEffect(() => {
    if (!manual) return;
    function press(event: KeyboardEvent) {
      // Any key stops, as on the timer, a palm's Ctrl or Cmd and whatever is held with it
      // too. Quit and Close Window stop it and go on; Escape leaves no running clock.
      if (machine.current.phase === "running") {
        if (event.key === "Escape") return;
        if (!leaves(event)) event.preventDefault();
        if (!event.repeat) input({ type: "press", at: event.timeStamp });
        return;
      }
      if (
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.defaultPrevented ||
        event.code !== "Space"
      )
        return;
      if (
        event.target instanceof HTMLElement &&
        event.target.closest("button:not([data-clock]),a,input,select") &&
        !strayControl(event.target)
      )
        return;
      event.preventDefault();
      if (!event.repeat) input({ type: "press", at: event.timeStamp });
    }
    const release = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      // The pad is a button too: Space is the hold's, not a click of its own.
      if (e.target instanceof Element && e.target.closest("[data-clock]"))
        e.preventDefault();
      input({ type: "release", at: e.timeStamp });
    };
    const cancel = (e: Event) => input({ type: "blur", at: e.timeStamp });
    const touch = (e: PointerEvent) => {
      if (machine.current.phase !== "running") return;
      e.preventDefault();
      e.stopPropagation();
      quietAfterStop(e);
      input({ type: "press", at: e.timeStamp });
    };
    // Android sends a menu half a second into a hold, and would end the hold with it.
    const menu = (e: Event) => {
      if ((e.target as Element | null)?.closest?.("[data-clock]"))
        e.preventDefault();
    };
    window.addEventListener("contextmenu", menu);
    window.addEventListener("pointerdown", touch, true);
    window.addEventListener("keydown", press);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("contextmenu", menu);
      window.removeEventListener("pointerdown", touch, true);
      window.removeEventListener("keydown", press);
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", cancel);
    };
  }, [input, manual]);
  return { clock, running, input };
}

export function Attempt({
  link,
  memory,
  expiresAt,
  id,
  seat,
  round,
  ru,
  smart,
  scramble,
  submit,
  busy,
  holdMs,
  words,
  keymap,
}: {
  words: Text;
  keymap: Keymap;
  link: ReturnType<typeof useRoomCube>;
  expiresAt: number;
  memory: ReturnType<typeof roomMemory>;
  id: string;
  seat: number;
  round: number;
  ru: boolean;
  smart: boolean;
  scramble: string;
  submit: (value: Result) => void;
  busy: boolean;
  holdMs: number;
}) {
  const [restored] = useState(() => memory.read(id, seat, round));
  const [result, setResult] = useState<Draft | undefined>(restored);
  const stoppedAt = useRef(Number.NEGATIVE_INFINITY);
  const stop = useCallback(
    (value: Draft) => {
      stoppedAt.current = performance.now();
      memory.save(id, seat, round, value, expiresAt);
      setResult(value);
    },
    [memory, expiresAt, id, seat, round],
  );
  const [next, setNext] = useState<string>();
  const [phase, change] = useState<CubeReading["phase"] | "asking">();
  const [away, setAway] = useState(false);
  const [penalty, setPenalty] = useState(restored?.penalty === true);

  const receive = useCallback(
    (reading: CubeReading) => {
      setNext(reading.phase === "setup" ? reading.next : undefined);
      setAway(reading.phase === "running" && reading.away === true);
      change(reading.phase);
      if (reading.phase === "done") {
        stop({
          ms: reading.ms,
          moves: reading.moves,
          offsets: reading.offsets,
        });
      }
    },
    [stop],
  );
  useReadings(link, scramble, receive, !!restored, () => change("invalid"));
  const manual = !smart && !phase && !result;
  const { clock, running, input } = useHandClock(
    manual,
    holdMs,
    useCallback((ms: number) => stop({ ms }), [stop]),
  );
  // A round goes on between the solves, where nobody touches the glass either.
  useAwake(true);
  useAttemptScreen(phase === "running" || (manual && clock.phase !== "idle"));
  const toggle = () => {
    if (!result) return;
    memory.save(id, seat, round, { ...result, penalty: !penalty }, expiresAt);
    setPenalty(!penalty);
  };
  const send = () => {
    if (!result) return;
    submit({
      ...(result.moves ? { moves: result.moves } : {}),
      rawMs: result.ms,
      penalty,
      ms: result.ms + (penalty ? 2000 : 0),
    });
  };
  const [asking, setAsking] = useState(false);
  // An attempt begun has answered it, by the clock or by the cube's first turn. While the
  // cube is being turned DNF can still be asked for: that is how a solve is given up.
  if (asking && running !== undefined) setAsking(false);
  const turning = phase === "running";
  const [turned, setTurned] = useState(turning);
  if (turned !== turning) {
    setTurned(turning);
    if (turning) setAsking(false);
  }
  // The result by the keys, as on the timer: 2, D, and Enter for the one main button.
  const keys = useRef<(event: KeyboardEvent) => void>(() => {});
  keys.current = (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
    if (event.defaultPrevented || busy || running !== undefined) return;
    // The cube is being turned: a key brushed then must not stop it with a question.
    if (phase === "running") return;
    const on = event.target instanceof HTMLElement ? event.target : null;
    if (on?.closest("input, select, dialog")) return;
    const control = on?.closest("button, a") && !strayControl(on);
    if (performance.now() - stoppedAt.current < REST_MS) {
      if (!control) event.preventDefault();
      return;
    }
    if (actionKey(keymap, "solve.dnf", event)) setAsking(true);
    else if (!result || control || asking) return;
    else if (actionKey(keymap, "solve.plus2", event)) toggle();
    else if (event.key === "Enter") send();
    // Nothing for Space to do: least of all to scroll the page.
    else if (event.code !== "Space") return;
    event.preventDefault();
  };
  useLayoutEffect(() => {
    const down = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);
  const lines = [
    ...(smart
      ? []
      : [
          {
            id: "room.time",
            title: ru
              ? "Зажмите и отпустите, чтобы начать. Остановит любая клавиша"
              : "Hold and let go to start, any key to stop",
            keys: ["Space"],
          },
        ]),
    { id: "room.plus2", title: "+2", keys: keysFor(keymap, "solve.plus2") },
    { id: "room.dnf", title: "DNF", keys: keysFor(keymap, "solve.dnf") },
    { id: "room.send", title: ru ? "Отправить" : "Submit", keys: ["Enter"] },
  ];
  const labels = {
    asking: ru ? "Подключение…" : "Connecting…",
    invalid: ru ? "Проверьте подключение куба" : "Check cube connection",
    ready: ru ? "Готово. Начинайте сборку" : "Ready. Turn to start",
    running: ru ? "Сборка…" : "Solving…",
    setup: next
      ? ru
        ? "Следующий ход"
        : "Next turn"
      : ru
        ? "Не по скрамблу. Верните последний ход или соберите куб."
        : "Off track. Undo the last turn or solve the cube.",
    done: "",
  };
  return (
    <section data-part="room-attempt" data-phase={phase ?? clock.phase}>
      <ScreenKeys
        lines={lines}
        words={words}
        closeLabel={ru ? "Собирать вместе" : "Solve together"}
      />
      <p data-scramble="" lang="en">
        <Moves line={scramble} event="333" upto={null} />
      </p>
      {/* The result, said once as the clock stops and again as +2 changes it. */}
      <p data-heard role="status">
        {result ? time(result.ms + (penalty ? 2000 : 0)) : ""}
      </p>
      {result ? (
        <>
          <strong data-clock="">
            {time(result.ms + (penalty ? 2000 : 0))}
          </strong>
          <button
            type="button"
            disabled={busy}
            aria-pressed={penalty}
            data-look="toggle"
            onClick={toggle}
          >
            +2
          </button>
          <button type="button" data-primary="" disabled={busy} onClick={send}>
            {ru ? "Отправить" : "Submit"}
          </button>
          {result.moves && result.offsets && (
            <Breakdown
              ru={ru}
              scramble={scramble}
              moves={result.moves}
              offsets={result.offsets}
            />
          )}
        </>
      ) : (
        <>
          {manual && (
            <button
              type="button"
              data-clock=""
              onPointerDown={(e) => {
                if (e.isPrimary && e.button === 0) {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  input({ type: "press", at: e.timeStamp });
                }
              }}
              onPointerUp={(e) => {
                if (e.isPrimary) input({ type: "release", at: e.timeStamp });
              }}
              onPointerCancel={(e) => input({ type: "blur", at: e.timeStamp })}
              onClick={(e) => {
                // A press with no pointer: Enter, or a screen reader's own.
                if (e.detail === 0)
                  input({ type: "activate", at: e.timeStamp });
              }}
            >
              {running !== undefined ? (
                <Ticking since={running} shows="hundredths" />
              ) : (
                "0.00"
              )}
            </button>
          )}
          {manual && running === undefined && (
            <p>
              <span data-input="keys">
                {ru
                  ? "Зажмите таймер или пробел и отпустите"
                  : "Hold the timer or Space. Release to start."}
              </span>
              <span data-input="touch">
                {ru
                  ? "Зажмите таймер и отпустите"
                  : "Hold the timer, then lift to start"}
              </span>
            </p>
          )}
          {phase && (
            <p role="status">
              {phase === "running" && away ? reconnecting(ru) : labels[phase]}
              {phase === "setup" && next && (
                <>
                  {" "}
                  <strong data-turn="">{next}</strong>
                </>
              )}
            </p>
          )}
          {running === undefined &&
            (phase ? (
              <button
                type="button"
                onClick={() => {
                  link.current?.controller.abort();
                  link.current = null;
                  change(undefined);
                }}
              >
                {phase === "asking"
                  ? ru
                    ? "Отмена"
                    : "Cancel"
                  : phase === "invalid"
                    ? ru
                      ? "Назад"
                      : "Back"
                    : ru
                      ? "Отключить"
                      : "Disconnect"}
              </button>
            ) : inPhoneApp() || "bluetooth" in navigator ? (
              <button
                type="button"
                onClick={() => connectAttempt(link, scramble, receive, change)}
              >
                {inPhoneApp()
                  ? ru
                    ? "Подключить GiiKER 3×3"
                    : "Connect GiiKER 3×3"
                  : ru
                    ? "Подключить смарт-куб"
                    : "Connect smart cube"}
              </button>
            ) : smart ? (
              <p>
                {ru
                  ? "В этом браузере нет Bluetooth"
                  : "This browser has no Bluetooth"}
              </p>
            ) : null)}
        </>
      )}
      {running === undefined && (
        <button
          type="button"
          disabled={busy}
          aria-expanded={asking}
          onClick={() => setAsking(!asking)}
        >
          DNF
        </button>
      )}
      {running === undefined && asking && (
        <Ask
          question={ru ? "Записать DNF?" : "Record DNF?"}
          yes="DNF"
          ru={ru}
          disabled={busy}
          onYes={() => submit({ ms: 0 })}
          onNo={() => setAsking(false)}
        />
      )}
    </section>
  );
}

export async function connectAttempt(
  link: ReturnType<typeof useRoomCube>,
  scramble: string,
  receive: (reading: CubeReading) => void,
  change: (phase: "asking" | "invalid", error?: unknown) => void,
  gan?: GanOptions,
) {
  timerCube.disconnect();
  const controller = new AbortController();
  link.current = { controller, receive };
  change("asking");
  try {
    const device = await connectCube(
      scramble,
      (reading) => {
        if (link.current?.controller !== controller) return;
        if (link.current.receive) link.current.receive(reading);
        else if (reading.phase === "invalid") link.current.lost?.();
        if (reading.phase === "invalid") link.current = null;
      },
      controller.signal,
      gan,
    );
    if (link.current?.controller === controller) {
      link.current.device = device;
      beat.cube = true;
      device.refresh();
    } else device.disconnect();
  } catch (error) {
    if (link.current?.controller === controller) {
      gan?.log?.stop();
      link.current = null;
      change("invalid", error);
    }
  }
}
