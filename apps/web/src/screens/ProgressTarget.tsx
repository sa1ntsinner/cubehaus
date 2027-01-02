import {
  countedMs,
  formatAverage,
  formatTime,
  parseTime,
} from "@cubehaus/core";
import { type ForecastDay, forecast } from "@cubehaus/stats";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Text } from "../text";

type SettingStore = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
};

export function targetTime(text: string, precision: 2 | 3) {
  const parsed = parseTime(text);
  if ("error" in parsed || parsed.dnf || parsed.plus2) return null;
  return countedMs(parsed.timeMs, precision) || null;
}

/** Where an event's target time is kept: one per event, on this device's database. */
export const targetKey = (event: string) => `progress.target.${event}`;

/**
 * The event's target time as kept on this device, and the way to change it. Read by the
 * page, so the trend can draw it as well as the target's own section.
 */
export function useTarget(
  event: string | undefined,
  settings: SettingStore | undefined,
  precision: 2 | 3,
) {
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
  // A target saved at a finer precision keeps its digits in storage.
  return [
    target === null ? null : countedMs(target, precision) || null,
    change,
  ] as const;
}

/**
 * The target time, a field at the foot of the trend, which draws it as a level across
 * itself; beside it how far the average on show is from it, and the rough day the daily
 * medians may first beat it, or why there is none. It is reached when that average is at
 * or under it, as the figure is written; one single under it is luck and reaches nothing.
 */
export function ProgressTarget({
  target,
  onTarget,
  current,
  single = false,
  recent,
  today,
  dates,
  labels,
  precision = 2,
}: {
  /** The target kept for the event (useTarget), and the way to change it. */
  target: number | null;
  onTarget: (value: number | null) => void;
  /** The average on show, which the target is measured from. */
  current: number | null;
  /** That is a single, not an average. */
  single?: boolean;
  recent: readonly ForecastDay[];
  today: string;
  dates: Pick<Intl.DateTimeFormat, "format">;
  labels: Text["progress"]["target"];
  /** Decimal places on show, as everywhere else (Settings › Timer). */
  precision?: 2 | 3;
}) {
  const id = useId();
  // What is being typed, until it is kept. Without it the field says the kept target, so
  // one read or changed elsewhere meanwhile never takes the place of the words typed.
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);

  const kept = target === null ? "" : formatTime(target, { precision });

  // As the figure over the line is written, so the two never disagree by a hair.
  const unit = precision === 3 ? 1 : 10;
  const written =
    current === null || !Number.isFinite(current)
      ? null
      : Math.round(current / unit) * unit;
  const result = useMemo(
    () =>
      target === null
        ? null
        : forecast(recent, target, today, single ? null : written),
    [recent, target, today, single, written],
  );

  function commit(typed: string) {
    const text = typed.trim();
    if (text === "") {
      setInvalid(false);
      setDraft(null);
      if (target === null) return;
      onTarget(null);
      return;
    }
    const value = targetTime(text, precision);
    if (value === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setDraft(null);
    if (value === target) return;
    onTarget(value);
  }

  const left =
    target !== null && written !== null && result?.reason !== "already"
      ? written - target
      : 0;
  return (
    <div data-part="progress-target">
      <span data-part="progress-target-field">
        <label htmlFor={id}>{labels.title}</label>{" "}
        <input
          id={id}
          data-action="progress-target"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          placeholder="0.00"
          aria-invalid={invalid || undefined}
          value={draft ?? kept}
          onChange={(input) => setDraft(input.currentTarget.value)}
          onBlur={(input) => commit(input.currentTarget.value)}
          onKeyDown={(input) => {
            // The view's keys (T, Esc) stay out of the field.
            input.stopPropagation();
            if (input.key === "Enter") commit(input.currentTarget.value);
            if (input.key === "Escape") {
              // Esc leaves the field as it was: what was typed is not kept.
              input.currentTarget.value = kept;
              setDraft(null);
              setInvalid(false);
              input.currentTarget.blur();
            }
          }}
        />
      </span>
      {result && (
        <p data-part="progress-target-says">
          {left > 0 && (
            <span data-part="progress-target-left">
              {labels.left(formatAverage(left, { precision }))}
            </span>
          )}{" "}
          {result.reason && (
            <span
              data-part="progress-target-answer"
              data-reason={result.reason}
            >
              {result.reason === "estimate"
                ? labels.about(
                    dates.format(new Date(`${result.day ?? today}T12:00:00`)),
                  )
                : labels.reasons[result.reason]}
            </span>
          )}
        </p>
      )}
    </div>
  );
}
