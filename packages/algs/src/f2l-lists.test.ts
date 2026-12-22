import { cubeState } from "@cubehaus/cube";
import { crossSolved, SLOTS, slotsSolved } from "@cubehaus/cube/pieces";
import { expect, it } from "vitest";
import { loadBase, loadPairs, ranked } from "./base";
import leads from "./candidates/f2l-leads.json";
import lists from "./candidates/f2l-lists.json";
import setups from "./candidates/f2l-setups.json";
import { scoreExecution } from "./execution";
import { pairLists } from "./f2l-lists";
import { f2lOrder } from "./f2l-order";
import { orderPairFamilies, PRINT_MARGIN } from "./list-order";
import { executionKey } from "./merge-variants";
import {
  heldSlots,
  inspectPair,
  pairFaces,
  pairSets,
  simplify,
  turns,
} from "./pair-state";
import {
  MAIN_BEFORE_SOLVES,
  MAIN_BEFORE_WRITTEN,
  mainAt,
  REFERENCE_LIVE_AT,
  WRITTEN_LIVE_AT,
} from "./replaced";
import * as trainer from "./trainer";
import { MIN_SOLVERS } from "./used";
import { placedByUse } from "./used-fixtures";
import { pairFault, prints } from "./written";

it("keeps earlier transferred grips and their saved aliases after adding a direct listing", async () => {
  for (const [set, id, moves] of [
    ["f2l", "f2l-0031", "d R' U R U' R' U R U' R' U' R y"],
    ["f2l-left", "f2l-left-0000", "U2 L2 U2 L U L' U L2"],
    ["f2l-back", "f2l-back-0000", "U2 y R2 U2 R' U' R U' R2 y'"],
    ["f2l-back-left", "f2l-back-left-0000", "d' R' U R U R' U R U' R' U R y'"],
  ] as const) {
    const c = (await trainer.loadTrainerSet(set)).find((c) => c.id === id);
    expect(
      c?.algs.filter((a) => a.moves === moves || a.aliases?.includes(moves)),
      id,
    ).toHaveLength(1);
  }
});

it("preserves earlier defaults without starting a new interval for an alias", async () => {
  for (const slot of SLOTS) {
    const set = pairSets[slot];
    for (const c of await trainer.loadTrainerSet(set)) {
      const old = leads[c.id as keyof typeof leads];
      const first = c.algs[0];
      expect.assert(first && old, c.id);
      const same = (moves: string) =>
        executionKey(set, old) === executionKey(set, moves);
      const before = MAIN_BEFORE_SOLVES[c.id];
      expect(mainAt(c.id, REFERENCE_LIVE_AT - 1), c.id).toBe(
        before && same(before) ? before : same(first.moves) ? undefined : old,
      );
      expect(mainAt(c.id, REFERENCE_LIVE_AT), c.id).toBe(
        MAIN_BEFORE_WRITTEN[c.id] ?? MAIN_BEFORE_SOLVES[c.id],
      );
      expect(mainAt(c.id, WRITTEN_LIVE_AT), c.id).toBe(
        MAIN_BEFORE_SOLVES[c.id],
      );
    }
  }
});

it("keeps the reference insertions only when their helper slot is free", async () => {
  const pairs = await loadPairs();
  for (const [slot, key, free, moves] of [
    ["FL", "BURUR", "FR", "R U' R' U' L' U L"],
    ["BL", "BULFU", "BR", "y R U' R2 U' R y'"],
  ] as const) {
    const set = pairSets[slot];
    const row = (await loadBase(set)).byKey(key);
    expect.assert(row);
    const match = (v: { moves: string }) =>
      executionKey(set, v.moves) === executionKey(set, moves);
    expect(lists[set]).toContainEqual({ moves, source: "list44" });
    expect(ranked(set, row).some(match)).toBe(false);
    expect(pairs.forPair(slot, key).some(match)).toBe(false);
    expect(pairs.forPair(slot, key, [free]).find(match)?.requires).toEqual([
      free,
    ]);
  }
});

