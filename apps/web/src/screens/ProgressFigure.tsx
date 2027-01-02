import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useId,
  useMemo,
} from "react";
import { usePressOutside } from "../input/press-outside";
import { actionKey, type Keymap } from "../keys/keymap";
import { Fade, finishPlot, PlotCursor, Spectrum } from "./Spectrum";
import { useProgressSize } from "./useProgressSize";

/*
 * The small charts of Progress (DESIGN.md section 14): bars and a line, drawn by hand on
 * the same plot edges so two of them stack on one x axis. Neither has a legend or a box;
 * the pointer, a finger drawn across or the arrow keys pick one mark, and a plate beside
 * the crosshair says what it holds while the header keeps the chart's own numbers.
 * Each draws itself in once when it first appears (the line from the left, the bars
 * rising), never again on new data; none of it under reduced motion (progress.css).
 */

// The plot runs from the page's left edge to its right one: the values that matter stand on
// the marks, so no axis of values takes a margin.
const LEFT = 0;
const TOP = 24;
/** What a name under a ring takes, with air. */
const UNDER = 26;
const BOTTOM = 24;

export type Scrub = {
  /** The mark under the pointer, the finger or the keys. */
  active: number | null;
  onActive: (index: number | null) => void;
  keymap: Keymap;
};

