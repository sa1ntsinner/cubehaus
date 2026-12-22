import { execFileSync } from "node:child_process";
import { cubeState } from "@cubehaus/cube";
import { crossSolved, findPiece, slotsSolved } from "@cubehaus/cube/pieces";
import { expect, it } from "vitest";
import {
  type Entry,
  loadBase,
  loadLayer,
  loadSecondBlock,
  ranked,
  scoringSet,
  type Variant,
} from "./base";
import reference from "./candidates/list29.json";
import standard from "./candidates/list29-standard.json";
import { scoreExecution } from "./execution";
import { closeFrame } from "./family";
import { joins } from "./joins";
import { layerGoal } from "./layer-key";
import {
  compareVariants,
  drags,
  orderFamilies,
  trainerDefault,
} from "./list-order";
import { loadTrainerSet } from "./load-set";
import { inverse, turns } from "./pair-state";
import { MAIN_BEFORE_LIST_ORDER, MAIN_BEFORE_SOLVES } from "./replaced";
import { setupOf } from "./setup";
import { placedByUse } from "./used-fixtures";

const sets = ["pll", "oll", "coll", "cmll", "wv", "vls", "zbll", "sb"] as const;
type SetName = (typeof sets)[number];
async function rows(set: SetName) {
  if (set === "sb") return loadSecondBlock();
  if (set === "wv" || set === "vls" || set === "zbll")
    return (await loadLayer(set)).cases;
  return (await loadBase(set)).cases;
}

