import type { ReadMatch, ReadRow } from "./paste-work";

/**
 * The paste screen's rows, sorted (pure, so it is tested without a worker): each pasted
 * line as one row under the set it belongs to, the lines that are no case after them.
 */

/** The case a line is shown as, where it reads as several (a PLL is a ZBLL and a 2×2 CLL too). */
export function shownMatch(
  row: ReadRow,
  order: readonly string[],
  target?: { set: string; caseId: string } | null,
  moved?: ReadonlyMap<number, Place>,
): ReadMatch | null {
  if (row.status !== "recognised" || !row.matches.length) return null;
  const to = moved?.get(row.line);
  const there =
    to && row.matches.find((m) => m.set === to.set && m.caseId === to.caseId);
  if (there) return there;
  const place = (set: string) => {
    const at = order.indexOf(set);
    return at < 0 ? order.length : at;
  };
  const score = (m: ReadMatch) =>
    target && m.set === target.set && m.caseId === target.caseId
      ? -2
      : target && m.set === target.set
        ? -1
        : place(m.set);
  return [...row.matches].sort(
    (a, b) => score(a) - score(b) || a.rank - b.rank,
  )[0] as ReadMatch;
}

export type Shown = {
  row: ReadRow;
  match: ReadMatch | null;
  /** The line of the same algorithm higher up, for a line pasted twice. */
  repeatOf: number | null;
};
export type Group = { set: string; shown: Shown[] };
/** The group of lines that are no case: unknown algorithms and lines that are not moves. */
export const OTHER = "other";

export function groupRows(
  rows: readonly ReadRow[],
  order: readonly string[],
  target?: { set: string; caseId: string } | null,
  moved?: ReadonlyMap<number, Place>,
): Group[] {
  const groups = new Map<string, Shown[]>();
  const first = new Map<string, number>();
  for (const row of [...rows].sort((a, b) => a.line - b.line)) {
    const match = shownMatch(row, order, target, moved);
    // The same line read the same way, wherever the first of them was moved to.
    const same = match
      ? row.matches.map((m) => `${m.set}/${m.caseId}/${m.moves}`).join("|")
      : row.status === "unknown"
        ? `?/${row.moves}`
        : null;
    const repeatOf = same === null ? null : (first.get(same) ?? null);
    if (same !== null && repeatOf === null) first.set(same, row.line);
    const set = match?.set ?? OTHER;
    const list = groups.get(set) ?? [];
    list.push({ row, match, repeatOf });
    groups.set(set, list);
  }
  const place = (set: string) =>
    set === OTHER
      ? order.length + 2
      : set === target?.set
        ? -1
        : order.includes(set)
          ? order.indexOf(set)
          : order.length + 1;
  return [...groups]
    .map(([set, shown]) => ({ set, shown }))
    .sort((a, b) => place(a.set) - place(b.set));
}

export type Place = { set: string; caseId: string };

/**
 * A set and the sets inside it: a line that fits one fits the other too, and the trainer's
 * order shows it as the wider one (an OLLCP or COLL algorithm is also an OLL one; a CLL
 * also orients the 2×2's top; a last-slot algorithm also inserts the pair).
 */
const INSIDE: Readonly<Record<string, readonly string[]>> = {
  oll: ["coll", "ollcp"],
  "two-oll": ["two-cll"],
  f2l: ["ls-right", "ls-front"],
};

/**
 * The quiet second choices of a row: the same line in a set inside the shown one, or in
 * the set around it (to move it back). One per set, its best placed case.
 */
export function alsoOf(row: ReadRow, shown: ReadMatch | null): ReadMatch[] {
  if (!shown || row.status !== "recognised") return [];
  const near = new Set([
    ...(INSIDE[shown.set] ?? []),
    ...Object.keys(INSIDE).filter((wide) => INSIDE[wide]?.includes(shown.set)),
  ]);
  const found = new Map<string, ReadMatch>();
  for (const m of row.matches)
    if (near.has(m.set) && (found.get(m.set)?.rank ?? Infinity) > m.rank)
      found.set(m.set, m);
  return [...found.values()];
}

/**
 * A row moved to another of its sets: a main it was stops (it was another case's), and
 * it is ticked again by the same rule as at the start.
 */
