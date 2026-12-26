import {
  type CSSProperties,
  type PointerEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Dropped } from "../average-copy";
import { heatOf } from "../heat";
import { usePressOutside } from "../input/press-outside";
import { heatBounds, LEAST_SPAN, trendDomain } from "../progress-chart";

/** The strip's own units: a bar's full height, and the least one that is still seen. */
const TALL = 40;
const LEAST = 5;

/**
 * The height and the colour of each solve of an average. They run between the 5th and the
 * 95th percentile of its times, as every chart's colours do (DESIGN.md section 14g), so
 * the solves differ as much as they did and one slow solve does not press the rest flat;
 * what lies past either end is drawn at that end. Times all but alike stay alike.
 */
export function stripBars(values: readonly number[]) {
  const bounds = heatBounds(values, 0);
  if (!bounds) return null;
  const middle = (bounds[0] + bounds[1]) / 2;
  const [low, high] =
    bounds[1] - bounds[0] < middle * LEAST_SPAN
      ? trendDomain(bounds[0], bounds[1], middle, 1)
      : bounds;
  return values.map((value) => {
    if (!Number.isFinite(value)) return { height: TALL, share: null };
    const share = Math.min(1, Math.max(0, (value - low) / (high - low)));
    return { height: LEAST + share * (TALL - LEAST), share };
  });
}

/**
 * The times of a long average in order, a bar each, the slower the taller. The bar under
 * the pointer, or under a finger drawn across, says its time over itself.
 */
export function AverageStrip({
  values,
  dropped,
  time,
  ids,
}: {
  values: readonly number[];
  dropped: readonly Dropped[];
  /** A solve's result as the list writes it. */
  time: (index: number) => string;
  ids: readonly string[];
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  usePressOutside(box, picked !== null, () => setPicked(null));
  const bars = useMemo(() => stripBars(values), [values]);
  const count = values.length;
  if (!bars) return null;
  const point = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width > 0)
      setPicked(
        Math.max(
          0,
          Math.min(
            count - 1,
            Math.floor(((event.clientX - rect.left) / rect.width) * count),
          ),
        ),
      );
  };
  return (
    // The list has every time as text; this is their picture.
    <div ref={box} data-part="average-window-strip" aria-hidden="true">
      {picked !== null && bars[picked] && (
        <span
          data-part="average-window-strip-time"
          style={{ "--at": (picked + 0.5) / count } as CSSProperties}
        >
          {dropped[picked] ? `(${time(picked)})` : time(picked)}
        </span>
      )}
      <svg
        viewBox={`0 0 ${count} ${TALL}`}
        preserveAspectRatio="none"
        aria-hidden="true"
        onPointerDown={point}
        onPointerMove={point}
        onPointerLeave={(event) => {
          // A finger's pick stays to be read; the mouse's goes with the mouse.
          if (event.pointerType === "mouse") setPicked(null);
        }}
        onPointerCancel={() => setPicked(null)}
      >
        {bars.map(({ height, share }, index) => (
          <rect
            key={ids[index]}
            data-bar={
              share === null ? "dnf" : dropped[index] ? "dropped" : "counted"
            }
            data-picked={index === picked || undefined}
            x={index + 0.15}
            y={TALL - height}
            width={0.7}
            height={height}
            style={share === null ? undefined : { fill: heatOf(share) }}
          />
        ))}
      </svg>
    </div>
  );
}
