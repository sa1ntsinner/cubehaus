import { cubeState } from "@cubehaus/cube";
import { SLOTS } from "@cubehaus/cube/pieces";
import { expect, it } from "vitest";
import { loadBase, loadLayer, loadSecondBlock } from "./base";
import type { Entry, Variant } from "./catalog";
import { joined, joins } from "./joins";
import { drags, PRINT_MARGIN, preferWritten } from "./list-order";
import { loadTrainerSet, trainerSetIds } from "./load-set";
import { pairSets, turns } from "./pair-state";
import {
  MAIN_BEFORE_WRITTEN,
  mainAt,
  REFERENCE_LIVE_AT,
  WRITTEN_LIVE_AT,
} from "./replaced";
import {
  cancelsGrip,
  handTurns,
  layerFault,
  pairFault,
  plainWriting,
  prints,
} from "./written";

it("reads the same hand turns whatever opens and closes a pair", () => {
  for (const word of ["R' U R", "y' R' U R y", "U2 d R' U R y", "d' R' U R U"])
    expect(handTurns(word).join(" "), word).toBe("R' U R");
  expect(handTurns("R U R' d R' U' R y")).toEqual(
    handTurns("R U R' U y' R' U' R y"),
  );
  expect(handTurns("R' R' U R")).toEqual(["R2", "U", "R"]);
});

it("counts who prints a writing in any slot, for either hand and from behind", () => {
  const n = prints("U2 r U' R' U R U r'");
  expect(n).toBeGreaterThan(1);
  expect(prints("y' r U' R' U R U r' y")).toBe(n);
  expect(prints("l' U L U' L' U' l")).toBe(n);
  expect(prints("l U' L' U L U l'")).toBe(n);
  expect(prints("d' l' U' L d S")).toBe(0);
});

it("takes a slice in a pair only from two publishers", () => {
  expect(pairFault("f2l", "d' l' U' L d S")).toBe("slice");
  expect(prints("R U' M' U' R' U' R U r'")).toBe(1);
  expect(pairFault("f2l", "R U' M' U' R' U' R U r'")).toBe("slice");
  expect(pairFault("f2l", "y' r' U' R U M' y")).toBeUndefined();
});

it("takes a second grip change, or one next to an end, only from two publishers", () => {
  expect(pairFault("f2l", "U2 R d' R U R' d R'")).toBe("grips");
  expect(pairFault("f2l-back", "d' R' F R y' R'")).toBe("grips");
  expect(pairFault("f2l", "R U R' d R' U' R y")).toBeUndefined();
});

it("takes the back and wide turns only from somebody who prints them", () => {
  expect(pairFault("f2l", "l F l'")).toBe("reach");
  expect(pairFault("f2l-back", "R' U R2 B' R' B R' U R")).toBe("reach");
  expect(pairFault("f2l", "y' f R f' y")).toBeUndefined();
  expect(pairFault("f2l", "F' U' F U R' F R F'")).toBeUndefined();
});

it("takes an opening half turn of the cube only where it is printed for the slot", () => {
  expect(pairFault("f2l", "y2 f' L' f y2")).toBe("half");
  expect(pairFault("f2l-left", "y f' L' f y'")).toBeUndefined();
});

it("finds a wide turn beside the rotation that undoes it, but not a closing one", () => {
  for (const word of [
    "r x' U R",
    "x M U R",
    "d y R U R'",
    "R u' y R'",
    "S z' R",
  ])
    expect(cancelsGrip(word), word).toBe(true);
  for (const word of ["r x U R", "d' R U R' y'", "R U' M' x'", "r U2 x R"])
    expect(cancelsGrip(word), word).toBe(false);
});

it("finds neighbours that are one turn and leaves a double flick", () => {
  for (const word of ["R U2 R R'", "F' M' M2", "U R U' U R'", "R2 R2"])
    expect(joins(word), word).toBe(true);
  expect(joined("R U2 R' U' R U' R' U2 R R'")).toBe("R U2 R' U' R U' R' U2");
  expect(joined("R' U R U' U R' U R U2 R'")).toBe("R' U U R U2 R'");
  expect(joined("R U2 R R'")).toBe("R U2");
  expect(joined("R U2 R' R' F")).toBe("R U2 R' R' F");
  for (const word of ["R U2 R' R' F", "r' R2 U R'", "L R' U"])
    expect(joins(word), word).toBe(false);
});

