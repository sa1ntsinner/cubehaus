import { useState } from "react";
import "./look-cells.css";
import type { CaseFigure, LookFigure } from "./look-memory";
import type { LookWords } from "./look-words";
import { SideView } from "./SideView";
import type { TrainerProps } from "./shared";

/** Answers of a case before its time says anything. */
const ANSWERS = 5;
/** Cases shown before the rest are asked for. */
const FIRST = 5;

/**
 * The person's own times (DESIGN.md section 14c): the cases answered five times and more,
 * the slowest first, each
 * with its usual time against the person's own, and each of its
 * angles (once for each look: H once, Z and E twice) with its time and its misses, so a
 * slow angle is seen at a glance. Read from the memory model, never stored.
 */
export function LookBoard({
  cases,
  typical,
  set,
  faces,
  t,
}: {
  cases: readonly CaseFigure[];
  typical: number | null;
  set: "pll" | "oll";
  faces: Record<string, string>;
  t: TrainerProps["t"];
}) {
  const [all, setAll] = useState(false);
  const met = cases
    .filter(
      ({ looks, ms }) =>
        ms !== null &&
        looks.reduce((sum, { seen }) => sum + seen, 0) >= ANSWERS,
    )
    .sort((a, b) => (b.ms ?? 0) - (a.ms ?? 0));
  if (met.length === 0) return null;
  const shown = all ? cases : met.slice(0, FIRST);
  const name = (label: string) =>
    set === "oll" ? label.replace("OLL ", "") : label;
  return (
    <section data-part="tr-board-cases">
      <h2>{t.look.board}</h2>
      <ul>
        {shown.map((row) => {
          const diff =
            row.ms !== null && typical !== null ? row.ms - typical : null;
          return (
            <li key={row.c.id} data-case={row.c.label}>
              <span data-part="tr-case-name">{name(row.c.label)}</span>
              <span data-part="tr-case-time">
                {row.ms !== null && t.look.time(row.ms)}
                {diff !== null && Math.abs(diff) >= 50 && (
                  <span
                    data-part="tr-case-diff"
                    data-faster={diff < 0 || undefined}
                    title={t.look.against(signedSeconds(diff))}
                  >
                    {signedSeconds(diff)}
                  </span>
                )}
              </span>
              <LookCells
                looks={row.looks}
                faces={faces}
                words={t.look}
                time={t.look.time}
              />
            </li>
          );
        })}
      </ul>
      {met.length > FIRST && (
        <button
          type="button"
          data-action="tr-board-all"
          data-look="plate"
          data-size="compact"
          aria-expanded={all}
          onClick={() => setAll((was) => !was)}
        >
          {all ? t.look.fewer : t.look.more}
        </button>
      )}
    </section>
  );
}

const signedSeconds = (ms: number) =>
  `${ms >= 0 ? "+" : "−"}${(Math.abs(ms) / 1000).toFixed(2)}`;

/**
 * A case's angles, once for each look (H once, Z and E twice): the picture from that
 * angle, its usual time (bolder when clearly slow) and its misses. Each says in words
 * which angle it is, for a screen reader.
 */
export function LookCells({
  looks,
  faces,
  words,
  time: say,
}: {
  looks: readonly LookFigure[];
  faces: Record<string, string>;
  words: LookWords;
  /** A time as the screen writes it. */
  time: (ms: number) => string;
}) {
  return (
    <ul data-part="tr-case-looks" data-count={looks.length}>
      {looks.map((look) => {
        const time = look.ms === null ? null : say(look.ms);
        return (
          <li
            key={look.look}
            data-look={look.look}
            data-slow={look.slow || undefined}
            data-missed={look.missed > 0 || undefined}
            data-new={look.seen === 0 || undefined}
            aria-label={words.lookSaid(
              words.angle(look.angles),
              time,
              look.missed,
            )}
          >
            <SideView view={look.view} faces={faces} />
            <span data-part="tr-look-time" aria-hidden="true">
              {time ?? "·"}
            </span>
            <span data-part="tr-look-missed" aria-hidden="true">
              {look.missed > 0 ? `×${look.missed}` : ""}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
