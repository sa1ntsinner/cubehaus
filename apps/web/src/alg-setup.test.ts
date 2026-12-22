import {
  loadTrainerSet,
  pictureOf,
  type SetId,
  startOf,
  yFoldOf,
} from "@cubehaus/algs/trainer";
import { cubeState } from "@cubehaus/cube";
import { expect, test } from "vitest";
import { caseSetup } from "./alg-setup";

/** The middle of each side's top row in a 21-letter picture. */
const SIDE_EDGES = new Set([10, 13, 16, 19]);
/** The edges of a COLL's top may stand anywhere: its picture says nothing of them. */
const FREE = new Set([1, 3, 5, 7, ...SIDE_EDGES]);

/** Whether the moves make a case's picture; the letters it leaves open are any colour. */
function shows(set: string, picture: string, setup: string): boolean {
  const two = set.startsWith("two-");
  const state = cubeState(two ? 2 : 3, setup);
  const rows = (n: number, from = 0) =>
    (["F", "R", "B", "L"] as const).flatMap((side) =>
      state[side].slice(from, from + n),
    );
  const seen = two
    ? [...state.U, ...rows(2), ...(picture.length > 12 ? rows(2, 2) : [])]
    : [...state.U, ...rows(3)];
  const turned = /(^|-)oll(-|$)/.test(set);
  return (
    seen.length === picture.length &&
    [...picture].every((letter, i) => {
      if (letter === "x" || (set === "coll" && FREE.has(i))) return true;
      return turned
        ? (letter === "U") === (seen[i] === "U")
        : letter === seen[i];
    })
  );
}

const SETS: SetId[] = ["pll", "oll", "coll", "cmll", "oh-pll", "two-cll"];

test.each(SETS)(
  "%s: the setup beside a chosen algorithm makes the picture, a person's own too",
  async (set) => {
    const wrong: string[] = [];
    for (const c of await loadTrainerSet(set))
      for (const alg of c.algs) {
        const { turns, rotation } = startOf(alg, yFoldOf(set));
        const picture = pictureOf(c, turns, rotation);
        if (
          !shows(
            set,
            picture,
            caseSetup(set, c, alg, () => false),
          )
        )
          wrong.push(`${c.id}: ${alg.moves}`);
        // Pasted by hand it comes without one.
        const { moves, auf, metrics } = alg;
        const mine = { moves, auf, metrics };
        const others = c.algs.filter((one) => one !== alg);
        const beside = others.some((one) => {
          const start = startOf(one, yFoldOf(set));
          return start.turns === turns && start.rotation === rotation;
        });
        if (
          beside &&
          !shows(
            set,
            picture,
            caseSetup(
              set,
              { algs: [...others, mine] },
              mine,
              (a) => a === mine,
            ),
          )
        )
          wrong.push(`${c.id}, own: ${moves}`);
      }
    expect(wrong).toEqual([]);
  },
);

test("the setup of the owner's pair and of a big cube's parity", async () => {
  const pair = (await loadTrainerSet("f2l")).find((c) => c.id === "f2l-0131");
  const alg = pair?.algs.find((a) => a.moves === "U2 r U' R' U R U r'");
  expect(pair?.algs.indexOf(alg as NonNullable<typeof alg>)).toBeLessThan(3);
  expect(pair && alg && caseSetup("f2l", pair, alg, () => false)).toBe(
    "F' U' F U2 F' U F U2",
  );
});
