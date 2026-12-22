import "../design/heat.css";

// Let the first interaction finish entry without restarting it on pointer leave.
export function finishPlot({ currentTarget }: { currentTarget: Element }) {
  for (const animation of currentTarget.getAnimations?.({ subtree: true }) ??
    []) {
    if (
      "animationName" in animation &&
      ["progress-draw", "progress-rise", "progress-fade"].includes(
        String(animation.animationName),
      )
    )
      animation.finish();
  }
}

/*
 * The colours of a chart of times (DESIGN.md section 14g): the five `--heat` tokens, from
 * the fastest value to the slowest. Progress, its competition line, the average window's
 * strip and the cross colours' small lines all draw with these.
 */

/**
 * The five tokens and the four colours half way between them (heat.css): a gradient mixes
 * in sRGB, where violet and coral meet in grey, so the halves are mixed in OKLCH and given.
 */
const stops = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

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
      {stops.map((stop) => (
        <stop key={stop} data-stop={stop} offset={(stop - 1) / 8} />
      ))}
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

/** Move both marks together without interpolating between solves. */
export function PlotCursor({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none">
      <circle r="10" data-part="progress-halo" />
      <circle r="4.5" data-part="progress-cursor" />
    </g>
  );
}
