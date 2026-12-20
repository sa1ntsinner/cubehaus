import { useMemo, useState } from "react";
import { type DailyTotal, practiceVolume } from "../day";
import { dateFormat } from "../intl";
import type { Keymap } from "../keys/keymap";
import { formatAxisTime, xTicks } from "../progress-chart";
import type { ProgressSlot, ProgressViews } from "../progress-views";
import type { Text } from "../text";
import {
  Bars,
  Chart,
  Fact,
  Line,
  type LinePoint,
  type Tick,
  TipLine,
  timeTicks,
} from "./ProgressFigure";

/*
 * The views of Progress counted in the worker (progress-views.ts), each a question and
 * one chart: how the results spread, when in the day and the week they are fastest, how
 * a sitting warms up, how steady the solves are, how the single best fell.
 */

type Common = {
  keymap: Keymap;
  numbers: Intl.NumberFormat;
  labels: Text["progress"];
  /** Shown under the tabs of a panel, which stand in the chart's name's place. */
  lead?: boolean | undefined;
};

const percent = (share: number) =>
  `${share > 0 && share < 0.01 ? "<1" : Math.round(share * 100)}%`;

/** How the results spread: bars of one round width, the median drawn through them. */
export function ProgressSpread({
  spread,
  moves,
  format,
  keymap,
  numbers,
  labels,
  lead,
}: Common & {
  spread: NonNullable<ProgressViews["spread"]>;
  moves: boolean;
  /** A result in the scope's unit, at the precision on show. */
  format: (value: number) => string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const { bins, step, count, dnf, over, median, mean, under } = spread;
  const first = bins[0]?.start ?? 0;
  const axis = moves ? String : formatAxisTime;
  // A bar's range and how many solves it holds: `9.00–10.00: 11 solves`, never a bare
  // `9.00 · 11`, which read as a time.
  const range = (start: number) =>
    format(start + step) !== format(start)
      ? `${format(start)}–${format(start + step)}`
      : format(start);
  const bars = useMemo(
    () =>
      bins.map((bin) => ({
        count: bin.count,
        ...(under && bin.start + step <= under.limit
          ? { tone: "faster" as const }
          : {}),
      })),
    [bins, step, under],
  );
  const ticks = useMemo(() => {
    // Round values a readable distance apart, on the bars' own edges: 12, 13, 14, never
    // 10.5, 12, 13.5.
    let every = Math.max(1, Math.ceil(bins.length / 7));
    while (every < bins.length && !roundSpan(every * step, moves)) every++;
    const out: Tick[] = [];
    for (let index = 0; index <= bins.length; index++) {
      const edge = Math.round(first / step) + index;
      if (edge % every === 0) out.push({ at: index, label: axis(edge * step) });
    }
    return out;
  }, [bins.length, first, step, axis, moves]);
  const bin = active === null ? undefined : bins[active];
  const end = first + bins.length * step;
  return (
    <Chart
      id="spread"
      title={labels.distribution}
      lead={lead}
      said={
        bin
          ? `${range(bin.start)}: ${labels.solveCount(bin.count)}, ${percent(bin.count / count)}`
          : ""
      }
      facts={
        <>
          <Fact value={format(mean)} label={labels.mean} />
          {under && (
            <Fact
              value={percent(under.share)}
              label={labels.under(axis(under.limit))}
              tone="faster"
            />
          )}
          {over > 0 && (
            <Fact value={numbers.format(over)} label={labels.over(axis(end))} />
          )}
          {dnf > 0 && (
            <Fact
              part="progress-distribution-dnf"
              value={percent(dnf / (count + dnf))}
              label={labels.dnf}
            />
          )}
        </>
      }
    >
      {/* The bars' counts as text: a screen reader reads them without a pointer. */}
      <ul data-heard aria-label={labels.distribution}>
        {bins.map(({ start, count: held }) => (
          <li key={start}>
            {range(start)}: {labels.solveCount(held)}
          </li>
        ))}
      </ul>
      <Bars
        spectrum
        part="progress-distribution"
        bars={bars}
        ticks={ticks}
        marker={{
          at: (median - first) / step,
          label: `${format(median)} ${labels.median}`,
        }}
        height={240}
        tip={
          bin && (
            <>
              <TipLine value={range(bin.start)} />
              <TipLine
                value={labels.solveCount(bin.count)}
                label={percent(bin.count / count)}
                tone="quiet"
              />
            </>
          )
        }
        summary={labels.said.spread(
          labels.solveCount(count),
          format(median),
          format(mean),
        )}
        format={numbers.format}
        active={active}
        onActive={setActive}
        keymap={keymap}
      />
    </Chart>
  );
}

/** Whether a distance between two axis names is a round one. */
function roundSpan(span: number, moves: boolean) {
  if (!moves && span >= 60_000) return span % 60_000 === 0;
  if (!moves && span >= 10_000) return [10_000, 15_000, 30_000].includes(span);
  const lead = span / 10 ** Math.floor(Math.log10(span));
  return [1, 2, 5].some((round) => Math.abs(lead - round) < 1e-9);
}

const hourName = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

/**
 * When the solves are fastest: the mean of each hour of the day (or each weekday) as a
 * line of points, the fastest ringed, over how many solves each holds. A slot with too
 * few solves for a mean has a bar and no point.
 */
export function ProgressSlots({
  id,
  title,
  slots,
  names,
  ticks,
  summary,
  format,
  keymap,
  numbers,
  labels,
  lead,
}: Common & {
  id: "hours" | "weekdays";
  title: string;
  slots: readonly ProgressSlot[];
  /** A slot's full name: `14:00–15:00`, `Tuesday`. */
  names: (index: number) => string;
  ticks: readonly Tick[];
  summary: (name: string, mean: string) => string;
  format: (value: number) => string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const points = useMemo<LinePoint[]>(
    () => slots.map((slot, index) => ({ x: index + 0.5, y: slot.mean })),
    [slots],
  );
  const bars = useMemo(
    () => slots.map((slot) => ({ count: slot.count })),
    [slots],
  );
  const fastest = useMemo(() => {
    let best = -1;
    for (const [index, slot] of slots.entries())
      if (
        slot.mean !== null &&
        (best === -1 || slot.mean < (slots[best]?.mean ?? Infinity))
      )
        best = index;
    return best;
  }, [slots]);
  const slot = active === null ? undefined : slots[active];
  const best = slots[fastest];
  const slotTip = slot && active !== null && (
    <>
      <TipLine value={names(active)} />
      {slot.mean !== null && (
        <TipLine value={format(slot.mean)} label={labels.mean} />
      )}
      <TipLine value={labels.solveCount(slot.count)} tone="quiet" />
    </>
  );
  const said =
    best && best.mean !== null
      ? summary(names(fastest), format(best.mean))
      : title;
  return (
    <Chart
      id={id}
      title={title}
      lead={lead}
      said={
        slot && active !== null
          ? `${names(active)}: ${slot.mean === null ? "" : `${format(slot.mean)} ${labels.mean}, `}${labels.solveCount(slot.count)}`
          : ""
      }
      facts={
        fastest >= 0 && (
          <Fact value={names(fastest)} label={labels.fastest} tone="faster" />
        )
      }
    >
      <ul data-heard aria-label={title}>
        {slots.map((each, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a slot is its place
          <li key={index}>
            {names(index)}:{" "}
            {each.mean === null ? "" : `${format(each.mean)} ${labels.mean}, `}
            {labels.solveCount(each.count)}
          </li>
        ))}
      </ul>
      {fastest >= 0 && (
        <Line
          tip={slotTip}
          points={points}
          domain={[0, slots.length]}
          shape="points"
          ring={fastest}
          ringLabel={best && best.mean !== null ? format(best.mean) : undefined}
          flat={1000}
          least={best && best.mean !== null ? best.mean * 0.04 : 0}
          ticks={[]}
          height={170}
          summary={said}
          format={formatAxisTime}
          active={active}
          onActive={setActive}
          keymap={keymap}
        />
      )}
      <Bars
        tip={fastest >= 0 ? undefined : slotTip}
        bars={bars}
        ticks={ticks}
        height={84}
        summary={labels.said.volume(title)}
        format={numbers.format}
        active={active}
        onActive={setActive}
        keymap={keymap}
      />
    </Chart>
  );
}

export function ProgressHours(
  props: Common & {
    slots: readonly ProgressSlot[];
    format: (value: number) => string;
  },
) {
  const ticks = useMemo(
    () =>
      [0, 6, 12, 18, 24].map((hour) => ({
        at: hour,
        label: String(hour).padStart(2, "0"),
      })),
    [],
  );
  return (
    <ProgressSlots
      {...props}
      id="hours"
      title={props.labels.hours}
      names={(hour) => `${hourName(hour)}–${hourName((hour + 1) % 24)}`}
      ticks={ticks}
      summary={props.labels.said.hours}
    />
  );
}

export function ProgressWeekdays({
  locale,
  ...props
}: Common & {
  slots: readonly ProgressSlot[];
  format: (value: number) => string;
  locale: string;
}) {
  const { short, long } = useMemo(() => {
    // 1 January 2024 was a Monday.
    const name = (weekday: "short" | "long") => {
      const format = dateFormat(locale, {
        weekday,
        timeZone: "UTC",
      });
      return Array.from({ length: 7 }, (_, day) =>
        format.format(new Date(Date.UTC(2024, 0, 1 + day))),
      );
    };
    return { short: name("short"), long: name("long") };
  }, [locale]);
  const ticks = useMemo(
    () => short.map((label, day) => ({ at: day + 0.5, label })),
    [short],
  );
  return (
    <ProgressSlots
      {...props}
      id="weekdays"
      title={props.labels.weekdays}
      names={(day) => long[day] ?? ""}
      ticks={ticks}
      summary={props.labels.said.weekdays}
    />
  );
}

/** A sitting's solves by their order in it, against the sitting's median. */
export function ProgressWarm({
  warm,
  signed,
  keymap,
  numbers,
  labels,
  lead,
}: Common & {
  warm: NonNullable<ProgressViews["warm"]>;
  /** A difference with its sign: `+0.84`. */
  signed: (delta: number) => { sign: string; label: string };
}) {
  const [active, setActive] = useState<number | null>(null);
  const points = useMemo<LinePoint[]>(
    () => warm.points.map(({ delta }, index) => ({ x: index + 1, y: delta })),
    [warm],
  );
  const ticks = useMemo(
    () =>
      [1, 5, 10, 15, 20, 25, 30]
        .filter((place) => place <= warm.points.length)
        .map((place) => ({ at: place, label: numbers.format(place) })),
    [warm, numbers],
  );
  const tone = (sign: string) =>
    sign === "faster" ? "faster" : sign === "slower" ? "slower" : undefined;
  const firstSolve = signed(warm.points[0]?.delta ?? 0);
  const point = active === null ? undefined : warm.points[active];
  const picked = point && signed(point.delta);
  return (
    <Chart
      id="warm"
      title={labels.warm}
      lead={lead}
      said={
        picked && active !== null
          ? `${labels.place(active + 1)}: ${picked.label}`
          : ""
      }
      facts={
        <Fact
          value={firstSolve.label}
          label={labels.firstSolve}
          tone={tone(firstSolve.sign)}
        />
      }
    >
      <Line
        tip={
          picked &&
          point &&
          active !== null && (
            <>
              <TipLine value={labels.place(active + 1)} />
              <TipLine value={picked.label} tone={tone(picked.sign)} />
              <TipLine value={labels.sittings(point.sittings)} tone="quiet" />
            </>
          )
        }
        points={points}
        rule={0}
        flat={500}
        ticks={ticks}
        height={240}
        summary={labels.said.warm(
          labels.sittings(warm.sittings),
          firstSolve.label,
        )}
        format={(value) =>
          value === 0 ? "0" : signed(value).label.replace(/\.?0+$/, "")
        }
        active={active}
        onActive={setActive}
        keymap={keymap}
      />
    </Chart>
  );
}

/** How steady the solves are: the standard deviation of the last window, over the solves. */
export function ProgressSteady({
  steady,
  count,
  format,
  keymap,
  numbers,
  labels,
  height = 220,
}: Common & {
  steady: NonNullable<ProgressViews["steady"]>;
  count: number;
  format: (value: number) => string;
  height?: number;
}) {
  const [active, setActive] = useState<number | null>(null);
  const points = useMemo<LinePoint[]>(
    () => steady.points.map(({ index, value }) => ({ x: index, y: value })),
    [steady],
  );
  const first = steady.points[0];
  const last = steady.points.at(-1);
  const best = useMemo(() => {
    let at = 0;
    for (const [index, point] of steady.points.entries())
      if (point.value < (steady.points[at]?.value ?? Infinity)) at = index;
    return at;
  }, [steady]);
  const point = active === null ? undefined : steady.points[active];
  const name = labels.sigma(steady.window);
  return (
    <Chart
      id="steady"
      title={labels.steady}
      said={
        point
          ? `${name} ${format(point.value)}, ${labels.solveNo(numbers.format(point.index + 1))}`
          : ""
      }
      facts={last && <Fact value={format(last.value)} label={name} />}
    >
      <Line
        area
        tip={
          point && (
            <>
              <TipLine value={format(point.value)} label={name} />
              <TipLine
                value={labels.solveNo(numbers.format(point.index + 1))}
                tone="quiet"
              />
            </>
          )
        }
        points={points}
        domain={[steady.window - 1, count - 1]}
        ring={best}
        flat={500}
        least={(last?.value ?? 0) * 0.5}
        ticks={xTicks(steady.window, count, 260, 260).map((solve) => ({
          at: solve - 1,
          label: numbers.format(solve),
        }))}
        height={height}
        summary={labels.said.steady(
          steady.window,
          format(first?.value ?? 0),
          format(last?.value ?? 0),
        )}
        format={formatAxisTime}
        active={active}
        onActive={setActive}
        keymap={keymap}
      />
    </Chart>
  );
}

/**
 * How the single best fell: a step down at every record, over the dates, from three
 * records on. The bests themselves stand as figures at the top of the page.
 */
export function ProgressRecords({
  records,
  now,
  moves,
  format,
  dates,
  locale,
  keymap,
  numbers,
  labels,
  height = 170,
}: Common & {
  records: ProgressViews["records"];
  now: number;
  moves: boolean;
  format: (value: number) => string;
  dates: Intl.DateTimeFormat;
  locale: string;
  height?: number;
}) {
  const [active, setActive] = useState<number | null>(null);
  const points = useMemo<LinePoint[]>(
    () => records.map(({ startedAt, value }) => ({ x: startedAt, y: value })),
    [records],
  );
  const from = records[0]?.startedAt ?? now;
  // A history of one day still has a width to draw over.
  const to = Math.max(now, from + 3_600_000);
  const ticks = useMemo(
    () => timeTicks(from, to, 4, locale),
    [from, to, locale],
  );
  const record = active === null ? undefined : records[active];
  const first = records[0];
  const last = records.at(-1);
  if (!first || !last || records.length < 3) return null;
  return (
    <Chart
      id="records"
      title={labels.views.records}
      facts={
        <Fact
          value={numbers.format(records.length)}
          label={labels.recordCount(records.length)}
        />
      }
      said={
        record
          ? `${format(record.value)}, ${dates.format(record.startedAt)}`
          : ""
      }
    >
      <Line
        part="progress-records"
        area
        points={points}
        domain={[from, to]}
        shape="step"
        dots={records.length <= 60}
        tone="pb"
        flat={moves ? 1 : 1000}
        ticks={ticks}
        height={height}
        tip={
          record && (
            <>
              <TipLine value={format(record.value)} tone="faster" />
              <TipLine value={dates.format(record.startedAt)} tone="quiet" />
              <TipLine
                value={labels.solveNo(numbers.format(record.index + 1))}
                tone="quiet"
              />
            </>
          )
        }
        summary={labels.said.records(
          format(first.value),
          format(last.value),
          dates.format(last.startedAt),
        )}
        format={moves ? String : formatAxisTime}
        active={active}
        onActive={setActive}
        keymap={keymap}
      />
    </Chart>
  );
}

/** Keep the training load visible alongside the rolling average. */
export function ProgressVolume({
  totals,
  locale,
  labels,
  keymap,
  numbers,
  ru,
}: Common & { totals: readonly DailyTotal[]; locale: string; ru: boolean }) {
  const [active, setActive] = useState<number | null>(null);
  const bars = useMemo(() => practiceVolume(totals), [totals]);
  const dates = useMemo(
    () =>
      dateFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }),
    [locale],
  );
  const ticks = useMemo(
    () =>
      bars.flatMap(({ day }, index) =>
        index === 0 || index === 13 || index === 27
          ? [{ at: index + 0.5, label: dates.format(Date.parse(day)) }]
          : [],
      ),
    [bars, dates],
  );
  const count = bars.reduce((sum, bar) => sum + bar.count, 0);
  const picked = active === null ? null : bars[active];
  const first = bars.at(0),
    last = bars.at(-1);
  if (!first || !last) return null;
  const title = ru ? "Сборки за 28 дней" : "Solves in 28 days";
  const tip = picked ? labels.solveCount(picked.count) : "";
  return (
    <Chart
      id="volume"
      title={title}
      facts={<Fact value={numbers.format(count)} />}
      said={picked ? `${picked.day}, ${tip}` : ""}
    >
      <Bars
        bars={bars}
        ticks={ticks}
        volume
        height={120}
        summary={`${title}, ${first.day} – ${last.day}, ${labels.solveCount(count)}`}
        format={numbers.format}
        tip={
          picked && (
            <>
              <TipLine value={tip} />
              <TipLine
                tone="quiet"
                value={dates.format(Date.parse(picked.day))}
              />
            </>
          )
        }
        keymap={keymap}
        active={active}
        onActive={setActive}
      />
    </Chart>
  );
}