for (const set of sets) {
  it(`${set} keeps each reference writing and the best rank per execution`, async () => {
    const listed = new Map<string, { id: string; variant: Variant }>();
    const first = new Map<Variant, number>();
    for (const c of await rows(set))
      for (const f of c.families)
        for (const v of f.variants)
          if (v.listed && !v.retired)
            for (const { moves } of [v, ...(v.aliases ?? [])])
              listed.set(moves, { id: c.id, variant: v });
    const adjustments =
      set === "cmll" || set === "sb" ? ["", "M", "M2", "M'"] : [""];
    const sources: SetName[] = [set];
    if (set === "vls") sources.push("wv");
    if (set === "zbll") sources.push("pll");
    const positions = new Map<string, number>();
    for (const source of sources) {
      for (const { moves } of reference[source]) {
        const hit = adjustments
          .map((m) => listed.get(closeFrame(`${moves} ${m}`.trim())))
          .find((v) => v?.variant.sourceRank);
        expect.assert(hit, moves);
        const rank = (positions.get(hit.id) ?? 0) + 1;
        positions.set(hit.id, rank);
        if (!first.has(hit.variant)) first.set(hit.variant, rank);
        expect(hit.variant.sourceRank, moves).toBe(first.get(hit.variant));
      }
      if (source === "oll" || source === "pll")
        for (const { moves } of standard[source])
          expect(listed.has(closeFrame(moves)), moves).toBe(true);
    }
    expect(positions.size).toBe((await rows(set)).length);
  });

  it(`${set} has a unique listed default and sorts by independent listings and cost`, async () => {
    const entries = await rows(set);
    const layer =
      set === "wv" || set === "vls" || set === "zbll"
        ? await loadLayer(set)
        : null;
    const training =
      set === "pll" || set === "oll" || set === "coll" || set === "cmll"
        ? await loadTrainerSet(set)
        : [];
    for (const c of entries) {
      const active = c.families.filter((f) =>
        f.variants.some((v) => !v.retired),
      );
      const live = active.flatMap((f) => f.variants.filter((v) => !v.retired));
      expect(active[0]?.sourceCount, c.id).toBeGreaterThan(0);
      const star = live.find((v) => v.moves === c.preferred);
      const { placed, count } = await placedByUse(c);
      const byLists = active.filter((f) => !placed.has(f));
      for (const [i, f] of byLists.entries()) {
        const next = byLists[i + 1];
        if (!next) break;
        // A spelling with turns that undo each other goes last, and so does one that
        // takes far longer than the star.
        const [lead] = next.variants;
        if (lead && star && (joins(lead.moves) || drags(lead, star))) continue;
        expect(f.sourceCount, c.id).toBeGreaterThanOrEqual(
          next.sourceCount ?? 0,
        );
        // The star stays first when a rival's shorter spelling makes that one cheaper.
        // Within 3% the number of solvers decides.
        if (
          f.sourceCount === next.sourceCount &&
          f.variants[0]?.moves !== c.preferred
        )
          expect(f.variants[0]?.seconds, c.id).toBeLessThanOrEqual(
            (next.variants[0]?.seconds ?? 0) *
              (count(f) > count(next) ? 1.03 + Number.EPSILON : 1),
          );
      }
      expect(
        live.filter((v) => v.moves === c.preferred),
        c.id,
      ).toHaveLength(1);
      if (c.id === "pll-01322031")
        expect(MAIN_BEFORE_SOLVES[c.id]).toBe(
          "D R' U' R U D' R2 U R' U R U' R U' R2",
        );
      else if (!training.length) expect(live[0]?.moves, c.id).toBe(c.preferred);
      expect(live.find((v) => v.moves === c.preferred)?.listed, c.id).toBe(
        true,
      );
      expect(live[0]?.listed, c.id).toBe(true);
      expect(c.setups?.length, c.id).toBe(1);
      for (const v of live.filter((v) => !v.listed)) {
        expect(v.stm, c.id).toBeLessThanOrEqual(12);
        expect(v.seconds, c.id).toBeLessThanOrEqual(1.05);
        expect(v.regrips, c.id).toBeLessThanOrEqual(1);
      }
      const picks = layer
        ? layer.ranked(c)
        : ranked(set === "sb" ? "f2l" : scoringSet(set), c);
      expect(
        picks.map((r) => r.variant.moves),
        c.id,
      ).toEqual(active.map((f) => f.variants[0]?.moves));
      if (training.length) {
        const order = [
          c.preferred,
          // The trainer leaves out what takes far longer than the star.
          ...picks
            .filter((r) => !star || !drags(r.variant, star))
            .map((r) => r.variant.moves)
            .filter((m) => m !== c.preferred),
        ];
        expect(
          training
            .find((x) => x.id === c.id)
            ?.algs.slice(0, order.length)
            .map((a) => a.moves),
          c.id,
        ).toEqual(order);
      }
    }
  }, 30000);
  it(`${set} plays every setup and writing, including stored choices`, async () => {
    for (const c of await rows(set))
      for (const f of c.families)
        for (const v of f.variants) {
          const setup = setupOf(set, v);
          const held = closeFrame(v.moves);
          const path = `${setup} ${held}`;
          if (set === "wv" || set === "vls" || set === "zbll") {
            if (
              !c.pictureMoves ||
              !layerGoal(set, path) ||
              !layerGoal(
                set,
                [inverse(c.pictureMoves), turns[v.auf], held]
                  .filter(Boolean)
                  .join(" "),
              )
            )
              throw Error(`${c.id} ${path}`);
          } else if (set === "sb") {
            const s = cubeState(
              3,
              [c.setups?.[0], turns[v.auf], held].join(" "),
            );
            if (
              slotsSolved(s).length !== 4 ||
              !["DR", "DL"].every((piece) => findPiece(s, piece).home)
            )
              throw Error(`${c.id} ${v.moves}`);
          } else {
            const s = cubeState(3, path);
            if (
              slotsSolved(s).length !== 4 ||
              (set !== "cmll" &&
                (!crossSolved(s) || !s.U.every((x) => x === "U"))) ||
              ![0, 2, 6, 8].every((i) => s.U[i] === "U")
            )
              throw Error(path);
            if (set !== "oll")
              for (const side of ["F", "R", "B", "L"] as const)
                if (
                  s[side][0] !== s[side][2] ||
                  (set === "pll" && s[side][0] !== s[side][1])
                )
                  throw Error(path);
          }
        }
  }, 30000);
}

it("counts a publisher once even when both H grips and a standard repeat", async () => {
  const h = (await loadBase("pll")).cases.find((c) => c.label === "H");
  const family = h?.families[0];
  // list24, list29, list30, list33, list34 and tracker. Same words
  // across publishers count separately. Opposite U directions do not.
  expect(family?.sourceCount).toBe(6);
  expect(family?.variants.map((v) => v.sourceRank)).toEqual(
    expect.arrayContaining([1, 2]),
  );
});

it("includes exactly 3% on the previous writing, even with a cheaper grip in its family", async () => {
  const row = structuredClone((await loadBase("oll")).byId("oll-00001212"));
  const lead = row?.families[0]?.variants[0];
  const old = row?.families[1]?.variants.find(
    (v) => v.moves === "R U R' U R U' R' U R U2 R'",
  );
  expect.assert(row && lead && old);
  old.seconds = 1.9;
  lead.seconds = 1.957;
  expect(trainerDefault(row, old.moves)).toBe(lead.moves);
  lead.seconds = 1.9572;
  expect(trainerDefault(row, old.moves)).toBe(old.moves);
});

