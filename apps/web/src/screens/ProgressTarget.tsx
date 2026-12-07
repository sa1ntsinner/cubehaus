import { formatAverage, formatTime, parseTime } from "@cubehaus/core";
import { type ForecastDay, forecast } from "@cubehaus/stats";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Keymap } from "../keys/keymap";
import { formatAxisTime } from "../progress-chart";
import { formatProgressDifference } from "../progress-data";
import type { Text } from "../text";
import {
  Chart,
  Line,
  type LinePoint,
  TipLine,
  timeTicks,
} from "./ProgressFigure";

type SettingStore = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
};

/** Where an event's target time is kept: one per event, on this device's database. */
export const targetKey = (event: string) => `progress.target.${event}`;

/**
 * The event's target time as kept on this device, and the way to change it. Read by the
 * page, so the trend can draw it as well as the target's own section.
 */
export function useTarget(event: string | undefined, settings?: SettingStore) {
  const [kept, setKept] = useState<{ event: string; value: number | null }>();
  // The store as last given: a new object for the same store must not read it again.
  const store = useRef(settings);
  store.current = settings;
  const hasStore = !!settings;
  // A change made here wins over a read that was still on its way.
  const changed = useRef(0);
  useEffect(() => {
    const settings = store.current;
    if (!event || !hasStore || !settings) return;
    let live = true;
    const asked = changed.current;
    settings.get(targetKey(event)).then(
      (stored) => {
        const value = Number(stored);
        if (live && asked === changed.current)
          setKept({
            event,
            value:
              stored && Number.isSafeInteger(value) && value > 0 ? value : null,
          });
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [event, hasStore]);
  const target = kept && kept.event === event ? kept.value : null;
  const change = useCallback(
    (value: number | null) => {
      const settings = store.current;
      if (!event || !settings) return;
      changed.current++;
      setKept({ event, value });
      void settings.set(targetKey(event), value === null ? "" : String(value));
    },
    [event],
  );
  return [target, change] as const;
}

/**
 * A target time and a rough day it may first be beaten, open on the page: the field, the
 * answer beside it and what the estimate rests on (the daily medians of the last 90
 * days), or why there is none. Once a target is set, those medians are drawn as a line
 * with the target as a level across it, so the distance left is seen.
 */
export function ProgressTarget({
  target,
  onTarget,
  recent,
  today,
  dates,
  labels,
  solveCount,
  locale,
  keymap,
  precision = 2,
}: {
  /** The target kept for the event (useTarget), and the way to change it. */
  target: number | null;
  onTarget: (value: number | null) => void;
  recent: readonly ForecastDay[];
  today: string;
  dates: Intl.DateTimeFormat;
  labels: Text["progress"]["target"];
  solveCount: Text["progress"]["solveCount"];
  locale: string;
  keymap: Keymap;
  /** Decimal places on show, as everywhere else (Settings › Timer). */
  precision?: 2 | 3;
}) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const points = useMemo<LinePoint[]>(
    () =>
      recent.map(({ day, medianMs }) => ({
        x: Date.parse(`${day}T12:00:00`),
        y: medianMs,
      })),
    [recent],
  );

  const kept = target === null ? "" : formatTime(target, { precision });
  // The field follows the kept target (another event, a change made elsewhere).
  useEffect(() => {
    setDraft(kept);
  }, [kept]);

  const result = useMemo(
    () => (target === null ? null : forecast(recent, target, today)),
    [recent, target, today],
  );

  function commit(typed: string) {
    const text = typed.trim();
    if (text === "") {
      setInvalid(false);
      if (target === null) return;
      onTarget(null);
      return;
    }
    const parsed = parseTime(text);
    if ("error" in parsed || parsed.dnf || parsed.plus2) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setDraft(formatTime(parsed.timeMs, { precision }));
    if (parsed.timeMs === target) return;
    onTarget(parsed.timeMs);
  }

  const answer =
    result === null
      ? null
      : result.reason === "estimate"
        ? labels.about(
            dates.format(new Date(`${result.day ?? today}T12:00:00`)),
          )
        : labels.reasons[result.reason];
  // The change per day, or per week or month when a day's would round to 0.00; none
  // when even a month's would (the answer already says "no change lately").
  const slope = (() => {
    const perDay = result?.slopeMsPerDay;
    if (
      perDay == null ||
      result?.reason === "sparse" ||
      result?.reason === "stale"
    )
      return null;
    const spans = [
      [1, labels.perDay],
      [7, labels.perWeek],
      [30, labels.perMonth],
    ] as const;
    for (const [days, words] of spans) {
      const change = perDay * days;
      if (Math.abs(change) >= 5) {
        const { sign, label } = formatProgressDifference(
          change,
          "time",
          precision,
        );
        return { sign, text: words(label) };
      }
    }
    return null;
  })();

  const answerLine = (
    <span data-part="progress-target-answer" data-reason={result?.reason}>
      {answer}
    </span>
  );

  const average = (value: number) => formatAverage(value, { precision });
  const day = active === null ? undefined : recent[active];
  const from = points[0]?.x ?? 0;
  const to = points.at(-1)?.x ?? 0;
  return (
    <Chart
      id="target"
      title={labels.title}
      said={
        day
          ? `${dates.format(new Date(`${day.day}T12:00:00`))}: ${average(day.medianMs)} ${labels.median}`
          : ""
      }
    >
      <div data-part="progress-target">
        <label htmlFor={id}>{labels.input}</label>{" "}
        <input
          id={id}
          data-action="progress-target"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          placeholder="9.00"
          aria-invalid={invalid || undefined}
          value={draft}
          onChange={(input) => setDraft(input.currentTarget.value)}
          onBlur={(input) => commit(input.currentTarget.value)}
          onKeyDown={(input) => {
            // The view's keys (T, Esc) stay out of the field.
            input.stopPropagation();
            if (input.key === "Enter") commit(input.currentTarget.value);
            if (input.key === "Escape") {
              // Esc leaves the field as it was: what was typed is not kept.
              input.currentTarget.value = kept;
              setDraft(kept);
              setInvalid(false);
              input.currentTarget.blur();
            }
          }}
        />
        {target !== null && answerLine}
        {result && (
          <p data-part="progress-target-basis">
            {slope && (
              <span data-part="progress-target-slope" data-sign={slope.sign}>
                {slope.text}
              </span>
            )}{" "}
            <span>{labels.basis(result.days, result.solves)}</span>
          </p>
        )}
      </div>
      {points.length >= 3 && (
        <Line
          part="progress-target-chart"
          area
          tip={
            day && (
              <>
                <TipLine value={average(day.medianMs)} label={labels.median} />
                <TipLine
                  value={dates.format(new Date(`${day.day}T12:00:00`))}
                  tone="quiet"
                />
                <TipLine value={solveCount(day.finiteCount)} tone="quiet" />
              </>
            )
          }
          points={points}
          {...(target === null ? {} : { rule: target })}
          flat={1000}
          ticks={timeTicks(from, to, 4, locale)}
          height={170}
          summary={
            target === null
              ? labels.saidMedians
              : labels.said(formatTime(target, { precision }))
          }
          format={formatAxisTime}
          active={active}
          onActive={setActive}
          keymap={keymap}
        />
      )}
    </Chart>
  );
}
