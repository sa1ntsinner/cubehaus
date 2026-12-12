import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useId,
  useMemo,
} from "react";
import { dateFormat } from "../intl";
import { actionKey, type Keymap } from "../keys/keymap";
import { roundTicks } from "../progress-chart";
import { useProgressSize } from "./useProgressSize";

/*
 * The small charts of Progress (DESIGN.md section 14): bars and a line, drawn by hand on
 * the same plot edges so two of them stack on one x axis. Neither has a legend or a box;
 * the pointer, a finger drawn across or the arrow keys pick one mark, and a plate beside
 * the crosshair says what it holds while the header keeps the chart's own numbers.
 * Each draws itself in once when it first appears (the line from the left, the bars
 * rising), never again on new data; none of it under reduced motion (progress.css).
 */

const LEFT = 44;
const RIGHT = 12;
const TOP = 14;
const BOTTOM = 24;

export type Scrub = {
  /** The mark under the pointer, the finger or the keys. */
  active: number | null;
  onActive: (index: number | null) => void;
  keymap: Keymap;
};

/** A chart's section: its name, the facts beside it, the same facts for a reader. */
/** A chart's colours as one gradient, from the fastest value to the slowest. */
export function Spectrum({
  id,
  from,
  to,
}: {
  id: string;
  /** Where the fastest value stands, and the slowest, in the drawing's own units. */
  from: readonly [number, number];
  to: readonly [number, number];
}) {
  return (
    <linearGradient
      id={id}
      gradientUnits="userSpaceOnUse"
      x1={from[0]}
      y1={from[1]}
      x2={to[0]}
      y2={to[1]}
    >
      <stop data-stop="1" offset="0" />
      <stop data-stop="2" offset="0.25" />
      <stop data-stop="3" offset="0.5" />
      <stop data-stop="4" offset="0.75" />
      <stop data-stop="5" offset="1" />
    </linearGradient>
  );
}

/** The fill under a line thins out towards the floor: a mask the fill is drawn through. */
export function Fade({
  id,
  left,
  right,
  top,
  bottom,
}: {
  id: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}) {
  return (
    <>
      <linearGradient
        id={`${id}-run`}
        gradientUnits="userSpaceOnUse"
        x1="0"
        x2="0"
        y1={top}
        y2={bottom}
      >
        <stop data-stop="area-top" offset="0" />
        <stop data-stop="area-floor" offset="1" />
      </linearGradient>
      <mask
        id={id}
        maskUnits="userSpaceOnUse"
        x={left - 4}
        y={top - 8}
        width={right - left + 8}
        height={bottom - top + 16}
      >
        <rect
          x={left - 4}
          y={top - 8}
          width={right - left + 8}
          height={bottom - top + 16}
          fill={`url(#${id}-run)`}
        />
      </mask>
    </>
  );
}

export function Chart({
  id,
  title,
  lead,
  facts,
  said = "",
  children,
}: {
  id: string;
  title: string;
  /** The tabs of its panel stand in the name's place; the name is then for a reader. */
  lead?: boolean | undefined;
  /** The header line: the chart's own numbers. */
  facts?: ReactNode | undefined;
  /** The picked mark in words, said as it changes. */
  said?: string;
  children: ReactNode;
}) {
  return (
    <section data-part="progress-chart" data-chart={id}>
      <header>
        <h2 data-heard={lead ? "" : undefined}>{title}</h2>
        {facts !== undefined && <p data-part="progress-facts">{facts}</p>}
      </header>
      <p data-heard role="status">
        {said}
      </p>
      {children}
    </section>
  );
}

/** One number of a header line and the word for it: `12.31 median`. */
export function Fact({
  value,
  label,
  tone,
  part,
}: {
  value: string;
  label?: string;
  tone?: "faster" | "slower" | "quiet" | undefined;
  part?: string;
}) {
  return (
    <span data-fact="" data-tone={tone} data-part={part}>
      <b>{value}</b>
      {label && <small> {label}</small>}
    </span>
  );
}

