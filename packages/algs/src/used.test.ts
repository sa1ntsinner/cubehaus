import { SLOTS } from "@cubehaus/cube/pieces";
import { expect, it } from "vitest";
import solves from "../sources/solves.json";
import { loadBase, loadLayer } from "./base";
import type { Entry, Variant } from "./catalog";
import { readKey } from "./classify";
import { turnsId } from "./family";
import { layerKey } from "./layer-key";
import { preferUsed } from "./list-order";
import { heldSlots, inspectPair, pairSets } from "./pair-state";
import { MAIN_BEFORE_SOLVES, mainAt, SOLVES_LIVE_AT } from "./replaced";
import { usesOf } from "./solves";
import { anyAngle, counter, MIN_SOLVERS, pickUsed } from "./used";

const pairs = SLOTS.map((s) => pairSets[s]);
const twoHanded = [...pairs, "oll", "pll", "coll", "zbll", "ollcp"] as const;

const load = async (set: (typeof twoHanded)[number]) =>
  set === "zbll" ? loadLayer("zbll") : loadBase(set);
function solvesCase(set: (typeof twoHanded)[number], c: Entry) {
  const slot = SLOTS.find((s) => pairSets[s] === set);
  return async (word: string) =>
    (slot
      ? inspectPair(slot, word)?.key
      : set === "zbll"
        ? await layerKey("zbll", word)
        : await readKey(set, word)) === c.key;
}
const writings = (c: Entry) => c.families.flatMap((f) => f.variants);

it("reads the same turns through slices, wide turns, grips and adjustments", () => {
  for (const [a, b] of [
    ["U2 M' U R", "r R' U R"],
    ["R U' R' d R' U' R y", "R U' R' U y' R' U' R"],
    ["R U' R' F' U' F", "R U' R' y' R' U' R"],
    ["L R' U L", "R' L U L U'"],
    ["R U R'", "R U2 U' R'"],
  ] as const)
    expect(turnsId(a), a).toBe(turnsId(b));
  expect(turnsId("R U R'")).not.toBe(turnsId("L' U' L"));
  expect(turnsId("D R U' R' D'")).not.toBe(turnsId("R U' R'"));
});

it("never counts a solver twice, nor hides one the star may have", () => {
  const used = counter(
    [
      { moves: "R U' R' F' U' F", solvers: 6 },
      { moves: "R U' R' y' R' U' R", solvers: 4 },
    ],
    [{ moves: "R U' R' F' U' F", solvers: 1 }],
  );
  expect(used.least("R U' R' F' U' F")).toBe(7);
  expect(used.most("U R U' R' F' U' F")).toBe(11);
  expect(used.least("R U R'")).toBe(0);
});

const star = { moves: "R U R' U R U' R'" };
const other = { moves: "R U' R' U' R U R'" };
const slow = { moves: "R U R' U' R U R' U' R U R' U' R U R' U'" };
const pick = (stars: number, others: number, option = other) =>
  pickUsed(
    "f2l",
    star,
    [star, option],
    counter([
      { ...star, solvers: stars },
      { ...option, solvers: others },
    ]),
  );
it("gives the star to a writing with five solvers and twice as many as the star", () => {
  expect(pick(0, 4).lead).toBe(star);
  expect(pick(0, 5).lead).toBe(other);
  expect(pick(3, 6).lead).toBe(other);
  expect(pick(4, 7).lead).toBe(star);
});
it("puts one that costs over a tenth more second", () => {
  expect(pick(0, 9, slow)).toEqual({ lead: star, next: [slow] });
});

it("allows 15% when ten solvers use it and none the star", () => {
  const m = { moves: "M' U' M U2 M' U' M" };
  const r = { moves: "r U R' U' r' R U R U' R'" };
  const lead = (stars: number, others: number) =>
    pickUsed(
      "oll",
      m,
      [m, r],
      counter([
        { ...m, solvers: stars },
        { ...r, solvers: others },
      ]),
    ).lead;
  const slower = anyAngle("oll", r.moves) / anyAngle("oll", m.moves);
  expect(slower).toBeGreaterThan(1.1);
  expect(slower).toBeLessThan(1.15);
  expect(lead(0, 10)).toBe(r);
  expect(lead(0, 9)).toBe(m);
  expect(lead(1, 17)).toBe(m);
});