/** A chart's section: its name, the facts beside it, the same facts for a reader. */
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
  figure: RefObject<HTMLElement | null>,
  count: number,
  width: number,
  pick: (x: number) => number,
) {
  // A finger has no way to leave the chart: a tap beside it puts the pick away.
  usePressOutside(figure, active !== null, () => onActive(null));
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
      // The page took the finger for a scroll: it was never a pick.
      onPointerCancel: () => onActive(null),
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

/** About how wide a letter of the 12 px axis is. */
const AXIS_CHAR = 7;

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

/**
 * Counts as bars from zero, one a slot. `ticks` and `marker` are placed in slots from the
 * left edge: 0 is the first bar's left side, 1.5 the middle of the second.
 */
export function Bars({
  bars,
  ticks,
  marker,
  share,
  beyond,
  height,
  summary,
  part,
  tip,
  spectrum,
  ...scrub
}: {
  bars: readonly { count: number }[];
  /** The bars stand along a scale of times: the bars the fastest and the slowest colour
      stand at, in the bars' own units. */
  spectrum?: readonly [number, number];
  ticks: readonly Tick[];
  /** A hairline through the plot with its value over it (the median). */
  marker?: Tick;
  /** What part of it is fast, said over the plot's start, where the fast bars stand. */
  share?: string | undefined;
  /** What lies past the last bar, said over the plot's end. */
  beyond?: string | undefined;
  height: number;
  /** The chart in a sentence, for a reader that cannot see it. */
  summary: string;
  part?: string;
  /** What the picked bar holds, on a plate by it. */
  tip?: ReactNode;
} & Scrub) {
  const clip = useId().replace(/[^A-Za-z0-9-]/g, "");
  const { ref, width } = useProgressSize(true);
  const left = LEFT;
  const right = width;
  const bottom = height - BOTTOM;
  const count = bars.length;
  const band = count > 0 ? (right - left) / count : 0;
  const most = Math.max(1, ...bars.map((bar) => bar.count));
  const x = (at: number) => left + at * band;
  // Where the median's value would meet the fast share or what lies past the last bar,
  // those two take a line of their own under it, over the bars: a cut plot always says so.
  const stacked =
    !!marker &&
    ((!!share && x(marker.at) <= 200) ||
      (!!beyond && right - x(marker.at) <= 180));
  const top = marker ? TOP + (stacked ? 20 : 4) : 2;
  const y = (value: number) => bottom - (value / most) * (bottom - top);
  const handlers = useScrub(scrub, ref, count, width, (px) =>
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
            <Spectrum
              id={`${clip}-hue`}
              from={[left + spectrum[0] * band, 0]}
              to={[left + spectrum[1] * band + 0.01, 0]}
            />
          )}
        </defs>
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
      onFocus={finishPlot}
      onPointerEnter={finishPlot}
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
              y1={top - (stacked ? 24 : 4)}
              y2={bottom}
            />
            <text
              data-part="progress-marker-label"
              x={x(marker.at)}
              y={top - (stacked ? 29 : 9)}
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
        {drawing && share && (
          <text data-part="progress-share" x={left} y={top - 9}>
            {share}
          </text>
        )}
        {drawing && beyond && (
          <text
            data-part="progress-axis"
            x={right}
            y={top - 9}
            textAnchor="end"
          >
            {beyond}
          </text>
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

/** A mark's value is set from the plot's edge inward, so it is never cut. */
const anchorAt = (x: number, left: number, right: number) =>
  x - left < 24 ? "start" : right - x < 24 ? "end" : "middle";

/**
 * Where the level's name starts: under the level or over it, the first place from the left
 * the line leaves clear, else the clearest. `at` is the line as pixels, left to right.
 */
function ruleSpot(
  at: readonly { x: number; y: number }[],
  level: number,
  left: number,
  right: number,
) {
  const long = 64;
  let best = { x: left, y: level + 18, room: -1 };
  for (let x = left; x <= Math.max(left, right - long); x += 16)
    for (const y of [level + 18, level - 8]) {
      let room = Infinity;
      for (let px = x; px <= x + long; px += 4) {
        const next = at.findIndex((point) => point.x >= px);
        const b = at[next];
        const a = at[next - 1] ?? b;
        if (!a || !b) continue;
        const share = b.x === a.x ? 0 : (px - a.x) / (b.x - a.x);
        // Measured from the middle of the letters.
        room = Math.min(room, Math.abs(a.y + (b.y - a.y) * share - (y - 4)));
      }
      if (room > 11) return { x, y };
      if (room > best.room) best = { x, y, room };
    }
  return best;
}

/** The least a line of times spans, as a share of the time: a hair is no cliff. */
export const LEAST_SPREAD = 0.04;

export type LinePoint = { x: number; y: number | null };

/**
 * One line scaled to its own range so a real difference shows: the slower value up, as the
 * trend has it. The values that matter stand on their marks (`ring`, `peak`), so there is
 * no axis of values. `dots` marks every point; `points` is the marks alone, for slots
 * that do not follow one another as solves do (hours, weekdays).
 */
export function Line({
  points,
  domain,
  shape = "line",
  dots = false,
  ring,
  ringLabel,
  peak,
  peakLabel,
  notes,
  rule,
  ruleLabel,
  flat,
  least = 0,
  ticks,
  height,
  summary,
  part,
  area = false,
  tip,
  ...scrub
}: {
  points: readonly LinePoint[];
  /** The x axis from and to; else the points' own first and last. */
  domain?: readonly [number, number];
  shape?: "line" | "points";
  dots?: boolean;
  /** The point that is the best of the line, ringed, with its value by it. */
  ring?: number;
  ringLabel?: string | undefined;
  /** The slowest point, or another worth its value, written over it. */
  peak?: number;
  peakLabel?: string | undefined;
  /** Further points with their value by them and nothing claimed of them; one that would
      lie on another value is left to the pointer. */
  notes?: readonly { at: number; label: string }[] | undefined;
  /** A level drawn across the plot (zero), and what it is. */
  rule?: number;
  ruleLabel?: string;
  /** What a flat line is padded by, in the values' unit. */
  flat: number;
  /** The least the y axis spans, so a hair's difference is not drawn as a cliff. */
  least?: number;
  ticks: readonly Tick[];
  height: number;
  summary: string;
  part?: string;
  /** The plot under the line filled, the line's colour fading to nothing at the floor. */
  area?: boolean;
  /** What the picked point holds, on a plate by it. */
  tip?: ReactNode;
} & Scrub) {
  const id = useId().replace(/[^A-Za-z0-9-]/g, "");
  const { ref, width } = useProgressSize(true);
  const left = LEFT;
  const right = width;
  const top = TOP;
  const bottom = height - BOTTOM;
  // Hours and weekdays also name the lowest point when it has no ring.
  const labelled = ringLabel !== undefined || !!notes?.length;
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
    if (rule !== undefined) {
      low = Math.min(low, rule);
      high = Math.max(high, rule);
    }
    if (high - low < least) {
      const middle = (high + low) / 2;
      low = middle - least / 2;
      high = middle + least / 2;
    }
    const pad = (high - low) * 0.1 || flat;
    // The best's name stands under its ring, off the line that comes down to it: the
    // floor lies far enough below.
    const under = labelled
      ? Math.max(
          pad,
          (UNDER * (high - low + pad)) / Math.max(1, bottom - top - UNDER),
        )
      : pad;
    const from = domain?.[0] ?? points[0]?.x ?? 0;
    const to = domain?.[1] ?? points.at(-1)?.x ?? 1;
    const span = to - from || 1;
    const x = (at: number) => left + ((at - from) * (right - left)) / span;
    const y = (value: number) =>
      top +
      ((high + pad - value) * (bottom - top)) / (high - low + pad + under);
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
    for (const point of points) {
      if (point.y === null) {
        if (drawn === 1) commands.push("h0");
        drawn = 0;
        close();
        continue;
      }
      const px = x(point.x);
      const py = y(point.y);
      commands.push(`${drawn++ ? "L" : "M"}${px} ${py}`);
      if (runStart === null) {
        runStart = px;
        fill.push(`M${px} ${py}`);
      } else fill.push(`L${px} ${py}`);
      runEnd = px;
    }
    if (drawn === 1) commands.push("h0");
    close();
    return {
      x,
      y,
      path: commands.join(" "),
      fill: fill.join(" "),
      fastest,
      slowest,
    };
  }, [points, domain, rule, flat, least, labelled, right, bottom]);
  const handlers = useScrub(scrub, ref, points.length, width, (px) => {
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
    const slow = peak === undefined ? undefined : points[peak];
    // Under its point where there is room and the line comes down to it, else over it.
    const under = (y: number) =>
      bottom - y > 22 ? y + (shape === "points" ? 24 : 19) : y - 10;
    const over = (y: number) =>
      y === plot.y(plot.slowest) ? y - 11 : TOP - 11;
    const placed = (notes ?? []).flatMap(({ at, label }) => {
      const point = points[at];
      if (!point || point.y === null) return [];
      const x = plot.x(point.x);
      const level = plot.y(point.y);
      const y = point.y === plot.fastest ? under(level) : level - 11;
      return [{ x, y, label }];
    });
    // Measure the anchored words, including the whole first-solve caption.
    // The optional values also need to clear each segment of the warm-up line.
    const placeNotes = (group: SVGGElement | null) => {
      const svg = group?.ownerSVGElement;
      if (!group || !svg) return;
      const labels = Array.from(group.querySelectorAll("text"));
      const place = () => {
        for (const label of labels) label.removeAttribute("display");
        const taken = Array.from(svg.querySelectorAll("text"))
          .filter((label) => label.parentNode !== group)
          .map((label) => label.getBBox());
        if (shape === "line") {
          for (const [i, b] of points.entries()) {
            const a = points[i - 1];
            if (!a || a.y === null || b.y === null) continue;
            const from = plot.y(a.y);
            const to = plot.y(b.y);
            taken.push(
              new DOMRect(
                plot.x(a.x),
                Math.min(from, to),
                plot.x(b.x) - plot.x(a.x),
                Math.abs(from - to),
              ),
            );
          }
        }
        const boxes = labels.map((label) => label.getBBox());
        for (const [i, box] of boxes.entries()) {
          if (
            taken.some(
              (other) =>
                box.x < other.x + other.width + 3 &&
                other.x < box.x + box.width + 3 &&
                box.y < other.y + other.height + 3 &&
                other.y < box.y + box.height + 3,
            )
          )
            labels[i]?.setAttribute("display", "none");
          else taken.push(box);
        }
      };
      place();
      if (document.fonts.status === "loading") {
        let live = true;
        void document.fonts.ready.then(() => {
          if (live) place();
        });
        return () => {
          live = false;
        };
      }
    };
    const named =
      rule !== undefined && ruleLabel
        ? ruleSpot(
            points.flatMap(({ x, y }) =>
              y === null ? [] : [{ x: plot.x(x), y: plot.y(y) }],
            ),
            plot.y(rule),
            left,
            right,
          )
        : null;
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
        {rule !== undefined && (
          <line
            data-part="progress-rule"
            x1={left}
            x2={right}
            y1={Math.floor(plot.y(rule)) + 0.5}
            y2={Math.floor(plot.y(rule)) + 0.5}
          />
        )}
        {named && (
          <text data-part="progress-axis" x={named.x} y={named.y}>
            {ruleLabel}
          </text>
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
            <path
              data-part="progress-path"
              stroke={`url(#${id})`}
              fill="none"
              d={plot.path}
            />
          )}
          {(dots || shape === "points") &&
            points.map(
              (point) =>
                point.y !== null && (
                  <circle
                    data-part="progress-dot"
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
                y={under(plot.y(best.y))}
                textAnchor={anchorAt(plot.x(best.x), left, right)}
              >
                {ringLabel}
              </text>
            )}
          </>
        )}
        {slow && slow.y !== null && peakLabel && (
          <text
            data-part="progress-peak"
            x={plot.x(slow.x)}
            // Over its point where that is the line's top; else over the whole line,
            // which may rise beside it.
            y={over(plot.y(slow.y))}
            textAnchor={anchorAt(plot.x(slow.x), left, right)}
          >
            {peakLabel}
          </text>
        )}
        {placed.length > 0 && (
          <g ref={placeNotes}>
            {placed.map(({ x, y, label }) => (
              <text
                data-part="progress-peak"
                key={x}
                x={x}
                y={y}
                textAnchor={anchorAt(x, left, right)}
              >
                {label}
              </text>
            ))}
          </g>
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
    shape,
    id,
    area,
    height,
    right,
    bottom,
    rule,
    ruleLabel,
    dots,
    points,
    ring,
    ringLabel,
    peak,
    peakLabel,
    notes,
    ticks,
  ]);
  const picked = scrub.active === null ? undefined : points[scrub.active];
  return (
    <figure
      ref={ref}
      onFocus={finishPlot}
      onPointerEnter={finishPlot}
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
              <PlotCursor x={plot.x(picked.x)} y={plot.y(picked.y)} />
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