function useScrub(
  { active, onActive, keymap }: Scrub,
  count: number,
  width: number,
  pick: (x: number) => number,
) {
  function point(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width > 0 && count > 0)
      onActive(pick(((event.clientX - rect.left) * width) / rect.width));
  }
  return {
    svg: {
      onPointerMove: point,
      onPointerDown: point,
      onPointerLeave: (event: PointerEvent<SVGSVGElement>) => {
        // A finger's pick stays to be read; the mouse's goes with the mouse.
        if (event.pointerType === "mouse") onActive(null);
      },
    },
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      const action = (["previous", "next", "first", "last"] as const).find(
        (id) => actionKey(keymap, `chart.${id}`, event),
      );
      if (!action || count === 0) return;
      event.preventDefault();
      event.stopPropagation();
      const last = count - 1;
      onActive(
        action === "first"
          ? 0
          : action === "last"
            ? last
            : action === "next"
              ? active === null
                ? 0
                : Math.min(last, active + 1)
              : active === null
                ? last
                : Math.max(0, active - 1),
      );
    },
    onBlur: () => onActive(null),
  };
}

export type Tick = { at: number; label: string };

/**
 * The picked mark on a plate at the top of the plot, beside the crosshair on the side
 * with room, so it never covers the mark it names.
 */
export function Tip({
  x,
  width,
  children,
}: {
  x: number;
  width: number;
  children: ReactNode;
}) {
  return (
    <div
      data-part="progress-tip"
      data-side={x > width / 2 ? "end" : "start"}
      style={{ "--x": `${x}px` } as CSSProperties}
      aria-hidden="true"
    >
      {children}
    </div>
  );
}

/** One line of a tip: a figure in 600 and its word after it. */
export function TipLine({
  value,
  label,
  tone,
}: {
  value: string;
  label?: string | undefined;
  tone?: "faster" | "slower" | "quiet" | undefined;
}) {
  return (
    <span data-tone={tone}>
      <b>{value}</b>
      {label && <small> {label}</small>}
    </span>
  );
}

/** About how wide a name of the 12 px mono axis is. */
const AXIS_CHAR = 7.3;

/** The ticks whose names do not run into the one before: a few, never a heap. */
export function thinTicks(
  ticks: readonly Tick[],
  x: (at: number) => number,
  gap = 14,
): Tick[] {
  const kept: Tick[] = [];
  let end = -Infinity;
  for (const tick of ticks) {
    const half = (tick.label.length * AXIS_CHAR) / 2;
    const px = x(tick.at);
    if (px - half < end + gap) continue;
    kept.push(tick);
    end = px + half;
  }
  return kept;
}

function AxisX({
  ticks,
  x,
  y,
  left,
  right,
}: {
  ticks: readonly Tick[];
  x: (at: number) => number;
  y: number;
  left: number;
  right: number;
}) {
  return thinTicks(ticks, x).map(({ at, label }) => {
    const px = x(at);
    // A name at an edge is set from the edge inward, so it is never cut.
    const anchor =
      px - left < 14 ? "start" : right - px < 14 ? "end" : "middle";
    return (
      <text
        data-part="progress-axis"
        key={at}
        x={anchor === "start" ? left : anchor === "end" ? right : px}
        y={y}
        textAnchor={anchor}
      >
        {label}
      </text>
    );
  });
}

function AxisY({
  ticks,
  y,
  left,
  right,
  format,
}: {
  ticks: readonly number[];
  y: (value: number) => number;
  left: number;
  right: number;
  format: (value: number) => string;
}) {
  return ticks.map((value) => {
    const line = Math.floor(y(value)) + 0.5;
    return (
      <g key={value}>
        <line
          data-part="progress-grid"
          x1={left}
          x2={right}
          y1={line}
          y2={line}
        />
        <text
          data-part="progress-axis"
          x={left - 8}
          y={line}
          textAnchor="end"
          dominantBaseline="middle"
        >
          {format(value)}
        </text>
      </g>
    );
  });
}

/**
 * Counts as bars from zero, one a slot. `ticks` and `marker` are placed in slots from the
 * left edge: 0 is the first bar's left side, 1.5 the middle of the second.
 */
