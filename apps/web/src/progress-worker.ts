import { type Coach, coach } from "@cubehaus/coach/history";
import { type CrossColour, eventInfo, faceOfCrossColour } from "@cubehaus/core";
import { crossLengths } from "@cubehaus/cube/cross";
import type { BestName } from "@cubehaus/stats";
import {
  KEPT_OUT,
  type ProgressScope,
  type ProgressSeries,
  type Store,
  sessionRecordsKey,
} from "@cubehaus/storage";
import { type DailyTotal, dailyMedians, dailyTotals, localDayKey } from "./day";
import {
  mainKind,
  numbersOf,
  type PersonalBest,
  personalBests,
  type ResultSolves,
  readEvent,
  solvesOfKind,
  solvesOfResult,
} from "./event-solves";
import { heatBounds, medianFrom } from "./progress-chart";
import { type ProgressStat, progressDetails } from "./progress-data";
import { chosenRange, type ProgressRange, rangeStarts } from "./progress-range";
import {
  type ProgressPeriod,
  type ProgressViews,
  progressViews,
} from "./progress-views";

export type ProgressPoint = {
  /** Its place on the line. */
  index: number;
  /** Its number in its own session, as the list has it. */
  no: number;
  startedAt: number;
  value: number;
};

export type ProgressRequest = {
  revision: number;
  now: number;
  timeZone: string;
  width: number;
  stat: ProgressStat | null;
  /** The days the habits are counted over; none: the worker picks (progress-views). */
  period?: ProgressPeriod | null;
  /** Decimal places on show: times count as countedMs at this precision. */
  precision?: 2 | 3;
  /** 3×3: the colour held at the bottom, for solves with no cross colour of their own. */
  crossColour?: CrossColour | undefined;
  /** The trend's range as this device chose it (progress-range.ts); none: the default. */
  range?: string | null;
};

type Details = ReturnType<typeof progressDetails>;

export type ProgressModel = {
  key: string;
  event: ProgressScope["event"];
  /** The solves the times are of: `drills` or not, never both (`solvesOfKind`). */
  count: number;
  /**
   * Most of the solves on show were made on drill scrambles: the times are theirs, the
   * full solves among them left out. Else the other way round.
   */
  drills: boolean;
  current: Partial<Record<ProgressStat, number>>;
  trend: {
    name: ProgressStat;
    value: number;
    first: number;
    /** How many averages the line has: a line needs two. */
    averages: number;
    /** The range drawn, where its line starts, and where each range would start. */
    range: ProgressRange;
    from: number;
    ranges: Record<ProgressRange, number>;
    record: ProgressPoint | null;
    /** The record is a best to name: not on a line of drills. */
    best: boolean;
    start: ProgressPoint | null;
    end: ProgressPoint | null;
    comparisons: NonNullable<Details["current"]>["comparisons"];
    /** The median of what is drawn: the plot's height spans 2 % of it at least. */
    median: number;
    /**
     * The times the colours run between, the same in every range of this scope and
     * average (progress-chart.ts, `heatBounds`).
     */
    heat: readonly [number, number] | null;
    /** Singles more than the plot has columns: drawn as dots, not a line. */
    scatter: boolean;
  } | null;
  series: (ProgressPoint | null)[];
  /** The bests of the solves on show, each average inside one session. */
  records: PersonalBest[];
  /**
   * A folder or a selection: which of its bests a session outside it beats, so the page
   * can say whose they are. One session names none.
   */
  beaten: BestName[];
  days: Details["days"];
  practice: Details["practice"];
  today: string;
  /** Every practised civil day of the scope, oldest first. */
  totals: DailyTotal[];
  /** Daily medians of the last 90 days, for a target estimate; times only. */
  recent: { day: string; medianMs: number; finiteCount: number }[];
  /** The spread, the hours and weekdays, the warm-up, the steadiness, the records. */
  views: ProgressViews;
  /**
   * Always null here: what the solves of the period say beyond the charts (coach.ts) is
   * read after the chart with `coach(key)`, as its scrambles cost as much again.
   */
  coach: Coach | null;
};

type ScopeBests = Pick<ProgressModel, "records" | "beaten">;

type Frame = {
  model: ProgressModel;
  values: Float64Array;
  startedAt: Float64Array;
  numbers: Float64Array;
  finite: number[];
  /** The solves of the average the line has at an index. */
  solves: (index: number) => ResultSolves | null;
  /** The coach of this read, worked out on its first ask and kept. */
  coach: () => Promise<Coach | null>;
  /** Stops the coach being worked out; the next ask starts it again. */
  stopCoach: () => void;
};

function point(
  values: Float64Array,
  dates: Float64Array,
  numbers: Float64Array,
  index: number,
): ProgressPoint {
  return {
    index,
    no: numbers[index] as number,
    startedAt: dates[index] as number,
    value: values[index] as number,
  };
}

