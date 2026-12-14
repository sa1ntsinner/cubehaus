import { type MarkCounts, markOrder, marksOn } from "@cubehaus/core";
import { useEffect, useState } from "react";
import type { AppView } from "../app-state";
import { textFor } from "../text";
import { dayOfMs, dayRange, weekStart } from "./model";
import { storeOf } from "./useToday";
import "../design/marks.css";

type Counts = { day: MarkCounts; week: MarkCounts };

/**
 * What cost time, today and this week (DESIGN.md section 14d, *Marks*): the marks put on
 * solves after them (the timer's 1 3 4 5 6), most first, as one line each, `F2L 14 ·
 * Cross 9 · Lockup 3`. Shown only when there are marks. It reads its own counts, a
 * moment after the solves change, and nothing else of the page.
 */
export function TodayMarks({ view }: { view: AppView }) {
  const words = textFor(view.settings.language === "ru" ? "ru" : "en").mark;
  const store = storeOf(view);
  const rows = view.rows;
  const [counts, setCounts] = useState<Counts | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rows say when to count again.
  useEffect(() => {
    if (!store) return;
    let stale = false;
    const read = setTimeout(() => {
      const now = Date.now();
      const today = dayOfMs(now);
      const [dayFrom, dayTo] = dayRange(today);
      const [weekFrom] = dayRange(weekStart(today));
      void store.goals
        .marks(weekFrom, dayTo)
        .then((marked) => {
          if (stale) return;
          setCounts({
            day: marksOn(marked, dayFrom, dayTo),
            week: marksOn(marked, weekFrom, dayTo),
          });
        })
        .catch(() => {});
    }, 300);
    return () => {
      stale = true;
      clearTimeout(read);
    };
  }, [store, rows]);

  const day = counts ? markOrder(counts.day) : [];
  const week = counts ? markOrder(counts.week) : [];
  if (week.length === 0) return null;
  const line = (order: typeof day) =>
    order.map(([mark, n]) => `${words.names[mark]}\u00a0${n}`).join(" ·\u00a0");
  return (
    <section data-part="today-marks" aria-labelledby="today-marks">
      <h2 id="today-marks">{words.heading}</h2>
      <ul data-look="group" data-part="today-marks-list">
        {day.length > 0 && (
          <li data-span="day">
            <span>{words.today}</span>
            <span data-part="marks-line">{line(day)}</span>
          </li>
        )}
        <li data-span="week">
          <span>{words.week}</span>
          <span data-part="marks-line">{line(week)}</span>
        </li>
      </ul>
    </section>
  );
}
