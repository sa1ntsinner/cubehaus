import { useState } from "react";
import type { Coach, CoachChart } from "../coach";
import {
  type CoachFormat,
  type CoachPiece,
  coachLine,
  coachWords,
} from "../coach-text";
import type { ProgressPeriod } from "../progress-views";
import { Fact } from "./ProgressFigure";

/** How many findings stand on the page before the rest is asked for. */
const SHOWN = 3;

/** Brings a chart of the page into view and puts the keyboard on it. */
function showChart(chart: CoachChart) {
  const section =
    chart === "trend"
      ? document.querySelector<HTMLElement>('[data-part="progress-trend"]')
      : document.querySelector<HTMLElement>(`[data-chart="${chart}"]`);
  if (!section) return;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  section.scrollIntoView({
    behavior: calm ? "auto" : "smooth",
    block: "center",
  });
  const target =
    section.querySelector<HTMLElement>("figure[tabindex], input") ?? section;
  target.focus({ preventScroll: true });
}

function Pieces({ pieces }: { pieces: readonly CoachPiece[] }) {
  return pieces.map((piece, index) =>
    typeof piece === "string" ? (
      piece
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one sentence keep their order
      <b key={index} data-tone={piece.tone}>
        {piece.b}
      </b>
    ),
  );
}

/**
 * Patterns (DESIGN.md section 14): what the analyser found in the solves of the period,
 * a sentence each with its numbers inside it, the most useful first.
 */
export function ProgressCoach({
  coach,
  period,
  language,
  format,
  charts,
  trainers = false,
  reveal,
}: {
  coach: Coach;
  period: ProgressPeriod;
  language: "en" | "ru";
  format: CoachFormat;
  /** The charts on the page now, by their names: a finding links only to one of these. */
  charts: Partial<Record<CoachChart, string>>;
  /** The trainers are on (the Algorithms setting): the cross finding links to one. */
  trainers?: boolean;
  /** Brings a chart that waits behind a tab into view before it is shown. */
  reveal?: (chart: CoachChart) => void;
}) {
  const words = coachWords[language];
  const [all, setAll] = useState(false);
  const { insights } = coach;
  const shown = all ? insights : insights.slice(0, SHOWN);
  return (
    <section data-part="progress-coach" data-state={coach.state}>
      <header>
        <h2>{words.title}</h2>
        {coach.state === "ready" && (
          <p data-part="progress-facts">
            <Fact
              value={format.count(coach.solves)}
              label={words.basis(period, coach.solves)}
            />
          </p>
        )}
      </header>
      {coach.state === "few" ? (
        <p data-part="progress-coach-none">
          {words.few(coach.least, coach.solves, coach.sittings)}
        </p>
      ) : insights.length === 0 ? (
        <p data-part="progress-coach-none">{words.nothing}</p>
      ) : (
        <ol data-part="progress-coach-list">
          {shown.map((found) => {
            const pieces = words.insight(found, format);
            const name = found.chart ? charts[found.chart] : undefined;
            return (
              <li
                key={`${found.kind}-${"what" in found ? found.what : ""}-${"gap" in found ? found.gap : ""}`}
                data-kind={found.kind}
                data-line={coachLine(pieces)}
              >
                <Pieces pieces={pieces} />
                {found.kind === "cross" && trainers && (
                  <>
                    {" "}
                    <a
                      href="#/trainers/cross/practice"
                      data-action="coach-trainer"
                      data-value="cross"
                    >
                      {words.crossTrainer}
                    </a>
                  </>
                )}
                {found.chart && name && (
                  <>
                    {" "}
                    <button
                      type="button"
                      data-action="coach-chart"
                      data-value={found.chart}
                      aria-label={words.chart(name)}
                      onClick={() => {
                        const chart = found.chart;
                        if (!chart) return;
                        reveal?.(chart);
                        // The tab's chart is drawn on the next frame.
                        requestAnimationFrame(() => showChart(chart));
                      }}
                    >
                      {name}
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {insights.length > SHOWN && (
        // The rest of the findings, as the key list and the look board open theirs: one
        // compact plate, All or Fewer, no count and no fold mark (owner, 2026-12-16).
        <p data-part="coach-all">
          <button
            type="button"
            data-action="coach-more"
            data-look="plate"
            data-size="compact"
            aria-expanded={all}
            onClick={() => setAll(!all)}
          >
            {all ? words.fewer : words.all}
          </button>
        </p>
      )}
    </section>
  );
}
