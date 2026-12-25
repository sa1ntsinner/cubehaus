/** A box on the timer, in its own pixels. */
export type Box = { left: number; top: number; right: number; bottom: number };

/**
 * Where a line of `width` by `height` lies on the axis `anchor.x`, clear of every part by
 * `gap` and with its upper edge as near as can be to `anchor.y`, or null: off the axis it
 * reads as an accident (2026-12-26), so it stands centred or not at all.
 */
export function freeGround(
  { width, height }: { width: number; height: number },
  parts: readonly Box[],
  bounds: Box,
  anchor: { x: number; y: number },
  gap = 8,
): { left: number; top: number } | null {
  const left = anchor.x - width / 2;
  const right = left + width;
  if (left < bounds.left || right > bounds.right) return null;
  const inWay = parts.filter(
    (part) => left < part.right + gap && right > part.left - gap,
  );
  const tops = [
    anchor.y,
    bounds.top,
    bounds.bottom - height,
    ...inWay.flatMap((part) => [part.bottom + gap, part.top - gap - height]),
  ].filter(
    (top) =>
      top >= bounds.top &&
      top + height <= bounds.bottom &&
      inWay.every(
        (part) => top >= part.bottom + gap || top + height <= part.top - gap,
      ),
  );
  if (tops.length === 0) return null;
  const far = (top: number) => Math.abs(top - anchor.y);
  return { left, top: tops.reduce((a, b) => (far(b) < far(a) ? b : a)) };
}
