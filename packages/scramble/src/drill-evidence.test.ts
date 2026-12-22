import { drillEvidence } from "@cubehaus/core";
import { expect, test } from "vitest";
import { F2L_CASES } from "./f2l";
import { lastLayerCases, llCasesOf } from "./last-layer-cases";
import {
  generateTraining,
  type TrainingBase,
  type TrainingLL,
} from "./training";

/** A small seeded generator, so a failure repeats. */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

test("the scrambles of the timer's drills are told from their state", async () => {
  const { oll, pll } = lastLayerCases();
  const rng = seeded(7);
  const requests: [TrainingBase | TrainingLL, ("drill" | "cross")[]][] = [
    [{ kind: "pll", caseIds: pll.map(({ id }) => id) }, ["drill"]],
    [{ kind: "oll", caseIds: oll.map(({ id }) => id) }, ["drill"]],
    [
      {
        kind: "ll",
        caseIds: oll.slice(0, 6).flatMap(({ id }) => llCasesOf(id)),
      },
      ["drill"],
    ],
    [{ kind: "f2l", caseIds: F2L_CASES.map(({ id }) => id) }, ["drill"]],
    [{ kind: "edges-only" }, ["drill"]],
    [{ kind: "corners-only" }, ["drill"]],
    [{ kind: "two-gen" }, ["drill"]],
    [{ kind: "easy-xcross", face: "F", length: 0 }, ["drill"]],
    // Now and then a pair comes home with the cross.
    [{ kind: "cross-solved", face: "L" }, ["cross", "drill"]],
  ];
  for (const [request, says] of requests)
    for (let i = 0; i < 12; i++) {
      const { scramble } = await generateTraining(request, rng);
      expect(says, `${request.kind}: ${scramble}`).toContain(
        drillEvidence(scramble),
      );
    }
}, 60_000);

test("long random scrambles say nothing", () => {
  const rng = seeded(11);
  const faces = ["U", "L", "F", "R", "B", "D"];
  const found = { drill: 0, cross: 0 };
  for (let n = 0; n < 20_000; n++) {
    const turns: string[] = [];
    let last = "";
    while (turns.length < 25) {
      const face = faces[Math.floor(rng() * 6)] as string;
      if (face === last) continue;
      last = face;
      turns.push(face + ["", "2", "'"][Math.floor(rng() * 3)]);
    }
    const says = drillEvidence(turns.join(" "));
    if (says) found[says]++;
  }
  expect(found.drill).toBe(0);
  // One in some thirty thousand has a cross home on one of its faces.
  expect(found.cross).toBeLessThan(6);
}, 60_000);