it("keeps the faster star on a tie and caps the cost of switching families in both pickers", async () => {
  const pairs = await loadPairs();
  // Two such stars stood until the count of solvers.
  expect(MAIN_BEFORE_SOLVES).toMatchObject({
    "f2l-4000": "F' U F U R U' R'",
    "f2l-0080": "R U R' U' R U R' U' R U R'",
  });
  for (const [slot, id, lead, votes] of [
    ["BR", "f2l-back-0080", "U' R' U R U' R' U R U' R' U R", [8, 8]],
  ] as const) {
    const set = pairSets[slot];
    const row = (await loadBase(set)).byId(id);
    const first = row?.families[0];
    expect.assert(row && first);
    expect(row.preferred, id).toBe(lead);
    expect(row.families.slice(0, 2).map((f) => f.sourceCount)).toEqual(votes);
    const cases = await trainer.loadTrainerSet(set);
    expect(cases.find((c) => c.id === id)?.algs[0]?.moves).toBe(lead);
    expect(ranked(set, row)[0]?.variant.moves).toBe(lead);
    expect(pairs.forPair(slot, row.key)[0]?.family).toBe(first.id);
  }
});

it("checks the exact old writing at 3% and disallows even a small slowdown on tied votes", async () => {
  const row = (await loadBase("f2l")).byId("f2l-4000");
  expect.assert(row);
  function choose(seconds: number, votes: number) {
    const c = structuredClone(row);
    expect.assert(c);
    const incumbent = c.families.find((f) => f.sourceCount === 7);
    const next = c.families.find((f) => f.sourceCount === 8);
    const old = incumbent?.variants[0];
    const other = incumbent?.variants[1];
    const lead = next?.variants[0];
    expect.assert(incumbent && next && old && other && lead);
    c.families = [incumbent, next];
    incumbent.variants = votes === 7 ? [old] : [old, other];
    next.variants = [lead];
    next.sourceCount = votes;
    old.seconds = 1.9;
    other.seconds = 1.7;
    lead.seconds = seconds;
    if (votes === 7) lead.moves = "R U R'";
    orderPairFamilies(c, old);
    return c.families[0]?.variants[0]?.moves;
  }
  expect(choose(1.957, 8)).toBe("U' F' U F R' F R F'");
  expect(choose(1.9572, 8)).toBe("F' U F U R U' R'");
  expect(choose(1.9001, 7)).toBe("F' U F U R U' R'");
  expect(choose(1.9, 7)).toBe("R U R'");
});

it("prefers fewer F/B turns, then rotations, only among close equally supported writings", async () => {
  const c = structuredClone((await loadBase("f2l")).byId("f2l-4000"));
  const sample = c?.families[0]?.variants[0];
  expect.assert(c && sample);
  const family = (
    moves: string,
    seconds: number,
    sourceCount = 5,
    trusted = false,
  ) => ({
    id: moves,
    sourceCount,
    trusted,
    variants: [{ ...sample, moves, seconds }],
  });
  c.families = [
    family("F", 1),
    family("y R y'", 1.01),
    family("R", 1.03),
    family("L", 1.04, 5, true),
    family("B B", 2, 6),
    family("R2", 1.05),
    family("L2", 1.06, 5, true),
  ];
  const previous = c.families[4]?.variants[0];
  expect.assert(previous);
  orderPairFamilies(c, previous);
  expect(c.families.map((f) => f.id)).toEqual([
    "B B",
    "R",
    "y R y'",
    "F",
    "L",
    "L2",
    "R2",
  ]);
});

it("counts the reference once across repeated angles, slots and mirrors", async () => {
  const row = (await loadBase("f2l")).byId("f2l-0131");
  expect.assert(row);
  expect(row.families[1]).toMatchObject({ sourceCount: 7, trusted: true });
  expect(ranked("f2l", row)[1]?.moves).toBe("U2 r U' R' U R U r'");
  const holds = lists.f2l.filter((v) => v.source === "list44");
  for (const head of ["", "U ", "U2 "])
    expect(holds.some((v) => v.moves === `${head}R' U2 R2 U R'`)).toBe(true);
});

it("includes the wide insertion from the Learn picture in the first three", async () => {
  const id = f2lOrder("f2l")[5]?.id;
  expect(id).toBe("f2l-0131");
  const c = (await trainer.loadTrainerSet("f2l")).find((c) => c.id === id);
  const moves = "U2 r U' R' U R U r'";
  expect(c?.algs.slice(0, 3)).toContainEqual(
    expect.objectContaining({ moves, auf: 0 }),
  );
  expect.assert(id);
  const row = (await loadBase("f2l")).byId(id);
  expect.assert(row);
  expect(
    ranked("f2l", row)
      .slice(0, 3)
      .map((o) => o.moves),
  ).toContain(moves);
});

it("charges for breaking the wrist run to reach across the front", () => {
  const cost = (moves: string) => scoreExecution(moves, { set: "f2l" }).seconds;
  expect(cost("r U' r' U2 r U r'")).toBeLessThan(cost("F' L' U2 L F"));
  expect(cost("y' R' U2 R U R' U' R y")).toBeLessThan(
    cost("F' U2 F U F' U' F"),
  );
});

