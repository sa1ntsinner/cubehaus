import { formatAverage, formatMoves } from "@cubehaus/core";
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePressOutside } from "../input/press-outside";
import { actionKey, type Keymap } from "../keys/keymap";
import {
  finestStep,
  formatAxisTime,
  sampledTrendGeometry,
  yTicks,
} from "../progress-chart";
import type { ProgressModel, ProgressPoint } from "../progress-worker";
import type { Text } from "../text";
import { Fade, finishPlot, PlotCursor, Spectrum } from "./Spectrum";
import { useProgressSize } from "./useProgressSize";

/** A tap this near the picked point, in px, is a tap on it. */
const ON_POINT = 8;

/** Keep the target on its level, just before a mark whose caption it would cover. */
function placeGoal(label: SVGTextElement | null) {
  const svg = label?.ownerSVGElement;
  if (!label || !svg) return;
  const goal = label.getBBox();
  label.removeAttribute("transform");
  for (const mark of svg.querySelectorAll<SVGTextElement>(
    '[data-part="progress-ring-label"], [data-part="progress-peak"]',
  )) {
    const box = mark.getBBox();
    if (
      box.y > goal.y + goal.height + 3 ||
      goal.y > box.y + box.height + 3 ||
      box.x + box.width + 6 < goal.x
    )
      continue;
    const left = box.x - goal.width - 8;
    label.setAttribute(
      "transform",
      left >= 0
        ? `translate(${left - goal.x} 0)`
        : `translate(0 ${box.y < goal.y ? box.height + 6 : -goal.height - 6})`,
    );
    break;
  }
}

