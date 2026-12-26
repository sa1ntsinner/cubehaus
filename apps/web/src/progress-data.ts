import { formatAverage, formatMoves, type ResultKind } from "@cubehaus/core";
import {
  best,
  practice,
  type SessionAverages,
  sessionRolling,
} from "@cubehaus/stats";
import { localDayKey } from "./day";

const averages = [
  { name: "ao5", n: 5 },
  { name: "ao12", n: 12 },
  { name: "ao100", n: 100 },
] as const;

/**
 * The sessions Progress offers, in view order: every session in use (an empty one too, so
 * it can be chosen), an archived one only with solves or when it is the one on show.
 */
export function progressEvents<
  T extends { session: { id: string; archived?: boolean }; count: number },
>(sessions: readonly T[], selectedId: string | undefined): T[] {
  return sessions.filter(
    ({ session, count }) =>
      count > 0 || session.id === selectedId || !session.archived,
  );
}

const dayMs = 86_400_000;
const comparisonDays = [30, 365] as const;
/**
 * How far back the average a difference is measured against may lie, as a multiple of the
 * days it names: after a long break the last one before it is no "30 days ago". Under
 * 365 / 30, so the two differences never rest on one solve.
 */
const comparisonReach = 2;

function lastOnOrBefore(
  startedAt: Float64Array,
  day: string,
  timeZone: string | undefined,
) {
  // The store returns solves in chronological order.
  let low = 0;
  let high = startedAt.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (localDayKey(startedAt[mid] as number, timeZone) <= day) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

/** What the trend can draw: each single (2026-12-13), or an average. */
export type ProgressStat = "single" | (typeof averages)[number]["name"] | "mo3";
// Compare the figures as Progress shows them, at the precision on show.
function displayedAverageMs(value: number, precision: 2 | 3 = 2): number {
  const [whole = "", fraction = ""] = formatAverage(value, { precision }).split(
    ".",
  );
  const seconds = whole
    .split(":")
    .reduce((total, unit) => total * 60 + Number(unit), 0);
  return seconds * 1000 + Number(fraction.padEnd(3, "0"));
}

export function formatProgressDifference(
  delta: number,
  kind: ResultKind = "time",
  precision: 2 | 3 = 2,
) {
  const sign = delta === 0 ? "same" : delta < 0 ? "faster" : "slower";
  // Always signed, the same as ± (DESIGN.md section 14): a bare 0.00 beside an average
  // read as a 0.00 solve.
  const prefix = sign === "faster" ? "−" : sign === "slower" ? "+" : "±";
  const magnitude =
    kind === "moves"
      ? formatMoves(Math.abs(delta), { mean: true })
      : formatAverage(Math.abs(delta), { precision });
  return { sign, label: prefix + magnitude };
}

export function progressDetails(
  {
    values,
    startedAt,
    session = new Float64Array(values.length),
    practised = startedAt,
    averages: within = sessionRolling({ values, session }),
  }: {
    values: Float64Array;
    startedAt: Float64Array;
    /** Each solve's session: an average on the line is of one, as the bests are. */
    session?: ArrayLike<number>;
    /** When every solve was made, those left out of the times too: the days count them. */
    practised?: Float64Array;
    /** The averages of these solves, shared with what else is worked out of them. */
    averages?: SessionAverages;
  },
  now: number,
  opts: {
    kind?: ResultKind;
    stat?: ProgressStat | null;
    timeZone?: string;
    precision?: 2 | 3;
    /** Drills: their line has no best to be measured against. */
    drills?: boolean;
  } = {},
) {
  const kind = opts.kind ?? "time";
  const windowsForKind =
    kind === "time"
      ? averages
      : kind === "moves"
        ? [{ name: "mo3", n: 3 } as const]
        : [];
  const timeZone =
    opts.timeZone === Intl.DateTimeFormat().resolvedOptions().timeZone
      ? undefined
      : opts.timeZone;
  const today = localDayKey(now, timeZone);
  const displayed =
    kind === "moves"
      ? (value: number) => Number(formatMoves(value, { mean: true }))
      : (value: number) => displayedAverageMs(value, opts.precision);
  // The singles as a line of their own, beside the averages: a DNF a gap, a +2 counted
  // as shown. Each line's `record` is its own lowest point, marked on the chart: the
  // person's bests over all sessions are another matter (event-solves.ts).
  const singles =
    kind === "time" && values.length > 0
      ? [
          {
            name: "single" as const,
            first: 0,
            series: values,
            record: best(values)?.index,
          },
        ]
      : [];
  const averaged = windowsForKind
    .filter(({ n }) => n <= values.length)
    .map(({ name, n }) => {
      const series = within({
        kind: kind === "moves" ? "mo" : "ao",
        n,
      });
      return {
        name,
        // With one session the n-th solve; with several, the first to have an average.
        first: series.findIndex((value) => !Number.isNaN(value)),
        series,
        record: best(series)?.index,
      };
    })
    .filter(({ first }) => first >= 0);
  const windows = [...singles, ...averaged];

  // Automatic: the longest average with a value to draw (never the singles); one that has only ever been DNF
  // would leave the chart empty.
  const main =
    windows.find(({ name }) => name === opts.stat) ??
    averaged.findLast(({ record }) => record !== undefined) ??
    averaged.at(-1);
  // The newest there is: the last solve's session may be too short for one of its own.
  const lastAt = (series: Float64Array, index: number) => {
    let i = index;
    while (i >= 0 && Number.isNaN(series[i])) i--;
    return i;
  };
  const upTo = (series: Float64Array, index: number) =>
    series[lastAt(series, index)] ?? NaN;
  const value = main ? upTo(main.series, main.series.length - 1) : NaN;
  const comparisons: { key: 30 | 365 | "best"; delta: number }[] = [];
  if (main && Number.isFinite(value)) {
    const current = displayed(value);
    const daysAgo = (days: number) =>
      new Date(Date.parse(today) - days * dayMs).toISOString().slice(0, 10);
    for (const days of comparisonDays) {
      const cutoffIndex = lastOnOrBefore(startedAt, daysAgo(days), timeZone);
      if (cutoffIndex === main.series.length - 1) continue;
      const at = lastAt(main.series, cutoffIndex);
      const previous = main.series[at] ?? NaN;
      if (
        Number.isFinite(previous) &&
        localDayKey(startedAt[at] as number, timeZone) >=
          daysAgo(days * comparisonReach)
      )
        comparisons.push({
          key: days,
          delta: current - displayed(previous),
        });
    }
    if (main.record !== undefined && !opts.drills)
      comparisons.push({
        key: "best",
        delta: current - displayed(main.series[main.record] as number),
      });
  }

  const days = new Map<string, number>();
  let day = "";
  let nextDay = -Infinity;
  for (const at of practised) {
    if (timeZone || at >= nextDay) {
      day = localDayKey(at, timeZone);
      if (!timeZone) {
        const boundary = new Date(at);
        nextDay = boundary.setHours(24, 0, 0, 0);
      }
    }
    days.set(day, (days.get(day) ?? 0) + 1);
  }

  return {
    current: main ? { ...main, value, comparisons } : null,
    today,
    windows: windows.map((each) => ({
      ...each,
      latest: upTo(each.series, each.series.length - 1),
    })),
    days,
    practice: practice([...days.keys()].sort(), today),
  };
}
