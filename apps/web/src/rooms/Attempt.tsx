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
import { strayControl } from "../input/focus-intent";
import { timerCube } from "../input/smart-cube";
import { inPhoneApp } from "../phone-app";
import { Moves } from "../screens/Timer";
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
        ["", "#/"].includes(location.hash)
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
  useEffect(() => {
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

/** The clock by hand: Space, or a press on what it is given to (`input`). */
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
  useLayoutEffect(() => {
    if (!manual) return;
    function press(event: KeyboardEvent) {
      if (
        event.code !== "Space" ||
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.defaultPrevented
      )
        return;
      if (
        machine.current.phase !== "running" &&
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
    window.addEventListener("keydown", press);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", cancel);
    return () => {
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
}: {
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
  const stop = useCallback(
    (value: Draft) => {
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
        ? "Вне скрамбла. Вернитесь к предыдущей позиции или соберите куб."
        : "Off track. Undo the last turn or solve the cube.",
    done: "",
  };
  return (
    <section data-part="room-attempt" data-phase={phase ?? clock.phase}>
      <p data-scramble="">
        <Moves line={scramble} event="333" upto={null} />
      </p>
      {result ? (
        <>
          <p>
            {result.moves
              ? ru
                ? "Смарт-куб · от первого хода"
                : "Smart cube · from first turn"
              : ru
                ? "Экран или пробел"
                : "Screen or Space"}
          </p>
          <strong data-clock="">
            {time(result.ms + (penalty ? 2000 : 0))}
          </strong>
          <button
            type="button"
            disabled={busy}
            aria-pressed={penalty}
            data-look="toggle"
            onClick={() => {
              memory.save(
                id,
                seat,
                round,
                { ...result, penalty: !penalty },
                expiresAt,
              );
              setPenalty(!penalty);
            }}
          >
            +2
          </button>
          <button
            type="button"
            data-primary=""
            disabled={busy}
            onClick={() =>
              submit({
                ...(result.moves ? { moves: result.moves } : {}),
                rawMs: result.ms,
                penalty,
                ms: result.ms + (penalty ? 2000 : 0),
              })
            }
          >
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
              {ru
                ? "Удерживайте таймер или пробел. Отпустите для старта."
                : "Hold the timer or Space. Release to start."}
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
                  ? "Нужен браузер с Web Bluetooth"
                  : "Web Bluetooth required"}
              </p>
            ) : null)}
        </>
      )}
      {running === undefined && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (confirm(ru ? "Записать DNF?" : "Record DNF?"))
              submit({ ms: 0 });
          }}
        >
          DNF
        </button>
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
