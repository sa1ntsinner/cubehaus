import {
  loadTrainerSet,
  type SetId,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";
import type { Store } from "@cubehaus/storage";
import { ownEntries } from "../db/personal-algs";
import { readOwn } from "../paste/paste-client";
import type { OwnAlg } from "../paste/paste-work";

/** The cases with the person's own algorithms after their shipped ones. */
export function withOwn(
  cases: readonly TrainerCaseData[],
  own: readonly OwnAlg[],
): readonly TrainerCaseData[] {
  if (!own.length) return cases;
  return cases.map((c) => {
    // An OLLCP case listed before its group's algorithms came: nothing to add to yet.
    if (!c.algs.length) return c;
    const mine = own.filter(
      (a) => a.caseId === c.id && !c.algs.some((b) => b.moves === a.moves),
    );
    return mine.length
      ? {
          ...c,
          algs: [
            ...c.algs,
            ...mine.map(({ moves, auf, metrics }) => ({ moves, auf, metrics })),
          ],
        }
      : c;
  });
}

/** Give every drill the same choices as Learn, including pasted algorithms. */
export async function practiceSet(
  set: SetId,
  stored: Store["settings"] | null,
) {
  const [list, own] = await Promise.all([
    loadTrainerSet(set),
    stored
      ? ownEntries(stored)
          .then((all) => readOwn(all.filter((row) => row.set === set)))
          .catch(() => [])
      : [],
  ]);
  return withOwn(list, own);
}
