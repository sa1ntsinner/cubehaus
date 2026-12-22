import { cubeState } from "@cubehaus/cube";
import { SLOTS } from "@cubehaus/cube/pieces";
import {
  lastLayerIds,
  solvedLastLayer,
} from "@cubehaus/scramble/last-layer-state";
import { expect, it } from "vitest";
import {
  classify,
  type Entry,
  layerKey,
  loadBase,
  loadLayer,
  readLastLayer,
  readPair,
} from "./base";
import { inverse, pairSets } from "./pair-state";

function writings(entry: Entry) {
  return new Set([
    entry.preferred,
    ...entry.families.flatMap((f) =>
      f.variants.flatMap((v) => [
        v.moves,
        ...(v.aliases ?? []).map((a) => a.moves),
      ]),
    ),
  ]);
}
const start = (moves: string) =>
  cubeState(3, inverse(moves.replaceAll("2'", "2")));

it("reads every F2L writing in its starting grip, including retired variants", async () => {
  for (const slot of SLOTS) {
    const set = pairSets[slot];
    for (const entry of (await loadBase(set)).cases) {
      for (const moves of writings(entry)) {
        const read = await readPair(start(moves), slot);
        expect(read?.id, `${set} ${moves}`).toBe(entry.id);
        expect(await classify(set, moves)).toEqual([read?.id]);
      }
    }
  }
}, 120000);

it("distinguishes the free slot of a pseudo insertion from the two protected slots", async () => {
  const state = cubeState(3, "D R U R' D'");
  expect((await readPair(state, "FR"))?.free).toEqual(["FL"]);
  expect(await readPair(state, "BL")).toBeNull();
  expect(await readPair(cubeState(3, "R"), "FR")).toBeNull();
  expect(readLastLayer(state)).toBeNull();
});

it("keeps a solved slot out of the star of a pair", async () => {
  // FL is solved here. The pair stands in BR and FR.
  const state = cubeState(3, "R U R2 U R y R F' R F R' y' R");
  const read = await readPair(state, "BL");
  expect(read?.id).toBe("f2l-back-left-open-RBDFR");
  expect(read?.free.toSorted()).toEqual(["BR", "FR"]);
  expect(read?.preferred).toBe("R' y R F' R' F R' y'");
});

it("reads every last-layer writing including one-handed sets and ZBLL", async () => {
  for (const set of [
    "oll",
    "pll",
    "coll",
    "oh-oll",
    "oh-oll-right",
    "oh-pll",
    "oh-pll-right",
    "zbll",
  ] as const) {
    const base = set === "zbll" ? await loadLayer(set) : await loadBase(set);
    for (const entry of base.cases) {
      for (const moves of writings(entry)) {
        const read = readLastLayer(
          start(moves),
          set.endsWith("-right")
            ? "oh-right"
            : set.startsWith("oh-")
              ? "oh-left"
              : "fast",
        );
        const kind = set.startsWith("oh-")
          ? set.includes("pll")
            ? "pll"
            : "oll"
          : (set as "oll" | "pll" | "coll" | "zbll");
        const id = read?.[kind];
        expect(id, `${set} ${moves}`).toBe(entry.id);
        if (set === "zbll") expect(await layerKey(set, moves)).toBe(entry.key);
        else expect(await classify(set, moves)).toEqual([id]);
      }
    }
  }
}, 120000);

it("keeps skips in the scramble catalogue while leaving the trainer case empty", () => {
  const solved = cubeState(3, "U");
  expect(readLastLayer(solved)).toEqual({
    oll: null,
    pll: null,
    coll: null,
    zbll: null,
  });
  expect(lastLayerIds(solvedLastLayer())).toMatchObject({
    oll: "oll-00000000",
    pll: "pll-01230123",
  });
});