it("provides the trainer setup for the moves left after the picture takes the head", () => {
  expect(trainer).toHaveProperty("setupOf");
});

for (const slot of SLOTS) {
  const set = pairSets[slot];
  it(`${set} orders families by distinct lists and has one live default`, async () => {
    const db = await loadBase(set);
    for (const c of db.cases) {
      const live = c.families.filter((f) => f.variants.some((v) => !v.retired));
      const counts = live.map((f) => f.sourceCount);
      expect(counts[0], c.id).toBeTypeOf("number");
      // By count, except that a published family that can only be written oddly goes
      // under the others (written.test.ts).
      const place = (f: (typeof live)[number]) => {
        const v = f.variants.filter((v) => !v.retired);
        const shown = v.find((v) => !v.requires.length) ?? v[0];
        return f.sourceCount && pairFault(set, shown?.moves ?? "") ? 1 : 0;
      };
      const { placed } = await placedByUse(c);
      const rest = live.slice(1).filter((f) => f.sourceCount && !placed.has(f));
      expect(
        rest.map((f) => f.sourceCount),
        c.id,
      ).toEqual(
        [...rest]
          .sort(
            (a, b) =>
              place(a) - place(b) ||
              (b.sourceCount ?? 0) - (a.sourceCount ?? 0),
          )
          .map((f) => f.sourceCount),
      );
      expect(
        live
          .slice(1)
          .filter((f) => !placed.has(f))
          .slice(rest.length)
          .some((f) => f.sourceCount),
      ).toBe(false);
      const preferred = live
        .flatMap((f) => f.variants)
        .filter((v) => !v.retired && v.moves === c.preferred);
      expect(preferred, c.id).toHaveLength(1);
      expect(live[0]?.variants[0], c.id).toBe(preferred[0]);
      if (c.tags.includes("basic")) {
        expect(counts[0], c.id).toBeGreaterThan(0);
        expect(preferred[0]?.requires).toEqual([]);
      }
      const was = leads[c.id as keyof typeof leads];
      const prior = live.find((f) =>
        f.variants.some(
          (v) =>
            !v.retired &&
            (v.moves === was || v.aliases?.some((a) => a.moves === was)),
        ),
      );
      const old = prior?.variants
        .flatMap((v) => [v, ...(v.aliases ?? [])])
        .find((a) => a.moves === was);
      const lead = preferred[0];
      expect.assert(prior && old && lead, c.id);
      const own = heldSlots(c.key, slot);
      const safe = (v: { requires: readonly string[] }) =>
        v.requires.every((s) => own.includes(s as typeof slot));
      expect(safe(lead), `${c.id} ${lead.moves}`).toBe(true);
      // The count of solvers has its own limit (used.test.ts).
      if (placed.size) continue;
      const before = prior.variants.find(
        (v) => v.moves === was || v.aliases?.some((a) => a.moves === was),
      );
      expect.assert(before, c.id);
      // One that could cost a slot had to go.
      if (!safe(before)) continue;
      const seconds = scoreExecution(was, {
        set,
        before: old.auf,
        after: 0,
      }).seconds;
      // One that broke a rule for a writing gave way within its own limits.
      if (lead.moves !== was && (pairFault(set, was) || !prints(was))) {
        const limit = live[0] === prior ? 1 + PRINT_MARGIN : 1.03;
        expect(lead.seconds / seconds, c.id).toBeLessThanOrEqual(
          limit + Number.EPSILON,
        );
        continue;
      }
      if (live[0] !== prior)
        expect(lead.seconds, c.id).toBeLessThanOrEqual(
          seconds * 1.03 + Number.EPSILON,
        );
      if (counts[0] === prior.sourceCount)
        expect(lead.seconds, c.id).toBeLessThanOrEqual(seconds);
      if ((counts[0] ?? 0) < (counts[1] ?? 0)) {
        expect(lead.moves, c.id).toBe(was);
        expect(live[1]?.variants[0]?.seconds, c.id).toBeGreaterThan(
          seconds * 1.03,
        );
      }
    }
  });
  it(`${set} has a single opening adjustment across every live writing`, async () => {
    for (const c of (await loadBase(set)).cases)
      for (const f of c.families)
        for (const v of f.variants)
          if (!v.retired) {
            expect(v.moves, c.id).not.toMatch(
              /^(?:[Udy][2']? [Udy]|U[2']? [xzuD])/,
            );
            expect(v.moves, c.id).not.toMatch(
              /^(?:D y |D' y' |u y' |u' y |y' u |y u' )/,
            );
          }
  });
  it(`${set} keeps observed executions, counts each publisher once and limits extra families`, async () => {
    const db = await loadBase(set);
    const evidence = pairLists(slot);
    const seen = new Set<string>();
    const positions = new Set<string>();
    for (const c of db.cases) {
      const row = evidence.get(c.key);
      const live = c.families.filter((f) => f.variants.some((v) => !v.retired));
      if (row?.families.size)
        expect(live[0]?.sourceCount, c.id).toBeGreaterThan(0);
      if (c.tags.includes("basic"))
        expect(ranked(set, c)[0]?.variant.moves, c.id).toBe(c.preferred);
      for (const setup of c.setups ?? []) positions.add(setup);
      const { solvers } = await placedByUse(c);
      const machines = live.filter(
        (f) => !f.sourceCount && solvers(f) < MIN_SOLVERS,
      );
      expect(machines.length, c.id).toBeLessThanOrEqual(3);
      for (const f of live) {
        const observations = row?.families.get(f.canonicalId ?? f.id);
        expect(f.sourceCount, c.id).toBe(observations?.sources.size ?? 0);
        expect(!!f.trusted, c.id).toBe(!!observations?.sources.has("list44"));
        const first = f.variants[0];
        expect.assert(first);
        if (!f.sourceCount) {
          expect(first.stm, c.id).toBeLessThanOrEqual(10);
          expect(first.seconds, c.id).toBeLessThanOrEqual(1.16);
          expect(first.regrips, c.id).toBeLessThanOrEqual(1);
        }
        for (const v of f.variants)
          if (!v.retired) {
            const words = [v.moves, ...(v.aliases ?? []).map((a) => a.moves)];
            for (const word of words) seen.add(word);
            const rank = Math.min(
              ...words.map((m) => observations?.ranks.get(m) ?? Infinity),
            );
            expect(v.sourceRank, v.moves).toBe(
              rank === Infinity ? undefined : rank,
            );
          }
      }
    }
    for (const { moves } of lists[set])
      expect(seen.has(moves), moves).toBe(true);
    for (const { moves } of setups[set])
      expect(positions.has(moves), moves).toBe(true);
  });
  it(`${set} sets up every writing at its own angle`, async () => {
    const db = await loadBase(set);
    for (const c of db.cases)
      for (const f of c.families)
        for (const v of f.variants) {
          const p = inspectPair(slot, v.moves);
          const setup = trainer.setupOf(set, v);
          const state = cubeState(3, setup);
          const end = cubeState(3, `${setup} ${v.moves}`);
          if (
            p?.key !== c.key ||
            pairFaces(state, slot) !== p.faces ||
            !crossSolved(state) ||
            !crossSolved(end) ||
            !slotsSolved(end).includes(slot) ||
            slotsSolved(state).some((s) => !slotsSolved(end).includes(s))
          )
            throw Error(`${c.id} ${setup} / ${v.moves}`);
        }
  }, 30000);
}

