/**
 * The logic of the app's own menu of choices (screens/Choice.tsx, DESIGN.md section 17a):
 * where its list stands by the control that opened it, which line a typed letter finds,
 * and where the keys move. No DOM here.
 */

export type Box = { left: number; top: number; right: number; bottom: number };
export type Placement = {
  left: number;
  top: number;
  /** The most the list may be tall where it stands; it scrolls past that. */
  maxHeight: number;
  /** It stands over the control: there was no room under it. */
  above: boolean;
  /** Its right edge is the control's (a control at the right end of its row). */
  alignRight: boolean;
};

/**
 * Under the control, on the edge the control itself stands on in its row (`row`; without
 * one, the nearer side of the screen); over it when there is more
 * room there and the list does not fit under; never past the screen's margins, nor
 * under the device's own top and bottom.
 */
export function placeList(
  anchor: Box,
  list: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 8,
  gap = 4,
  /** What the device keeps at the top and the bottom (a status bar, a home line). */
  safe: { top: number; bottom: number } = { top: 0, bottom: 0 },
  row: { left: number; right: number } = { left: 0, right: viewport.width },
): Placement {
  const below = viewport.height - safe.bottom - anchor.bottom - gap - margin;
  const over = anchor.top - safe.top - gap - margin;
  const above = list.height > below && over > below;
  const room = Math.max(0, above ? over : below);
  const height = Math.min(list.height, room);
  const top = above ? anchor.top - gap - height : anchor.bottom + gap;
  const alignRight = anchor.left - row.left > row.right - anchor.right;
  const wanted = alignRight ? anchor.right - list.width : anchor.left;
  const left = Math.max(
    margin,
    Math.min(wanted, viewport.width - margin - list.width),
  );
  return { left, top, maxHeight: room, above, alignRight };
}

/**
 * The line a typed run of letters finds, or -1. One letter typed again and again walks
 * the lines that begin with it, from the line after the current one; a longer run finds
 * the first line that begins with it, the current one included. Lines that cannot be
 * chosen are passed over.
 */
export function typeAhead(
  labels: readonly string[],
  typed: string,
  from: number,
  enabled: (index: number) => boolean = () => true,
): number {
  const run = typed.toLocaleLowerCase();
  if (!run || labels.length === 0) return -1;
  const same = [...run].every((letter) => letter === run[0]);
  const query = same ? (run[0] as string) : run;
  const start = same ? from + 1 : Math.max(from, 0);
  for (let step = 0; step < labels.length; step++) {
    const index = (start + step + labels.length) % labels.length;
    if (
      enabled(index) &&
      (labels[index] as string).trim().toLocaleLowerCase().startsWith(query)
    )
      return index;
  }
  return -1;
}

export type MoveKey =
  | "ArrowDown"
  | "ArrowUp"
  | "Home"
  | "End"
  | "PageDown"
  | "PageUp";

export function isMoveKey(key: string): key is MoveKey {
  return (
    key === "ArrowDown" ||
    key === "ArrowUp" ||
    key === "Home" ||
    key === "End" ||
    key === "PageDown" ||
    key === "PageUp"
  );
}

/**
 * The line the key moves to: one step, a page, or an end, stopping at the ends (no wrap)
 * and passing over lines that cannot be chosen. The same line when there is nowhere to go.
 */
export function moveActive(
  from: number,
  key: MoveKey,
  count: number,
  enabled: (index: number) => boolean = () => true,
  page = 8,
): number {
  if (count === 0) return -1;
  const down = key === "ArrowDown" || key === "PageDown" || key === "Home";
  let target =
    key === "Home"
      ? 0
      : key === "End"
        ? count - 1
        : key === "ArrowDown"
          ? from + 1
          : key === "ArrowUp"
            ? from - 1
            : key === "PageDown"
              ? from + page
              : from - page;
  target = Math.max(0, Math.min(count - 1, target));
  // The nearest line that can be chosen, on in the key's direction, else back.
  for (let index = target; index >= 0 && index < count; index += down ? 1 : -1)
    if (enabled(index)) return index;
  for (let index = target; index >= 0 && index < count; index += down ? -1 : 1)
    if (enabled(index) && (down ? index > from : index < from)) return index;
  return from;
}
