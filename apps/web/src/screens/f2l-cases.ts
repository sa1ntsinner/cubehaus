/**
 * The keys of the timer's F2L case sheet (F2lCases.tsx), apart from the page: where an
 * arrow, Home or End goes in a grid of `count` cases `columns` wide (null for any other
 * key), and which case a typed number names.
 */
export function stepCase(
  index: number,
  key: string,
  columns: number,
  count: number,
): number | null {
  const last = count - 1;
  const across = Math.max(1, columns);
  switch (key) {
    case "ArrowRight":
      return Math.min(index + 1, last);
    case "ArrowLeft":
      return Math.max(index - 1, 0);
    case "ArrowDown":
      return Math.min(index + across, last);
    case "ArrowUp":
      return index - across >= 0 ? index - across : index;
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
