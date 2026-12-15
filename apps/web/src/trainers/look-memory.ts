import { casesOf, groupOf, type PllGroup } from "@cubehaus/algs/pll-tree";
import { viewOf } from "@cubehaus/algs/recognition";
import {
  type AngleKind,
  type Level,
  levelOf,
  lookOf,
  type Memory,
  needOf,
  pickNext,
  remember,
  type Trace,
  type TrainerCaseData,
  viewItem,
} from "@cubehaus/algs/trainer";
import type { TrainerAttempt } from "@cubehaus/storage";

/**
 * Naming a case at one look, as the memory model sees it (`@cubehaus/algs` memory.ts):
 * every case at every look is one item, each answer one trace, what comes next drawn from
 * them, and the figures a person reads (how well each case and each of its angles is
 * known, and how quick) read from the same memory. Nothing is stored but the answers.
 */

/** Each case's look at each of its four angles. */
export type LookTable = ReadonlyMap<string, readonly number[]>;

export function lookTable(
  cases: readonly TrainerCaseData[],
  kind: AngleKind,
): LookTable {
  return new Map(
    cases.map((c) => [c.id, [0, 1, 2, 3].map((a) => lookOf(c, a, kind))]),
  );
}

/** The answers as the model reads them, oldest first; answers of cases not in the table are left out. */
export function lookTraces(
  attempts: readonly TrainerAttempt[],
  looks: LookTable,
): Trace[] {
  return [...attempts]
    .sort((a, b) => a.at - b.at)
    .flatMap((attempt) => {
      const own = looks.get(attempt.caseId);
      if (!own) return [];
      return [
        {
          item: viewItem(attempt.caseId, own[attempt.auf & 3] ?? 0),
          at: attempt.at,
          ms: attempt.recogMs,
          wrong: attempt.missed,
        },
      ];
    });
}

/**
 * The next case and the angle to show it at: the item from the model, then, among the
 * angles that look alike, the one shown longest ago (so H and the N perms still come up
 * at all four turns). `shown` is the item on screen, in case its answer is not kept yet.
 */
export function drawView(input: {
  pool: readonly TrainerCaseData[];
  looks: LookTable;
  attempts: readonly TrainerAttempt[];
  shown: string | null;
  now: number;
  rng: () => number;
  /** A training group's items (`groupViews`): only these are drawn. */
  only?: ReadonlySet<string>;
}): { c: TrainerCaseData; angle: number } | null {
  const { pool, looks, attempts, shown, now, rng, only } = input;
  const traces = lookTraces(attempts, looks);
  const { items: memory } = remember(traces);
  const history = traces.map((trace) => trace.item);
  if (shown !== null && history.at(-1) !== shown) history.push(shown);
  const items = pool
    .flatMap((c) =>
      [...new Set(looks.get(c.id) ?? [0])].map((look) => viewItem(c.id, look)),
    )
    .filter((item) => !only || only.has(item));
  const item = pickNext({ items, memory, history, now, rng });
  if (item === null) return null;
  const at = item.lastIndexOf("@");
  const caseId = item.slice(0, at);
  const look = Number(item.slice(at + 1));
  const c = pool.find((each) => each.id === caseId);
  if (!c) return null;
  const own = looks.get(caseId) ?? [0, 1, 2, 3];
  const angles = [0, 1, 2, 3].filter((a) => own[a] === look);
  // The angle of this look shown longest ago; never shown comes first.
  const lastAt = new Map<number, number>();
  for (const attempt of attempts)
    if (attempt.caseId === caseId)
      lastAt.set(
        attempt.auf & 3,
        Math.max(lastAt.get(attempt.auf & 3) ?? 0, attempt.at),
      );
  const oldest = Math.min(...angles.map((a) => lastAt.get(a) ?? -1));
  const ties = angles.filter((a) => (lastAt.get(a) ?? -1) === oldest);
  const angle =
    ties[Math.min(ties.length - 1, Math.floor(rng() * ties.length))];
  return { c, angle: angle ?? look };
}

/**
 * A PLL training group (`@cubehaus/algs` pll-tree.ts): the cases its views can be, in the
 * set's order (the answers offered), and its items, each case at each look whose view is
 * in the group. A look is one picture in other colours, so all its angles share a group.
 */
export function groupViews(
  cases: readonly TrainerCaseData[],
  group: PllGroup,
): { cases: TrainerCaseData[]; items: Set<string> } {
  const labels = new Set(casesOf(group));
  const own = cases.filter((c) => labels.has(c.label));
  const items = new Set<string>();
  for (const c of own)
    for (let angle = 0; angle < 4; angle++)
      if (groupOf(viewOf(c, angle)) === group)
        items.add(viewItem(c.id, lookOf(c, angle, "pll")));
  return { cases: own, items };
}

