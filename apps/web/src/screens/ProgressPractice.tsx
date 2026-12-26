import {
  type KeyboardEvent,
  type PointerEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import { type DailyTotal, totalOn } from "../day";
import { usePressOutside } from "../input/press-outside";
import { dateFormat } from "../intl";
import {
  CALENDAR_GUTTER,
  CALENDAR_HEADER,
  calendarPage,
  monthAbbreviation,
  monthSpan,
  yearLayout,
} from "../progress-chart";
import type { Text } from "../text";
import { useProgressSize } from "./useProgressSize";

const DAY_MS = 86_400_000;

/** A civil date moved by whole days (UTC arithmetic, so clock changes do not count). */
function shiftDay(day: string, by: number) {
  return new Date(Date.parse(day) + by * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The practice numbers and the calendar: a year of days as weeks from Monday (fewer
 * weeks where a year does not fit at a readable size), greener the more solves a day had.
 * The day under the pointer, under a finger drawn across, or reached with the arrow keys
 * is said in one line under the days: its date, solves, mean, best and DNFs. A click or a
 * tap keeps a day picked; another on it, or one beside the days, puts it away. Older pages are a step away with the arrows by the title.
 */
export function ProgressPractice({
  days,
  totals,
  today,
  locale,
  numbers,
  dates,
  labels,
  mean,
  best,
}: {
  days: ReadonlyMap<string, number>;
  totals: readonly DailyTotal[];
  today: string;
  locale: string;
  numbers: Intl.NumberFormat;
  dates: Pick<Intl.DateTimeFormat, "format">;
  labels: Text["progress"];
  /** The mean in the scope's units, or null where a mean means nothing (Multi-Blind). */
  mean: ((value: number) => string) | null;
  /** A single result in the scope's units. */
  best: (value: number) => string;
}) {
  const { ref, width } = useProgressSize(true);
  const [picked, setPicked] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const calendar = useRef<SVGSVGElement>(null);
  // The picked day a press began on: let go there, it is put away.
  const again = useRef<string | null>(null);
  const clear = () => {
    setPicked(null);
    setHover(null);
  };
  usePressOutside(calendar, picked !== null, clear);
  const grid = useMemo(
    () => yearLayout(days, today, width, last ?? today),
    [days, today, width, last],
  );
  const weekdays = useMemo(() => {
    // 1 January 2024 was a Monday.
    const weekday = dateFormat(locale, {
      weekday: "short",
      timeZone: "UTC",
    });
    return [0, 2, 4].map((day) => ({
      day,
      name: weekday.format(new Date(Date.UTC(2024, 0, 1 + day))),
    }));
  }, [locale]);

  // The calendar is as wide as its weeks, so the figures can stand beside a short one.
  const drawn = grid.weeks
    ? Math.min(width, CALENDAR_GUTTER + grid.weeks * grid.pitch)
    : width;
  const clamp = (day: string) =>
    day < grid.first ? grid.first : day > grid.last ? grid.last : day;

  function dayAt(input: PointerEvent<SVGSVGElement>) {
    // A finger's events keep coming from the day it went down on: ask the point itself.
    const under =
      input.pointerType === "mouse"
        ? (input.target as Element)
        : document.elementFromPoint(input.clientX, input.clientY);
    return under?.getAttribute("data-day") ?? null;
  }
  function point(input: PointerEvent<SVGSVGElement>) {
    const day = dayAt(input);
    if (input.type === "pointerdown")
      again.current = day && day === picked ? day : null;
    else if (day !== again.current) again.current = null;
    if (input.pointerType === "mouse") setHover(day);
    else if (day) setPicked(day);
  }
  function step(input: KeyboardEvent<SVGSVGElement>) {
    if (input.key === "Escape" && (picked || hover)) {
      input.preventDefault();
      clear();
      return;
    }
    const by = (
      { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 } as Record<
        string,
        number
      >
    )[input.key];
    if (by === undefined) return;
    input.preventDefault();
    setHover(null);
    setPicked((day) => clamp(day ? shiftDay(day, by) : grid.last));
  }
  function page(by: -1 | 1) {
    setLast(calendarPage(grid.last, grid.weeks, by));
    clear();
  }

  const shown = hover ?? picked;
  const total = shown ? totalOn(totals, shown) : null;
  const todayCount = totalOn(totals, today).count;
  const readout = total && (
    <>
      <span>{dates.format(new Date(`${total.day}T12:00:00`))}</span>{" "}
      {total.count === 0 ? (
        <span>{labels.noSolves}</span>
      ) : (
        <>
          <span data-key="count">{labels.solveCount(total.count)}</span>
          {mean && total.mean !== null && (
            <>
              {" "}
              <span data-key="mean">
                {mean(total.mean)} <small>{labels.mean}</small>
              </span>
            </>
          )}
          {mean && total.best !== null && total.count - total.dnf > 1 && (
            <>
              {" "}
              <span data-key="best">
                {best(total.best)} <small>{labels.best}</small>
              </span>
            </>
          )}
          {total.dnf > 0 && (
            <>
              {" "}
              <span data-key="dnf">
                {numbers.format(total.dnf)} <small>{labels.dnf}</small>
              </span>
            </>
          )}
        </>
      )}
    </>
  );

  return (
    <section ref={ref} data-part="progress-practice" data-chart="days">
      {(grid.earlier || grid.later) && (
        <header>
          <p data-part="progress-pages">
            <button
              type="button"
              data-action="progress-earlier"
              data-look="plate"
              aria-label={labels.earlier}
              title={labels.earlier}
              aria-disabled={!grid.earlier || undefined}
              onClick={() => grid.earlier && page(-1)}
            >
              <span data-part="progress-chevron" data-way="back" />
            </button>
            <span>{monthSpan(grid.first, grid.last, locale)}</span>
            <button
              type="button"
              data-action="progress-later"
              data-look="plate"
              aria-label={labels.later}
              title={labels.later}
              aria-disabled={!grid.later || undefined}
              onClick={() => grid.later && page(1)}
            >
              <span data-part="progress-chevron" data-way="on" />
            </button>
          </p>
        </header>
      )}
      <div data-part="progress-days-body">
        <svg
          ref={calendar}
          data-part="progress-calendar"
          data-shape="weeks"
          role="img"
          aria-label={labels.calendar}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: The calendar takes the arrow keys, as the trend does.
          tabIndex={0}
          width={drawn}
          height={grid.height}
          viewBox={grid.height ? `0 0 ${drawn} ${grid.height}` : undefined}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => setHover(null)}
          // The page took the finger for a scroll: it was never a pick.
          onPointerCancel={clear}
          onClick={(input) => {
            const day = (input.target as Element).getAttribute("data-day");
            if (day) setPicked(day === again.current ? null : day);
            again.current = null;
          }}
          onKeyDown={step}
        >
          {grid.months.map(({ month, x }) => (
            <text
              data-part="progress-axis"
              key={`${month}-${x}`}
              x={x}
              y={CALENDAR_HEADER - 8}
            >
              {monthAbbreviation(locale, month)}
            </text>
          ))}
          {grid.height > 0 &&
            weekdays.map(({ day, name }) => (
              <text
                data-part="progress-axis"
                key={day}
                x={0}
                y={CALENDAR_HEADER + day * grid.pitch + grid.cell / 2}
                dominantBaseline="central"
              >
                {name}
              </text>
            ))}
          {grid.cells.map(({ day, count, level, x, y }) => (
            <rect
              key={day}
              data-day={day}
              data-level={level}
              data-count={count}
              data-picked={day === picked || undefined}
              data-shown={day === shown || undefined}
              x={x}
              y={y}
              width={grid.cell}
              height={grid.cell}
            />
          ))}
        </svg>
        {/* One line of what the days come to. A day being read stands in its place, so the
            page never moves and keeps no empty line for it. */}
        <div
          data-part="progress-days-says"
          data-reading={total ? "" : undefined}
        >
          <p data-part="progress-practice-numbers">
            {[
              `${numbers.format(days.size)} ${labels.practice.days(days.size)}`,
              ...(todayCount > 0
                ? [
                    `${numbers.format(todayCount)} ${labels.practice.today(todayCount)}`,
                  ]
                : []),
            ].join(" · ")}
          </p>
          {total && (
            <p data-part="progress-day" data-day={total.day}>
              {readout}
            </p>
          )}
        </div>
      </div>
      <p data-heard role="status">
        {readout}
      </p>
    </section>
  );
}
