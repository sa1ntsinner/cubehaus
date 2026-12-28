import { familyId } from "./family";

/** The most rows a case shows before the rest is asked for. */
export const ROWS = 6;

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
 * A case's algorithms as its page lists them. Folded: the one in use, those the person
 * used before it (`had`), the default, their own and the first writing of the next families, six rows together; an own one is
 * never left out. Open: the same rows where they were, and every other algorithm after
 * them, a family's grips together. A writing people do not use (`odd`) is folded away
 * unless it is one of those named: fewer rows are better.
 */
export function algRows<A extends { moves: string; odd?: true }>(
  caseId: string,
  algs: readonly A[],
  chosen: A,
  own: (alg: A) => boolean,
  had: readonly A[] = [],
): { folded: A[]; all: A[] } {
  const first = algs[0] ?? chosen;
  const mine = [...new Set([chosen, ...had, first, ...algs.filter(own)])];
  const families = new Map<string, A[]>();
  for (const alg of algs) {
    const id = familyOf(caseId, alg.moves);
    const family = families.get(id);
    if (family) family.push(alg);
    else families.set(id, [alg]);
  }
  // Few enough to stand there all; of more, the first writing of each family.
  const next =
    algs.length <= ROWS
      ? algs.filter((alg) => !alg.odd)
      : [...families.values()].flatMap(
          (family) =>
            family.find((alg) => !alg.odd || mine.includes(alg)) ?? [],
        );
  const rest = next
    .filter((alg) => !mine.includes(alg))
    .slice(0, Math.max(0, ROWS - mine.length));
  const folded = [...mine, ...rest];
  const more = [...families.values()]
    .flat()
    .filter((alg) => !folded.includes(alg));
  return { folded, all: [...folded, ...more] };
}
