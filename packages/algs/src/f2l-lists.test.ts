import { cubeState } from "@cubehaus/cube";
import { crossSolved, SLOTS, slotsSolved } from "@cubehaus/cube/pieces";
import { expect, it } from "vitest";
import { loadBase, ranked } from "./base";
import lists from "./candidates/f2l-lists.json";
import setups from "./candidates/f2l-setups.json";
import { scoreExecution } from "./execution";
import { pairLists } from "./f2l-lists";
import { f2lOrder } from "./f2l-order";
import {
  inspectPair,
  pairFaces,
  pairSets,
  simplify,
  turns,
} from "./pair-state";
import * as trainer from "./trainer";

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
      expect(counts, c.id).toEqual(
        [...counts].sort((a, b) => (b ?? 0) - (a ?? 0)),
      );
      const preferred = live
        .flatMap((f) => f.variants)
        .filter((v) => !v.retired && v.moves === c.preferred);
      expect(preferred, c.id).toHaveLength(1);
      expect(live[0]?.variants[0], c.id).toBe(preferred[0]);
      if (c.tags.includes("basic")) {
        expect(counts[0], c.id).toBeGreaterThan(0);
        expect(preferred[0]?.requires).toEqual([]);
      }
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
      const machines = live.filter((f) => !f.sourceCount);
      expect(machines.length, c.id).toBeLessThanOrEqual(3);
      for (const f of live) {
        const observations = row?.families.get(f.canonicalId ?? f.id);
        expect(f.sourceCount, c.id).toBe(observations?.sources.size ?? 0);
        const first = f.variants[0];
        expect.assert(first);
        if (!f.sourceCount) {
          expect(first.stm, c.id).toBeLessThanOrEqual(10);
          expect(first.seconds, c.id).toBeLessThanOrEqual(1.16);
          expect(first.regrips, c.id).toBeLessThanOrEqual(1);
        }
        for (const v of f.variants)
          if (!v.retired) {
            seen.add(v.moves);
            if (observations?.ranks.has(v.moves))
              expect(v.sourceRank).toBe(observations.ranks.get(v.moves));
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
          .filter(
            (v) =>
              !v.requires.length && !v.retired && family?.direct.has(v.moves),
          )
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
