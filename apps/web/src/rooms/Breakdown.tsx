import type { segments } from "@cubehaus/coach/segments";
import { useState } from "react";

export function stageLabel(value: string, ru: boolean) {
  if (!value) return ru ? "Ходы" : "Moves";
  return value
    .split(" + ")
    .map((part) => {
      if (/^x{0,4}cross$/.test(part)) {
        const n = part.length - 5;
        const cross = ru ? "Крест" : "Cross";
        if (!n) return cross;
        const pairs = ru
          ? n === 1
            ? "пара"
            : "пары"
          : n === 1
            ? "pair"
            : "pairs";
        return [cross, `${n} ${pairs}`].join(" + ");
      }
      return ru ? part.replace(/^(\d)(?:st|nd|rd|th) pair$/, "Пара $1") : part;
    })
    .join(" + ");
}
export function Breakdown({
  ru,
  scramble,
  moves,
  offsets,
}: {
  ru: boolean;
  scramble: string;
  moves: readonly string[];
  offsets: readonly number[];
}) {
  const [open, setOpen] = useState(false);
  const [groups, set] = useState<ReturnType<typeof segments>>();
  async function toggle() {
    setOpen(!open);
    if (groups || open) return;
    try {
      const { segments } = await import("@cubehaus/coach/segments");
      set(segments(scramble, moves, offsets));
    } catch {
      set([]);
    }
  }
  return (
    <div data-part="room-review">
      <button
        type="button"
        data-look="plate"
        data-size="compact"
        aria-expanded={open}
        onClick={() => void toggle()}
      >
        {ru ? "Разбор ходов" : "Review moves"}
      </button>
      {!open ? null : !groups ? (
        <p>…</p>
      ) : groups.length === 0 ? (
        <code>{moves.join(" ")}</code>
      ) : (
        groups.map(({ label: name, ms, moves: turns }) => (
          <div key={name}>
            <b>{stageLabel(name, ru)}</b>{" "}
            <small>
              {(ms / 1000).toFixed(2)} {ru ? "с" : "s"}
            </small>
            <code>{turns.join(" ")}</code>
          </div>
        ))
      )}
    </div>
  );
}
