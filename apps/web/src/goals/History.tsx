import { type CSSProperties, useMemo, useState } from "react";
import { type DaySnapshot, shareOf, stateOf } from "./days";
import { milestones } from "./milestones";
import { addDays, type Goal, isCeiling, weekStart } from "./model";
import { goalName } from "./plan";
import type { TodayModel } from "./read";
import type { TodayWords } from "./words";

/** Weeks shown: the record's own from its first week, four at the least, twelve at most. */
const MOST_WEEKS = 12;
const LEAST_WEEKS = 4;

/**
 * The days kept (DESIGN.md section 14d): twelve weeks of days, one square each, filled as
 * far as the day's goals came (all of them: the full green), a rest day a ring; the run of
 * days kept; and this week's work per goal, a column a day against its target.
 */
export function History({
  model,
  goals,
  t,
  language,
  doneOf,
}: {
  model: TodayModel;
  goals: readonly Goal[];
  t: TodayWords;
  language: "en" | "ru";
  doneOf: (goal: Goal) => number;
}) {
  const { today, days, streak } = model;
  const progress = useMemo(() => milestones(days, today), [days, today]);
  const ru = language === "ru";
  const known = [...days.keys()].sort()[0] ?? today;
  const weeks = Math.min(
    MOST_WEEKS,
    Math.max(
      LEAST_WEEKS,
      Math.round(
        (Date.parse(weekStart(today)) - Date.parse(weekStart(known))) /
          (7 * 86_400_000),
      ) + 1,
    ),
  );
  const first = addDays(weekStart(today), -7 * (weeks - 1));
  const columns = useMemo(() => {
    const out: string[][] = [];
    for (let week = 0; week < weeks; week++)
      out.push(
        Array.from({ length: 7 }, (_, day) => addDays(first, week * 7 + day)),
      );
    return out;
  }, [first, weeks]);
  const [picked, setPicked] = useState<string | null>(null);
  const counts = { done: 0, part: 0, rest: 0 };
  for (const week of columns)
    for (const day of week) {
      const snapshot = days.get(day);
      if (!snapshot || day > today) continue;
      const state = stateOf(snapshot);
      if (state === "done") counts.done++;
      else if (state === "part") counts.part++;
      else if (state === "rest") counts.rest++;
    }
  const readout = (day: string) => {
    const snapshot = days.get(day);
    const date = new Date(`${day}T12:00:00`).toLocaleDateString(
      language === "ru" ? "ru-RU" : "en-GB",
      { weekday: "short", day: "numeric", month: "short" },
    );
    if (!snapshot) return date;
    const state = stateOf(snapshot);
    const work = snapshot.goals.filter((goal) => !isCeiling(goal));
    const reached = work.filter((goal) => goal.done >= goal.target);
    return `${date} · ${
      state === "rest"
        ? t.dayRest
        : state === "done"
          ? t.dayKept
          : state === "none"
            ? t.dayNone
            : t.dayPart(reached.length, work.length)
    }`;
  };

  // This week, Monday on, per goal of the plan: each day's count against the target it had.
  // A ceiling, the inspection goal and the cross plan's share are no count to add up over
  // a week: not here.
  const monday = weekStart(today);
  const week = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  const weekly = goals
    .filter(
      (goal) =>
        !goal.paused &&
        !isCeiling(goal) &&
        goal.kind !== "inspection" &&
        goal.kind !== "cross-plan",
    )
    .map((goal) => {
      const per = week.map((day) => {
        if (day > today) return null;
        if (day === today) return { done: doneOf(goal), target: goal.target };
        const kept = days.get(day)?.goals.find((each) => each.id === goal.id);
        return kept ? { done: kept.done, target: kept.target } : null;
      });
      const total = per.reduce((sum, each) => sum + (each?.done ?? 0), 0);
      const asked = per.reduce((sum, each) => sum + (each?.target ?? 0), 0);
      return { goal, per, total, asked };
    })
    .filter((row) => row.asked > 0);

  const move = (by: number) => {
    const from = picked ?? today;
    const next = addDays(from, by);
    if (next >= first && next <= today) setPicked(next);
  };
  return (
    <section data-part="today-history" aria-labelledby="today-days">
      <h2 id="today-days">{t.days12}</h2>
      <div data-part="today-days-row">
        <div
          data-part="today-days"
          data-weeks={weeks}
          role="img"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys walk the days, as Progress's calendar does.
          tabIndex={0}
          aria-label={t.historyLabel(counts.done, counts.part, counts.rest)}
          onKeyDown={(input) => {
            const by =
              input.key === "ArrowLeft"
                ? -7
                : input.key === "ArrowRight"
                  ? 7
                  : input.key === "ArrowUp"
                    ? -1
                    : input.key === "ArrowDown"
                      ? 1
                      : 0;
            if (by) {
              input.preventDefault();
              input.stopPropagation();
              move(by);
            } else if (input.key === "Escape" && picked) {
              input.preventDefault();
              input.stopPropagation();
              setPicked(null);
            }
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === "mouse") setPicked(null);
          }}
          onBlur={() => setPicked(null)}
        >
          {columns.map((weekDays) => (
            <div key={weekDays[0]} data-part="today-week">
              {weekDays.map((day) => {
                const snapshot = days.get(day);
                const future = day > today;
                const state =
                  snapshot && !future
                    ? stateOf(snapshot)
                    : future
                      ? "future"
                      : "empty";
                return (
                  <span
                    key={day}
                    data-part="today-day"
                    data-day={day}
                    data-state={state}
                    data-today={day === today || undefined}
                    data-picked={day === picked || undefined}
                    style={
                      {
                        "--share":
                          snapshot && state === "part"
                            ? shareOf(snapshot as DaySnapshot)
                            : 0,
                      } as CSSProperties
                    }
                    onPointerEnter={() => !future && setPicked(day)}
                  />
                );
              })}
            </div>
          ))}
        </div>
        <dl data-part="today-figures">
          {(streak.current > 0 || streak.best > 0) && (
            <div data-figure="streak">
              <dt>{t.inARow}</dt>
              <dd>{streak.current}</dd>
            </div>
          )}
          {streak.best > streak.current && (
            <div data-figure="best">
              <dt>{t.longest}</dt>
              <dd>{streak.best}</dd>
            </div>
          )}
        </dl>
      </div>
      <p data-part="today-day-said" aria-live="polite">
        {picked ? readout(picked) : " "}
      </p>
      {progress.count > 0 && (
        <details data-part="goal-awards">
          <summary>
            {ru ? "Достижения" : "Milestones"} · {progress.count}
            {progress.next ? " / " + progress.next : ""}
          </summary>
          <p>
            {ru
              ? "Дни, когда выполнены все цели. Можно с перерывами."
              : "Days you met every goal. Breaks are fine."}
          </p>
          {progress.reached.map(({ target, day }) => (
            <div key={day}>
              <strong>
                {ru ? "День" : "Day"} {target}
              </strong>{" "}
              <time dateTime={day}>
                {new Date(day + "T12:00:00").toLocaleDateString(
                  ru ? "ru-RU" : "en-GB",
                  { dateStyle: "medium" },
                )}
              </time>
            </div>
          ))}
        </details>
      )}
      {weekly.length > 0 && (
        <section data-part="today-week-goals" aria-labelledby="today-week">
          <h2 id="today-week">{t.week}</h2>
          <ul data-part="week-list">
            {weekly.map(({ goal, per, total, asked }) => (
              <li key={goal.id} data-goal-id={goal.id}>
                <span data-part="week-name">
                  {goalName(
                    goal,
                    t,
                    language,
                    weekly.map((each) => each.goal),
                  )}
                </span>
                <span data-part="week-bars" aria-hidden="true">
                  {per.map((each, index) => (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: the seven days of the week are fixed.
                      key={index}
                      data-part="week-bar"
                      data-state={
                        each === null
                          ? "none"
                          : each.done >= each.target
                            ? "done"
                            : each.done > 0
                              ? "part"
                              : "zero"
                      }
                      style={
                        {
                          "--share": each
                            ? Math.min(each.done / each.target, 1)
                            : 0,
                        } as CSSProperties
                      }
                    />
                  ))}
                </span>
                <span data-part="week-total">
                  <b>{total}</b>
                  <span> / {asked}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
