import "../design/heat.css";

/*
 * The colours of a chart of times (DESIGN.md section 14g): the five `--heat` tokens, from
 * the fastest value to the slowest. Progress, its competition line, the average window's
 * strip and the cross colours' small lines all draw with these.
 */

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