it("settles only ties under the star, with two solvers or more", async () => {
  const base = (await loadBase("pll")).cases[0] as Entry;
  const variant = writings(base)[0] as Variant;
  const row = (seconds: number, count: number): Entry => ({
    ...base,
    preferred: star.moves,
    families: [star.moves, "R U2 R'", "F R' F' R"].map((moves, i) => ({
      id: moves,
      sourceCount: i === 2 ? count : 3,
      variants: [
        {
          ...variant,
          moves,
          retired: false,
          requires: [],
          seconds: i === 2 ? seconds : 1,
        },
      ],
    })),
  });
  const order = (seconds: number, count: number, solvers: number) => {
    const r = row(seconds, count);
    const used = counter([{ moves: "F R' F' R", solvers }]);
    expect(preferUsed("f2l", r, used, () => 0)).toBeUndefined();
    return r.families.map((f) => f.id).indexOf("F R' F' R");
  };
  expect(order(1.02, 3, 2)).toBe(1);
  expect(order(1.02, 3, 1)).toBe(2);
  expect(order(1.05, 3, 2)).toBe(2);
  expect(order(1.02, 2, 2)).toBe(2);
});

it("credits one count to the turns once, whatever grips they are listed in", async () => {
  const base = (await loadBase("pll")).cases[0] as Entry;
  const variant = writings(base)[0] as Variant;
  const grips = ["R U' R' F' U' F", "R U' R' y' R' U' R"];
  const row: Entry = {
    ...base,
    preferred: star.moves,
    families: [star.moves, "R U2 R'", "F R' F' R", ...grips].map((moves) => ({
      id: moves,
      sourceCount: 1,
      variants: [
        { ...variant, moves, retired: false, requires: [], seconds: 1 },
      ],
    })),
  };
  const uses = grips.slice(0, 1).map((moves) => ({ moves, solvers: 4 }));
  preferUsed("f2l", row, counter(uses), () => 0);
  expect(row.families.map((f) => f.id)).toEqual([
    star.moves,
    grips[0],
    "R U2 R'",
    "F R' F' R",
    grips[1],
  ]);
  // The star has its own already.
  const again = { ...row, preferred: grips[0] as string };
  preferUsed("f2l", again, counter(uses), () => 0);
  expect(again.families.at(-1)?.id).toBe(grips[1]);
});

it("holds nothing but case ids, turns and two counts", () => {
  for (const [id, counts] of Object.entries(solves)) {
    expect(id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*-[0-9A-Z]+$/);
    for (const [key, used] of Object.entries(counts)) {
      expect(key).toMatch(
        /^[URFDLBurfdlbMES][2']?(?: [URFDLBurfdlbMES][2']?)*$/,
      );
      expect(Object.keys(used).every((h) => h === "two" || h === "one")).toBe(
        true,
      );
      for (const pair of Object.values(used)) {
        expect(pair).toHaveLength(2);
        expect(pair.every((n) => Number.isFinite(n) && n > 0)).toBe(true);
      }
    }
  }
});

for (const set of twoHanded)
  it(`${set} leads with what solvers turn, wherever the rule says so`, async () => {
    const slot = SLOTS.find((s) => pairSets[s] === set);
    for (const c of (await load(set)).cases) {
      const all = writings(c);
      // Every count is replayed on the cube: usesOf throws for one that fails.
      const uses = await usesOf(
        c.id,
        "two",
        all.map((v) => v.moves),
        solvesCase(set, c),
      );
      await usesOf(
        c.id,
        "one",
        all.map((v) => v.moves),
        solvesCase(set, c),
      );
      if (!uses.length) continue;
      const used = counter(uses);
      const live = all.filter((v) => !v.retired);
      for (const { moves } of uses)
        if (used.least(moves) >= MIN_SOLVERS)
          expect(
            live.some((v) => turnsId(v.moves) === turnsId(moves)),
            `${c.id} ${moves}`,
          ).toBe(true);
      const lead = live.find((v) => v.moves === c.preferred) as Variant;
      const { lead: now, next } = pickUsed(
        set === "zbll" ? "pll" : set,
        lead,
        slot
          ? live.filter((v) =>
              v.requires.every((s) => heldSlots(c.key, slot).includes(s)),
            )
          : live,
        used,
      );
      expect(now.moves, c.id).toBe(c.preferred);
      if (next.length) {
        const at = c.families.findIndex((f) =>
          f.variants.includes(next[0] as Variant),
        );
        expect(at, c.id).toBeLessThanOrEqual(1);
      }
    }
  });

it("keeps the replaced star for whoever learnt it, in either hand", async () => {
  expect(MAIN_BEFORE_SOLVES["pll-03210213"]).toBe(
    "U' R' U R U' R2 F' U' F U R F R' F' R2",
  );
  for (const [id, was] of Object.entries(MAIN_BEFORE_SOLVES)) {
    expect(mainAt(id, SOLVES_LIVE_AT - 1), id).toBe(was);
    expect(mainAt(id, SOLVES_LIVE_AT), id).toBeUndefined();
    const mirror = id.replace(/^(oh-(?:oll|pll))-(?!right)/, "$1-right-");
    if (id === "oh-pll-03210213")
      expect(MAIN_BEFORE_SOLVES).toHaveProperty(mirror);
  }
});
