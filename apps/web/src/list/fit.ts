/** What the file measures of itself: its height, the gap between its parts, one line of the
 * list, the parts that always stand with the list (with their gaps), the totals' rule and
 * padding, and each total in order. */
export interface FileRoom {
  room: number;
  gap: number;
  row: number;
  fixed: number;
  totalsChrome: number;
  totals: readonly number[];
  /** How many of the totals stand whatever becomes of the list. None by default. */
  keep?: number;
}

/**
 * How much of the file fits its room (a phone at large sizes): the list keeps at least one
 * whole line, the totals give way from the last, and a room under one line shows no part of
 * the file, so nothing in it is drawn cut or runs into its neighbours. Totals that must
 * stand (`keep`) push the list out instead.
 */
export function fitFile(file: FileRoom): {
  lines: boolean;
  totals: number;
  /** The height left to the list, which shows only the whole lines it holds. */
  list: number;
} {
  if (file.row <= 0)
    return { lines: true, totals: file.totals.length, list: file.room };
  const keep = Math.min(file.keep ?? 0, file.totals.length);
  for (let count = file.totals.length; count >= keep; count--) {
    const totals =
      count === 0
        ? 0
        : file.totalsChrome +
          file.totals.slice(0, count).reduce((sum, height) => sum + height, 0) +
          file.gap;
    const list = file.room - file.fixed - totals;
    if (list + 0.5 >= file.row) return { lines: true, totals: count, list };
  }
  return { lines: false, totals: keep, list: 0 };
}

/**
 * The file of a narrow window, under the averages: a total stands wherever a line of text
 * still fits over it, and a row of cards is taller than that. `least` is the height that
 * holds both, taken from the free room above the time (`spare`), or 0 where the file has
 * it already or that room is too small. Counted for all the totals a session comes to
 * have (`most`), so the time stays where it is as they come.
 */
export function narrowFile(file: {
  room: number;
  spare: number;
  gap: number;
  fixed: number;
  /** A line of text, a row of cards and one total, px. */
  line: number;
  row: number;
  total: number;
  most: number;
}): { totals: number; least: number } {
  const chrome = file.fixed + file.gap;
  const totals = Math.min(
    file.most,
    Math.max(
      0,
      Math.floor((file.room + 0.5 - chrome - file.line) / file.total),
    ),
  );
  const least =
    (totals > 0 ? chrome + totals * file.total : file.fixed) + file.row;
  return {
    totals,
    least: least > file.room && least <= file.room + file.spare ? least : 0,
  };
}

/**
 * What each gap between the rows of a narrow window gives, px, where a row of cards still
 * lacks `lack` with all the free room taken, or nothing where that is not enough. A gap
 * keeps 7 px: the row's own space lies in it, and the averages take a press a little
 * under themselves.
 */
export function fromGaps(room: {
  lack: number;
  gap: number;
  /** How many gaps there are. */
  gaps: number;
}): number {
  if (room.lack <= 0 || room.gaps <= 0) return 0;
  const each = Math.ceil(room.lack / room.gaps);
  return room.gap - each >= 7 ? each : 0;
}
