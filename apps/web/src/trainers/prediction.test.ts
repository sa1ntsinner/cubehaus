import { loadTrainerSet } from "@cubehaus/algs/trainer";
import { cubeState } from "@cubehaus/cube";
import { describe, expect, it } from "vitest";
import {
  cornersOf,
  heldAlg,
  inverse,
  predictTask,
  viewOfState,
} from "./prediction";

describe("PLL prediction", () => {
  it("reads the corners of a PLL as cubers see them", async () => {
    const pll = await loadTrainerSet("pll");
    const after = (label: string) => {
      const c = pll.find((each) => each.label === label);
      if (!c) throw new Error(label);
      return cornersOf(cubeState(3, heldAlg(inverse(c.algs[0]?.moves ?? ""))));
    };
    for (const label of ["Ua", "Ub", "H", "Z"])
      expect(after(label)).toBe("solved");
    for (const label of [
      "Aa",
      "Ab",
      "T",
      "Ja",
      "Jb",
      "Ra",
      "Rb",
      "F",
      "Ga",
      "Gb",
      "Gc",
      "Gd",
    ])
      expect(after(label), label).toBe("lights");
    for (const label of ["E", "Na", "Nb", "V", "Y"])
      expect(after(label), label).toBe("none");
  });

  it("draws the top as the side view reads it", () => {
    // R from solved: the top's right column shows the front's colour, the right's row
    // stays the right's, the front's row keeps its colour but its last sticker is D's.
    const view = viewOfState(cubeState(3, "R"));
    expect(view.slice(0, 9)).toBe("UUFUUFUUF");
    expect(view.slice(9, 12)).toBe("FFD");
    expect(view.slice(12, 15)).toBe("RRR");
  });

  it("every OCLL case and its person's moves lead to the PLL the answer names", async () => {
    const [oll, pll] = await Promise.all([
      loadTrainerSet("oll"),
      loadTrainerSet("pll"),
    ]);
    const cases = oll.filter((c) => c.group === "cross");
    expect(cases.length).toBe(7);
    for (const c of cases)
      for (const alg of c.algs)
        for (const p of pll)
          for (const turns of [0, 1, 2, 3]) {
            const pllMoves = p.algs[0]?.moves ?? "";
            const task = predictTask(alg.moves, pllMoves, turns);
            // The person's moves from the picture: the top all one colour, and the
            // corners as the answer says.
            const before = heldAlg(
              `${heldAlg(`${heldAlg(inverse(pllMoves))} ${["", "U", "U2", "U'"][turns]}`)} ${inverse(alg.moves)}`,
            );
            const done = cubeState(3, heldAlg(`${before} ${alg.moves}`));
            expect(done.U.join(""), `${c.label} ${alg.moves} ${p.label}`).toBe(
              "UUUUUUUUU",
            );
            expect(cornersOf(done)).toBe(task.answer);
            expect(viewOfState(cubeState(3, before))).toBe(task.view);
            // Before it, the top is the OLL case: edges up, corners not all up.
            expect([1, 3, 5, 7].every((i) => task.view[i] === "U")).toBe(true);
          }
  });
});

it("sets up the same prediction when the chosen algorithms finish in another hold", async () => {
  const oll = (await loadTrainerSet("oll")).find((c) => c.label === "OLL 27")
    ?.algs[0];
  // Any PLL writing that ends in another hold; which case has one depends on the lists.
  const aa = (await loadTrainerSet("pll"))
    .flatMap((c) => c.algs)
    .find((a) => heldAlg(a.moves) !== a.moves);
  if (!aa || !oll) throw Error("Missing cases");
  const expected = predictTask(oll.moves, heldAlg(aa.moves), 1);
  expect(predictTask(oll.moves, aa.moves, 1)).toEqual(expected);
  expect(predictTask(`${oll.moves} x`, aa.moves, 1)).toEqual(expected);
});