/*
 * The line keeps the fastest and the slowest result of each column, so two points a
 * column. The chart grew to the width of the page; past this many columns the line
 * would only gain points no eye can tell apart, so a wide chart shares them out.
 */
const MAX_COLUMNS = 960;

/**
 * Singles too many for a line are drawn as dots (ProgressTrend.tsx): a column then keeps
 * its fastest and slowest and this many more solves spread evenly through it, so the
 * dots show where the solves lie and not only their edges.
 */
const SPREAD = 3;

function sample(
  values: Float64Array,
  dates: Float64Array,
  numbers: Float64Array,
  first: number,
  width: number,
  spread = false,
) {
  const count = values.length - first;
  const columns = Math.min(width, count, MAX_COLUMNS);
  const finite: number[] = [];
  const points: (ProgressPoint | null)[] = [];
  for (let column = 0; column < columns; column++) {
    const from = first + Math.floor((column * count) / columns);
    const to = first + Math.floor(((column + 1) * count) / columns);
    let low = -1;
    let high = -1;
    for (let index = from; index < to; index++) {
      const value = values[index] as number;
      if (!Number.isFinite(value)) continue;
      finite.push(index);
      if (low === -1 || value < (values[low] as number)) low = index;
      if (high === -1 || value > (values[high] as number)) high = index;
    }
    if (low === -1) {
      // A DNF is a gap; a solve whose session has no average yet is not on the line.
      if (values.subarray(from, to).includes(Infinity)) points.push(null);
      continue;
    }
    const kept = new Set([low, high]);
    if (spread)
      for (let step = 1; step <= SPREAD; step++) {
        const index = from + Math.floor((step * (to - from)) / (SPREAD + 1));
        if (Number.isFinite(values[index])) kept.add(index);
      }
    for (const index of [...kept].sort((a, b) => a - b))
      points.push(point(values, dates, numbers, index));
  }
  return { finite, points, dense: count > columns };
}

function closest(
  indices: readonly number[],
  index: number,
  direction?: -1 | 1,
): number | undefined {
  let low = 0;
  let high = indices.length;
  while (low < high) {
    const mid = low + ((high - low) >> 1);
    if ((indices[mid] as number) < index) low = mid + 1;
    else high = mid;
  }
  const before = indices[low - 1];
  const after = indices[low];
  if (direction === 1) return after ?? before;
  if (direction === -1 && after !== index) return before ?? after;
  return before === undefined ||
    (after !== undefined && after - index < index - before)
    ? after
    : before;
}

/** Scrambles whose cross was measured, by colour and scramble; kept across reads. */
const crossCache = new Map<string, number>();

/** Scrambles measured between two breaks (`crossLengthsOf`). */
const CROSS_STEP = 5000;

/**
 * Each solve's shortest cross on its own colour, or the one held; NaN unread. Measured a
 * step at a time with a break between, so a request that comes meanwhile (a solve to
 * save) waits for one step and not for every scramble.
 */
async function crossLengthsOf(
  scrambles: readonly string[],
  colours: readonly (CrossColour | null)[] | undefined,
  held: CrossColour,
  signal: AbortSignal,
): Promise<Float64Array> {
  if (crossCache.size > 200_000) crossCache.clear();
  const lengths = new Float64Array(scrambles.length);
  for (let index = 0; index < scrambles.length; index++) {
    if (index > 0 && index % CROSS_STEP === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
    }
    const face = faceOfCrossColour(colours?.[index] ?? held);
    const key = `${face} ${scrambles[index]}`;
    let length = crossCache.get(key);
    if (length === undefined) {
      length = crossLengths(scrambles[index] as string, [face])?.[face] ?? NaN;
      crossCache.set(key, length);
    }
    lengths[index] = length;
  }
  return lengths;
}