it("writes a last-layer case without the turn the picture takes", () => {
  for (const [word, auf, moves, now] of [
    ["y2 R' F2 r U r' F R y2", 0, "R' F2 r U r' F R", 2],
    ["y' x' R U R' D R U' R' D' x y", 1, "x' R U R' D R U' R' D' x", 0],
    ["U y F R U R' U' F' y'", 0, "U F R U R' U' F'", 1],
  ] as const) {
    expect(plainWriting("oll", word, auf)).toEqual({ moves, auf: now });
    // The same but for a turn of the top at the end.
    const played = cubeState(3, `${turns[auf]} ${word}`.trim());
    expect(
      turns.some(
        (u) =>
          JSON.stringify(cubeState(3, `${turns[now]} ${moves} ${u}`.trim())) ===
          JSON.stringify(played),
      ),
    ).toBe(true);
  }
  expect(plainWriting("oll", "R U R' y' R2 u' R y", 0)).toBeUndefined();
  expect(plainWriting("f2l", "y' R' U R y", 0)).toBeUndefined();
  expect(plainWriting("vls", "y' R' U R y", 0)).toBeUndefined();
});

function sample(row: Entry, writings: [string, number, string?][]) {
  const like = row.families[0]?.variants[0] as Variant;
  const c = structuredClone(row);
  c.families = [
    {
      id: "a",
      sourceCount: 5,
      variants: writings.map(([moves, seconds]) => ({
        ...like,
        moves,
        seconds,
      })),
    },
  ];
  return c;
}
it("puts a grip nobody prints above a printed one only if it is faster by the margin", async () => {
  const row = (await loadBase("f2l")).byId("f2l-4000") as Entry;
  const order = (own: number) => {
    const c = sample(row, [
      ["star", 1],
      ["printed", 1.5],
      ["own", own],
      ["odd", 0.5],
    ]);
    preferWritten(c, {
      odd: (v) => v.moves === "odd",
      printed: (v) => v.moves === "star" || v.moves === "printed",
      safe: () => true,
    });
    return c.families[0]?.variants.map((v) => v.moves);
  };
  expect(order(1.5 / (1 + PRINT_MARGIN) - 0.001)).toEqual([
    "star",
    "own",
    "printed",
    "odd",
  ]);
  expect(order(1.5 / (1 + PRINT_MARGIN) + 0.001)).toEqual([
    "star",
    "printed",
    "own",
    "odd",
  ]);
});

it("puts what takes over two seconds and twice the star under the rest", async () => {
  for (const set of ["wv", "vls", "zbll", "sb"] as const)
    for (const c of set === "sb"
      ? await loadSecondBlock()
      : (await loadLayer(set)).cases) {
      const leads = c.families
        .map((f) => f.variants[0] as Variant)
        .filter((v) => !v.retired);
      const star = leads[0] as Variant;
      const slow = leads.map((v) => drags(v, star));
      expect(slow, c.id).toEqual([...slow].sort());
    }
  const row = (await loadLayer("wv")).byKey("2220");
  const last = row?.families
    .flatMap((f) => f.variants.slice(0, 1))
    .filter((v) => !v.retired)
    .at(-1);
  expect(last?.moves).toMatch(/^M2 S2 M2 S2/);
});

it("moves a star only when it breaks a rule itself", async () => {
  const row = (await loadBase("f2l")).byId("f2l-4000") as Entry;
  const star = (odd: boolean, printed: boolean, other: number) => {
    const c = sample(row, [
      ["star", 1],
      ["other", other],
    ]);
    const was = preferWritten(c, {
      odd: (v) => v.moves === "star" && odd,
      printed: (v) => v.moves === "other" || printed,
      safe: () => true,
    });
    expect(was?.moves).toBe(c.preferred === "star" ? undefined : "star");
    return c.preferred;
  };
  expect(star(false, true, 0.9)).toBe("star");
  expect(star(false, false, 1.07)).toBe("other");
  expect(star(false, false, 1.09)).toBe("star");
  expect(star(true, true, 1.07)).toBe("other");
  expect(star(true, true, 1.09)).toBe("star");
});

it("takes the star from one that can cost a slot, else only within 3% of it", async () => {
  const row = (await loadBase("f2l")).byId("f2l-4000") as Entry;
  const lead = (safe: boolean, other: number, votes: number) => {
    const c = sample(row, [["star", 1]]);
    const [own] = c.families;
    const [like] = own?.variants ?? [];
    expect.assert(own && like);
    c.families.push({
      ...own,
      id: "next",
      sourceCount: votes,
      variants: [{ ...like, moves: "next", seconds: other }],
    });
    preferWritten(c, {
      odd: (v) => v.moves === "star",
      printed: () => true,
      safe: (v) => v.moves === "next" || safe,
    });
    return c.preferred;
  };
  expect(lead(true, 1.02, 1)).toBe("next");
  expect(lead(true, 1.04, 9)).toBe("star");
  expect(lead(true, 0.9, 0)).toBe("star");
  expect(lead(false, 1.5, 0)).toBe("next");
});

it("finds a last layer spelt with three kinds of wide turn", () => {
  expect(layerFault("l b d' r f d2 b' z' y'")).toBe("wide");
  expect(layerFault("r U R' U' r' F R F' M' M2")).toBe("joins");
  expect(layerFault("r U R' U' r' F R F'")).toBeUndefined();
});

