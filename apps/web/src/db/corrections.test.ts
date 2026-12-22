import type { Correction } from "@cubehaus/coach";
import { expect, it } from "vitest";
import {
  addCorrection,
  readCorrections,
  removeCorrection,
} from "./corrections";

function settings(first?: string) {
  let kept = first ?? null;
  return {
    get: async () => kept,
    set: async (_: string, value: string) => {
      kept = value;
    },
  } as unknown as Parameters<typeof readCorrections>[0];
}
const oll: Correction = {
  kind: "oll",
  observed: "R U",
  played: "R U",
  moves: "R U",
  caseId: "oll-1",
};

it("keeps one word for each step read, and takes it back", async () => {
  const store = settings();
  await Promise.all([
    addCorrection(store, oll),
    addCorrection(store, { ...oll, kind: "pll" }),
    addCorrection(store, { ...oll, caseId: "oll-2" }),
  ]);
  expect((await readCorrections(store)).map((c) => [c.kind, c.caseId])).toEqual(
    [
      ["pll", "oll-1"],
      ["oll", "oll-2"],
    ],
  );
  await removeCorrection(store, oll);
  expect((await readCorrections(store)).map((c) => c.kind)).toEqual(["pll"]);
});

it("passes over what it cannot read", async () => {
  expect(await readCorrections(settings("{"))).toEqual([]);
  expect(
    await readCorrections(settings(JSON.stringify([null, {}, oll]))),
  ).toEqual([oll]);
});