/**
 * A PLL group on the real cube: each of its cases with the angles (U turns before the
 * case, as `viewOf` counts them) whose front and right sides are the group's. A case
 * whose every angle is another group's is not in it.
 */
export function groupAngles(
  cases: readonly TrainerCaseData[],
  group: PllGroup,
): Map<string, number[]> {
  const labels = new Set(casesOf(group));
  const found = new Map<string, number[]>();
  for (const c of cases) {
    if (!labels.has(c.label)) continue;
    const angles = [0, 1, 2, 3].filter(
      (angle) => groupOf(viewOf(c, angle)) === group,
    );
    if (angles.length > 0) found.set(c.id, angles);
  }
  return found;
}

/** One look of a case, as the results show it. */
export type LookFigure = {
  look: number;
  /** The angles that look like this. */
  angles: number[];
  view: string;
  level: Level;
  /** The median of its last right answers, or null with none. */
  ms: number | null;
  missed: number;
  seen: number;
  /** Clearly slower than the case's other angles (1.25 times their median or more). */
  slow: boolean;
};

/** One case, as the results show it. */
export type CaseFigure = {
  c: TrainerCaseData;
  /** The case's weakest look decides it: a case is as known as its worst angle. */
  level: Level;
  ms: number | null;
  looks: LookFigure[];
  /** How much it wants practice now (the most of its looks); 0 for a case never shown. */
  need: number;
};

const ORDER: readonly Level[] = ["new", "learning", "known", "automatic"];
const SLOW = 1.25;

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** A case's looks with their figures, from the memory of its items (`caseId@look`). */
export function lookFigures(
  c: TrainerCaseData,
  own: readonly number[],
  items: ReadonlyMap<string, Memory>,
  typical: number | null,
  now: number,
  kind: AngleKind,
): LookFigure[] {
  const times = new Map(
    [...new Set(own)].map((look) => {
      const memory = items.get(viewItem(c.id, look));
      return [look, memory ? median(memory.times) : null];
    }),
  );
  // An angle is slow against the case's own other angles: "Ga from the back".
  const known = [...times.values()].filter((ms): ms is number => ms !== null);
  const usual = known.length >= 2 ? median(known) : null;
  return [...new Set(own)].map((look) => {
    const memory = items.get(viewItem(c.id, look));
    const ms = times.get(look) ?? null;
    return {
      look,
      angles: [0, 1, 2, 3].filter((a) => own[a] === look),
      view: viewOf(c, look, 0, kind === "oll"),
      level: levelOf(memory, typical, now),
      ms,
      missed: memory?.lapses ?? 0,
      seen: memory?.seen ?? 0,
      slow: ms !== null && usual !== null && ms >= usual * SLOW,
    };
  });
}

/**
 * Every case of the pool with its looks, the one that most wants practice first; cases
 * never shown last, in the set's order. `typical` is the person's typical time.
 */
export function caseBoard(input: {
  pool: readonly TrainerCaseData[];
  looks: LookTable;
  attempts: readonly TrainerAttempt[];
  kind: AngleKind;
  now: number;
}): { cases: CaseFigure[]; typical: number | null } {
  const { pool, looks, attempts, kind, now } = input;
  const { items, typical } = remember(lookTraces(attempts, looks));
  const cases = pool.map((c, order) => {
    const own = looks.get(c.id) ?? [0, 1, 2, 3];
    const figures = lookFigures(c, own, items, typical, now, kind);
    const seen = figures.filter((f) => f.seen > 0);
    // A case is as known as its weakest angle; an angle not met yet keeps it learning.
    const level = seen.length
      ? (ORDER[
          Math.min(
            ...seen.map((f) => ORDER.indexOf(f.level)),
            seen.length < figures.length ? 1 : 3,
          )
        ] as Level)
      : "new";
    const all = seen.flatMap(
      (f) => items.get(viewItem(c.id, f.look))?.times ?? [],
    );
    const need = Math.max(
      0,
      ...seen.map(
        (f) =>
          needOf(items.get(viewItem(c.id, f.look)) as Memory, now) +
          (f.slow ? 1 : 0),
      ),
    );
    return { c, level, ms: median(all), looks: figures, need, order };
  });
  return {
    typical,
    cases: cases
      .sort(
        (x, y) =>
          Number(y.need > 0) - Number(x.need > 0) ||
          y.need - x.need ||
          x.order - y.order,
      )
      .map(({ order: _, ...rest }) => rest),
  };
}
