import { useEffect, useState } from "react";
import { inPhoneApp } from "../phone-app";
import { Back } from "../screens/Back";
import { Attempt, useRoomCube } from "./Attempt";
import { roomMemory } from "./recovery";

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
    <main data-part="room" data-look="page" data-no-timer="">
      <Back href="#/">{ru ? "Таймер" : "Timer"}</Back>
      <h1>{ru ? "Тренировка со смарт-кубом" : "Smart cube practice"} · 3×3</h1>
      <p>
        {inPhoneApp() ? "GiiKER 3×3" : "Web Bluetooth"} ·{" "}
        {ru
          ? "Подключите собранный куб. Первый ход после скрамбла запускает таймер. Для ручной сборки отключите куб. Результат останется только на этом экране."
          : "Connect a solved cube. The first turn after setup starts the timer. Disconnect to time by hand. Results stay on this screen only."}
      </p>
      {scramble ? (
        <Attempt
          key={round}
          solo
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
    </main>
  );
}
