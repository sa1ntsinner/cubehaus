import type { TrainerCaseData } from "@cubehaus/algs/trainer";
import type { CrossColour } from "@cubehaus/core";
import { previewFace } from "../catalogue";
import { stickersOf } from "../screens/case-picture";
import {
  isGrouped,
  loadGroupedSet,
  loadPlainSet,
} from "../screens/grouped-sets";
import type { Text } from "../text";
import { caseLabels, type TrainSet } from "../train-state";
import { pictureNow } from "./algs";
import type { Know } from "./know";
import { loadCases, type WorstCase } from "./plan";
import type { App, SetKnow } from "./read";
import { groupNameOf, ROUTE_SETS, titleOf, wallGroups } from "./sets";
import { learnWords } from "./words";
import { tried, worstNow } from "./worst";

export type WorstTile = WorstCase & {
  group: string | null;
  name: string;
  c: TrainerCaseData;
  stickers: string;
  /** F2L: the cross it is drawn on. */
  cross: CrossColour | null;
};
/** The worst cases with what the first screen draws of them. */
export async function readWorstTiles(
  app: App,
  read: ReadonlyMap<string, SetKnow>,
): Promise<WorstTile[]> {
  const worst = await worstNow(read);
  const sets = [...new Set(worst.map(({ set }) => set))];
  const loaded = new Map(
    await Promise.all(
      sets.map(
        async (set) =>
          [
            set,
            await loadCases(
              app,
              set,
              read.get(set)?.tries ?? [],
              null,
              new Set(worst.filter((c) => c.set === set).map((c) => c.id)),
            ),
            isGrouped(set) ? await loadGroupedSet(set) : null,
          ] as const,
      ),
    ).then((rows) =>
      rows.map(([set, of, index]) => [set, { of, index }] as const),
    ),
  );
  return worst.flatMap((each) => {
    const at = loaded.get(each.set);
    const c = at?.of.cases.find((one) => one.id === each.id);
    return at && c
      ? [
          {
            ...each,
            c,
            group: at.index?.groupOf.get(each.id) ?? null,
            name: at.of.labels.get(each.id) ?? c.label,
            stickers: pictureNow(each.set, c, at.of.choices),
            cross: at.of.cross,
          },
        ]
      : [];
  });
}

export type InHand = {
  set: TrainSet;
  group: string | null;
  nameIn(words: Text): string;
  cases: { c: TrainerCaseData; know: Know; stickers: string; label: string }[];
};
/** Cases the first screen has room for. */
const SHOWN = 12;

/**
 * The set a person past the path is on: of the sets begun and not through, the one tried
 * or marked last, and in it the list the last case stands in.
 */
export async function readInHand(
  _app: App,
  read: ReadonlyMap<string, SetKnow>,
): Promise<InHand | null> {
  const whole = await tried(read);
  let best: { set: TrainSet; at: number; id: string } | null = null;
  for (const set of ROUTE_SETS) {
    const mine = read.get(set);
    // F2L's slots are the path's own part, not a set beside it.
    if (!mine || set.startsWith("f2l")) continue;
    const last = mine.tries.at(-1);
    if (!last || (best && last.at <= best.at)) continue;
    const seen = new Set(mine.tries.map((each) => each.caseId));
    // Through: every case tried, or known by its results or by the person's own word.
    const all = whole.get(set) ?? [];
    if (all.every(({ id }) => seen.has(id) || mine.know.of(id) === "known"))
      continue;
    best = { set, at: last.at, id: last.caseId };
  }
  if (!best) return null;
  const { set, id } = best;
  const know = read.get(set)?.know;
  const index = isGrouped(set) ? await loadGroupedSet(set) : null;
  const group = index?.groupOf.get(id) ?? null;
  const listed = index
    ? (index.groups.find((g) => g.id === group)?.cases ?? [])
    : await loadPlainSet(set);
  // The lists of the set's own page, by the names they have there.
  const lists = (ru: boolean) =>
    wallGroups(set, listed, ru, learnWords[ru ? "ru" : "en"]);
  const list = lists(false).find((g) => g.cases.some((c) => c.id === id));
  const cases = list?.cases ?? listed;
  const at = cases.findIndex((c) => c.id === id);
  const from = Math.max(0, Math.min(at - SHOWN / 2, cases.length - SHOWN));
  const labels = caseLabels(set, listed);
  return {
    set,
    group,
    nameIn: (words) => {
      // "Learn these six first" is what the page says, not a name.
      const own =
        list?.id === "2-look"
          ? undefined
          : lists(words.language === "ru").find((g) => g.id === list?.id)?.name;
      if (own) return `${titleOf(set, words)} ${own}`;
      return group === null
        ? titleOf(set, words)
        : groupNameOf(set, group, words);
    },
    cases: cases.slice(from, from + SHOWN).map((c) => ({
      c,
      know: know?.of(c.id) ?? "new",
      stickers: previewFace(set, c) ?? stickersOf(set, c),
      label: labels.get(c.id) ?? c.label,
    })),
  };
}
