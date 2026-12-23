export interface SplitPart {
  name: string;
  durationMs: number;
}

/** csTimer stores the earlier ends in reverse order, with no part names. */
export function splitsFromCsTimer(
  totalMs: number,
  phases: unknown,
): SplitPart[] | undefined {
  if (!Array.isArray(phases) || phases.length === 0) return;
  const parts: SplitPart[] = [];
  let previous = 0;
  for (const end of [...phases].reverse().concat(totalMs)) {
    if (typeof end !== "number" || !Number.isSafeInteger(end) || end < previous)
      return;
    parts.push({ name: String(parts.length + 1), durationMs: end - previous });
    previous = end;
  }
  return parts;
}

/**
 * The parts as they are printed: each from the shown end of the one before to its own
 * shown end, at the precision on show, so the parts of a solve add up to its time to the
 * last digit (1.85, 6.24, 1.62 and 1.85 cut one by one came to 11.56 under 11.57). From
 * ten minutes a time shows whole seconds; its parts keep their decimals.
 */
export function shownParts<T extends { durationMs: number }>(
  parts: readonly T[],
  precision: 2 | 3 = 2,
): T[] {
  const unit = precision === 3 ? 1 : 10;
  let end = 0;
  let shown = 0;
  return parts.map((part) => {
    end += part.durationMs;
    const at = Math.floor(end / unit) * unit;
    const durationMs = at - shown;
    shown = at;
    return { ...part, durationMs };
  });
}

/** Read the optional JSON field. Ignore malformed data from a damaged backup. */
export function readSplitParts(
  value: unknown,
  totalMs: number,
): SplitPart[] | undefined {
  if (typeof value !== "string") return;
  try {
    const parts: unknown = JSON.parse(value);
    if (!Array.isArray(parts) || parts.length < 2) return;
    let sum = 0;
    for (const part of parts) {
      if (
        typeof part?.name !== "string" ||
        !part.name.trim() ||
        !Number.isSafeInteger(part.durationMs) ||
        part.durationMs < 0
      )
        return;
      sum += part.durationMs;
    }
    if (sum === totalMs) return parts;
  } catch {
    return;
  }
}