export function createProgressReader(store: Store) {
  let revision = -1;
  let counts: Promise<Record<string, number>> | undefined;
  const inputs = new Map<string, Promise<ProgressSeries>>();
  const frames = new Map<string, Frame>();
  const bests = new Map<string, Promise<ScopeBests>>();

  function reset(next: number) {
    if (next === revision) return;
    revision = next;
    counts = undefined;
    inputs.clear();
    frames.clear();
    bests.clear();
  }

  function countsOf() {
    counts ??= store.solves.progressCounts();
    return counts;
  }

  /** The bests of a scope; `shown` is what was read of it for the chart. */
  async function bestsOf(
    { kind, event }: ProgressScope,
    precision: 2 | 3,
    shown: ProgressSeries,
  ): Promise<ScopeBests> {
    const records = personalBests(shown, event, precision);
    if (kind === "session") return { records, beaten: [] };
    const sessions = await store.sessions.list();
    const read = new Set(Object.values(shown.sessionIds ?? {}));
    const others = sessions.filter(
      ({ id, event: of }) => of === event && !read.has(id),
    );
    const solves = others.length > 0 ? await countsOf() : {};
    // The chart's own read is enough when no other session of the puzzle has a solve.
    if (!others.some(({ id }) => solves[id])) return { records, beaten: [] };
    const all = personalBests(
      await readEvent(store, sessions, event),
      event,
      precision,
    );
    const beaten = records
      .filter(({ name, value }) =>
        all.some((best) => best.name === name && best.value < value),
      )
      .map(({ name }) => name);
    return { records, beaten };
  }

  return {
    counts(next: number) {
      reset(next);
      return countsOf();
    },
    async readProgress(
      scope: ProgressScope,
      options: ProgressRequest,
    ): Promise<ProgressModel> {
      reset(options.revision);
      const width = Math.max(1, Math.min(1600, Math.floor(options.width) || 1));
      const scopeKey = JSON.stringify([
        scope.kind,
        scope.event,
        scope.kind === "selection" ? [...new Set(scope.ids)].sort() : scope.id,
      ]);
      const key = JSON.stringify([
        options.revision,
        scopeKey,
        width,
        options.stat,
        options.period ?? null,
        options.precision ?? 2,
        options.crossColour ?? null,
        options.range ?? null,
        options.timeZone,
        localDayKey(options.now, options.timeZone),
      ]);
      const previous = frames.get(key);
      if (previous) return previous.model;

      let input = inputs.get(scopeKey);
      if (!input) {
        input = store.solves.scopedSeries(scope);
        if (inputs.size >= 4) inputs.delete(inputs.keys().next().value ?? "");
        inputs.set(scopeKey, input);
      }
      const read = await input;
      const precision = options.precision ?? 2;
      // The store hands raw times; Progress counts them as the timer does (countedMs).
      const shown = mainKind(read);
      const drills = shown === "drill";
      const data = solvesOfKind(read, scope.event, shown, precision);
      const practised = { ...data, practised: read.startedAt };
      const details = progressDetails(practised, options.now, {
        drills,
        kind: eventInfo(scope.event).kind,
        stat: options.stat,
        timeZone: options.timeZone,
        precision,
      });
      const selected = details.current;
      const values = selected?.series ?? new Float64Array();
      const ranges = rangeStarts(
        data.startedAt,
        selected?.first ?? 0,
        options.now,
      );
      // A DNF is a gap. In a group, a short session can also have solves
      // without an average. A shorter range still needs two points to draw.
      const last = values.findLastIndex(Number.isFinite);
      const penultimate = values
        .subarray(0, Math.max(0, last))
        .findLastIndex(Number.isFinite);
      for (const name of ["days30", "last100"] as const) {
        if (ranges[name] > penultimate) ranges[name] = data.values.length;
      }
      const range = chosenRange(options.range, ranges, data.values.length);
      const from = ranges[range];
      const single = selected?.name === "single";
      const numbers = numbersOf(read, data.from);
      const result = sample(
        values,
        data.startedAt,
        numbers,
        from,
        width,
        single,
      );
      const at = (index: number | undefined) =>
        index === undefined
          ? null
          : point(values, data.startedAt, numbers, index);
      const kind = eventInfo(scope.event).kind;
      const zone =
        options.timeZone === Intl.DateTimeFormat().resolvedOptions().timeZone
          ? undefined
          : options.timeZone;
      const views = progressViews(data.values, data.startedAt, {
        kind,
        now: options.now,
        period: options.period ?? null,
        timeZone: zone,
      });
      const recent =
        kind === "time"
          ? dailyMedians(data.startedAt, data.values, options.now, 90, zone)
          : [];
      const bestsKey = `${scopeKey} ${precision}`;
      let scopeBests = bests.get(bestsKey);
      if (!scopeBests) {
        scopeBests = bestsOf(scope, precision, read);
        if (revision === options.revision) bests.set(bestsKey, scopeBests);
      }
      // The days count every solve; their mean and best are of those on show.
      let dayValues = data.values;
      if (data.from) {
        dayValues = new Float64Array(read.values.length).fill(NaN);
        for (const [i, from] of data.from.entries())
          dayValues[from] = data.values[i] as number;
      }
      const model: ProgressModel = {
        key,
        event: scope.event,
        count: data.values.length,
        drills,
        current: Object.fromEntries(
          details.windows.map(({ name, latest }) => [name, latest]),
        ),
        trend: selected && {
          name: selected.name,
          value: selected.value,
          first: selected.first,
          averages: values.reduce((n, value) => n + +Number.isFinite(value), 0),
          range,
          from,
          ranges,
          record: at(selected.record),
          best: !drills,
          start: at(result.finite[0]),
          end: at(result.finite.at(-1)),
          comparisons: selected.comparisons,
          median: medianFrom(values, from),
          scatter: single && result.dense,
          heat: heatBounds(values, selected.first),
        },
        series: result.points,
        ...(await scopeBests),
        days: details.days,
        practice: details.practice,
        today: details.today,
        totals: dailyTotals(read.startedAt, dayValues, zone),
        recent,
        views,
        coach: null,
      };
      // Read on its first ask, after the chart is on the page: the scrambles of 100,000
      // solves and their crosses took longer than the whole chart (about 1.1 s on OPFS).
      let coached:
        | { promise: Promise<Coach | null>; stop: AbortController }
        | undefined;
      const later = async (signal: AbortSignal): Promise<Coach | null> => {
        // What it says is of full solves.
        if (kind !== "time" || drills) return null;
        // A session kept out of the records is not how the person solves.
        if (
          scope.kind === "session" &&
          (await store.settings.get(sessionRecordsKey(scope.id))) === KEPT_OUT
        )
          return null;
        // The parts of a session timed in parts; a folder's sessions may be cut differently.
        const splits =
          scope.kind === "session"
            ? await store.solves.splitSeries(scope.id).catch(() => undefined)
            : undefined;
        const crosses =
          scope.event === "333"
            ? await store.solves.scopedScrambles(scope, signal)
            : undefined;
        signal.throwIfAborted();
        const ofShown = <T>(all: readonly T[]) =>
          data.from ? Array.from(data.from, (i) => all[i] as T) : all;
        return coach(
          {
            values: data.values,
            startedAt: data.startedAt,
            plus2: data.plus2,
            inspectionMs: data.inspectionMs,
            splits,
            recent,
            crossLength:
              crosses && crosses.scrambles.length === read.values.length
                ? await crossLengthsOf(
                    ofShown(crosses.scrambles),
                    ofShown(crosses.crossColours),
                    options.crossColour ?? "white",
                    signal,
                  )
                : undefined,
          },
          {
            now: options.now,
            from: data.values.length - views.periods[views.period],
            timeZone: zone,
          },
        );
      };

      if (revision === options.revision) {
        if (frames.size >= 6) frames.delete(frames.keys().next().value ?? "");
        frames.set(key, {
          model,
          values,
          startedAt: data.startedAt,
          numbers,
          finite: result.finite,
          solves: (index) =>
            selected && Number.isFinite(values[index])
              ? solvesOfResult(data, read, selected.name, index)
              : null,
          coach: () => {
            if (!coached) {
              const stop = new AbortController();
              coached = { promise: later(stop.signal), stop };
            }
            return coached.promise;
          },
          stopCoach: () => {
            coached?.stop.abort();
            coached = undefined;
          },
        });
      }
      return model;
    },
    /** The coach of a chart read before (by its key); null for one no longer kept. */
    async coach(key: string): Promise<Coach | null> {
      return (await frames.get(key)?.coach()) ?? null;
    },
    /**
     * Stops the coach of a chart being worked out (the page that asked for it closed),
     * so the next request, a solve to save, does not wait for it. A coach already worked
     * out is dropped too and worked out again on the next ask.
     */
    async stopCoach(key: string): Promise<void> {
      frames.get(key)?.stopCoach();
    },
    /** The solves of the average a chart read before has at an index of its line. */
    async solves(key: string, index: number): Promise<ResultSolves | null> {
      return frames.get(key)?.solves(index) ?? null;
    },
    async point(
      key: string,
      index: number,
      direction?: -1 | 1,
    ): Promise<ProgressPoint | null> {
      const frame = frames.get(key);
      const nearest = frame && closest(frame.finite, index, direction);
      return frame && nearest !== undefined
        ? point(frame.values, frame.startedAt, frame.numbers, nearest)
        : null;
    },
  };
}

export type ProgressReader = ReturnType<typeof createProgressReader>;

/**
 * The solves of a point pressed on the chart in view. Its model goes from the worker as
 * soon as anything in the history moves, while the chart stands until the next one is
 * read: a press in between found nothing and opened nothing. The next model has the same
 * line, unless the solves themselves changed.
 */
export async function solvesOfPoint(
  reader: Pick<ProgressReader, "solves" | "point">,
  key: string,
  point: ProgressPoint,
  next: Promise<ProgressModel> | undefined,
): Promise<ResultSolves | null> {
  const shown = await reader.solves(key, point.index);
  if (shown || !next) return shown;
  const { key: later } = await next;
  const same = await reader.point(later, point.index);
  return same?.startedAt === point.startedAt && same.value === point.value
    ? reader.solves(later, point.index)
    : null;
}
