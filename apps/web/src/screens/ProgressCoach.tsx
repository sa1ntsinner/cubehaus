import type { Coach, CoachChart } from "@cubehaus/coach/history";
import { type CoachFormat, coachLine, coachWords } from "../coach-text";

/** How many findings the page has: the ones that matter most (coach.ts orders them). */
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

/**
 * Patterns (DESIGN.md section 14): what the analyser found in the solves of the period,
 * set as the bests are: the figure in one column, what it is of beside it. The whole line
 * opens the chart it was read from; the sentence with every number is heard after it,
 * and is the line's tip.
 */
export function ProgressCoach({
  coach,
  language,
  format,
  charts,
  trainers = false,
  reveal,
}: {
  coach: Coach;
  language: "en" | "ru";
  format: CoachFormat;
  /** The charts on the page now: a finding opens only one of these. */
  charts: ReadonlySet<CoachChart>;
  /** The trainers are on (the Algorithms setting): the cross finding opens one. */
  trainers?: boolean;
  /** Brings a chart that waits behind a choice into view before it is shown. */
  reveal?: (chart: CoachChart) => void;
}) {
  const words = coachWords[language];
  const shown = coach.insights.slice(0, SHOWN);
  return (
    <section data-part="progress-coach" data-state={coach.state}>
      <h2>{words.title}</h2>
      {coach.state === "few" ? (
        <p data-part="progress-coach-none">
          {words.few(coach.least, coach.solves, coach.sittings)}
        </p>
      ) : shown.length === 0 ? (
        <p data-part="progress-coach-none">{words.nothing}</p>
      ) : (
        <ol data-part="progress-coach-list">
          {shown.map((found) => {
            const { figure, tone, clause } = words.short(found, format);
            const line = coachLine(words.insight(found, format));
            const { chart } = found;
            // What is seen comes first in the name, so it can be said to press the line.
            const name = `${figure} ${clause}. ${line}`;
            const body = (
              <>
                <b data-tone={tone}>{figure}</b> <span>{clause}</span>
              </>
            );
            return (
              <li
                key={`${found.kind}-${"what" in found ? found.what : ""}-${"gap" in found ? found.gap : ""}`}
                data-kind={found.kind}
                data-line={line}
              >
                {found.kind === "cross" && trainers ? (
                  <a
                    href="#/trainers/cross/practice"
                    data-action="coach-trainer"
                    data-value="cross"
                    aria-label={name}
                    title={line}
                  >
                    {body}
                  </a>
                ) : chart && charts.has(chart) ? (
                  <button
                    type="button"
                    data-action="coach-chart"
                    data-value={chart}
                    aria-label={name}
                    title={line}
                    onClick={() => {
                      reveal?.(chart);
                      // The chosen chart is drawn on the next frame.
                      requestAnimationFrame(() => showChart(chart));
                    }}
                  >
                    {body}
                  </button>
                ) : (
                  <p title={line}>
                    <span data-heard>{line}</span>
                    <span aria-hidden="true">{body}</span>
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