it("offers no slow writing and marks the ones people do not use, in every trainer list", async () => {
  for (const set of trainerSetIds) {
    const base = await loadBase(set);
    for (const c of await loadTrainerSet(set)) {
      const all = base.byId(c.id)?.families.flatMap((f) => f.variants) ?? [];
      const at = (moves: string) => all.find((v) => v.moves === moves);
      const star = at(c.algs[0]?.moves ?? "");
      if (!star) continue;
      for (const a of c.algs) {
        const v = at(a.moves);
        if (v) expect(drags(v, star), `${c.id} ${a.moves}`).toBe(false);
        const fault = set.startsWith("f2l")
          ? pairFault(set, a.moves)
          : layerFault(a.moves);
        expect(!!a.odd, `${c.id} ${a.moves}`).toBe(!!fault);
      }
    }
  }
  const coll = (await loadTrainerSet("coll")).find(
    (c) => c.id === "coll-01321212",
  );
  expect(
    coll?.retiredAlgs?.some((a) => a.moves.startsWith("L' U2 L U2 R U' L'")),
  ).toBe(true);
});

it("keeps no live writing with turns that are one turn or none", async () => {
  for (const c of [
    ...(await loadBase("cmll")).cases,
    ...(await loadBase("coll")).cases,
    ...(await loadBase("f2l-back-left")).cases,
    ...(await loadSecondBlock()),
  ])
    for (const v of c.families.flatMap((f) => f.variants))
      if (!v.retired) expect(joins(v.moves), `${c.id} ${v.moves}`).toBe(false);
});

for (const slot of SLOTS) {
  const set = pairSets[slot];
  it(`${set} shows the writings people use first`, async () => {
    for (const c of (await loadBase(set)).cases) {
      const live = c.families
        .map((f) => ({ f, variants: f.variants.filter((v) => !v.retired) }))
        .filter(({ variants }) => variants.length);
      const odd = (v: Variant) => !!pairFault(set, v.moves);
      for (const { variants } of live) {
        const rest = variants.filter((v) => v.moves !== c.preferred);
        const faults = rest.map(odd);
        expect(faults, c.id).toEqual([...faults].sort());
        const clean = rest.filter((v) => !odd(v));
        for (const [i, v] of clean.entries())
          if (!prints(v.moves))
            for (const below of clean.slice(i + 1))
              if (prints(below.moves))
                expect(
                  below.seconds,
                  `${c.id}: ${v.moves} above ${below.moves}`,
                ).toBeGreaterThan(v.seconds * (1 + PRINT_MARGIN));
      }
      // Where nothing else came near, an unnumbered case keeps a star that breaks a rule.
      const published = live
        .slice(c.tags.includes("basic") ? 0 : 1)
        .filter(({ f }) => f.sourceCount);
      const faults = published.map(({ variants }) =>
        odd(
          (variants.find((v) => !v.requires.length) ?? variants[0]) as Variant,
        ),
      );
      expect(faults, c.id).toEqual([...faults].sort());
      if (c.tags.includes("basic")) expect(faults[0], c.id).toBe(false);
    }
  });
}

it("records each star that broke a rule and resolves it for who drilled it", async () => {
  const cases = (
    await Promise.all(SLOTS.map((s) => loadTrainerSet(pairSets[s])))
  ).flat();
  expect(Object.keys(MAIN_BEFORE_WRITTEN).sort()).toEqual([
    "f2l-back-4000",
    "f2l-back-4001",
    "f2l-back-left-0111",
    "f2l-back-left-4281",
    "f2l-left-4081",
  ]);
  for (const [id, was] of Object.entries(MAIN_BEFORE_WRITTEN)) {
    const c = cases.find((c) => c.id === id);
    expect(c?.algs[0]?.moves, id).not.toBe(was);
    expect(
      c?.algs.some((a) => a.moves === was || a.aliases?.includes(was)),
      id,
    ).toBe(true);
    expect(mainAt(id, REFERENCE_LIVE_AT), id).toBe(was);
    expect(mainAt(id, WRITTEN_LIVE_AT), id).toBeUndefined();
  }
});

for (const set of ["oll", "pll", "coll", "cmll", "wv", "vls", "zbll"] as const)
  it(`${set} opens without a needless turn and puts a joined writing last`, async () => {
    const { cases } =
      set === "wv" || set === "vls" || set === "zbll"
        ? await loadLayer(set)
        : await loadBase(set);
    for (const c of cases) {
      const live = c.families.filter((f) => f.variants.some((v) => !v.retired));
      for (const f of live)
        for (const v of f.variants)
          if (!v.retired)
            expect(plainWriting(set, v.moves, v.auf), v.moves).toBeUndefined();
      // What takes far too long stands lower still.
      const star = live[0]?.variants[0] as Variant;
      const joined = live
        .map((f) => f.variants[0] as Variant)
        .filter((v) => !drags(v, star))
        .map((v) => joins(v.moves));
      expect(joined, c.id).toEqual([...joined].sort());
      expect(joins(c.preferred), c.id).toBe(false);
    }
  });
