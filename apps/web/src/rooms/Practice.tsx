import { useCallback, useEffect, useState } from "react";
import { inPhoneApp } from "../phone-app";
import { Back } from "../screens/Back";
import { Attempt, useRoomCube } from "./Attempt";
import type { Trace } from "./coach";
import { limit } from "./practice-file";
import { roomMemory } from "./recovery";
import { TurnHistory } from "./TurnHistory";

export function Practice({ ru, holdMs }: { ru: boolean; holdMs: number }) {
  const link = useRoomCube(false);
  const [memory] = useState(() =>
    roomMemory("practice", () => ({
      setItem() {},
      getItem() {
        return null;
      },
      removeItem() {},
    })),
  );
  const [round, next] = useState(0);
  const [scramble, set] = useState("");
  const [history, remember] = useState<Trace[]>([]);
  const record = useCallback(
    ({ ms, moves, offsets }: Omit<Trace, "scramble">) => {
      remember((old) =>
        [...old, { ms, moves, offsets, scramble }].slice(-limit),
      );
    },
    [scramble],
  );
  const [failed, fail] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each round requests a fresh scramble
  useEffect(() => {
    let live = true;
    fail(false);
    import("@cubehaus/scramble/cubing")
      .then(({ cubingGenerate }) => cubingGenerate("333"))
      .then((value) => {
        if (live) set(value);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [round]);
  function advance() {
    set("");
    next(round + 1);
  }
  return (
    <main data-part="room" data-solo="" data-look="page" data-no-timer="">
      <Back href="#/">{ru ? "Таймер" : "Timer"}</Back>
      <h1>{ru ? "Тренировка со смарт-кубом" : "Smart cube practice"} · 3×3</h1>
      <p>
        {inPhoneApp() ? "GiiKER 3×3" : "Web Bluetooth"} ·{" "}
        {ru
          ? "Подключите собранный куб. После скрамбла первый ход запустит таймер."
          : "Connect a solved cube. The first turn after setup starts the timer."}
      </p>
      {scramble ? (
        <Attempt
          key={round}
          solo
          onTrace={record}
          link={link}
          memory={memory}
          id="practice"
          expiresAt={0}
          seat={0}
          round={round}
          holdMs={holdMs}
          ru={ru}
          scramble={scramble}
          smart={false}
          busy={false}
          submit={advance}
        />
      ) : failed ? (
        <button type="button" onClick={advance}>
          {ru ? "Повторить" : "Try again"}
        </button>
      ) : (
        <p role="status">…</p>
      )}
      <TurnHistory
        ru={ru}
        history={history}
        load={(rows) => remember((old) => (old.length ? old : rows))}
      />
    </main>
  );
}
