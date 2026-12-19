/**
 * The keys of the timer's F2L case sheet (F2lCases.tsx), apart from the page: where an
 * arrow, Home or End goes in a grid of `count` cases  (null for any other
 * key), and which case a typed number names.
 */
export function stepCase(
  index: number,
  key: string,
  count: number,
): number | null {
  const last = count - 1;
  switch (key) {
    case "ArrowRight":
      return Math.min(index + 1, last);
    case "ArrowLeft":
      return Math.max(index - 1, 0);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}

/** The case whose name ends in the typed number (`F2L 27` for `27`), or null. */
export function caseByNumber(
  typed: string,
  labels: readonly string[],
): number | null {
  if (!/^\d{1,2}$/.test(typed)) return null;
  const found = labels.findIndex(
    (label) => /(\d+)$/.exec(label)?.[1] === String(Number(typed)),
  );
  return found < 0 ? null : found;
}

// Rows restart at each heading. Pick the closest column in the next row.
export function verticalCase(
  cells: readonly { left: number; top: number }[],
  index: number,
  direction: 1 | -1,
) {
  const from = cells[index];
  if (!from) return index;
  let nearest = index,
    dy = Infinity,
    dx = Infinity;
  for (const [i, cell] of cells.entries()) {
    const y = (cell.top - from.top) * direction;
    if (y <= 1) continue;
    const x = Math.abs(cell.left - from.left);
    if (y < dy || (y === dy && x < dx)) {
      nearest = i;
      dy = y;
      dx = x;
    }
  }
  return nearest;
}