export function ProgressTrend({
  name,
  keymap,
  series,
  trend,
  count,
  moves,
  precision = 2,
  getPoint,
  dates,
  shortDate,
  numbers,
  labels,
  goal = null,
  bestName,
  onOpen,
}: {
  name: string;
  keymap: Keymap;
  series: ProgressModel["series"];
  trend: NonNullable<ProgressModel["trend"]>;
  count: number;
  moves: boolean;
  precision?: 2 | 3;
  getPoint(index: number, direction?: -1 | 1): Promise<ProgressPoint | null>;
  dates: Pick<Intl.DateTimeFormat, "format">;
  /** A day as the axis names it: `20 Nov`, with its year when it is another one. */
  shortDate: (at: number) => string;
  numbers: Intl.NumberFormat;
  labels: Text["progress"];
  /** The target time, drawn as a level where it falls inside the plot. */
  goal?: number | null;
  /** Whose best the line's is, where nothing else on the page says so (`folder best`). */
  bestName?: string | undefined;
  /** The picked point's solves: its readout is then a button that opens them. */
  onOpen?: ((point: ProgressPoint, from: HTMLElement) => void) | undefined;
}) {
  const id = useId().replace(/[^A-Za-z0-9-]/g, "");
  const { ref, width, height } = useProgressSize();
  const [picked, setPicked] = useState<{
    index: number;
    direction?: -1 | 1;
  } | null>(null);
  // A point pressed or reached with the keys stays picked when the pointer goes, so its
  // readout can be pressed; one under a passing mouse goes with it.
  const [pinned, setPinned] = useState(false);
  const [resolved, setResolved] = useState<{
    requested: typeof picked;
    point: ProgressPoint | null;
  } | null>(null);
  // The solve last shown, for as long as the one asked for has not come.
  const held = useRef<{ from: typeof getPoint; point: ProgressPoint }>(null);
  // The press under way, and whether it stands on the picked point.
  const press = useRef<{ x: number; on: boolean }>(null);
  const button = useRef<HTMLButtonElement>(null);
  const plate = useRef<HTMLElement>(null);
  // The readout stays whole inside the plot: on a narrow screen it is wider than the room
  // beside the crosshair, and is moved in by what would hang over the edge.
  useLayoutEffect(() => {
    const element = plate.current;
    const frame = element?.parentElement;
    if (!element || !frame || element.hidden) return;
    element.style.setProperty("--nudge", "0px");
    const box = element.getBoundingClientRect();
    const room = frame.getBoundingClientRect();
    const nudge =
      box.left < room.left
        ? room.left - box.left
        : box.right > room.right
          ? room.right - box.right
          : 0;
    element.style.setProperty("--nudge", `${nudge}px`);
  });
  // The line starts where the range does; the best is ringed only when it is inside.
  const { from: first, start, end } = trend;
  const record =
    trend.best && trend.record && trend.record.index >= first
      ? trend.record
      : null;
  const format = useCallback(
    (value: number) =>
      moves ? formatMovesAverage(value) : formatAverage(value, { precision }),
    [moves, precision],
  );
  const plot = useMemo(
    () =>
      sampledTrendGeometry(
        series,
        first,
        count,
        width,
        height,
        moves ? 1 : 1000,
        trend.median,
        goal,
      ),
    [series, first, count, width, height, moves, trend.median, goal],
  );
  // Singles too many for one line to be read (a column's fastest and slowest zigzag into
  // a block): each is a dot instead, so an outlier stands alone (progress-worker.ts).
  const scatter = trend.scatter;
  // The colours run between the scope's own bounds for this average, the same in every
  // range, so a time keeps its colour (progress-chart.ts, `heatBounds`).
  const [heatFast, heatSlow] = trend.heat ?? [
    plot?.fastest ?? 0,
    plot?.slowest ?? 0,
  ];
  const visiblePoints = useMemo(() => {
    const points = new Map<number, ProgressPoint>();
    for (const item of series) if (item) points.set(item.index, item);
    for (const item of [record, start, end])
      if (item) points.set(item.index, item);
    return points;
  }, [series, record, start, end]);

  // What is asked for now: an answer to an earlier place of the finger is still shown
  // while it moves, one to another chart or to a pick put away is not.
  const asked = useRef({ getPoint, picked });
  asked.current = { getPoint, picked };
  useEffect(() => {
    if (picked === null || visiblePoints.has(picked.index)) return;
    const answer = (point: ProgressPoint | null) => {
      const now = asked.current;
      if (now.getPoint !== getPoint || now.picked === null) return;
      if (now.picked !== picked) {
        if (!point || visiblePoints.has(now.picked.index)) return;
        held.current = { from: getPoint, point };
      }
      setResolved({ requested: picked, point });
    };
    void getPoint(picked.index, picked.direction).then(answer, () =>
      answer(null),
    );
  }, [getPoint, picked, visiblePoints]);

  const description =
    start && end
      ? labels.trend(
          name,
          format(start.value),
          format(end.value),
          record ? format(record.value) : null,
        )
      : undefined;

  const drawing = useMemo(() => {
    if (!plot) return null;
    // The target, where the plot reaches it (sampledTrendGeometry): further out it would
    // squash the line, and the words beside the field say how far it is.
    const goalY =
      plot && goal !== null && goal > plot.domain[0] && goal < plot.domain[1]
        ? Math.floor(plot.y(goal)) + 0.5
        : null;
    // The line's own fastest and slowest carry their values, so how much it moved is
    // read off the line. Each stands beside its point, inside the plot.
    const mark = (point: ProgressPoint, below: boolean, reach = 48) => {
      const x = plot.x(point.index);
      const y = plot.y(point.value);
      return {
        point,
        x,
        y,
        labelY: below ? y + 21 : y - 12,
        anchor: (x < plot.left + reach
          ? "start"
          : x > plot.right - reach
            ? "end"
            : "middle") as "start" | "middle" | "end",
      };
    };
    let low: ProgressPoint | null = null;
    let high: ProgressPoint | null = null;
    for (const point of visiblePoints.values()) {
      if (point.index < first) continue;
      if (!low || point.value < low.value) low = point;
      if (!high || point.value > high.value) high = point;
    }
    const best = record ?? low;
    const bestMark = best && mark(best, true, bestName ? 88 : 48);
    const slowMark =
      high && best && format(high.value) !== format(best.value)
        ? mark(high, false)
        : null;
    // When the line starts and when it ends: a day says more than a solve's number.
    const from = start && shortDate(start.startedAt);
    const to = end && shortDate(end.startedAt);

    return (
      <>
        <defs>
          <Spectrum
            id={id}
            from={[0, plot.y(heatFast)]}
            // Bounds on one value have no height for the colours to run over.
            to={[0, plot.y(heatSlow) - 0.01]}
          />
          <Fade
            id={`${id}-fade`}
            left={plot.left}
            right={plot.right}
            top={plot.top}
            bottom={plot.bottom}
          />
        </defs>
        {yTicks(...plot.domain, moves ? 0 : finestStep(precision)).map(
          (value) => {
            const y = Math.floor(plot.y(value)) + 0.5;
            // The target names its own level.
            if (goalY !== null && Math.abs(y - goalY) < 12) return null;
            return (
              <g key={value}>
                <line
                  data-part="progress-grid"
                  x1={plot.left}
                  x2={plot.right}
                  y1={y}
                  y2={y}
                />
                <text
                  data-part="progress-axis"
                  x={width}
                  y={y}
                  textAnchor="end"
                  dominantBaseline="middle"
                >
                  {moves
                    ? String(value).replace("-", "−")
                    : formatAxisTime(value)}
                </text>
              </g>
            );
          },
        )}
        {from && (
          <text
            data-part="progress-axis"
            data-day=""
            x={plot.left}
            y={height - 6}
          >
            {from}
          </text>
        )}
        {to && to !== from && (
          <text
            data-part="progress-axis"
            data-day=""
            x={plot.right}
            y={height - 6}
            textAnchor="end"
          >
            {to}
          </text>
        )}
        {goalY !== null && (
          <g data-part="progress-goal">
            <line
              data-part="progress-rule"
              x1={plot.left}
              x2={plot.right}
              y1={goalY}
              y2={goalY}
            />
            <text
              ref={(node) => placeGoal(node)}
              data-part="progress-goal-label"
              x={plot.right}
              y={goalY - 6}
              textAnchor="end"
            >
              {labels.goalMark(format(goal ?? 0))}
            </text>
          </g>
        )}
        <g data-part="progress-draw">
          <path
            data-part="progress-area"
            fill={`url(#${id})`}
            mask={`url(#${id}-fade)`}
            d={plot.fill}
          />
          {scatter ? (
            <path
              data-part="progress-dots"
              stroke={`url(#${id})`}
              fill="none"
              d={plot.dots}
            />
          ) : (
            <path
              data-part="progress-line"
              stroke={`url(#${id})`}
              fill="none"
              d={plot.path}
            />
          )}
        </g>
        {slowMark && (
          <text
            data-part="progress-peak"
            x={slowMark.x}
            y={slowMark.labelY}
            textAnchor={slowMark.anchor}
          >
            {format(slowMark.point.value)}
          </text>
        )}
        {bestMark && (
          <g
            data-part="progress-best-mark"
            data-record={record ? "" : undefined}
          >
            {record && (
              <circle
                data-part="progress-best"
                r="4.5"
                cx={bestMark.x}
                cy={bestMark.y}
              />
            )}
            <text
              data-part={record ? "progress-ring-label" : "progress-peak"}
              x={bestMark.x}
              y={bestMark.labelY}
              textAnchor={bestMark.anchor}
            >
              {record
                ? bestName
                  ? `${bestName} ${format(record.value)}`
                  : labels.bestMark(format(record.value))
                : format(bestMark.point.value)}
            </text>
          </g>
        )}
        {end && end.index !== record?.index && (
          <circle
            data-part="progress-latest"
            r="4.5"
            cx={plot.x(end.index)}
            cy={plot.y(end.value)}
          />
        )}
      </>
    );
  }, [
    start,
    end,
    visiblePoints,
    shortDate,
    first,
    height,
    id,
    moves,
    plot,
    record,
    width,
    goal,
    labels,
    bestName,
    format,
    heatFast,
    heatSlow,
    precision,
    scatter,
  ]);

  function clear() {
    setPicked(null);
    setPinned(false);
    press.current = null;
  }
  usePressOutside(ref, pinned, clear);

  function pick(x: number) {
    if (!plot) return;
    const clamped = Math.max(plot.left, Math.min(plot.right, x));
    const index = plot.pick(clamped);
    setPicked((old) =>
      old?.index === index && !old.direction ? old : { index },
    );
  }

  function pointerPick(event: PointerEvent<SVGSVGElement>) {
    // A passing mouse leaves a pinned point as it is.
    if (
      pinned &&
      event.type === "pointermove" &&
      event.pointerType === "mouse" &&
      event.buttons === 0
    )
      return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = ((event.clientX - rect.left) * width) / rect.width;
    if (event.type === "pointerdown") {
      setPinned(true);
      press.current = {
        x,
        on: pinned && !!cursor && Math.abs(cursor.x - x) <= ON_POINT,
      };
    }
    // Down on the picked point it waits: let go there, the point is put away.
    if (press.current?.on) {
      if (Math.abs(press.current.x - x) <= ON_POINT) return;
      press.current.on = false;
    }
    pick(x);
  }

  function release() {
    if (press.current?.on) clear();
    press.current = null;
  }

  function keyPick(event: KeyboardEvent<HTMLElement>) {
    if (event.target !== event.currentTarget) return;
    if (
      (event.key === "Enter" || event.key === " ") &&
      onOpen &&
      selected &&
      button.current
    ) {
      event.preventDefault();
      event.stopPropagation();
      onOpen(selected, button.current);
      return;
    }
    const action = (["previous", "next", "first", "last"] as const).find((id) =>
      actionKey(keymap, `chart.${id}`, event),
    );
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    if (!start || !end) return;
    setPinned(true);
    if (action === "first" || (!picked && action === "next"))
      setPicked({ index: start.index });
    else if (action === "last" || !picked) setPicked({ index: end.index });
    else {
      // A pointer snaps to the nearest result. Keys cross a DNF in the requested
      // direction, starting from the displayed result even in a sampled series.
      const direction = action === "next" ? 1 : -1;
      const base = (arrived ?? picked).index;
      const step = plot
        ? Math.max(
            1,
            Math.abs(plot.pick(plot.x(base) + direction * plot.stepX) - base),
          )
        : 1;
      setPicked({
        index: Math.max(
          start.index,
          Math.min(end.index, base + direction * step),
        ),
        direction,
      });
    }
  }

  const answered = resolved !== null && resolved.requested === picked;
  const arrived =
    picked === null
      ? null
      : (visiblePoints.get(picked.index) ?? (answered ? resolved.point : null));
  if (picked === null) held.current = null;
  else if (arrived) held.current = { from: getPoint, point: arrived };
  // Until the solve under the finger comes, the last one stays: the readout does not go
  // out with every move over a long history.
  const selected =
    arrived ??
    (picked && !answered && held.current?.from === getPoint
      ? held.current.point
      : null);
  const cursor =
    plot && selected
      ? {
          ...selected,
          x: plot.x(selected.index),
          y: plot.y(selected.value),
        }
      : null;
  const readout = cursor && {
    value: `${name} ${format(cursor.value)}`,
    solve: labels.solveAt(
      numbers.format(cursor.no),
      dates.format(cursor.startedAt),
    ),
  };
  return (
    <figure
      ref={ref}
      onFocus={finishPlot}
      onPointerEnter={finishPlot}
      data-part="progress-trend"
      data-stat={trend.name}
      data-heat-fast={trend.heat?.[0]}
      data-heat-slow={trend.heat?.[1]}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: The chart supports keyboard scrubbing.
      tabIndex={0}
      // The chart's text alternative is the figure's own name: what focus lands on.
      aria-label={description}
      onKeyDown={keyPick}
      data-hover={cursor ? "" : undefined}
      data-side={cursor ? (cursor.x > width / 2 ? "end" : "start") : undefined}
      style={cursor ? ({ "--x": `${cursor.x}px` } as CSSProperties) : undefined}
    >
      {/* The arrows move the cursor: the solve under it is said as it changes. */}
      <p data-heard role="status">
        {readout ? `${readout.value} ${readout.solve}` : ""}
      </p>
      <svg
        aria-hidden="true"
        width="100%"
        height="100%"
        display="block"
        preserveAspectRatio="none"
        viewBox={plot ? `0 0 ${width} ${height}` : undefined}
        onPointerMove={pointerPick}
        onPointerDown={pointerPick}
        onPointerUp={release}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse" && !pinned) clear();
        }}
        onPointerCancel={clear}
      >
        {drawing}
        {plot && cursor && (
          <>
            <line
              data-part="progress-crosshair"
              x1={cursor.x}
              x2={cursor.x}
              y1={plot.top}
              y2={plot.bottom}
            />
            <PlotCursor x={cursor.x} y={cursor.y} />
          </>
        )}
      </svg>
      <figcaption
        ref={plate}
        data-part="progress-readout"
        data-open={onOpen && pinned && readout ? "" : undefined}
        hidden={!readout}
      >
        {readout &&
          (onOpen && pinned && selected ? (
            // Picked and kept: the readout opens the solves of that average.
            <button
              ref={button}
              type="button"
              data-action="progress-point"
              aria-haspopup="dialog"
              onClick={(click) => onOpen(selected, click.currentTarget)}
            >
              <span data-part="progress-readout-value">{readout.value}</span>{" "}
              <span data-part="progress-readout-solve">{readout.solve}</span>
            </button>
          ) : (
            <>
              <span data-part="progress-readout-value">{readout.value}</span>{" "}
              <span data-part="progress-readout-solve">{readout.solve}</span>
            </>
          ))}
      </figcaption>
    </figure>
  );
}

function formatMovesAverage(value: number) {
  return formatMoves(value, { mean: true });
}
