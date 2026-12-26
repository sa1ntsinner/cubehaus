import { effectiveMs, type Solve } from "./solve";

type Options = { precision?: 2 | 3 };

/**
 * A single time as it counts, at the precision on show: truncated to hundredths (or
 * kept in whole milliseconds at 3 places), and to whole seconds from 10:00 (WCA 9f1,
 * 9f2). Every average, mean and best is formed from these values, so a mean of 9.995
 * and 9.999 at 2 places is the mean of 9.99 and 9.99. DNF (Infinity) and NaN pass through.
 */
export function countedMs(ms: number, precision: 2 | 3 = 2): number {
  if (!Number.isFinite(ms)) return ms;
  if (ms >= 600000) return Math.floor(ms / 1000) * 1000;
  return precision === 3 ? Math.floor(ms) : Math.floor(ms / 10) * 10;
}

/** countedMs over a series of times, as a new array. */
export function countedSeries(
  values: Float64Array,
  precision: 2 | 3 = 2,
): Float64Array {
  return values.map((value) => countedMs(value, precision));
}

export function formatTime(ms: number, options?: Options): string {
  return formatDuration(ms, options, Math.floor);
}

// An average is rounded half up, where a single time is truncated.
export function formatAverage(ms: number, options?: Options): string {
  return formatDuration(ms, options, Math.round);
}

function formatDuration(
  ms: number,
  options: Options | undefined,
  round: (value: number) => number,
): string {
  if (ms === Infinity) return "DNF";
  if (!Number.isFinite(ms)) return "";
  const precision = ms >= 600000 ? 0 : (options?.precision ?? 2);
  const unitsPerSecond = 10 ** precision;
  // On the decimal value, so an average of exactly x.xx5 rounds up whatever its binary
  // neighbour is.
  const units = round(Number((ms / (1000 / unitsPerSecond)).toPrecision(12)));
  // An average that rounds up to ten minutes is written as one: whole seconds.
  if (precision > 0 && units >= 600 * unitsPerSecond)
    return formatDuration(600000, options, round);
  const seconds = Math.floor(units / unitsPerSecond);
  const fraction =
    precision === 0
      ? ""
      : `.${String(units % unitsPerSecond).padStart(precision, "0")}`;
  if (seconds < 60) return `${seconds}${fraction}`;
  const tail = `${String(seconds % 60).padStart(2, "0")}${fraction}`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}:${tail}`;
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${tail}`;
}

export function formatPenaltySum(
  solve: Pick<Solve, "timeMs" | "plus2" | "dnf">,
): string {
  if (solve.dnf || solve.plus2 === 0) return "";
  return `${formatTime(solve.timeMs)} + ${2 * solve.plus2} = ${formatTime(effectiveMs(solve))}`;
}

export function isRecord(value: number, previousBest: number | null): boolean {
  return (
    Number.isFinite(value) && (previousBest === null || value <= previousBest)
  );
}
