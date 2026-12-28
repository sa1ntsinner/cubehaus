/**
 * Where the cards of a session stand (DESIGN.md section 8, *Past solves*): rows of a few
 * columns, newest first, each day starting a row of its own under its date. The place of
 * any card follows from the days alone, so a session of thousands is laid out whole while
 * only the cards in view are built.
 */
export interface CardDay {
  /** The day's newest solve, counted from the newest of the session. */
  first: number;
  /** A moment of that day. */
  at: number;
}

export interface CardPlan {
  height: number;
  /** Each day's date line, by the top it stands at. */
  days: readonly (CardDay & { top: number; count: number })[];
  spot(index: number): { column: number; top: number };
  /** The cards whose rows meet the band, last exclusive. */
  between(top: number, bottom: number): { first: number; last: number };
  /** The card one row up (-1) or down (1), in the same column or the row's last. */
  beside(index: number, rows: -1 | 1): number;
}

export function planCards({
  count,
  days,
  columns,
  pitch,
  label,
}: {
  count: number;
  /** None: one run of cards with no dates. */
  days: readonly CardDay[];
  columns: number;
  /** From a row's top to the next one's. */
  pitch: number;
  /** The height a date takes over its first row. */
  label: number;
}): CardPlan {
  const head = days.length > 0 ? label : 0;
  const starts = days.length > 0 ? days : [{ first: 0, at: 0 }];
  let height = 0;
  const groups = starts.map((day, index) => {
    const cards = (starts[index + 1]?.first ?? count) - day.first;
    const top = height;
    height += head + Math.ceil(cards / columns) * pitch;
    return { ...day, count: cards, top };
  });
  type Group = (typeof groups)[number];

  /** The last group that `before` holds for; the groups stand in order. */
  function last(before: (group: Group) => boolean): Group {
    let low = 0;
    let high = groups.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >>> 1;
      if (before(groups[middle] as Group)) low = middle;
      else high = middle - 1;
    }
    return groups[low] as Group;
  }

  /** The first card of the row at `y`, or of the first row under it. */
  function rowAt(group: Group, y: number): number {
    const row = Math.floor((y - group.top - head) / pitch);
    return Math.min(group.count, Math.max(0, row) * columns);
  }

  return {
    height,
    days: days.length > 0 ? groups : [],
    spot(index) {
      const group = last(({ first }) => first <= index);
      const at = index - group.first;
      return {
        column: at % columns,
        top: group.top + head + Math.floor(at / columns) * pitch,
      };
    },
    between(top, bottom) {
      if (count <= 0) return { first: 0, last: 0 };
      const from = last((group) => group.top <= top);
      const to = last((group) => group.top <= bottom);
      return {
        first: Math.min(count, from.first + rowAt(from, top)),
        last: Math.min(
          count,
          to.first + Math.min(to.count, rowAt(to, bottom) + columns),
        ),
      };
    },
    beside(index, rows) {
      const group = last(({ first }) => first <= index);
      const at = index - group.first;
      const column = at % columns;
      const row = Math.floor(at / columns) + rows;
      const end = Math.ceil(group.count / columns) - 1;
      if (row >= 0 && row <= end)
        return group.first + Math.min(group.count - 1, row * columns + column);
      const next = groups[groups.indexOf(group) + rows];
      if (!next) return index;
      const line = rows > 0 ? 0 : Math.ceil(next.count / columns) - 1;
      return next.first + Math.min(next.count - 1, line * columns + column);
    },
  };
}

/** The least width of a card in a wide list, and the space between two. */
export const CARD_MIN = 108;
export const CARD_GAP = 8;

/** Three at least, on the narrowest phone too; more where the list is wider. */
export function columnsFor(width: number): number {
  return Math.max(3, Math.floor((width + CARD_GAP) / (CARD_MIN + CARD_GAP)));
}
