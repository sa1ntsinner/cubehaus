import type { EventId } from "./events";

/**
 * What cost a solve its time, marked right after it (DESIGN.md section 7, *The mark*):
 * the cross, the first two layers, the orientation or the permutation of the last layer,
 * or a lockup. No mark is "nothing".
 */
export const SOLVE_MARKS = ["cross", "f2l", "oll", "pll", "lockup"] as const;
export type SolveMark = (typeof SOLVE_MARKS)[number];

// Without a real mark after it, quote a literal mark line with a word joiner.
// Quote any existing joiners too so the operation is reversible.
const markLine = /(^|\n)(\u2060*)#(cross|f2l|oll|pll|lockup)$/;

export const isSolveMark = (value: unknown): value is SolveMark =>
  (SOLVE_MARKS as readonly unknown[]).includes(value);

/**
 * A solve's stored comment as the person's words and the mark. The mark is kept on the
 * comment's own last line, `#f2l` (docs/data-format.md), so it travels wherever the
 * comment already does (backup, sync, export) with no column of its own. Only a whole last
 * line that names a mark is one; anything else stays the person's text.
 */
export function readComment(raw: string | null): {
  comment: string | null;
  mark: SolveMark | null;
} {
  if (raw === null) return { comment: null, mark: null };
  const found = markLine.exec(raw);
  if (!found) return { comment: raw, mark: null };
  if (found[2]) {
    const at = found.index + (found[1]?.length ?? 0);
    return { comment: raw.slice(0, at) + raw.slice(at + 1), mark: null };
  }
  const comment = raw.slice(0, found.index);
  return {
    comment: comment === "" ? null : comment,
    mark: found[3] as SolveMark,
  };
}

/** The comment as stored: the person's words, then the mark on a line of its own. */
export function packComment(
  comment: string | null,
  mark: SolveMark | null,
): string | null {
  const words = comment === "" ? null : comment;
  if (mark === null) return words?.replace(markLine, "$1\u2060$2#$3") ?? null;
  return words === null ? `#${mark}` : `${words}\n#${mark}`;
}

/** The same mark again takes it off; another replaces it; null clears. */
export const toggleMark = (
  current: SolveMark | null | undefined,
  pressed: SolveMark | null,
): SolveMark | null => (pressed === current ? null : pressed);

/** The events solved by these stages: the 3×3, with two hands or one. */
export const marksFor = (event: EventId): boolean =>
  event === "333" || event === "333oh";

export type MarkCounts = Record<SolveMark, number>;
export type MarkedSolve = {
  startedAt: number;
  mark?: SolveMark | null | undefined;
};

/**
 * How many solves started in [from, to) carry each mark. The span is the caller's: a local
 * day or a week from its Monday, in epoch milliseconds.
 */
export function marksOn(
  solves: Iterable<MarkedSolve>,
  from: number,
  to: number,
): MarkCounts {
  const counts: MarkCounts = { cross: 0, f2l: 0, oll: 0, pll: 0, lockup: 0 };
  for (const solve of solves)
    if (solve.mark && solve.startedAt >= from && solve.startedAt < to)
      counts[solve.mark]++;
  return counts;
}

/** The marks met, the most first; equal counts keep the order of a solve. */
export function markOrder(counts: MarkCounts): [SolveMark, number][] {
  return SOLVE_MARKS.map((mark): [SolveMark, number] => [mark, counts[mark]])
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);
}
