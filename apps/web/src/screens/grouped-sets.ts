import type { MoreGroup } from "@cubehaus/algs/more";
import {
  loadTrainerSet,
  pictureOf,
  type SetId,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";
import { ollcpListed, type TrainSet } from "../train-state";

/**
 * Sets too long for one list: their first list is groups, each a tile, and a group's cases
 * take its place. OLLCP by its OLL case, VLS by the top edges already up, ZBLL by the
 * corners' shape. A set's index comes when the set is first chosen, so the trainer's first
 * screen does not carry it; OLLCP's and ZBLL's algorithms come a group at a time.
 */
export type SetGroup = {
  /** Its name in the address: `27`, `ub-ul`, `pi`. */
  id: string;
  stickers: string;
  /** As listed: maybe without algorithms yet. */
  cases: readonly TrainerCaseData[];
};
export type GroupedSet = {
  set: TrainSet;
  groups: readonly SetGroup[];
  listed: readonly TrainerCaseData[];
  /** The group each case belongs to. */
  groupOf: ReadonlyMap<string, string>;
  loadGroup(id: string): Promise<readonly TrainerCaseData[]>;
};

export const isGrouped = (set: TrainSet) =>
  set === "ollcp" || set === "vls" || set === "zbll";

/** OLLCP's own module (`@cubehaus/algs/ollcp`): its index, its groups and its pictures. */
type OllcpModule = typeof import("@cubehaus/algs/ollcp");
let ollcpModule: OllcpModule | null = null;
/** OLLCP's picture of a case, once the set has been opened. */
export const ollcpStickers = (c: TrainerCaseData, turns: number) =>
  ollcpModule?.ollcpPicture(c, turns);

function grouped(
  set: TrainSet,
  groups: readonly SetGroup[],
  load: (group: SetGroup) => Promise<readonly TrainerCaseData[]>,
): GroupedSet {
  const loads = new Map<string, Promise<readonly TrainerCaseData[]>>();
  return {
    set,
    groups,
    listed: groups.flatMap((g) => g.cases),
    groupOf: new Map(groups.flatMap((g) => g.cases.map((c) => [c.id, g.id]))),
    loadGroup(id) {
      const pending = loads.get(id);
      if (pending) return pending;
      const group = groups.find((g) => g.id === id);
      if (!group) return Promise.reject(new RangeError(`No group ${id}`));
      const found = load(group).catch((error: unknown) => {
        loads.delete(id);
        throw error;
      });
      loads.set(id, found);
      return found;
    },
  };
}

export async function loadGroupedSet(set: TrainSet): Promise<GroupedSet> {
  if (set === "ollcp") {
    // The first list is the OLL set's own tiles, so its pictures are the OLL set's.
    const [module, oll] = await Promise.all([
      import("@cubehaus/algs/ollcp"),
      loadTrainerSet("oll"),
    ]);
    ollcpModule = module;
    return grouped(
      set,
      module.ollcpGroups().map((group) => {
        const tile = oll.find((c) => c.label === group.label);
        const first = group.cases[0] as (typeof group.cases)[number];
        return {
          id: String(group.oll),
          // The skip has no OLL case: its own top, every sticker up.
          stickers: tile ? pictureOf(tile) : module.ollcpPicture(first),
          cases: group.cases.map(ollcpListed),
        };
      }),
      (group) => module.loadOllcpGroup(Number(group.id)),
    );
  }
  const more = await import("@cubehaus/algs/more");
  return set === "vls"
    ? grouped(set, await more.loadVls(), async (group) => group.cases)
    : grouped(set, await more.loadZbll(), (group) =>
        more.loadZbllGroup(group as MoreGroup),
      );
}

/** A set that is one list, with its algorithms. */
export async function loadPlainSet(
  set: TrainSet,
): Promise<readonly TrainerCaseData[]> {
  if (set === "sb")
    return (await import("@cubehaus/algs/more")).loadSecondBlockPairs();
  const cases = await loadTrainerSet(set as SetId);
  // Winter Variation: every published algorithm after the shipped ones.
  return set === "ls-right"
    ? (await import("@cubehaus/algs/more")).withWinterLists(cases)
    : cases;
}

/** Every case with its algorithms: the paste screen's thumbnails and names. */
export async function loadWholeSet(
  set: TrainSet,
): Promise<readonly TrainerCaseData[]> {
  if (!isGrouped(set)) return loadPlainSet(set);
  return (await loadGroupedSet(set)).listed;
}