export function Bars({
  bars,
  ticks,
  marker,
  height,
  summary,
  format,
  part,
  tip,
  spectrum,
  ...scrub
}: {
  bars: readonly { count: number; tone?: "faster" }[];
  /** The bars stand along a scale of times: coloured from the fastest to the slowest. */
  spectrum?: boolean;
  ticks: readonly Tick[];
  /** A hairline through the plot with its value over it (the median). */
  marker?: Tick;
  height: number;
  /** The chart in a sentence, for a reader that cannot see it. */
  summary: string;
  format: (count: number) => string;
  part?: string;
  /** What the picked bar holds, on a plate by it. */
  tip?: ReactNode;
} & Scrub) {
  const clip = useId().replace(/[^A-Za-z0-9-]/g, "");
  const { ref, width } = useProgressSize(true);
  const left = LEFT;
  const right = width - RIGHT;
  const top = marker ? TOP + 8 : TOP;
  const bottom = height - BOTTOM;
  const count = bars.length;
  const band = count > 0 ? (right - left) / count : 0;
  const most = Math.max(1, ...bars.map((bar) => bar.count));
  const x = (at: number) => left + at * band;
  const y = (value: number) => bottom - (value / most) * (bottom - top);
  const handlers = useScrub(scrub, count, width, (px) =>
    Math.max(0, Math.min(count - 1, Math.floor((px - left) / band))),
  );
  // Room between bars grows with them: a hairline between thin ones, a clear gap between
  // wide ones, so a few bars read as bars and many as a shape.
  const gap =
    band >= 24 ? Math.min(8, band * 0.18) : band >= 8 ? 2 : band >= 4 ? 1 : 0;
  // The tops are rounded; the bottoms stand square on the floor (cut by the clip).
  const radius = Math.min(4, Math.max(0, (band - gap) / 2 - 0.5));
  const drawing = useMemo(() => {
    if (right - left < 24 || count === 0) return null;
    const at = (value: number) => bottom - (value / most) * (bottom - top);
    return (
      <>
        <defs>
          <clipPath id={clip}>
            <rect x={left - 1} y={0} width={right - left + 2} height={bottom} />
          </clipPath>
          {spectrum && (
            <Spectrum id={`${clip}-hue`} from={[left, 0]} to={[right, 0]} />
          )}
        </defs>
        <AxisY
          ticks={roundTicks(0, most, 2).filter((value) => value > 0)}
          y={at}
          left={left}
          right={right}
          format={format}
        />
        <g data-part="progress-rise" clipPath={`url(#${clip})`}>
          {bars.map((bar, index) => {
            // A slot with solves is never a bar too low to see.
            const tall =
              bar.count > 0 ? Math.max(1.5, bottom - at(bar.count)) : 0;
            return (
              <rect
                // biome-ignore lint/suspicious/noArrayIndexKey: a bar is its place
                key={index}
                data-count={bar.count}
                data-tone={bar.tone}
                data-spectrum={spectrum ? "" : undefined}
                style={spectrum ? { fill: `url(#${clip}-hue)` } : undefined}
                x={left + index * band + gap / 2}
                width={Math.max(1, band - gap)}
                y={bottom - tall}
                height={tall > 0 ? tall + radius : 0}
                rx={Math.min(radius, tall)}
              />
            );
          })}
        </g>
        <line
          data-part="progress-grid"
          data-base=""
          x1={left}
          x2={right}
          y1={bottom + 0.5}
          y2={bottom + 0.5}
        />
      </>
    );
  }, [
    bars,
    band,
    bottom,
    clip,
    count,
    format,
    gap,
    most,
    radius,
    right,
    spectrum,
    top,
  ]);
  return (
    <figure
      ref={ref}
      data-part={part ?? "progress-figure"}
      data-kind="bars"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys walk the bars
      tabIndex={0}
      aria-label={summary}
      style={{ height }}
      onKeyDown={handlers.onKeyDown}
      onBlur={handlers.onBlur}
    >
      <svg
        aria-hidden="true"
        width="100%"
        height={height}
        viewBox={width ? `0 0 ${width} ${height}` : undefined}
        {...handlers.svg}
      >
        {drawing}
        {drawing && scrub.active !== null && bars[scrub.active] && (
          <rect
            data-part="progress-pick"
            clipPath={`url(#${clip})`}
            x={x(scrub.active) + gap / 2}
            width={Math.max(1, band - gap)}
            y={Math.min(y(bars[scrub.active]?.count ?? 0), bottom - 1.5)}
            height={
              Math.max(1.5, bottom - y(bars[scrub.active]?.count ?? 0)) + radius
            }
            rx={radius}
          />
        )}
        {drawing && marker && (
          <>
            <line
              data-part="progress-marker"
              x1={Math.round(x(marker.at)) + 0.5}
              x2={Math.round(x(marker.at)) + 0.5}
              y1={top - 4}
              y2={bottom}
            />
            <text
              data-part="progress-marker-label"
              x={x(marker.at)}
              y={top - 9}
              textAnchor={
                x(marker.at) - left < 60
                  ? "start"
                  : right - x(marker.at) < 60
                    ? "end"
                    : "middle"
              }
            >
              {marker.label}
            </text>
          </>
        )}
        {drawing && (
          <AxisX ticks={ticks} x={x} y={height - 6} left={left} right={right} />
        )}
      </svg>
      {drawing && tip && scrub.active !== null && (
        <Tip x={x(scrub.active + 0.5)} width={width}>
          {tip}
        </Tip>
      )}
    </figure>
  );
}

