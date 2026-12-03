/**
 * When each move of a reconstruction is made in a replay (DESIGN.md section 8a). A solve
 * records its time and, sometimes, the time of each part; it does not record when each
 * move was made. So the moves are spread evenly: over each part's own time when the
 * parts are timed and match the lines, otherwise over the whole solve. Nothing finer is
 * invented. Nothing here knows of the DOM.
 */

/** The speeds on offer; 1 is the solve's own time. */
export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];
/** A turn of the whole cube made in inspection is shown for this long, before the clock. */
export const LEAD_MS = 320;
/** A move's time when the solve has none. */
const UNTIMED_MS = 260;

export interface ReplayPlan {
  /**
   * When each move begins, in ms on the solve's own clock; one more at the end for when
   * the last is done. The rotations made in inspection begin before zero.
   */
  starts: readonly number[];
  /** The solve's time: the clock runs from the first of `starts` to this. */
  totalMs: number;
}

const rotation = (move: string) => /^[xyz]/.test(move);

/**
 * `lineMs` is each line's time when the solve's parts match its lines (the last line of
 * a part carries the part's time, the others nothing), as the editor shows them.
 */
export function replayPlan(
  moves: readonly string[],
  lines: readonly { from: number; to: number }[],
  timeMs: number,
  lineMs: readonly (number | null)[] = [],
): ReplayPlan {
  const count = moves.length;
  let lead = moves.findIndex((move) => !rotation(move));
  // Nothing but rotations: they are the solve, such as it is.
  if (lead < 0) lead = 0;
  const timed = count - lead;
  const totalMs = timeMs > 0 ? timeMs : timed * UNTIMED_MS;
  const starts: number[] = [];
  for (let index = 0; index < lead; index++)
    starts.push(-(lead - index) * LEAD_MS);

  // The parts: runs of lines ending on a line with a time.
  const parts: { moves: number; ms: number }[] = [];
  let open = 0;
  let whole = 0;
  for (const [index, line] of lines.entries()) {
    open += Math.max(0, line.to - Math.max(line.from, lead));
    const ms = lineMs[index];
    if (ms == null) continue;
    if (open > 0) parts.push({ moves: open, ms });
    whole += ms;
    open = 0;
  }
  const byParts =
    parts.length > 1 &&
    open === 0 &&
    whole > 0 &&
    parts.reduce((sum, part) => sum + part.moves, 0) === timed;
  if (byParts) {
    // The parts' times are kept in proportion and end on the solve's time.
    const scale = totalMs / whole;
    let begun = 0;
    for (const part of parts) {
      const each = (part.ms * scale) / part.moves;
      for (let move = 0; move < part.moves; move++)
        starts.push(begun + move * each);
      begun += part.ms * scale;
    }
  } else {
    for (let index = 0; index < timed; index++)
      starts.push((index * totalMs) / timed);
  }
  starts.push(totalMs);
  return { starts, totalMs };
}

/**
 * How many moves have been made when the clock stands at `at`. A move is made once the
 * clock is past its start: at its start exactly it is still to come, so the clock put at
 * `starts[k]` (where the editor puts it for a cube stepped to k moves) says k. Counted
 * from the start's own moment, a step forward from the scramble left the clock at 0.00
 * and the next at the move before (2026-12-03, in the iPhone app).
 */
export function madeAt(plan: ReplayPlan, at: number): number {
  const moves = plan.starts.length - 1;
  if (at >= plan.totalMs) return moves;
  let low = 0;
  let high = moves;
  // The first move that begins at or after `at`.
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((plan.starts[middle] as number) < at) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The time move `index` has to itself, in ms of the solve. */
export function slotOf(plan: ReplayPlan, index: number): number {
  const from = plan.starts[index];
  const to = plan.starts[index + 1];
  return from === undefined || to === undefined ? 0 : Math.max(0, to - from);
}
