/** A pulled page holds at most this many batches and, past its first, about this many bytes. */
export const pageBatches = 1000;
export const pageBytes = 1_000_000;

/**
 * The last cursor of the page that starts with these batches: every batch while the page
 * is under its budget, so at least one, and never more than pageBatches. 0 for none.
 */
export function pageEnd(
  sizes: readonly { cursor: number; size: number }[],
  batches = pageBatches,
  bytes = pageBytes,
) {
  let end = 0;
  let total = 0;
  for (const { cursor, size } of sizes.slice(0, batches)) {
    if (end && total + size > bytes) break;
    end = cursor;
    total += size;
  }
  return end;
}
