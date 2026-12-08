import { cubeState } from "@cubehaus/cube";
import { Alg } from "cubing/alg";
import { describe, expect, it } from "vitest";
import { trainerSet } from "./index";
import {
  casesOf,
  groupOf,
  PLL_GROUPS,
  PLL_TREE,
  pathOf,
  type TreeNode,
} from "./pll-tree";
import { sidesOf, viewOf } from "./recognition";

const pll = trainerSet("pll");
const TURNS = ["", "U", "U2", "U'"] as const;

/** Every view the trainer can show: each case at each angle in each colouring. */
const shown = pll.flatMap((c) =>
  [0, 1, 2, 3].flatMap((auf) =>
    [0, 1, 2, 3].map((colour) => ({
      c,
      auf,
      colour,
      view: viewOf(c, auf, colour),
    })),
  ),
);

describe("the two-side recognition tree of PLL", () => {
  it("is proved on every view the trainer shows: one leaf each, the true case", () => {
    // 21 cases × 4 angles × 4 colourings; the looks that repeat (H, the N perms, Z, E)
    // leave 284 different six-sticker views.
    expect(shown).toHaveLength(336);
    const distinct = new Map<string, string>();
    for (const { c, view } of shown) {
      const sides = sidesOf(view);
      const owner = distinct.get(sides);
      // No two cases ever look alike from the front and the right.
      expect(owner ?? c.label, sides).toBe(c.label);
      distinct.set(sides, c.label);
      const path = pathOf(view);
      expect(path.leaf, `${c.label} ${sides}`).toBe(c.label);
      expect(path.steps.length).toBeGreaterThanOrEqual(2);
    }
    expect(distinct.size).toBe(284);
  });

  it("puts every view in exactly one group, the same in any colours", () => {
    const seen = new Set<string>();
    for (const { c, auf, view } of shown) {
      const group = groupOf(view);
      expect(PLL_GROUPS.map((g) => g.id)).toContain(group);
      expect(groupOf(viewOf(c, auf, 0))).toBe(group);
      const steps = pathOf(view).steps;
      const matching = PLL_GROUPS.filter((g) =>
        g.paths.some((path) =>
          path.every((answer, i) => steps[i]?.answer === answer),
        ),
      );
      expect(matching.map((g) => g.id)).toEqual([group]);
      seen.add(group);
    }
    expect(seen.size).toBe(PLL_GROUPS.length);
  });

  it("offers in a group exactly the cases its views can be", () => {
    for (const group of PLL_GROUPS) {
      const met = new Set(
        shown.filter((s) => groupOf(s.view) === group.id).map((s) => s.c.label),
      );
      expect([...casesOf(group.id)].sort(), group.id).toEqual([...met].sort());
    }
  });

  it("reaches every leaf of the tree but the solved cube", () => {
    const leaves = new Set<string>();
    const walk = (node: TreeNode, at: string) => {
      for (const branch of node.branches) {
        const where = `${at}/${branch.answer}`;
        if ("leaf" in branch.to) {
          if (branch.to.leaf !== "solved") leaves.add(where);
        } else walk(branch.to, where);
      }
    };
    walk(PLL_TREE, "");
    const reached = new Set(
      shown.map(({ view }) =>
        pathOf(view)
          .steps.map((step) => `/${step.answer}`)
          .join(""),
      ),
    );
    expect([...leaves].filter((leaf) => !reached.has(leaf))).toEqual([]);
  });

  it("names Ra and Rb as the standard algorithms make them", () => {
    const seen = (alg: string) => {
      const state = cubeState(3, alg);
      return [...state.U, ...state.F.slice(0, 3), ...state.R.slice(0, 3)].join(
        "",
      );
    };
    const standard = {
      Ra: "R U' R' U' R U R D R' U' R D' R' U2 R'",
      Rb: "R' U2 R U2 R' F R U R' U' R' F' R2",
    };
    for (const [label, moves] of Object.entries(standard)) {
      const made = new Set(
        TURNS.flatMap((before) =>
          TURNS.map((after) =>
            seen(`${before} ${new Alg(moves).invert().toString()} ${after}`),
          ),
        ),
      );
      const own = pll.find((c) => c.label === label);
      if (!own) throw new Error(label);
      const views = new Set(
        [0, 1, 2, 3].flatMap((auf) =>
          [0, 1, 2, 3].map((colour) => viewOf(own, auf, colour)),
        ),
      );
      expect(views, label).toEqual(made);
      // And the tree, read on the cube the algorithm makes, says the same name.
      for (const view of made) expect(pathOf(view).leaf).toBe(label);
    }
  });

  it("reads a few views as a cuber would", () => {
    const at = (sides: string) => pathOf(`UUUUUUUUU${sides}`);
    // Headlights on the left with a neighbouring edge, an inside block on the right: Ra.
    expect(at("LBLFFR").steps.map((s) => s.answer)).toEqual([
      "adjacent",
      "lights-block",
      "inside",
      "adjacent",
      "right",
    ]);
    expect(at("LBLFFR").leaf).toBe("Ra");
    // A bar on the left, the right edge opposite its neighbours: Ub.
    expect(at("LLLFBF").leaf).toBe("Ub");
    expect(groupOf("UUUUUUUUULLLFBF")).toBe("epll");
    expect(groupOf("UUUUUUUUUFFFRLB")).toBe("bars");
  });
});
