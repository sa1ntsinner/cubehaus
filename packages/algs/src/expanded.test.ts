import { cubeState } from "@cubehaus/cube";
import { slotsSolved } from "@cubehaus/cube/pieces";
import { expect, it } from "vitest";
import * as base from "./base";
import { inverse } from "./pair-state";

it("merges independently sourced options without replacing preferences", async () => {
  for (const set of ["oll", "pll"] as const) {
    const db = await base.loadBase(set);
    expect(
      db.cases.some((c) =>
        base.ranked(set, c).some((o) => o.variant.source === "tracker"),
      ),
    ).toBe(true);
  }
});
it("adds offset paths and actual next-slot setups", async () => {
  const db = await base.loadBase("f2l");
  const variants = db.cases.flatMap((c) =>
    c.families.flatMap((f) => f.variants),
  );
  expect(
    variants.some((v) => v.keyhole && v.partner && v.comparison && v.stm > 5),
  ).toBe(true);
  const pairs = await base.loadPairs();
  const start = cubeState(3, "L' U L R U R'");
  const next = base.continuations(pairs, start, "FR");
  expect(next.some((n) => n.next === "FL" && n.turns <= 3)).toBe(true);
  for (const n of next)
    expect(
      slotsSolved(pairs.after(start, { moves: `${n.moves} ${n.follow}` })),
    ).toEqual(expect.arrayContaining(["FL", "FR"]));
});
it("replays each layer record and exposes any missing keys", async () => {
  for (const [id, count] of Object.entries({
    wv: 27,
    vhls: 32,
    vls: 216,
    zbls: 302,
    zbll: 493,
  })) {
    const data = await base.loadLayer(id as base.LayerSet);
    expect(data.cases.length).toBe(count);
    expect(new Set(data.cases.map((c) => c.key)).size).toBe(count);
    for (const c of data.cases) {
      expect(c.preferred, c.id).toBeTruthy();
      for (const f of c.families)
        for (const v of f.variants)
          expect(await base.layerKey(data.set, v.moves)).toBe(c.key);
    }
  }
}, 30000);
it("keeps personal additions separate and verifies their setups", async () => {
  const moves = "R U R' F F'";
  const record = await base.personalAlgorithm("f2l", "f2l-0120", moves, 123);
  const mine = await base.personalReader([record]);
  const state = cubeState(3, inverse(moves));
  const pairs = await mine.loadPairs();
  const choice = pairs
    .options("FR", state)
    .find((o) => o.variant.source === "personal");
  expect.assert(choice);
  expect(slotsSolved(pairs.after(state, choice))).toContain("FR");
  expect(
    (await base.loadPairs())
      .options("FR", state)
      .some((o) => o.variant.source === "personal"),
  ).toBe(false);
  expect(
    (await mine.ranked("f2l", record.caseId)).some(
      (o) => o.variant.source === "personal",
    ),
  ).toBe(true);
  await expect(
    base.personalAlgorithm("pll", "f2l-0120", moves, 123),
  ).rejects.toThrow();
});

it("finds the same shortest last-layer words as full cubie replay", async () => {
  const { kpuzzle } = await import("./verify");
  const { fullOf } = await import("./last-slot");
  const { tables, searchFrom } = await import("./search");
  const { exactSearch } = await import("./exact-search");
  const puzzle = await kpuzzle();
  const fast = exactSearch(puzzle);
  const t = tables(puzzle, "solved");
  for (const word of ["R U R' U R U2 R'", "R U' R U R U R U' R' U' R2"]) {
    const p = fullOf(puzzle.defaultPattern().applyAlg(inverse(word)));
    const reference = searchFrom(t, p, {
      maxDepth: 12,
      limit: 3,
      extra: 0,
      startU: true,
      bound: fast.bound,
    });
    expect(reference.length).toBeGreaterThan(0);
    expect(fast.search(p, 12)).toEqual(reference);
  }
}, 60000);
it("restores D and both offset pieces even when they start downstairs", async () => {
  const pairs = await base.loadPairs();
  const state = cubeState(3, "R D2 U2 L' D2 R'");
  const picks = base.offsetOptions(pairs, state);
  expect(picks.some((p) => p.corner === "FR" && p.edge === "BL")).toBe(true);
  expect(base.pairFaces(state, "FR").slice(0, 3)).not.toContain("U");
  expect(base.pairFaces(state, "BL").slice(3)).not.toContain("U");
  for (const p of picks) {
    const end = pairs.after(state, p);
    expect(base.pairFaces(end, p.corner).slice(0, 3)).toBe(`D${p.corner}`);
    expect(base.pairFaces(end, p.edge).slice(3)).toBe(p.edge);
    expect(p.savedSeconds).toBeCloseTo(p.plainSeconds - p.seconds);
    for (const moves of [p.route, p.plain]) {
      expect(slotsSolved(pairs.after(state, { moves }))).toEqual(
        expect.arrayContaining([p.corner, p.edge]),
      );
    }
  }
});
it("can compare every pair position to a plain path", async () => {
  const db = await base.loadBase("f2l");
  for (const row of db.cases)
    for (const v of row.families.flatMap((f) => f.variants)) {
      if (v.moves.includes("D")) expect(v.comparison, row.id).toBeDefined();
    }
});
it("checks personal layer words and merges external last-layer executions", async () => {
  const db = await base.loadLayer("zbll");
  expect(
    db.cases.some((c) =>
      c.families.some((f) => f.variants.some((v) => v.source === "tracker")),
    ),
  ).toBe(true);
  const c = db.cases[0];
  expect.assert(c);
  const record = await base.personalAlgorithm(
    "zbll",
    c.id,
    `U ${c.preferred} F F'`,
    42,
  );
  const mine = await base.personalReader([record]);
  expect(
    (await mine.ranked("zbll", c.id)).some(
      (r) => r.variant.source === "personal",
    ),
  ).toBe(true);
});
it("checks orientation and permutation independently on stickers", async () => {
  const { layerGoal } = await import("./layer-key");
  expect(layerGoal("zbll", "R U' R U R U R U' R' U' R2")).toBe(false);
  expect(layerGoal("zbll", "U2")).toBe(true);
  expect(layerGoal("wv", "R U R' U R U2 R'")).toBe(false);
  expect(layerGoal("vhls", "R U R' U R U2 R'")).toBe(true);
});
it("ranks untouched sets through the personal reader without prior loading", async () => {
  const mine = await base.personalReader([]);
  const c = (await base.loadBase("pll")).cases[0];
  expect.assert(c);
  expect(await mine.ranked("pll", c.id)).toEqual(base.ranked("pll", c));
});
it("distinguishes a joined next pair from a short separate insertion", async () => {
  const pairs = await base.loadPairs();
  expect(
    base.continuations(pairs, cubeState(3, "L' U' L R U R'"), "FR")[0]?.setup,
  ).toBe("joined");
  expect(
    base.continuations(pairs, cubeState(3, "L' U L R U R'"), "FR")[0]?.setup,
  ).toBe("easy");
});
