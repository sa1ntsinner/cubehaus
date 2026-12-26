export function pbHistory(series: Float64Array): number[] {
  const records: number[] = [];
  let best = Infinity;
  for (const [index, value] of series.entries()) {
    if (Number.isFinite(value) && value < best) {
      records.push(index);
      best = value;
    }
  }
  return records;
}

export function quantile(sortedFinite: Float64Array, q: number): number {
  if (sortedFinite.length === 0) return NaN;
  const position = (sortedFinite.length - 1) * q;
  const lower = Math.floor(position);
  const start = sortedFinite[lower] as number;
  const end = sortedFinite[Math.ceil(position)] as number;
  return start + (end - start) * (position - lower);
}

type DaySpan = { days: number; from: string; to: string };
const dayMs = 86_400_000;

export function practice(
  days: readonly string[],
  /** The civil date today: the run still going is the one that ends today or yesterday. */
  today?: string,
): {
  activeDays: number;
  longestRun: DaySpan | null;
  longestBreak: DaySpan | null;
  /** The run that ends today, or yesterday (today's solves may still come); else null. */
  currentRun: DaySpan | null;
} {
  const first = days[0];
  if (first === undefined)
    return {
      activeDays: 0,
      longestRun: null,
      longestBreak: null,
      currentRun: null,
    };

  let longestRun = { days: 1, from: first, to: first };
  let longestBreak: DaySpan | null = null;
  let previous = first;
  // Date-only ISO strings parse at UTC midnight. They stand for civil dates,
  // so the difference is the same across clock changes in any time zone.
  let previousAt = NaN;
  let runFrom = first;
  let runDays = 0;
  const todayAt = today === undefined ? NaN : Date.parse(today);
  let currentRun: DaySpan | null = null;
  for (const day of days) {
    const at = Date.parse(day);
    const gap = (at - previousAt) / dayMs - 1;
    if (gap === 0) {
      runDays++;
      if (runDays > longestRun.days)
        longestRun = { days: runDays, from: runFrom, to: day };
    } else {
      if (gap > (longestBreak?.days ?? 0))
        longestBreak = { days: gap, from: previous, to: day };
      runFrom = day;
      runDays = 1;
    }
    // A clock correction can leave later entries dated in the future.
    if (at === todayAt || at === todayAt - dayMs)
      currentRun = { days: runDays, from: runFrom, to: day };
    previous = day;
    previousAt = at;
  }
  return { activeDays: days.length, longestRun, longestBreak, currentRun };
}
