/* The colours of a chart of times (DESIGN.md section 14g; screens/Spectrum.tsx). */

/**
 * The colour of one value on that scale, 0 the fastest and 1 the slowest: the two
 * tokens it falls between, mixed as the gradient mixes them.
 */
export function heatOf(share: number): string {
  const at = Math.min(1, Math.max(0, Number.isFinite(share) ? share : 0)) * 4;
  const low = Math.min(3, Math.floor(at));
  const toward = Math.round((at - low) * 100);
  if (toward === 0) return `var(--heat-${low + 1})`;
  if (toward === 100) return `var(--heat-${low + 2})`;
  return `color-mix(in oklch, var(--heat-${low + 1}) ${100 - toward}%, var(--heat-${low + 2}))`;
}
