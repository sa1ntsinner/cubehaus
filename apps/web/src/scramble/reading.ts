import type { EventId } from "@cubehaus/core";
import { moveRows } from "./picture";

/**
 * A long scramble read part by part (DESIGN.md section 18a). On an upright phone a 4×4 and
 * a Square-1 take up to five lines, a 5×5 six or seven, a 6×6 up to nine, a 7×7 up to
 * twelve, a megaminx seven. From six lines (five on a screen wider than tall, where a line
 * is longer) the eye loses its place between a glance at the cube and the next move, and
 * the timer offers the reading view.
 */
export const readFromLines = (upright: boolean): number => (upright ? 6 : 5);

/** Moves to a row: five, so a row is read at a glance and the eye counts its place. */
const ROW = 5;
/** A megaminx's line by its pairs: three R and D pairs, then two and the U. */
const MINX_ROW = 6;

/** A part: its rows of moves, and the number of its first move in the scramble. */
export interface ReadingPart {
  rows: string[][];
  first: number;
}

/**
 * The scramble in parts of two rows. A megaminx keeps its own lines, one a part (five
 * R and D pairs and the U that ends it, three pairs over two and the U), as its notation writes them; every other
 * puzzle runs its moves on in rows of five.
 */
export function readingParts(scramble: string, event: EventId): ReadingPart[] {
  const parts: ReadingPart[] = [];
  let first = 0;
  if (event === "minx") {
    for (const line of moveRows(scramble)) {
      if (line.length === 0) continue;
      parts.push({
        rows:
          line.length > MINX_ROW
            ? [line.slice(0, MINX_ROW), line.slice(MINX_ROW)]
            : [line],
        first,
      });
      first += line.length;
    }
    return parts;
  }
  const moves = moveRows(scramble).flat();
  for (let at = 0; at < moves.length; at += 2 * ROW) {
    const part = moves.slice(at, at + 2 * ROW);
    parts.push({
      rows: part.length > ROW ? [part.slice(0, ROW), part.slice(ROW)] : [part],
      first: at,
    });
  }
  return parts;
}

/** The number of lines a scramble's moves stand on: their boxes' distinct tops. */
export function lineCount(tops: readonly number[]): number {
  return new Set(tops.map((top) => Math.round(top))).size;
}

/** The part to show next: one on or back, held at the ends. */
export function stepPart(at: number, by: number, count: number): number {
  return Math.min(Math.max(at + by, 0), Math.max(count - 1, 0));
}
