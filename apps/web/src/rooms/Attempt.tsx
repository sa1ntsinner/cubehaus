import { formatTime } from "@cubehaus/core";
import {
  createTimerState,
  OFFICIAL_TIMER_CONFIG,
  reduceTimer,
  type TimerInput,
} from "@cubehaus/timer";
import { useCallback, useEffect, useRef, useState } from "react";
import type { GanCapture, GanOptions } from "../hardware/gan-cube";
import { type CubeReading, connectCube } from "../hardware/smart-cube";
import { strayControl } from "../input/focus-intent";
import { inPhoneApp } from "../phone-app";
import { Cube3D } from "../scramble/Cube3D";
import { Moves } from "../screens/Timer";
import { GanLog, GanPairing } from "./GanPairing";
import "./behavior.css";
import { Breakdown } from "./Breakdown";
import type { Draft, roomMemory } from "./recovery";

export const time = (ms: number) => (ms === 0 ? "DNF" : formatTime(ms));
type Result = {
  rawMs?: number;
  penalty?: boolean;
  ms: number;
  moves?: readonly string[];
};
// Keep the connection between rounds. Only the current attempt receives readings.
export function useRoomCube(done: boolean) {
  const link = useRef<{
    controller: AbortController;
    device?: Awaited<ReturnType<typeof connectCube>>;
    receive: ((reading: CubeReading) => void) | undefined;
  } | null>(null);
  useEffect(() => {
    if (done) return;
    return () => {
      link.current?.controller.abort();
      link.current = null;
    };
  }, [done]);
  return link;
}
export function Attempt({
  link,
  solo = false,
  log,
  onTrace,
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
  onTrace?: (reading: Extract<CubeReading, { phase: "done" }>) => void;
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
} & ({ solo: true; log: GanCapture } | { solo?: false; log?: never })) {
  const [restored] = useState(() => memory.read(id, seat, round));
  const [result, setResult] = useState<Draft | undefined>(restored);
  const stop = useCallback(
    (value: Draft) => {
      memory.save(id, seat, round, value, expiresAt);
      setResult(value);
    },
    [memory, expiresAt, id, seat, round],
  );
  const [position, setPosition] = useState<string>();
  const [next, setNext] = useState<string>();
  const [phase, change] = useState<CubeReading["phase"] | "asking">();

  const [pairing, pair] = useState(false);
  const [clock, setClock] = useState(createTimerState);
  const machine = useRef(clock);
  const running =
    clock.phase === "running" ? (clock.startedAt ?? undefined) : undefined;
  const [penalty, setPenalty] = useState(restored?.penalty === true);
  const [elapsed, tick] = useState(0);

  const receive = useCallback(
    (reading: CubeReading) => {
      if (solo)
        setPosition(
          reading.phase === "ready"
            ? scramble
            : link.current?.device?.position(),
        );
      setNext(reading.phase === "setup" ? reading.next : undefined);
      change(reading.phase);
      if (reading.phase === "done") {
        onTrace?.(reading);
        stop({
          ms: reading.ms,
          moves: reading.moves,
          offsets: reading.offsets,
        });
      }
    },
    [stop, solo, scramble, link, onTrace],
  );
  useEffect(() => {
    const current = link.current;
    if (current?.device && !restored) {
      current.receive = receive;
      try {
        current.device.reset(scramble);
      } catch {
        current.controller.abort();
        link.current = null;
        change("invalid");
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
  }, [scramble, link, receive, restored]);
  useEffect(() => {
    if (running === undefined) return;
    const id = setInterval(() => tick(performance.now() - running), 32);
    return () => clearInterval(id);
  }, [running]);
  const manual = !smart && !phase && !result && !pairing;
  const input = useCallback(
    (event: TimerInput) => {
      const { state, effects } = reduceTimer(machine.current, event, {
        ...OFFICIAL_TIMER_CONFIG,
        inspectionMs: null,
        holdMs,
      });
      machine.current = state;
      setClock(state);
      for (const effect of effects)
        if (effect.type === "solve") stop({ ms: effect.timeMs });
    },
    [holdMs, stop],
  );
  useEffect(() => {
    if (clock.phase !== "holding") return;
    let frame = 0;
    const check = (at: number) => {
      input({ type: "tick", at });
      if (machine.current.phase === "holding")
        frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [input, clock.phase]);
  useEffect(() => {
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
      if (e.code === "Space") input({ type: "release", at: e.timeStamp });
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
      {solo && manual && running === undefined && (
        <p>
          {ru
            ? "Подключите собранный куб. После скрамбла первый ход запустит таймер."
            : "Connect a solved cube. The first turn after setup starts the timer."}
        </p>
      )}
      <p data-scramble="">
        <Moves line={scramble} event="333" upto={null} />
      </p>
      {solo &&
        phase &&
        (phase === "ready" || phase === "setup") &&
        position !== undefined && (
          <div style={{ maxWidth: 220, margin: "auto" }}>
            <Cube3D
              size={3}
              scramble={position}
              moves={[]}
              label={ru ? "Положение куба" : "Cube position"}
            />
          </div>
        )}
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
            {solo
              ? ru
                ? "Следующая сборка"
                : "Next solve"
              : ru
                ? "Отправить"
                : "Submit"}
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
              {running !== undefined ? time(Math.max(1, elapsed)) : "0.00"}
            </button>
          )}
          {manual && running === undefined && (
            <p>
              {ru
                ? "Удерживайте таймер или пробел. Отпустите для старта."
                : "Hold the timer or Space. Release to start."}
            </p>
          )}
          {pairing && log && (!phase || phase === "asking") && (
            <GanPairing
              ru={ru}
              log={log}
              connect={(options) => {
                void connectAttempt(link, scramble, receive, change, options);
              }}
            />
          )}
          {phase && !(pairing && phase === "asking") && (
            <p role="status">
              {labels[phase]}
              {phase === "setup" && next && (
                <>
                  {" "}
                  <strong data-turn="">{next}</strong>
                </>
              )}
            </p>
          )}
          {running === undefined &&
            (phase || pairing ? (
              <button
                type="button"
                onClick={() => {
                  link.current?.controller.abort();
                  link.current = null;
                  log?.stop();
                  pair(false);
                  change(undefined);
                }}
              >
                {!phase || phase === "asking"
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
              <>
                {solo && (
                  <button type="button" onClick={() => pair(true)}>
                    GAN i4
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    connectAttempt(link, scramble, receive, change)
                  }
                >
                  {solo
                    ? inPhoneApp()
                      ? "GiiKER 3×3"
                      : ru
                        ? "Другие кубы"
                        : "Other cubes"
                    : inPhoneApp()
                      ? ru
                        ? "Подключить GiiKER 3×3"
                        : "Connect GiiKER 3×3"
                      : ru
                        ? "Подключить смарт-куб"
                        : "Connect smart cube"}
                </button>
              </>
            ) : smart || solo ? (
              <p>
                {ru
                  ? "Нужен браузер с Web Bluetooth"
                  : "Web Bluetooth required"}
              </p>
            ) : null)}
        </>
      )}
      {log && phase !== "asking" && <GanLog log={log} ru={ru} />}
      {!solo && running === undefined && (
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
  change: (phase: "asking" | "invalid") => void,
  gan?: GanOptions,
) {
  const controller = new AbortController();
  link.current = { controller, receive };
  change("asking");
  try {
    const device = await connectCube(
      scramble,
      (reading) => {
        if (link.current?.controller !== controller) return;
        link.current.receive?.(reading);
        if (reading.phase === "invalid") link.current = null;
      },
      controller.signal,
      gan,
    );
    if (link.current?.controller === controller) {
      link.current.device = device;
      device.refresh();
    } else device.disconnect();
  } catch {
    if (link.current?.controller === controller) {
      gan?.log?.stop();
      link.current = null;
      change("invalid");
    }
  }
}
