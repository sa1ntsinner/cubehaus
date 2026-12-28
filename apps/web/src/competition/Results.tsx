import { eventInfo, formatAverage } from "@cubehaus/core";
import { useEffect, useMemo, useState } from "react";
import type { AppView, createAppState } from "../app-state";
import type { Keymap } from "../keys/keymap";
import {
  Chart,
  Fact,
  LEAST_SPREAD,
  Line,
  type LinePoint,
  TipLine,
} from "../screens/ProgressFigure";
import { useEscapeBack } from "../screens/WayBack";
import type { Text } from "../text";
import { Compete } from "./Compete";
import { RoundTimes } from "./RoundTimes";
import { roundTicks } from "./round-axis";
import { type Run, roundsOf } from "./run";
import { readRuns } from "./store";
import { competitionWords } from "./words";
import "../design/progress.css";
import "./results.css";
import { dateFormat, plainYear } from "../intl";

/**
 * Compete's results (DESIGN.md section 14e): the finished rounds, apart from the sessions. A finished round is a result on its own, from a run of one or of five, the
 * run finished or not; a round under way is none. The line is each round's average over
 * the dates, in Progress's own chart, for the puzzle with the most rounds (a 6×6 mean
 * and a 3×3 average on one scale would flatten both); under it the rounds, newest first, one row each:
 * the date and the puzzle, the average, the round's times with the dropped two in
 * brackets.
 */
export function Rounds({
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
  const done = useMemo(
    () =>
      runs
        .flatMap((run) => roundsOf(run, precision))
        .sort((a, b) => a.at - b.at || a.round - b.round),
    [runs, precision],
  );
  const dates = useMemo(
    () =>
      plainYear(
        dateFormat(locale, {
          day: "numeric",
          month: "short",
          year: "numeric",
        }),
      ),
    [locale],
  );
  // A row's date: the year only when it is not this one, so a phone keeps the row whole.
  const days = useMemo(
    () => dateFormat(locale, { day: "numeric", month: "short" }),
    [locale],
  );
  const thisYear = new Date().getFullYear();
  const rowDate = (at: number) =>
    new Date(at).getFullYear() === thisYear
      ? days.format(at)
      : dates.format(at);
  const drawn = useMemo(() => {
    const counts = new Map<string, number>();
    for (const round of done)
      counts.set(round.run.event, (counts.get(round.run.event) ?? 0) + 1);
    let most = "";
    for (const [event, count] of counts)
      if (count > (counts.get(most) ?? 0)) most = event;
    return done.filter((round) => round.run.event === most);
  }, [done]);
  const points = useMemo<LinePoint[]>(
    () =>
      // One step a round, in order: rounds of one day do not stand on one date.
      drawn.map((round, index) => ({
        x: index,
        y: Number.isFinite(round.average) ? round.average : null,
      })),
    [drawn],
  );
  const average = (value: number) => formatAverage(value, { precision });
  let best: number | undefined;
  let worst: number | undefined;
  drawn.forEach((round, index) => {
    if (!Number.isFinite(round.average)) return;
    if (best === undefined || round.average < (drawn[best]?.average ?? 0))
      best = index;
    if (worst === undefined || round.average > (drawn[worst]?.average ?? 0))
      worst = index;
  });
  // The line has no axis: its best, its slowest and its latest say their values.
  const latest = drawn.at(-1);
  const latestLabel =
    latest && best !== drawn.length - 1 && worst !== drawn.length - 1
      ? formatAverage(latest.average, { precision })
      : undefined;
  const notes = useMemo(
    () =>
      latestLabel ? [{ at: drawn.length - 1, label: latestLabel }] : undefined,
    [drawn, latestLabel],
  );
  const ticks = useMemo(
    () =>
      roundTicks(
        drawn.map((round) => round.at),
        (at) => days.format(at),
        4,
      ),
    [drawn, days],
  );
  const picked = active === null ? undefined : drawn[active];
  const bestEntry = best === undefined ? undefined : drawn[best];
  const worstEntry = worst === best ? undefined : drawn[worst ?? -1];
  const charted = points.filter((point) => point.y !== null).length >= 2;
  // A run of more than one round names each round in its row.
  const several = new Set(
    done.filter((round) => round.round > 0).map((round) => round.run.id),
  );
  if (done.length === 0) return <p data-part="results-empty">{c.noResults}</p>;
  return (
    <div data-part="progress-row" data-shape="wide">
      <Chart
        id="competition"
        title={c.series}
        // The choice over it says the name.
        lead
        said={
          picked ? `${average(picked.average)}, ${dates.format(picked.at)}` : ""
        }
        // Rounds of several puzzles under it: whose the line is.
        facts={
          charted &&
          latest &&
          drawn.length < done.length && (
            <Fact value={eventInfo(latest.run.event).label} />
          )
        }
      >
        {charted && (
          <Line
            part="progress-competition-chart"
            area
            dots
            points={points}
            domain={[0, Math.max(1, drawn.length - 1)]}
            {...(best === undefined ? {} : { ring: best })}
            ringLabel={bestEntry ? average(bestEntry.average) : undefined}
            {...(worst === undefined ? {} : { peak: worst })}
            peakLabel={worstEntry ? average(worstEntry.average) : undefined}
            notes={notes}
            flat={1000}
            least={(bestEntry?.average ?? 0) * LEAST_SPREAD}
            ticks={ticks}
            height={220}
            tip={
              picked && (
                <>
                  <TipLine
                    value={average(picked.average)}
                    label={picked.format}
                  />
                  <TipLine value={dates.format(picked.at)} tone="quiet" />
                  <TipLine
                    value={eventInfo(picked.run.event).label}
                    tone="quiet"
                  />
                </>
              )
            }
            summary={c.saidSeries}
            active={active}
            onActive={setActive}
            keymap={keymap}
          />
        )}
        <ul data-look="group" data-part="progress-comp-runs">
          {[...done].reverse().map((round) => (
            <li
              key={`${round.run.id}-${round.round}`}
              data-run={round.run.id}
              data-round={round.round + 1}
            >
              <span data-part="progress-comp-what">
                {[
                  rowDate(round.at),
                  eventInfo(round.run.event).label,
                  ...(several.has(round.run.id)
                    ? [c.round(round.round + 1)]
                    : []),
                ].join(" · ")}
              </span>
              <data
                data-part="progress-comp-mean"
                value={round.average}
                data-dnf={round.average === Infinity || undefined}
              >
                {average(round.average)}
              </data>
              <RoundTimes round={round} precision={precision} />
            </li>
          ))}
        </ul>
      </Chart>
    </div>
  );
}

/** Compete's Results: every finished round, once the device's store has been read. */
export function Results({
  app,
  view,
  words,
}: {
  app: ReturnType<typeof createAppState>;
  view: AppView;
  words: Text;
}) {
  const language = words.language === "ru" ? "ru" : "en";
  const c = competitionWords[language];
  const settings = app.storedSettings();
  const [runs, setRuns] = useState<readonly Run[] | "failed">();
  useEscapeBack();
  useEffect(() => {
    if (!settings) return;
    let stale = false;
    readRuns(settings).then(
      (all) => !stale && setRuns(all),
      () => !stale && setRuns("failed"),
    );
    return () => {
      stale = true;
    };
  }, [settings]);
  return (
    <Compete section="results" language={language} data-part="results">
      {runs === "failed" ? (
        <p role="alert">{c.resultsFailed}</p>
      ) : (
        runs && (
          <Rounds
            runs={runs}
            language={language}
            locale={words.locale}
            precision={view.settings.precision}
            keymap={view.keymap}
          />
        )
      )}
    </Compete>
  );
}