export function moveRow(
  moved: ReadonlyMap<number, Place>,
  mains: ReadonlyMap<string, string>,
  picks: ReadonlySet<string>,
  s: Shown,
  to: ReadMatch,
) {
  const key = rowKey(s);
  const nextMoved = new Map(moved).set(s.row.line, {
    set: to.set,
    caseId: to.caseId,
  });
  const nextMains = new Map([...mains].filter(([, line]) => line !== key));
  const nextPicks = new Set(picks);
  nextPicks.delete(key);
  if (s.repeatOf === null && !to.known && !to.mine && addsSomething(to))
    nextPicks.add(key);
  return { moved: nextMoved, mains: nextMains, picks: nextPicks };
}

/** A line can be kept: a case's algorithm that is neither the base's nor the person's already. */
export const keepable = (s: Shown) =>
  s.match !== null && s.repeatOf === null && !s.match.known && !s.match.mine;

/** Kept unless unticked: a way the case did not have, or quicker than the person's pick. */
export const addsSomething = (m: ReadMatch) =>
  m.fresh || (m.current !== null && m.seconds < m.current - 0.005);

export const isPlace = (m: ReadMatch, place: Place) =>
  m.set === place.set && m.caseId === place.caseId;

export const rowKey = (s: Shown) => String(s.row.line);

/**
 * What is ticked from the start. Opened from one case, a line is meant for it: one that
 * solves it is ticked, quicker or not, and another case's is left to the person.
 */
export function firstPicks(
  groups: readonly Group[],
  target: Place | null = null,
): Set<string> {
  const picks = new Set<string>();
  for (const g of groups)
    for (const s of g.shown)
      if (
        keepable(s) &&
        s.match &&
        (target ? isPlace(s.match, target) : addsSomething(s.match))
      )
        picks.add(rowKey(s));
  return picks;
}

/**
 * A line made the case's main: one per case, so another line of the same case stops being
 * it. Made main, a line that can be kept is kept too.
 */
export function chooseMain(
  mains: ReadonlyMap<string, string>,
  picks: ReadonlySet<string>,
  s: Shown,
): { mains: Map<string, string>; picks: Set<string> } {
  const nextMains = new Map(mains);
  const nextPicks = new Set(picks);
  if (!s.match) return { mains: nextMains, picks: nextPicks };
  const caseKey = `${s.match.set}/${s.match.caseId}`;
  if (nextMains.get(caseKey) === rowKey(s)) nextMains.delete(caseKey);
  else {
    nextMains.set(caseKey, rowKey(s));
    if (keepable(s)) nextPicks.add(rowKey(s));
  }
  return { mains: nextMains, picks: nextPicks };
}

/** A line ticked or unticked; unticked, it stops being its case's main, which it was only as kept. */
export function togglePick(
  mains: ReadonlyMap<string, string>,
  picks: ReadonlySet<string>,
  s: Shown,
): { mains: Map<string, string>; picks: Set<string> } {
  const nextMains = new Map(mains);
  const nextPicks = new Set(picks);
  const key = rowKey(s);
  if (nextPicks.delete(key)) {
    for (const [caseKey, line] of nextMains)
      if (line === key) nextMains.delete(caseKey);
  } else if (keepable(s)) nextPicks.add(key);
  return { mains: nextMains, picks: nextPicks };
}

/** What one press of Keep saves: the ticked lines, and the case each main line sets. */
export function keepPlan(
  groups: readonly Group[],
  picks: ReadonlySet<string>,
  mains: ReadonlyMap<string, string>,
) {
  const keep: { set: ReadMatch["set"]; caseId: string; moves: string }[] = [];
  const main: { set: string; caseId: string; moves: string }[] = [];
  const mainRows = new Set(mains.values());
  for (const g of groups)
    for (const s of g.shown) {
      if (!s.match) continue;
      const { set, caseId, moves } = s.match;
      const kept = picks.has(rowKey(s)) && keepable(s);
      if (kept) keep.push({ set, caseId, moves });
      if (mainRows.has(rowKey(s)) && (kept || !keepable(s)))
        main.push({ set, caseId, moves });
    }
  return { keep, main };
}
