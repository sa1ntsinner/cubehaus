import { familyId } from "./family";

/** The most rows a case shows before the rest is asked for. */
export const ROWS = 6;

type Row<A> = {
  alg: A;
  /** Another grip of the family that starts above it. */
  grip: boolean;
};

const known = new Map<string, string>();
/** Algorithms that differ in the hold alone are one family (packages/algs, family.ts). */
function familyOf(caseId: string, moves: string): string {
  const key = `${caseId}/${moves}`;
  let id = known.get(key);
  if (id === undefined) {
    id = familyId(moves, { id: caseId, families: [] } as unknown as Parameters<
      typeof familyId
    >[1]);
    known.set(key, id);
  }
  return id;
}

/**
 * A case's algorithms as its page lists them. Folded: the default, the person's own (the
 * chosen one and those pasted) and the first writing of the next families, six rows
 * together; an own one is never left out. Open: every algorithm, each family's other grips
 * right under its first. A writing people do not use (`odd`) is folded away unless it is
 * one of those named: fewer rows are better. A case of six or fewer is one plain list.
 */
export function algRows<A extends { moves: string; odd?: true }>(
  caseId: string,
  algs: readonly A[],
  chosen: A,
  own: (alg: A) => boolean,
): { folded: Row<A>[]; all: Row<A>[] } {
  const every = algs.includes(chosen) ? algs : [...algs, chosen];
  const plain = every.map((alg) => ({ alg, grip: false }));
  const shown = (alg: A) =>
    !alg.odd || alg === every[0] || alg === chosen || own(alg);
  if (every.length <= ROWS)
    return { folded: plain.filter((row) => shown(row.alg)), all: plain };

  const families = new Map<string, A[]>();
  for (const alg of every) {
    const id = familyOf(caseId, alg.moves);
    const family = families.get(id);
    if (family) family.push(alg);
    else families.set(id, [alg]);
  }
  const all = [...families.values()].flatMap((family) =>
    family.map((alg, i) => ({ alg, grip: i > 0 })),
  );
  const [first, ...next] = [...families.values()]
    .flatMap((family) => family.find(shown) ?? [])
    .filter((alg) => alg === every[0] || !own(alg)) as [A, ...A[]];
  // The one in use stands right under the default, so it is on the first screen.
  const mine = [
    ...(chosen === first ? [] : [chosen]),
    ...every.filter((alg) => alg !== first && alg !== chosen && own(alg)),
  ];
  const rest = next
    .filter((alg) => !mine.includes(alg))
    .slice(0, Math.max(0, ROWS - 1 - mine.length));
  const folded = [first, ...mine, ...rest].map((alg) => ({ alg, grip: false }));
  return { folded, all };
}
