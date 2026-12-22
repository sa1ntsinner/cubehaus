import { expect, it } from "vitest";
import { loadBase, loadLayer, loadSecondBlock } from "./base";
import type { Entry, Variant } from "./catalog";
import { loadTrainerSet } from "./load-set";
import { executionKey, mergeVariants } from "./merge-variants";
import { startOf } from "./start";
import { measure } from "./variant";

it("shows one execution of COLL U 1 after the picture takes the leading y2", async () => {
  const c = (await loadTrainerSet("coll")).find(
    (c) => c.id === "coll-01230012",
  );
  const body = "R U R' U R U2 R2 U' R U' R' U2 R";
  expect(
    c?.algs.filter((a) => startOf(a).moves.replace(/ y2$/, "") === body),
  ).toHaveLength(1);
});

it("keeps a VLS grip distinct while ignoring a top adjustment on either side of it", () => {
  const body = "R' U R U R2 F R F' R";
  const key = (word: string) => executionKey("vls", word);
  expect(key(`y' U ${body} y`)).toBe(key(`y' ${body} y`));
  expect(key(`U y' ${body} y`)).toBe(key(`y' ${body} y`));
  expect(key(`y' ${body} y`)).not.toBe(key(body));
});

it("keeps the wide insertion second in Learn's front-right case 6", async () => {
  const c = (await loadTrainerSet("f2l")).find((c) => c.id === "f2l-0131");
  expect(c?.algs[1]).toMatchObject({ moves: "U2 r U' R' U R U r'", auf: 0 });
});

for (const set of [
  "f2l",
  "f2l-left",
  "f2l-back",
  "f2l-back-left",
  "oll",
  "pll",
  "coll",
  "cmll",
  "wv",
  "vls",
  "zbll",
  "sb",
] as const) {
  it(`${set} has no repeated executions in a case`, async () => {
    const rows =
      set === "sb"
        ? await loadSecondBlock()
        : set === "wv" || set === "vls" || set === "zbll"
          ? (await loadLayer(set)).cases
          : (await loadBase(set)).cases;
    for (const c of rows) {
      const seen = new Set<string>();
      for (const f of c.families)
        for (const v of f.variants) {
          if (v.retired) continue;
          const key = executionKey(set, v.moves);
          if (seen.has(key)) throw Error(`${c.id} repeats ${key}`);
          seen.add(key);
          for (const a of v.aliases ?? []) {
            expect(executionKey(set, a.moves), c.id).toBe(key);
            if (a.sourceRank)
              expect(v.sourceRank, c.id).toBeLessThanOrEqual(a.sourceRank);
          }
        }
    }
  });
}

it("ignores notation, picture adjustments and finishes, keeping the actual turns", () => {
  const key = (word: string) => executionKey("oll", word);
  expect(key(" U2'  (R2' U' Rw)  U2 y2 x' ")).toBe(key("R2U'r"));
  expect(key("R U (R' F)2 U'")).toBe(key("R U R' F R' F"));
  expect(key("R U' U' R' R' F")).toBe(key("R U2 R2' F"));
  expect(key("R U U' F")).toBe(key("R F"));
  expect(key("U R U' U R' U R U2 R'")).toBe(key("R U2 R'"));
  expect(key("R U F U' F")).not.toBe(key("R F F"));
  expect(key("r U R'")).not.toBe(key("L F R'"));
  expect(key("R U R'")).not.toBe(key("R y U R'"));
  expect(key("R U R'")).not.toBe(key("x R U R' x'"));
  expect(key("R U R'")).not.toBe(key("R u R'"));
  expect(executionKey("f2l", "y R U R' y'")).not.toBe(
    executionKey("f2l", "R U R'"),
  );
});

function row(variants: Variant[], preferred = ""): Entry {
  return {
    id: "oll-example",
    label: "",
    state: "",
    key: "",
    tags: [],
    recognise: null,
    preferred,
    families: [{ id: "first", sourceCount: 3, variants }],
  };
}
it("keeps the picture writing and carries the reference rank without another vote", () => {
  const a = measure("oll", "R U R'", 2, "list29");
  const b = measure("oll", "U2 R U R'", 0, "catalogue");
  const c = row([
    { ...a, sourceRank: 2, listed: true },
    { ...b, listed: true },
  ]);
  mergeVariants("oll", c);
  expect(c.families[0]).toMatchObject({
    sourceCount: 3,
    variants: [
      {
        moves: b.moves,
        auf: 0,
        sourceRank: 2,
        listed: true,
        aliases: [{ moves: a.moves, auf: 2, source: "list29" }],
      },
    ],
  });
});
it("keeps a publisher's writing ahead of a search-only alternative", () => {
  const a = measure("oll", "R U R'", 2, "list29");
  const b = measure("oll", "U2 R U R'", 0, "search");
  const c = row([{ ...a, listed: true }, b]);
  mergeVariants("oll", c);
  expect(c.families[0]?.variants).toMatchObject([{ moves: a.moves }]);
});
it("prefers the shorter writing if neither fits and keeps genuinely different grips", () => {
  const v = (moves: string) => measure("oll", moves, 1, "catalogue");
  const c = row([v("U R U R'"), v("R U R'"), v("L' U' L"), v("R y U R'")]);
  mergeVariants("oll", c);
  expect(c.families[0]?.variants.map((v) => v.moves).sort()).toEqual([
    "L' U' L",
    "R U R'",
    "R y U R'",
  ]);
});
it("takes the best reference rank within a hold and preserves the star", () => {
  const a = { ...measure("pll", "R U R'", 1, "list29"), sourceRank: 4 };
  const b = { ...measure("pll", "R U R' U", 1, "list29"), sourceRank: 1 };
  const c = row([{ ...a }, { ...b }]);
  mergeVariants("pll", c);
  expect(c.families[0]?.variants).toMatchObject([
    { moves: b.moves, sourceRank: 1 },
  ]);
  const starred = row([a, b], a.moves);
  mergeVariants("pll", starred);
  expect(starred.families[0]?.variants).toMatchObject([
    { moves: starred.preferred, sourceRank: 1 },
  ]);
});

it("keeps the stronger publisher count without adding votes or losing the old id", () => {
  const a = {
    ...measure("pll", "R U R'", 0, "list29"),
    sourceRank: 1,
    listed: true,
  };
  const b = measure("pll", "R U R' U", 0, "list30");
  const c = row([a], a.moves);
  c.families.push({ id: "second", sourceCount: 4, variants: [b] });
  mergeVariants("pll", c);
  expect(c.preferred).toBe(b.moves);
  expect(c.families[0]).toMatchObject({
    id: "second",
    sourceCount: 4,
    variants: [{ moves: b.moves, sourceRank: 1, listed: true }],
  });
  expect(c.families[1]).toMatchObject({
    id: "first",
    variants: [{ retired: true }],
  });
});