export type LinePoint = { x: number; y: number | null };

/**
 * One line over a real y axis, scaled to its own range so a real difference shows: the
 * slower (or larger) value up, as the trend has it. `step` holds a value until the next
 * point (records); `dots` marks every point; `points` is the marks alone, for slots that
 * do not follow one another as solves do (hours, weekdays).
 */
export function Line({
  points,
  domain,
  shape = "line",
  dots = false,
  tone = "trend",
  ring,
  ringLabel,
  rule,
  include,
  flat,
  least = 0,
  ticks,
  height,
  summary,
  format,
  part,
  area = false,
  tip,
  ...scrub
}: {
  points: readonly LinePoint[];
  /** The x axis from and to; else the points' own first and last. */
  domain?: readonly [number, number];
  shape?: "line" | "step" | "points";
  dots?: boolean;
  /** `trend`: green where it is fastest, grey where slowest. `pb`: a record's colour. */
  tone?: "trend" | "pb";
  /** The point that is the best of the line, ringed, with its value by it. */
  ring?: number;
  ringLabel?: string | undefined;
  /** A level drawn across the plot (zero, a target). */
  rule?: number;
  /** Values the y axis must hold beside the points'. */
  include?: readonly number[];
  /** What a flat line is padded by, in the values' unit. */
  flat: number;
  /** The least the y axis spans, so a hair's difference is not drawn as a cliff. */
  least?: number;
  ticks: readonly Tick[];
  height: number;
  summary: string;
  format: (value: number) => string;
  part?: string;
  /** The plot under the line filled, the line's colour fading to nothing at the floor. */
  area?: boolean;
  /** What the picked point holds, on a plate by it. */
  tip?: ReactNode;
} & Scrub) {
  const id = useId().replace(/[^A-Za-z0-9-]/g, "");
  const { ref, width } = useProgressSize(true);
  const left = LEFT;
  const right = width - RIGHT;
  const top = TOP;
  const bottom = height - BOTTOM;
  const plot = useMemo(() => {
    let low = Infinity;
    let high = -Infinity;
    for (const { y } of points)
      if (y !== null) {
        low = Math.min(low, y);
        high = Math.max(high, y);
      }
    if (!Number.isFinite(low) || right - left < 24) return null;
    const fastest = low;
    const slowest = high;
    for (const value of [
      ...(include ?? []),
      ...(rule === undefined ? [] : [rule]),
    ]) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    if (high - low < least) {
      const middle = (high + low) / 2;
      low = middle - least / 2;
      high = middle + least / 2;
    }
    const pad = (high - low) * 0.1 || flat;
    const from = domain?.[0] ?? points[0]?.x ?? 0;
    const to = domain?.[1] ?? points.at(-1)?.x ?? 1;
    const span = to - from || 1;
    const x = (at: number) => left + ((at - from) * (right - left)) / span;
    const y = (value: number) =>
      top + ((high + pad - value) * (bottom - top)) / (high - low + 2 * pad);
    const commands: string[] = [];
    // The area: each run of the line closed down to the floor.
    const fill: string[] = [];
    let runStart: number | null = null;
    let runEnd = 0;
    const close = () => {
      if (runStart !== null && runEnd > runStart)
        fill.push(`L${runEnd} ${bottom} L${runStart} ${bottom} Z`);
      else if (runStart !== null) fill.pop();
      runStart = null;
    };
    let drawn = 0;
    let held: number | null = null;
    for (const point of points) {
      if (point.y === null) {
        if (drawn === 1) commands.push("h0");
        drawn = 0;
        held = null;
        close();
        continue;
      }
      const px = x(point.x);
      const py = y(point.y);
      if (shape === "step" && held !== null) {
        commands.push(`H${px}`);
        fill.push(`H${px}`);
      }
      commands.push(`${drawn++ ? "L" : "M"}${px} ${py}`);
      if (runStart === null) {
        runStart = px;
        fill.push(`M${px} ${py}`);
      } else fill.push(`L${px} ${py}`);
      runEnd = px;
      held = py;
    }
    if (shape === "step" && held !== null) {
      commands.push(`H${right}`);
      fill.push(`H${right}`);
      runEnd = right;
    } else if (drawn === 1) commands.push("h0");
    close();
    return {
      x,
      y,
      path: commands.join(" "),
      fill: fill.join(" "),
      fastest,
      slowest,
      low: low - pad,
      high: high + pad,
    };
  }, [points, domain, include, rule, flat, least, shape, right, bottom]);
  const handlers = useScrub(scrub, points.length, width, (px) => {
    if (!plot) return 0;
    let nearest = 0;
    let distance = Infinity;
    for (const [index, point] of points.entries()) {
      const far = Math.abs(plot.x(point.x) - px);
      if (far < distance) {
        distance = far;
        nearest = index;
      }
    }
    return nearest;
  });
  const drawing = useMemo(() => {
    if (!plot) return null;
    const best = ring === undefined ? undefined : points[ring];
    return (
      <>
        <defs>
          <Spectrum
            id={id}
            from={[0, plot.y(plot.fastest)]}
            // A flat line has no height for the colours to run over.
            to={[0, plot.y(plot.slowest) - 0.01]}
          />
          {area && shape !== "points" && (
            <Fade
              id={`${id}-fade`}
              left={left}
              right={right}
              top={top}
              bottom={bottom}
            />
          )}
        </defs>
        <AxisY
          ticks={roundTicks(plot.low, plot.high, height < 150 ? 3 : 4)}
          y={plot.y}
          left={left}
          right={right}
          format={format}
        />
        {rule !== undefined && (
          <line
            data-part="progress-rule"
            x1={left}
            x2={right}
            y1={Math.floor(plot.y(rule)) + 0.5}
            y2={Math.floor(plot.y(rule)) + 0.5}
          />
        )}
        <g data-part="progress-draw">
          {area && shape !== "points" && plot.fill && (
            <path
              data-part="progress-area"
              fill={`url(#${id})`}
              mask={`url(#${id}-fade)`}
              d={plot.fill}
            />
          )}
          {shape !== "points" && (
            <>
              <path
                data-part="progress-glow"
                stroke={`url(#${id})`}
                fill="none"
                d={plot.path}
              />
              <path
                data-part="progress-path"
                data-tone={tone}
                stroke={`url(#${id})`}
                fill="none"
                d={plot.path}
              />
            </>
          )}
          {(dots || shape === "points") &&
            points.map(
              (point) =>
                point.y !== null && (
                  <circle
                    data-part="progress-dot"
                    data-tone={tone}
                    key={point.x}
                    r={shape === "points" ? 4 : 2.5}
                    data-shape={shape}
                    style={
                      shape === "points" ? { fill: `url(#${id})` } : undefined
                    }
                    cx={plot.x(point.x)}
                    cy={plot.y(point.y)}
                  />
                ),
            )}
        </g>
        {best && best.y !== null && (
          <>
            <circle
              data-part="progress-ring"
              r="4.5"
              cx={plot.x(best.x)}
              cy={plot.y(best.y)}
            />
            {ringLabel && (
              <text
                data-part="progress-ring-label"
                x={plot.x(best.x)}
                // Under the ring where there is room: the line comes down to its best.
                y={
                  bottom - plot.y(best.y) > 22
                    ? plot.y(best.y) + 19
                    : plot.y(best.y) - 10
                }
                textAnchor={
                  plot.x(best.x) - left < 24
                    ? "start"
                    : right - plot.x(best.x) < 24
                      ? "end"
                      : "middle"
                }
              >
                {ringLabel}
              </text>
            )}
          </>
        )}
        <AxisX
          ticks={ticks}
          x={plot.x}
          y={height - 6}
          left={left}
          right={right}
        />
      </>
    );
  }, [
    plot,
    tone,
    shape,
    id,
    area,
    height,
    right,
    bottom,
    format,
    rule,
    dots,
    points,
    ring,
    ringLabel,
    ticks,
  ]);
  const picked = scrub.active === null ? undefined : points[scrub.active];
  return (
    <figure
      ref={ref}
      data-part={part ?? "progress-figure"}
      data-kind="line"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys walk the line
      tabIndex={0}
      aria-label={summary}
      style={{ height }}
      onKeyDown={handlers.onKeyDown}
      onBlur={handlers.onBlur}
    >
      <svg
        aria-hidden="true"
        width="100%"
        height={height}
        viewBox={width ? `0 0 ${width} ${height}` : undefined}
        {...handlers.svg}
      >
        {drawing}
        {plot && picked && (
          <>
            <line
              data-part="progress-crosshair"
              x1={Math.round(plot.x(picked.x)) + 0.5}
              x2={Math.round(plot.x(picked.x)) + 0.5}
              y1={top}
              y2={bottom}
            />
            {picked.y !== null && (
              <circle
                data-part="progress-cursor"
                cx={plot.x(picked.x)}
                cy={plot.y(picked.y)}
              />
            )}
          </>
        )}
      </svg>
      {plot && picked && tip && (
        <Tip x={plot.x(picked.x)} width={width}>
          {tip}
        </Tip>
      )}
    </figure>
  );
}

