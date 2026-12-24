import { loadSecondBlockPairs, loadVls } from "@cubehaus/algs/more";
import {
  acrossArrow,
  cllPicture,
  loadTrainerSet,
  type SetId,
  startOf,
  type TrainerCaseData,
  yFoldOf,
} from "@cubehaus/algs/trainer";
import { expect, test } from "vitest";
import { ROUTE_SETS } from "../learn/sets";
import type { TrainSet } from "../train-state";
import { stickersAt } from "./case-picture";
import { loadGroupedSet } from "./grouped-sets";
import { SET_PICTURES } from "./set-pictures";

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
  // One-handed sets have cases of their own besides the hollow side, and Anti-CLL's arrow tells it from
  // EG-2, whose cases are its own; the stickers do all the rest.
  const drawn = (set: TrainSet) => {
    const stickers = SET_PICTURES[set]?.[1] ?? "";
    const arrow = set === "two-anti" && acrossArrow(stickers);
    return `${stickers}${arrow ? ` ${arrow.from}-${arrow.to}` : ""}`;
  };
  const seen = ROUTE_SETS.map(drawn);
  expect(new Set(seen).size).toBe(seen.length);
  expect(SET_PICTURES["two-anti"]?.[1]).toBe(SET_PICTURES["two-diag"]?.[1]);
});

test("Anti-CLL's arrow joins the corners whose swap makes the CLL case", async () => {
  // The picture's own state with those two pieces, and the bottom's two, changed over.
  const marked = await caseOf("two-anti", SET_PICTURES["two-anti"]?.[0] ?? "");
  const stickers = SET_PICTURES["two-anti"]?.[1] ?? "";
  const arrow = acrossArrow(stickers);
  expect(arrow).toMatchObject({ from: 0, to: 8, both: true });
  // The back left and the front right corner's stickers trade; the others stay. The model
  // swaps the other pair, which is the same case with opposite colours for each other.
  const cll = [...cllPicture(marked)]
    .map((x) => ({ F: "B", B: "F", R: "L", L: "R" })[x] ?? x)
    .join("");
  const kept = [1, 2, 4, 7, 8, 11];
  const read = (p: string, at: readonly number[]) =>
    at.map((i) => p[i]).join("");
  expect(read(cll, kept)).toBe(read(stickers, kept));
  expect(read(cll, [0, 9, 10])).toBe(read(stickers, [3, 5, 6]));
  expect(read(cll, [3, 5, 6])).toBe(read(stickers, [0, 9, 10]));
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
