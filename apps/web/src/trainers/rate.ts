/**
 * The slow turning rate as a figure, apart from the metronome that plays it: the activity
 * record reads it at the start, and the first load has no need of the sound.
 */

/** Turns per second: the slowest and the fastest that can be chosen. */
export const MIN_RATE = 0.5;
export const MAX_RATE = 10;
/** The quick choices. */
export const QUICK_RATES = [2, 3, 4, 5] as const;
export const DEFAULT_RATE = 3;

const tenth = (value: number) => Math.round(value * 10) / 10;
const clamp = (value: number) => Math.min(MAX_RATE, Math.max(MIN_RATE, value));

/** A typed rate (a point or a comma), to a tenth and in range; null if it is not a number. */
export function parseRate(text: string): number | null {
  const cleaned = text.trim().replace(",", ".");
  if (!/^\d*\.?\d+$|^\d+\.$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? clamp(tenth(value)) : null;
}

/** A stored rate: a number of tenths within range, as `formatRate` writes it. */
export function isRate(value: string): value is string {
  const rate = Number(value);
  return (
    /^\d+(\.\d)?$/.test(value) &&
    rate >= MIN_RATE &&
    rate <= MAX_RATE &&
    formatRate(rate) === value
  );
}

/** Half a turn per second faster or slower, onto the half grid from a value between. */
export function stepRate(rate: number, direction: 1 | -1): number {
  const halves = rate * 2;
  const next =
    direction > 0
      ? Math.floor(halves + 1e-9) / 2 + 0.5
      : Math.ceil(halves - 1e-9) / 2 - 0.5;
  return clamp(next);
}

/** With a point, no trailing zero: `3`, `3.5`. */
export function formatRate(rate: number): string {
  return String(tenth(rate));
}
