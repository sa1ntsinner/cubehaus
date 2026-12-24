import {
  loadTrainerSet,
  pictureOf,
  type SetId,
  startOf,
  yFoldOf,
} from "@cubehaus/algs/trainer";
import { cubeState } from "@cubehaus/cube";
import { pieceMask } from "@cubehaus/cube/pieces";
import { expect, test } from "vitest";
import { pairPreview } from "../f2l-cards";
import { plainMoves } from "./algs";
import {
  addUp,
  F2L_PIECES,
  leadOf,
  movesFrom,
  pictureStart,
  setupMoves,
  thenTurn,
} from "./case-moves";

const SEEN = {
  f2l: "UFR",
  "f2l-left": "UFL",
  "f2l-back": "URB",
  "f2l-back-left": "ULB",
} as const;

/** The three sides a slot's picture shows, row by row, the left slots from the mirror. */
function seen(_set: keyof typeof SEEN, moves: string) {
  const state = cubeState(3, moves);
  const mask = pieceMask(state, F2L_PIECES);
  const order = "ULFRBD";
  const sides = Object.fromEntries(
    [..."ULFRBD"].map((face) => [
      face,
      state[face as "U"].map((c, i) =>
        mask[order.indexOf(face) * 9 + i] || i === 4 ? c : "x",
      ),
    ]),
  );
  return { state, sides };
}
const solvedPairs = (moves: string) => {
  const state = cubeState(3, moves);
  return (["F", "R", "B", "L"] as const).every((side) =>
    state[side].slice(3).every((c) => c === state[side][4]),
  );
};

test.each(Object.keys(SEEN) as (keyof typeof SEEN)[])(
  "%s: the setup makes the picture of the list, and the moves written solve it",
  async (set) => {
    const wrong: string[] = [];
    for (const c of await loadTrainerSet(set as SetId))
      for (const alg of c.algs) {
        const from = pictureStart(set, c, alg);
        const setup = setupMoves(set, c, alg, from);
        if (!solvedPairs(`${setup} ${movesFrom(set, alg, from)}`))
          wrong.push(`${c.id} ${alg.moves}: ${setup}`);
        if (set !== "f2l") continue;
        const { sides } = seen(set, setup);
        const drawn = [..."UFR"].flatMap((f) => sides[f] as string[]).join("");
        if (drawn !== pairPreview(c.id)) wrong.push(`${c.id} ${alg.moves}`);
      }
    expect(wrong).toEqual([]);
  },
);

test("the first moves of F2L are written whole", async () => {
  const cases = await loadTrainerSet("f2l");
  const first = cases.find((c) => c.id === "f2l-0210");
  const alg = first?.algs[0];
  if (!first || !alg) throw new Error("F2L 1 is gone");
  const from = pictureStart("f2l", first, alg);
  expect(movesFrom("f2l", alg, from)).toBe("U R U' R'");
});

test("elsewhere the first turn of the top stays in the picture", async () => {
  for (const set of ["oll", "pll"] as const)
    for (const c of await loadTrainerSet(set)) {
      const [alg] = c.algs;
      if (!alg) continue;
      const from = pictureStart(set, c, alg);
      expect(leadOf(set, alg, from)).toBe(0);
      expect(movesFrom(set, alg, from)).toBe(startOf(alg, yFoldOf(set)).moves);
      const state = cubeState(3, setupMoves(set, c, alg, from));
      expect(
        state.U.map((s) => s === "U"),
        c.id,
      ).toEqual(
        [...pictureOf(c, startOf(alg, yFoldOf(set)).turns).slice(0, 9)].map(
          (s) => s === "U",
        ),
      );
    }
});

test("a turn of the top joins the one before it", () => {
  expect(thenTurn("R U R'", 3)).toBe("R U R' U'");
  expect(thenTurn("R U R' U", 3)).toBe("R U R'");
  expect(thenTurn("R U", 2)).toBe("R U'");
  expect(thenTurn("", 0)).toBe("");
});

test("turns of one side in a row are written as the one turn they are", () => {
  expect(addUp(["U", "U", "F2"])).toEqual(["U2", "F2"]);
  expect(addUp(["R", "U'", "U", "F"])).toEqual(["R", "F"]);
  expect(addUp(["U2", "U'"])).toEqual(["U"]);
  expect(addUp(["R", "U'", "U", "R"])).toEqual(["R2"]);
  expect(addUp(["r", "R"])).toEqual(["r", "R"]);
});

test("no line of F2L for a beginner turns one side twice in a row", async () => {
  for (const c of await loadTrainerSet("f2l"))
    for (const { moves } of c.algs) {
      const plain = plainMoves(moves).split(" ");
      const sides = plain.map((move) => move.replace(/[2']+$/, ""));
      sides.forEach((side, i) => {
        expect(side, `${c.label}: ${plain.join(" ")}`).not.toBe(sides[i + 1]);
      });
    }
});
