import { loadBase } from "@cubehaus/algs/base";
import { loadTrainerSet } from "@cubehaus/algs/trainer";
import { expect, test } from "vitest";
import { algRows, ROWS } from "./alg-list";

const none = () => false;

test.each(["f2l", "f2l-back-left", "pll", "oll", "coll", "cmll"] as const)(
  "%s: the one in use, the default and the first of each next family, then the rest",
  async (set) => {
    const base = await loadBase(set);
    for (const c of await loadTrainerSet(set)) {
      const families = base.byId(c.id)?.families ?? [];
      const family = (moves: string) =>
        families.findIndex((f) => f.variants.some((v) => v.moves === moves));
      for (const chosen of c.algs) {
        const { folded, all } = algRows(c.id, c.algs, chosen, none);
        expect(folded[0]).toBe(chosen);
        expect(folded[chosen === c.algs[0] ? 0 : 1]).toBe(c.algs[0]);
        expect(new Set(folded).size).toBe(folded.length);
        expect(folded.length).toBeLessThanOrEqual(ROWS);
        // Opened, the rows in sight stay where they were, and every algorithm is there once.
        expect(all.slice(0, folded.length)).toEqual(folded);
        expect(all).toHaveLength(c.algs.length);
        expect(new Set(all)).toEqual(new Set(c.algs));
        if (c.algs.length <= ROWS) continue;
        const other = folded.filter((alg) => alg !== chosen);
        expect(new Set(other.map((a) => family(a.moves))).size).toBe(
          other.length,
        );
        // Under them a family's grips stand together.
        const under = all
          .slice(folded.length)
          .map((alg) => family(alg.moves))
          .filter((of, i, list) => of !== list[i - 1]);
        expect(new Set(under).size).toBe(under.length);
      }
    }
  },
);

test("a writing people do not use waits under the rest, and leaves a shorter list", () => {
  const alg = (moves: string, odd?: true) => ({ moves, ...(odd && { odd }) });
  const [a, b, c] = [alg("R U R'"), alg("F U F'"), alg("S U S'", true)];
  const few = algRows("pll-x", [a, b, c], a, none);
  expect(few.folded).toEqual([a, b]);
  expect(few.all).toEqual([a, b, c]);
  expect(algRows("pll-x", [a, b, c], c, none).folded).toEqual([c, a, b]);
  expect(algRows("pll-x", [c, a, b], c, none).folded).toEqual([c, a, b]);
});

test("the three F2L cases with no third writing show two", async () => {
  for (const [set, id] of [
    ["f2l-left", "f2l-left-0231"],
    ["f2l-back-left", "f2l-back-left-0231"],
    ["f2l-back-left", "f2l-back-left-0120"],
  ] as const) {
    const c = (await loadTrainerSet(set)).find((one) => one.id === id);
    if (!c?.algs[0]) throw Error(id);
    const { folded, all } = algRows(c.id, c.algs, c.algs[0], none);
    expect(folded, id).toHaveLength(2);
    expect(all, id).toHaveLength(c.algs.length);
  }
});

test("the person's own are never folded away, nor a choice no longer listed", async () => {
  const c = (await loadTrainerSet("f2l")).find((one) => one.id === "f2l-0131");
  if (!c) throw Error("no case");
  const pasted = c.algs.slice(-2);
  const { folded } = algRows(c.id, c.algs, c.algs[1] as never, (a) =>
    pasted.includes(a),
  );
  expect(folded).toHaveLength(ROWS);
  // In use, the default, their own, and then the others.
  expect(folded.slice(0, 4)).toEqual([c.algs[1], c.algs[0], ...pasted]);

  const retired = {
    ...(c.algs[0] as (typeof c.algs)[number]),
    moves: "R U R'",
  };
  expect(algRows(c.id, c.algs, retired, none).folded[0]).toBe(retired);
  // Another one tried on: the one they had is right under it, whatever the case.
  const [first, other] = c.algs as [typeof retired, typeof retired];
  expect(
    algRows(c.id, c.algs, other, none, [retired]).folded.slice(0, 3),
  ).toEqual([other, retired, first]);
});
