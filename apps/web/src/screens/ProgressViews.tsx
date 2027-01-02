import { useMemo, useState } from "react";
import { dateFormat } from "../intl";
import type { Keymap } from "../keys/keymap";
import { formatAxisTime } from "../progress-chart";
import type { ProgressSlot, ProgressViews } from "../progress-views";
import type { Text } from "../text";
import {
  Bars,
  Chart,
  Fact,
  LEAST_SPREAD,
  Line,
  type LinePoint,
  type Tick,
  TipLine,
} from "./ProgressFigure";

/*
 * The views of Progress counted in the worker (progress-views.ts), each a question and
 * one chart: how the results spread, when in the day and the week they are fastest and
 * how a sitting warms up. The value that answers stands on its mark.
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
  average,
  keymap,
  labels,
  lead,
}: Common & {
  spread: NonNullable<ProgressViews["spread"]>;
  moves: boolean;
  /** A result in the scope's unit, at the precision on show: the bars' edges. */
  format: (value: number) => string;
  /** An average in it, rounded as every average is: the median and the mean. */
  average: (value: number) => string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const { bins, step, count, dnf, over, median, mean, under, heat } = spread;
  const first = bins[0]?.start ?? 0;
  // The middle of two results is no result: 12.34 and 12.35 meet at 12.35, 27 and 28
  // moves at 27.50. A whole count of moves stays one.
  const middle =
    moves && Number.isInteger(median) ? format(median) : average(median);
  const axis = moves ? String : formatAxisTime;
  const hues = useMemo(
    () => [(heat[0] - first) / step, (heat[1] - first) / step] as const,
    [heat, first, step],
  );
  // A bar's range and how many solves it holds: `9.00–10.00: 11 solves`, never a bare
  // `9.00 · 11`, which read as a time. Moves are whole: a bar of one count is that count.
  const range = (start: number) => {
    const to = moves ? start + step - 1 : start + step;
    return format(to) !== format(start)
      ? `${format(start)}–${format(to)}`
      : format(start);
  };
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
  const beyond =
    over > 0 ? labels.over(axis(moves ? end - 1 : end), moves) : null;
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
        dnf > 0 && (
          <Fact
            part="progress-distribution-dnf"
            value={percent(dnf / (count + dnf))}
            label={labels.dnf}
            tone="quiet"
          />
        )
      }
    >
      {/* The bars' counts as text: a screen reader reads them without a pointer. */}
      <ul data-heard aria-label={labels.distribution}>
        {bins.map(({ start, count: held }) => (
          <li key={start}>
            {range(start)}: {labels.solveCount(held)}
          </li>
        ))}
        {beyond && <li>{`${over} ${beyond}`}</li>}
      </ul>
      <Bars
        spectrum={hues}
        part="progress-distribution"
        bars={bins}
        ticks={ticks}
        share={
          under
            ? `${percent(under.share)} ${labels.under(axis(under.limit), moves)}`
            : undefined
        }
        marker={{
          at: (median - first) / step,
          label: `${middle} ${labels.median}`,
        }}
        beyond={beyond ? `${percent(over / count)} ${beyond}` : undefined}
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
          middle,
          average(mean),
        )}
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
 * line of points over how many solves each holds. A slot with too few solves for a mean
 * has a bar and no point. The fastest is named and ringed only where the solves bear it
 * out (`fastest`, progress-views.ts); else the lowest and the highest have their values
 * and nothing is said of them.
 */
export function ProgressSlots({
  id,
  title,
  slots,
  fastest,
  names,
  ticks,
  summary,
  format,
  keymap,
  labels,
  lead,
}: Common & {
  id: "hours" | "weekdays";
  title: string;
  slots: readonly ProgressSlot[];
  /** The slot the solves show to be the fastest, or null. */
  fastest: number | null;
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
  const [lowest, slowest] = useMemo(() => {
    let low = -1;
    let high = -1;
    for (const [index, { mean }] of slots.entries()) {
      if (mean === null) continue;
      if (low < 0 || mean < (slots[low]?.mean ?? 0)) low = index;
      if (high < 0 || mean > (slots[high]?.mean ?? 0)) high = index;
    }
    return [low, high];
  }, [slots]);
  // One mean alone is compared with nothing.
  const compared = slots.filter(({ mean }) => mean !== null).length > 1;
  const slot = active === null ? undefined : slots[active];
  const best = slots[lowest]?.mean ?? null;
  const worst = slots[slowest]?.mean ?? null;
  const bestLabel = best === null ? undefined : format(best);
  const notes = useMemo(
    () =>
      fastest === null && bestLabel
        ? [{ at: lowest, label: bestLabel }]
        : undefined,
    [fastest, bestLabel, lowest],
  );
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
    fastest !== null && best !== null
      ? summary(names(fastest), format(best))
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
        fastest !== null && (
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
      {compared && (
        <Line
          tip={slotTip}
          points={points}
          domain={[0, slots.length]}
          shape="points"
          {...(fastest !== null ? { ring: fastest, ringLabel: bestLabel } : {})}
          {...(slowest !== lowest && worst !== null
            ? { peak: slowest, peakLabel: format(worst) }
            : {})}
          notes={notes}
          flat={1000}
          least={(best ?? 0) * LEAST_SPREAD}
          ticks={[]}
          height={170}
          summary={said}
          active={active}
          onActive={setActive}
          keymap={keymap}
        />
      )}
      <Bars
        tip={compared ? undefined : slotTip}
        bars={bars}
        ticks={ticks}
        height={64}
        summary={labels.said.volume(title)}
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
    fastest: number | null;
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
  fastest: number | null;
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
  // A long pause during a solve can lift one mean far above the others.
  // Keep the scale linear near zero and compress the tails symmetrically.
  // Labels and the tip always use the original differences.
  const spread = warm.level * LEAST_SPREAD;
  const points = useMemo(() => {
    const stretch =
      spread > 0 &&
      warm.points.some(({ delta }) => Math.abs(delta) > 3 * spread);
    const unit = spread / 2;
    return warm.points.map(({ delta }, index) => ({
      x: index + 1,
      y: stretch ? unit * Math.asinh(delta / unit) : delta,
    }));
  }, [warm, spread]);
  const peaks = useMemo(
    () =>
      warm.points.flatMap(({ delta }, at, all) =>
        at > 0 &&
        delta > spread &&
        delta > (all[at - 1]?.delta ?? 0) &&
        delta >= (all[at + 1]?.delta ?? 0)
          ? [{ at, label: signed(delta).label }]
          : [],
      ),
    [warm, spread, signed],
  );
  const ticks = useMemo(
    () =>
      [1, 10, 20, 30]
        .filter((place) => place <= warm.points.length)
        .map((place) => ({
          at: place,
          label: place === 1 ? labels.place(1) : numbers.format(place),
        })),
    [warm, numbers, labels],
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
        peak={0}
        peakLabel={`${firstSolve.label} ${labels.firstSolve}`}
        rule={0}
        ruleLabel={labels.median}
        flat={500}
        least={spread}
        notes={peaks}
        ticks={ticks}
        height={240}
        summary={labels.said.warm(
          labels.sittings(warm.sittings),
          firstSolve.label,
        )}
        active={active}
        onActive={setActive}
        keymap={keymap}
      />
    </Chart>
  );
}