it("allows a different writing of the same family beyond 3%", async () => {
  const row = structuredClone((await loadBase("pll")).byId("pll-01232301"));
  const lead = row?.families[0]?.variants[0];
  const old = row?.families[0]?.variants[1];
  expect.assert(row && lead && old);
  lead.seconds = old.seconds * 1.1;
  expect(trainerDefault(row, old.moves)).toBe(lead.moves);
});

// Compare to the branch point where available, including retired records.
// Source archives and shallow clones can still run the replay checks.
function original(set: SetName) {
  const revision = set === "sb" ? "6a2915e8" : "6eda656c";
  try {
    execFileSync("git", ["cat-file", "-e", revision], { stdio: "ignore" });
  } catch {
    return undefined;
  }
  const data = JSON.parse(
    execFileSync(
      "git",
      ["show", `${revision}:packages/algs/src/data/base/${set}.json`],
      { maxBuffer: 8000000 },
    ).toString(),
  );
  return (data.cases ?? data) as Entry[];
}
for (const set of sets) {
  const previous = original(set);
  if (set === "oll" || set === "pll" || set === "coll" || set === "cmll")
    it.skipIf(!previous)(
      `${set} changes family only within 3% of the exact old default and records only changes`,
      async () => {
        const db = await loadBase(set);
        for (const { id, preferred } of previous ?? []) {
          const row = db.byId(id);
          expect.assert(row, id);
          // The order of the lists alone, before the count of solvers.
          const { placed } = await placedByUse(row);
          const byLists = placed.size
            ? row.families
                .map((f) => ({
                  ...f,
                  variants: [...f.variants].sort(compareVariants),
                }))
                .sort(orderFamilies)
            : row.families;
          const star = MAIN_BEFORE_SOLVES[id] ?? row.preferred;
          const family = byLists[0];
          const lead = family?.variants[0];
          const old = row?.families
            .flatMap((f) => f.variants)
            .find(
              (v) =>
                v.moves === preferred ||
                v.aliases?.some((a) => a.moves === preferred),
            );
          expect.assert(family && lead && old, id);
          const angle =
            old.moves === preferred
              ? old.auf
              : old.aliases?.find((a) => a.moves === preferred)?.auf;
          expect.assert(angle !== undefined, id);
          const exact = scoreExecution(preferred, {
            set,
            before: angle,
            after: 0,
          });
          const change =
            id !== "pll-01322031" &&
            lead.moves !== preferred &&
            (family.variants.includes(old) ||
              lead.seconds <= exact.seconds * 1.03);
          expect(star, id).toBe(change ? lead.moves : preferred);
          expect(MAIN_BEFORE_LIST_ORDER[id], id).toBe(
            change ? preferred : undefined,
          );
        }
      },
    );
  it.skipIf(!previous)(
    `${set} preserves the main case, family and writing at its saved angle`,
    async () => {
      const current = new Map((await rows(set)).map((c) => [c.id, c]));
      for (const c of previous ?? []) {
        const row = current.get(c.id);
        expect(row?.state, c.id).toBe(c.state);
        for (const f of c.families) {
          const family = row?.families.find((x) => x.id === f.id);
          expect(family, c.id).toBeDefined();
          for (const v of f.variants)
            expect(
              family?.variants
                .flatMap((x) => [x, ...(x.aliases ?? [])])
                .some((x) => x.moves === v.moves && x.auf === v.auf),
              `${c.id} ${v.moves}`,
            ).toBe(true);
        }
      }
    },
  );
}

it("indexes all layer subsets by the model's edge or corner orientations", async () => {
  const vls = await loadLayer("vls");
  for (const mask of [
    "0000",
    "0011",
    "0101",
    "0110",
    "1001",
    "1010",
    "1100",
    "1111",
  ])
    expect(vls.byTag(mask)).toHaveLength(27);
  const zbll = await loadLayer("zbll");
  for (const co of [
    "0012",
    "0021",
    "0102",
    "0111",
    "0222",
    "1122",
    "1212",
    "0000",
  ])
    expect(zbll.byTag(co), co).toHaveLength(
      co === "0000" ? 21 : co === "1212" ? 40 : 72,
    );
});
