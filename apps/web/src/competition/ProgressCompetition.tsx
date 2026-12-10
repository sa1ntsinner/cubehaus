import { eventInfo, formatAverage } from "@cubehaus/core";
import { useMemo, useState } from "react";
import type { Keymap } from "../keys/keymap";
import { formatAxisTime } from "../progress-chart";
import {
  Chart,
  Line,
  type LinePoint,
  TipLine,
  timeTicks,
} from "../screens/ProgressFigure";
import { type Run, resultText, summaryOf } from "./run";
import { competitionWords } from "./words";
import "./progress-competition.css";
import { dateFormat } from "../intl";

/**
 * Competition runs in Progress (DESIGN.md section 14e): their own series, apart from the
 * sessions. The line is each finished run's mean of its five averages over the dates, in
 * Progress's own chart; under it the runs, newest first, each opening to its five
 * averages and its worst solve. Abandoned and unfinished runs are not results.
 */
export function ProgressCompetition({
  runs,
  language,
  locale,
  precision,
  keymap,
}: {
  runs: readonly Run[];
  language: "en" | "ru";
  locale: string;
  precision: 2 | 3;
  keymap: Keymap;
}) {
  const c = competitionWords[language];
  const [active, setActive] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const done = useMemo(
    () =>
      runs
        .filter((run) => run.stage === "done" && run.endedAt !== null)
        .map((run) => ({ run, summary: summaryOf(run, precision) }))
        .sort((a, b) => (a.run.endedAt ?? 0) - (b.run.endedAt ?? 0)),
    [runs, precision],
  );
  const dates = useMemo(
    () =>
      dateFormat(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    [locale],
  );
  const points = useMemo<LinePoint[]>(
    () =>
      done.map(({ run, summary }) => ({
        x: run.endedAt ?? 0,
        y: Number.isFinite(summary.mean) ? summary.mean : null,
      })),
    [done],
  );
  const average = (value: number) => formatAverage(value, { precision });
  let best: number | undefined;
  done.forEach(({ summary }, index) => {
    const value = summary.mean;
    if (
      Number.isFinite(value) &&
      (best === undefined ||
        value < (done[best]?.summary.mean ?? Number.POSITIVE_INFINITY))
    )
      best = index;
  });
  const from = done[0]?.run.endedAt ?? 0;
  const to = Math.max(done.at(-1)?.run.endedAt ?? 0, from + 86_400_000);
  const picked = active === null ? undefined : done[active];
  const bestEntry = best === undefined ? undefined : done[best];
  return (
    <div data-part="progress-row" data-shape="wide">
      <Chart
        id="competition"
        title={c.series}
        said={
          picked
            ? `${average(picked.summary.mean)}, ${dates.format(picked.run.endedAt ?? 0)}`
            : ""
        }
      >
        {points.filter((point) => point.y !== null).length >= 2 && (
          <Line
            part="progress-competition-chart"
            area
            dots
            points={points}
            domain={[from, to]}
            {...(best === undefined ? {} : { ring: best })}
            ringLabel={bestEntry ? average(bestEntry.summary.mean) : undefined}
            flat={1000}
            ticks={timeTicks(from, to, 4, locale)}
            height={220}
            tip={
              picked && (
                <>
                  <TipLine
                    value={average(picked.summary.mean)}
                    label={c.mean}
                  />
                  <TipLine
                    value={dates.format(picked.run.endedAt ?? 0)}
                    tone="quiet"
                  />
                  <TipLine
                    value={eventInfo(picked.run.event).label}
                    tone="quiet"
                  />
                </>
              )
            }
            summary={c.saidSeries}
            format={formatAxisTime}
            active={active}
            onActive={setActive}
            keymap={keymap}
          />
        )}
        <ul data-look="group" data-part="progress-comp-runs">
          {[...done].reverse().map(({ run, summary }) => {
            const expanded = open === run.id;
            const worst = summary.worst;
            const worstSolve = worst ? run.solves[worst.index] : undefined;
            return (
              <li
                key={run.id}
                data-run={run.id}
                data-open={expanded || undefined}
              >
                <button
                  type="button"
                  data-action="progress-competition-run"
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : run.id)}
                >
                  <span data-part="progress-comp-date">
                    {dates.format(run.endedAt ?? 0)}
                  </span>
                  <span data-part="progress-comp-event">
                    {eventInfo(run.event).label}
                  </span>
                  <data
                    data-part="progress-comp-mean"
                    value={summary.mean}
                    data-dnf={summary.mean === Infinity || undefined}
                  >
                    {average(summary.mean)}
                  </data>
                </button>
                {expanded && (
                  <div data-part="progress-comp-detail">
                    <ol aria-label={c.averages}>
                      {summary.averages
                        .map((value, index) => ({ value, round: index + 1 }))
                        .map(({ value, round }) => (
                          <li
                            key={round}
                            data-dnf={value === Infinity || undefined}
                            title={c.round(round)}
                          >
                            {average(value)}
                          </li>
                        ))}
                    </ol>
                    {worst && worstSolve && (
                      <p data-part="progress-comp-worst">
                        <span>{c.worst}</span>{" "}
                        <b data-dnf={worstSolve.dnf || undefined}>
                          {resultText(worstSolve, precision)}
                        </b>
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Chart>
    </div>
  );
}
