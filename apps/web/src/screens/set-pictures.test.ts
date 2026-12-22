import { loadSecondBlockPairs, loadVls } from "@cubehaus/algs/more";
import {
  loadTrainerSet,
  type SetId,
  startOf,
  type TrainerCaseData,
  yFoldOf,
} from "@cubehaus/algs/trainer";
import { expect, test } from "vitest";
import type { TrainSet } from "../train-state";
import { stickersAt } from "./case-picture";
import { loadGroupedSet } from "./grouped-sets";
import { SET_PICTURES } from "./set-pictures";
import { ROUTE_SETS } from "./Train";

/** A set's case with its algorithms, wherever the set keeps them. */
async function caseOf(set: TrainSet, id: string): Promise<TrainerCaseData> {
  const cases = await (async () => {
    if (set === "sb") return loadSecondBlockPairs();
    if (set === "vls") return (await loadVls()).flatMap((g) => g.cases);
    if (set === "ollcp" || set === "zbll") {
      const whole = await loadGroupedSet(set);
      return whole.loadGroup(whole.groupOf.get(id) ?? "");
    }
    return loadTrainerSet(set as SetId);
  })();
  const found = cases.find((c) => c.id === id);
  if (!found) throw new Error(`${set} has no case ${id}`);
  return found;
}

test("every set has a picture, and no two are alike", () => {
  for (const set of ROUTE_SETS) expect(SET_PICTURES[set], set).toBeDefined();
  // The hand tells one-handed sets from the others; the stickers do all the rest.
  const seen = Object.values(SET_PICTURES).map(([, stickers]) => stickers);
  expect(new Set(seen).size).toBe(seen.length);
});

test("each picture is its set's own case, as its algorithm starts", async () => {
  for (const [key, [id, stickers]] of Object.entries(SET_PICTURES)) {
    const set = key as TrainSet;
    const c = await caseOf(set, id);
    const first = c.algs[0];
    expect(first, id).toBeDefined();
    if (!first) continue;
    expect(stickersAt(set, c, startOf(first, yFoldOf(set))), id).toBe(stickers);
  }
}, 30_000);
