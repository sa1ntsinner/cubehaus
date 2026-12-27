/** Where a page's top row is: standing, or away over the edge, and from where that is judged. */
export type RowAt = {
  away: boolean;
  /** The last place of the page; past its ends it is the end. */
  y: number;
  /** Where the page turned round last: how far it has gone one way since. */
  turned: number;
};
export const rowStart = (y: number): RowAt => ({ away: false, y, turned: y });

/** The row's own height: within it of the top the row has nowhere to be but in its place. */
const ROW = 52;
/** So far one way is a hand's own, not its tremble. */
const MEANT = 6;

/**
 * The row after the page has moved to `y` of `end`. It goes on the way down and comes back
 * on the first way up. Past either end a phone's page swings back by itself: that is no
 * way up and no way down.
 */
export function rowAfter(was: RowAt, y: number, end: number): RowAt {
  const at = Math.min(Math.max(0, y), Math.max(0, end));
  if (at <= ROW) return { away: at > was.y && was.away, y: at, turned: at };
  if (at === was.y) return was;
  const down = at > was.y;
  // Went the other way until now: this is where it turned.
  const turned = down === was.y >= was.turned ? was.turned : was.y;
  const gone = at - turned;
  return {
    away: Math.abs(gone) < MEANT ? was.away : gone > 0,
    y: at,
    turned,
  };
}