// Compare observed executions from exactly the same picture. Include
// disagreements as well as examples that motivated the calibration.
it("favours the more widely listed wrist flow in most matched comparisons", async () => {
  const sample = new Map<string, boolean>();
  for (const slot of SLOTS) {
    const set = pairSets[slot];
    const lists = pairLists(slot);
    for (const c of (await loadBase(set)).byTag("basic")) {
      const observed = c.families.flatMap((f) => {
        const family = lists.get(c.key)?.families.get(f.canonicalId ?? f.id);
        return f.variants
          .filter((v) => !v.requires.length && !v.retired)
          .flatMap((v) => [v, ...(v.aliases ?? [])])
          .filter((v) => family?.direct.has(v.moves))
          .map((v) => {
            const moves = simplify(
              [turns[v.auf], v.moves].filter(Boolean).join(" "),
            );
            return {
              moves,
              count: f.sourceCount ?? 0,
              seconds: scoreExecution(moves, { set, before: 0, after: 0 })
                .seconds,
            };
          });
      });
      for (const a of observed)
        for (const b of observed) {
          if (
            a.count > b.count &&
            /^[RUry2' ]+$/.test(a.moves) &&
            /[FLB]/.test(b.moves) &&
            !/[yd]/.test(b.moves)
          )
            sample.set(
              [c.id, a.moves, b.moves].join(" / "),
              a.seconds < b.seconds,
            );
        }
    }
  }
  expect(sample.size).toBeGreaterThan(200);
  expect(
    [...sample.values()].filter(Boolean).length / sample.size,
  ).toBeGreaterThan(0.7);
});
