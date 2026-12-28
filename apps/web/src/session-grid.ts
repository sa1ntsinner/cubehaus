import type { LayoutItem, Place, TopNode } from "./session-order";

/**
 * The session grid's own rules (DESIGN.md section 10, the grid): how the arrows walk the
 * tiles, where one moved by keys or a drag lands, and what a name may be.
 */

export type GridKey = "left" | "right" | "up" | "down" | "home" | "end";

/** What stands together: the sessions outside any group (null), or one group's. */
type Home = string | null;

/** The groups in order. */
export function groupIds(nodes: readonly TopNode[]): string[] {
  return nodes.flatMap((node) =>
    node.kind === "folder" ? [node.folder.id] : [],
  );
}

/** The sessions of a home as shown: those outside any group (null) or one group's. */
export function sessionIdsIn(nodes: readonly TopNode[], home: Home): string[] {
  if (home === null)
    return nodes.flatMap((node) =>
      node.kind === "session" ? [node.session.id] : [],
    );
  const host = nodes.find(
    (node) => node.kind === "folder" && node.folder.id === home,
  );
  return host?.kind === "folder" ? host.sessions.map(({ id }) => id) : [];
}

/** Where an item stands among its kind: a session's home, null for a group. */
export function parentOf(
  nodes: readonly TopNode[],
  item: LayoutItem,
): Home | undefined {
  if (item.kind === "folder")
    return groupIds(nodes).includes(item.id) ? null : undefined;
  for (const home of [null, ...groupIds(nodes)])
    if (sessionIdsIn(nodes, home).includes(item.id)) return home;
  return undefined;
}

/** The ids an item is ordered among: the groups, or the sessions of a home. */
export const amongIds = (
  nodes: readonly TopNode[],
  item: LayoutItem,
  home: Home,
) => (item.kind === "folder" ? groupIds(nodes) : sessionIdsIn(nodes, home));

/**
 * Where an item goes to stand at `index` of a home (a group: among the groups), counted
 * without the item. Null when it already stands there or cannot go there (groups do not
 * nest).
 */
export function placeAt(
  nodes: readonly TopNode[],
  item: LayoutItem,
  parent: Home,
  index: number,
): Place | null {
  if (item.kind === "folder" && parent !== null) return null;
  const ids = amongIds(nodes, item, parent);
  const others = ids.filter((id) => id !== item.id);
  const at = Math.max(0, Math.min(others.length, index));
  if (ids.indexOf(item.id) === at) return null;
  return { parent, before: others[at] ?? null };
}

/**
 * Alt with an arrow. A group goes one place among the groups. A session goes one place on
 * or back, or a row up or down, through the list as it is seen: past the end of its home
 * into the next one, past its start into the one before. Null when there is nowhere to go.
 */
export function gridMove(
  nodes: readonly TopNode[],
  item: LayoutItem,
  way: "left" | "right" | "up" | "down",
  columns = 1,
): Place | null {
  const parent = parentOf(nodes, item);
  if (parent === undefined) return null;
  const on = way === "right" || way === "down";
  const ids = amongIds(nodes, item, parent);
  const at = ids.indexOf(item.id);
  if (item.kind === "folder")
    return at + (on ? 1 : -1) < 0
      ? null
      : placeAt(nodes, item, null, at + (on ? 1 : -1));
  const cols = Math.max(1, columns);
  const row = way === "up" || way === "down";
  const target = at + (on ? 1 : -1) * (row ? cols : 1);
  const lastRow = Math.floor((ids.length - 1) / cols);
  // A shorter row under it still takes it, at its end.
  if (row && on && target >= ids.length && Math.floor(at / cols) < lastRow)
    return placeAt(nodes, item, parent, ids.length - 1);
  if (target >= 0 && target < ids.length)
    return placeAt(nodes, item, parent, target);
  const homes: Home[] = [null, ...groupIds(nodes)];
  const next = homes[homes.indexOf(parent) + (on ? 1 : -1)];
  if (next === undefined) return null;
  const there = sessionIdsIn(nodes, next);
  const column = at % cols;
  const index = on
    ? row
      ? column
      : 0
    : row
      ? Math.floor(Math.max(0, there.length - 1) / cols) * cols + column
      : there.length;
  return placeAt(nodes, item, next, index);
}

export const NAME_LIMIT = 64;

/**
 * A typed name as it is kept: trimmed, runs of spaces joined, at most 64 characters.
 * Null when nothing would change: empty (the old name stays) or the same as `before`.
 */
export function cleanName(raw: string, before?: string): string | null {
  const name = raw.replace(/\s+/g, " ").trim().slice(0, NAME_LIMIT).trim();
  if (!name || name === before) return null;
  return name;
}

export type MoveChoice =
  | { kind: "new" }
  | { kind: "folder"; id: string; name: string }
  | { kind: "out"; place: Place };

/**
 * Move to…, the way to group without a drag: a session outside any group can start one or
 * join one; one in a group can leave it or join another.
 */
export function moveTo(
  nodes: readonly TopNode[],
  item: LayoutItem,
): MoveChoice[] {
  if (item.kind !== "session") return [];
  const parent = parentOf(nodes, item);
  if (parent === undefined) return [];
  const others = nodes.flatMap((node): MoveChoice[] =>
    node.kind === "folder" && node.folder.id !== parent
      ? [{ kind: "folder", id: node.folder.id, name: node.folder.name }]
      : [],
  );
  return [
    parent === null
      ? { kind: "new" }
      : { kind: "out", place: { parent: null, before: null } },
    ...others,
  ];
}

/**
 * The tiles as they stand on screen: rows of `columns`, each group's title in a row of its
 * own over its sessions' rows.
 */
export function layoutRows(
  blocks: readonly { title?: string; keys: readonly string[] }[],
  columns: number,
): string[][] {
  const cols = Math.max(1, columns);
  return blocks.flatMap(({ title, keys }) => {
    const rows: string[][] = title === undefined ? [] : [[title]];
    for (let i = 0; i < keys.length; i += cols)
      rows.push(keys.slice(i, i + cols));
    return rows;
  });
}

/** The tile an arrow goes to in rows as laid out; an unknown key starts at the first. */
export function rowStep(
  rows: readonly (readonly string[])[],
  key: string,
  direction: GridKey,
): string | undefined {
  const flat = rows.flat();
  const index = flat.indexOf(key);
  if (index < 0) return flat[0];
  if (direction === "left") return flat[Math.max(0, index - 1)];
  if (direction === "right") return flat[Math.min(flat.length - 1, index + 1)];
  if (direction === "home") return flat[0];
  if (direction === "end") return flat.at(-1);
  const row = rows.findIndex((r) => r.includes(key));
  const col = (rows[row] as readonly string[]).indexOf(key);
  const next = rows[row + (direction === "up" ? -1 : 1)];
  if (!next) return key;
  return next[Math.min(col, next.length - 1)];
}
