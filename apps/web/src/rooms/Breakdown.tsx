import { useState } from "react";
import type { segments } from "./segments";

function label(value: string, ru: boolean) {
  if (!value) return ru ? "Ходы" : "Moves";
  if (!ru) return value;
  return value
    .split(" + ")
    .map((part) =>
      part === "cross"
        ? "Крест"
        : part.replace(/^(\d)(?:st|nd|rd|th) pair$/, "Пара $1"),
    )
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
  const [groups, set] = useState<ReturnType<typeof segments>>();
  return (
    <details
      data-part="room-review"
      onToggle={async (e) => {
        if (groups || !e.currentTarget.open) return;
        try {
          const { segments } = await import("./segments");
          set(segments(scramble, moves, offsets));
        } catch {
          set([]);
        }
      }}
    >
      <summary>
        {ru ? "Разбор ходов" : "Review moves"} · {moves.length}
      </summary>
      {!groups ? (
        <p>…</p>
      ) : groups.length === 0 ? (
        <code>{moves.join(" ")}</code>
      ) : (
        groups.map(({ label: name, ms, moves: turns }) => (
          <div key={name}>
            <b>{label(name, ru)}</b>{" "}
            <small>
              {(ms / 1000).toFixed(2)} {ru ? "с" : "s"}
            </small>
            <code>{turns.join(" ")}</code>
          </div>
        ))
      )}
    </details>
  );
}
