import { loadBase } from "@cubehaus/algs/base";
import { loadTrainerSet } from "@cubehaus/algs/trainer";
import { expect, test } from "vitest";
import { algRows, ROWS } from "./alg-list";

const none = () => false;

test.each(["f2l", "f2l-back-left", "pll", "oll", "coll", "cmll"] as const)(
  "%s: folded to the default and the first of each next family, open with grips under their family",
  async (set) => {
    const base = await loadBase(set);
    for (const c of await loadTrainerSet(set)) {
      const families = base.byId(c.id)?.families ?? [];
      const family = (moves: string) =>
        families.findIndex((f) => f.variants.some((v) => v.moves === moves));
      for (const chosen of c.algs) {
        const { folded, all } = algRows(c.id, c.algs, chosen, none);
        const shown = folded.map((row) => row.alg);
        expect(shown[0]).toBe(c.algs[0]);
        expect(shown).toContain(chosen);
        expect(new Set(shown).size).toBe(shown.length);
        expect(shown.length).toBeLessThanOrEqual(ROWS);
        expect(new Set(all.map((row) => row.alg))).toEqual(new Set(c.algs));
        if (c.algs.length <= ROWS) continue;
        const other = shown.filter((alg) => alg !== chosen);
        expect(new Set(other.map((a) => family(a.moves))).size).toBe(
          other.length,
        );
        let lead = -1;
        for (const { alg, grip } of all) {
          if (grip) expect(family(alg.moves), alg.moves).toBe(lead);
          lead = family(alg.moves);
        }
      }
    }
  },
);

test("the person's own are never folded away, nor a choice no longer listed", async () => {
  const c = (await loadTrainerSet("f2l")).find((one) => one.id === "f2l-0131");
  if (!c) throw Error("no case");
  const pasted = c.algs.slice(-2);
  const { folded } = algRows(c.id, c.algs, c.algs[1] as never, (a) =>
    pasted.includes(a),
  );
  const shown = folded.map((row) => row.alg);
  expect(shown).toHaveLength(ROWS);
  expect(shown).toEqual(expect.arrayContaining([...pasted, c.algs[1]]));

  const retired = {
    ...(c.algs[0] as (typeof c.algs)[number]),
    moves: "R U R'",
  };
  expect(
    algRows(c.id, c.algs, retired, none).folded.map((row) => row.alg)[1],
  ).toBe(retired);
});
