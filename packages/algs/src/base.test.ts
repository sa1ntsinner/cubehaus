import { cubeState } from "@cubehaus/cube";
import type { Slot } from "@cubehaus/cube/pieces";
import { crossSolved, SLOTS, slotsSolved } from "@cubehaus/cube/pieces";
import { expect, it } from "vitest";
import { classify, familyId, loadBase, loadPairs } from "./base";
import { loadTrainerSet, trainerSetIds } from "./load-set";
import { loadOllcp } from "./ollcp-set";
import { inverse, pairFaces, pairSets, turns } from "./pair-state";

it("keeps every saved choice and default under its original id", async () => {
  for (const set of [...trainerSetIds, "ollcp"] as const) {
    const original =
      set === "ollcp" ? await loadOllcp() : await loadTrainerSet(set);
    const db = await loadBase(set);
    for (const c of original) {
      const row = db.byId(c.id);
      expect(row?.preferred).toBe(c.algs[0]?.moves);
      expect(
        row?.families.flatMap((f) => f.variants.map((v) => v.moves)),
      ).toEqual(
        expect.arrayContaining(
          [...c.algs, ...(c.retiredAlgs ?? [])].map((a) => a.moves),
        ),
      );
      expect(db.byTag(c.group)).toContain(row);
    }
  }
}, 120000);

it("groups mirrors, frame changes and end adjustments", () => {
  const id = familyId("R U R'");
  for (const a of ["U2 L' U' L U", "B U B'", "y R U R' y'", "R U R' U2"])
    expect(familyId(a)).toBe(id);
  expect(familyId("R U2 R'")).not.toBe(id);
});

it("classifies new executions and rejects broken input", async () => {
  expect(await classify("f2l", "U R U R’")).toContain("f2l-0120");
  expect(await classify("f2l", "R rubbish U R'")).toEqual([]);
  expect(await classify("f2l", "R")).toEqual([]);
});

it("ranks executable steps with the exact setup and preserves finished work", async () => {
  const db = await loadPairs();
  for (const setup of [
    "R U' R' U2",
    "R U R' L' U2 L",
    "D R U R' D'",
    "F' U F B U' B' R U R' U",
  ]) {
    const state = cubeState(3, setup);
    const done = slotsSolved(state);
    for (const style of ["fast", "beginner", "oh-left", "oh-right"] as const) {
      const ranks = db.rankPairs(state, style);
      expect(ranks.length).toBe(4 - done.length);
      expect(ranks.map((r) => r.cost)).toEqual(
        ranks.map((r) => r.cost).sort((a, b) => a - b),
      );
      for (const r of ranks) {
        const result = cubeState(3, `${setup} ${r.moves}`);
        expect(crossSolved(result)).toBe(true);
        expect(slotsSolved(result)).toEqual(
          expect.arrayContaining([...done, r.slot]),
        );
        expect(
          db.options(r.slot, state, [], style).every((o) => !o.requires.length),
        ).toBe(true);
      }
    }
  }
  expect(db.rankPairs(cubeState(3, "R"))).toEqual([]);
  for (const slot of SLOTS)
    expect(db.options(slot, cubeState(3, ""))).toEqual([]);
});

it("reclassifies every published execution from its actual moves", async () => {
  for (const set of [...trainerSetIds, "ollcp"] as const) {
    const db = await loadBase(set);
    expect(db.cases.length).toBe(db.expected);
    for (const c of db.cases)
      for (const f of c.families)
        for (const v of f.variants) {
          expect(v.auf).toBeGreaterThanOrEqual(0);
          expect(await classify(set, v.moves)).toContain(c.id);
        }
  }
}, 120000);

it("checks both halves of an offset insertion, including the undo", async () => {
  const db = await loadPairs();
  const state = cubeState(3, "D R U R' D'");
  const option = db.options("FR", state, ["FL"]).find((o) => o.pseudo);
  expect(option?.moves).toBe("D R U' R' D'");
  expect(option?.variant.restore).toBe("D'");
  expect(db.options("FR", state, ["BR"]).some((o) => o.pseudo)).toBe(false);
  expect(
    db
      .options("FR", cubeState(3, "D R U R' D' L' U L"))
      .some((o) => o.moves === option?.moves && o.pseudo),
  ).toBe(false);
});

it("has a protected route for every legal free-slot mask and every grip", async () => {
  const db = await loadPairs();
  for (const slot of SLOTS) {
    const data = await loadBase(pairSets[slot]);
    const mirrored = await loadBase(
      pairSets[slot.replace(/[LR]/g, (c) => (c === "L" ? "R" : "L")) as Slot],
    );
    expect(data.byTag("basic")).toHaveLength(41);
    for (const c of data.cases) {
      expect(mirrored.byId(c.mirror as string)?.mirror).toBe(c.id);
      const variants = c.families
        .flatMap((f) => f.variants)
        .filter((v) => !v.retired);
      for (let mask = 0; mask < 16; mask++) {
        const open = SLOTS.filter((s, i) => s === slot || mask & (1 << i));
        const places = [c.key.slice(0, 3), c.key.slice(3)].map((s) =>
          [...s].sort().join(""),
        );
        if (
          SLOTS.some(
            (s) =>
              !open.includes(s) &&
              places.some((p) => [...s].every((l) => p.includes(l))),
          )
        )
          continue;
        expect(
          variants.some((v) => v.requires.every((s) => open.includes(s))),
          `${c.id} ${open}`,
        ).toBe(true);
      }
      for (const v of variants) {
        const setup = inverse(v.moves);
        for (const u of turns) {
          const start = `${setup} ${u}`;
          const state = cubeState(3, start);
          const picks = db.options(slot, state);
          expect(picks[0]?.caseId).toBe(c.id);
          for (const pick of picks) {
            const end = cubeState(3, `${start} ${pick.moves}`);
            if (
              !crossSolved(end) ||
              ![slot, ...slotsSolved(state)].every((s) =>
                slotsSolved(end).includes(s),
              )
            )
              throw Error(`${start} -> ${pick.moves}`);
          }
        }
      }
    }
  }
}, 120000);

it("can query a pair without a full cube, and spot a pseudo pair before either slot is complete", async () => {
  const db = await loadPairs();
  const state = cubeState(3, "D R U R' D'");
  const key = pairFaces(state, "FR");
  expect(
    db.forPair("FR", key, ["FL"]).some((o) => o.variant.keyhole === "FL"),
  ).toBe(true);
  expect(db.forPair("FR", key, []).every((o) => !o.requires.length)).toBe(true);
  expect(
    db
      .pseudoOptions(state)
      .some(
        (o) =>
          o.moves === "D R U' R' D'" && o.corner === "DFL" && o.edge === "FR",
      ),
  ).toBe(true);
});

it("previews the next pair and last layer on the actual stickers", async () => {
  const db = await loadPairs();
  const start = "D R U R' D' F' U2 F";
  const state = cubeState(3, start);
  for (const pick of db.rankPairs(state)) {
    expect(db.after(state, pick)).toEqual(
      cubeState(3, `${start} ${pick.moves}`),
    );
  }
});

it("accepts a pasted insertion that ends in a changed grip", async () => {
  expect(await classify("f2l", "R U R' r L'")).toEqual(
    await classify("f2l", "R U R'"),
  );
});

it("reports recognition and actual cross movement for the pair", async () => {
  const db = await loadBase("f2l");
  for (const c of db.cases) {
    expect(c.recognition?.crossColour).toBe(c.key.charAt(0));
    for (const v of c.families.flatMap((f) => f.variants))
      expect(v.crossLeaves).toBe(true);
  }
});