const DAY = 86_400_000;

/**
 * Names for a time axis from `from` to `to`, `most` at the most: days, then weeks, months,
 * quarters and years, whichever is the finest that fits. A January is named by its year.
 */
export function timeTicks(
  from: number,
  to: number,
  most: number,
  locale: string,
): Tick[] {
  const span = to - from;
  if (!(span > 0)) return [];
  const limit = Math.max(2, most);
  const dayName = dateFormat(locale, {
    day: "numeric",
    month: "short",
  });
  const monthName = dateFormat(locale, { month: "short" });
  for (const days of [1, 7, 14]) {
    if (span / (days * DAY) > limit) continue;
    const ticks: Tick[] = [];
    const first = new Date(from);
    first.setHours(24, 0, 0, 0);
    for (const at = first; at.getTime() <= to; at.setDate(at.getDate() + days))
      ticks.push({ at: at.getTime(), label: dayName.format(at) });
    return ticks;
  }
  for (const months of [1, 3, 6, 12, 24, 60, 120]) {
    if (span / (months * 30.44 * DAY) > limit) continue;
    const ticks: Tick[] = [];
    const start = new Date(from);
    const at = new Date(start.getFullYear(), 0, 1);
    while (at.getTime() < from) at.setMonth(at.getMonth() + months);
    for (; at.getTime() <= to; at.setMonth(at.getMonth() + months))
      ticks.push({
        at: at.getTime(),
        label:
          at.getMonth() === 0
            ? String(at.getFullYear())
            : monthName.format(at).replace(/\./g, ""),
      });
    return ticks;
  }
  return [];
}
