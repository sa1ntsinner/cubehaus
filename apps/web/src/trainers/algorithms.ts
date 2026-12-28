import { antiAlg, cllOf, type TrainerCaseData } from "@cubehaus/algs/trainer";
import type { Store } from "@cubehaus/storage";
import { readAlgChoices } from "../db/alg-choices";
import { ownEntries } from "../db/personal-algs";
import { learntChoices } from "../learnt-choices";
import { readOwn } from "../paste/paste-client";
import type { OwnAlg } from "../paste/paste-work";
import {
  isGrouped,
  loadGroupedSet,
  loadPlainSet,
} from "../screens/grouped-sets";
import type { AlgChoices, TrainSet } from "../train-state";

/** The cases with the person's own algorithms after their shipped ones. */
export function withOwn(
  cases: readonly TrainerCaseData[],
  own: readonly OwnAlg[],
): readonly TrainerCaseData[] {
  if (!own.length) return cases;
  return cases.map((c) => {
    // Anti-CLL plays the person's own CLL algorithms too.
    const cll = cllOf(c);
    if (cll) {
      const played = own
        .filter((a) => a.caseId === cll)
        .map(antiAlg)
        .filter((a) => !c.algs.some((b) => b.moves === a.moves));
      return played.length ? { ...c, algs: [...c.algs, ...played] } : c;
    }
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

/** The stored additions a set's cases take: its own, or CLL's for Anti-CLL. */
export const ownOf = (set: string) => (row: { set: string }) =>
  row.set === (set === "two-anti" ? "two-cll" : set);

/**
 * The algorithms a person chose, as a set's cases read them. Anti-CLL follows CLL, so a CLL
 * algorithm somebody learnt before CLL's default changed counts there as their choice.
 */
export async function choicesFor(
  set: TrainSet,
  stored: Store["settings"] | null,
  trainer: Store["trainer"],
): Promise<AlgChoices> {
  const choices = stored ? await readAlgChoices(stored) : {};
  return set === "two-anti"
    ? learntChoices(choices, "two-cll", await trainer.attempts("two-cll"))
    : choices;
}

/** A set whole, with its algorithms: one that comes a group at a time, all its groups. */
async function wholeSet(set: TrainSet): Promise<readonly TrainerCaseData[]> {
  if (!isGrouped(set)) return loadPlainSet(set);
  const { groups, loadGroup } = await loadGroupedSet(set);
  return (await Promise.all(groups.map((g) => loadGroup(g.id)))).flat();
}

/** Every exercise has the choices the case's own page has, pasted algorithms included. */
export async function practiceSet(
  set: TrainSet,
  stored: Store["settings"] | null,
) {
  const [list, own] = await Promise.all([
    wholeSet(set),
    stored
      ? ownEntries(stored)
          .then((all) => readOwn(all.filter(ownOf(set))))
          .catch(() => [])
      : [],
  ]);
  return withOwn(list, own);
}
