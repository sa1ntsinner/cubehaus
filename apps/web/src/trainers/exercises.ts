import { type MenuId, visibleMenus } from "../menu-visibility";
import type { TrainSet } from "../train-state";
import { isF2lSet, moreChoices, waysFor } from "./cube-sets";
import {
  F2L_STAGES,
  parseTrainersRoute,
  stageOf,
  tabOf,
  trainerIds,
} from "./route";
import type { TrainerId, TrainerWords } from "./words";

/**
 * The exercises of each stage, named once (DESIGN.md section 14c): the Practice page
 * lists them all, and an exercise's own screen lists its stage's in the one plate of its
 * header. The guide is the last line of the plate. No React here.
 */
export type Exercise = { id: string; route: string; name: string };

/** The stages in the order of a solve, those the person hid left out. */
export const stagesOf = (hidden: readonly MenuId[], current?: TrainerId) =>
  visibleMenus(trainerIds, hidden, current);

const setExercise = (set: TrainSet, t: TrainerWords): Exercise => ({
  id: set,
  route: `#/trainers/${set}/practice`,
  name: t.sets.short[set] ?? set.toUpperCase(),
});

export function exercisesOf(
  tab: TrainerId,
  t: TrainerWords,
  hidden: readonly MenuId[] = [],
  current?: TrainSet | null,
): Exercise[] {
  if (tab === "cross")
    return [
      {
        id: "cross",
        route: "#/trainers/cross/practice/cross",
        name: t.c.modes.cross,
      },
      {
        id: "pair",
        route: "#/trainers/cross/practice/pair",
        name: t.c.modes.pair,
      },
      {
        id: "xcross",
        route: "#/trainers/xcross/practice",
        name: t.f2l.stages.xcross,
      },
    ];
  if (tab === "f2l")
    return [
      // A slot's own set on the real cube, while it is the one open: not Any slot.
      ...(current && isF2lSet(current)
        ? [
            {
              id: "cube",
              route: `#/trainers/${current}/practice`,
              name: t.way.cube,
            },
          ]
        : []),
      ...F2L_STAGES.map((stage) => ({
        id: stage,
        route:
          stage === "track"
            ? "#/trainers/pair/practice"
            : `#/trainers/f2l/practice/${stage}`,
        name: t.f2l.stages[stage],
      })),
    ];
  if (tab === "pll" || tab === "oll")
    return waysFor(tab).map((way) => ({
      id: way,
      route: `#/trainers/${tab}/practice/${way}`,
      name: t.way[way],
    }));
  if (tab === "more")
    return moreChoices(hidden, current).map((set) => setExercise(set, t));
  return [{ id: "slow", route: "#/trainers/slow/practice", name: t.tabs.slow }];
}

/** A stage's name where it stands over its exercises or before one of them. */
export const stageName = (tab: TrainerId, t: TrainerWords) =>
  tab === "more" ? t.moreSets : t.tabs[tab];

/** The one line that names a practice address: the stage, then the exercise. */
export function exerciseName(route: string, t: TrainerWords): string {
  const parsed = parseTrainersRoute(route);
  const tab = tabOf(parsed.id);
  if (tab === "more")
    return parsed.set ? setExercise(parsed.set, t).name : t.moreSets;
  if (tab === "slow") return t.tabs.slow;
  // A slot's own set on the real cube, as every other set is met.
  if (tab === "f2l" && parsed.set) return `${t.tabs.f2l} · ${t.way.cube}`;
  const id =
    tab === "cross"
      ? parsed.id === "xcross"
        ? "xcross"
        : (parsed.group ?? "cross")
      : tab === "f2l"
        ? stageOf(parsed)
        : parsed.way;
  const found = exercisesOf(tab, t).find((each) => each.id === id);
  if (!found) return t.tabs[tab];
  return tab === "cross" ? found.name : `${t.tabs[tab]} · ${found.name}`;
}
