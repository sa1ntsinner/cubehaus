import { trainerSet } from "@cubehaus/algs";
import { kpuzzle333 } from "@cubehaus/scramble/cubing";
import { classifyLL, lastLayerOf } from "@cubehaus/scramble/last-layer";
import {
  aufVariants,
  llKey,
  turnAfter,
  turnBefore,
} from "@cubehaus/scramble/last-layer-state";
import { LL_SETUPS } from "@cubehaus/scramble/ll-setups";
import { generateTraining } from "@cubehaus/scramble/training";
import { describe, expect, it } from "vitest";

// The last-layer drills on the real cube take a case's short setup between random U
// turns (training.ts). Every setup, with each of the sixteen U turn pairs, must bring up
// exactly its case with the first two layers whole, in outer face turns, and short: at
// most 14 turns with both U turns, except the few cases no 12-turn sequence reaches (the
// E and V perms take 14 turns at the least; F, N, R, Y and the second U of COLL 13),
// which keep their shortest.

const MOST = 14;
const PLL = trainerSet("pll");
const OLL = trainerSet("oll");
const COLL = trainerSet("coll");
const AUFS = ["", "U", "U2", "U'"];
const OUTER = /^[ULFRBD](2|')?$/;
const kindOf = (id: string) =>
  id.startsWith("pll-") ? "pll" : id.startsWith("oll-") ? "oll" : "coll";

function seeded(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 2 ** 32;
  };
}

describe("the last-layer drills' short setups", () => {
  it("cover every PLL, OLL and COLL case with several setups", () => {
    for (const c of [...PLL, ...OLL, ...COLL])
      expect(LL_SETUPS[c.id]?.length ?? 0, c.label).toBeGreaterThanOrEqual(4);
  });

  it("each brings up its case at every U turn pair, F2L whole, in few outer turns", async () => {
    const kpuzzle = await kpuzzle333();
    const solved = kpuzzle.defaultPattern();
    for (const [id, setups] of Object.entries(LL_SETUPS)) {
      const kind = kindOf(id);
      for (const setup of setups) {
        const turns = setup.split(" ");
        expect(
          turns.every((t) => OUTER.test(t)),
          setup,
        ).toBe(true);
        expect(turns.length).toBeLessThanOrEqual(MOST);
        expect(turns[0]?.startsWith("U") || turns.at(-1)?.startsWith("U")).toBe(
          false,
        );
        const base = lastLayerOf(solved.applyAlg(setup));
        const tops = new Set<string>();
        for (const before of AUFS)
          for (const after of AUFS) {
            const scramble = [before, setup, after].filter(Boolean).join(" ");
            expect(scramble.split(" ").length).toBeLessThanOrEqual(
              Math.max(MOST, turns.length + 2),
            );
            // lastLayerOf throws unless the first two layers are solved.
            const pattern = solved.applyAlg(scramble);
            const top = lastLayerOf(pattern);
            expect(classifyLL(pattern)[kind], `${id} ${scramble}`).toBe(id);
            // The U turns land where they were asked for: after the setup is the AUF the
            // solver turns first, before it the one left at the end.
            let expected = base;
            for (let k = 0; k < AUFS.indexOf(before); k++)
              expected = turnBefore(expected);
            for (let k = 0; k < AUFS.indexOf(after); k++)
              expected = turnAfter(expected);
            expect(llKey(top)).toBe(llKey(expected));
            tops.add(llKey(top));
          }
        expect(tops.size).toBe(
          new Set(aufVariants(base).map((s) => llKey(s))).size,
        );
      }
    }
  });

  it("are never one of the case's own algorithms, undone as written", () => {
    const invert = (alg: string) =>
      alg
        .replaceAll("2'", "2")
        .trim()
        .split(/\s+/)
        .reverse()
        .map((t) =>
          t.endsWith("'") ? t.slice(0, -1) : t.endsWith("2") ? t : `${t}'`,
        )
        .join(" ");
    for (const c of [...PLL, ...OLL, ...COLL]) {
      const setups = new Set(LL_SETUPS[c.id]);
      // One a person saved long ago counts too, under any spelling.
      for (const a of [...c.algs, ...(c.retiredAlgs ?? [])])
        for (const moves of [a.moves, ...(a.aliases ?? [])]) {
          const undone = invert(moves).replace(/^(U2?'? )+|( U2?'?)+$/g, "");
          expect(setups.has(undone), `${c.label}: ${moves}`).toBe(false);
        }
    }
  });

  it("are what the drill draws for these cases, and it reads them back", async () => {
    const rng = seeded(7);
    for (const kind of ["pll", "oll", "coll"] as const)
      for (const c of { pll: PLL, oll: OLL, coll: COLL }[kind]) {
        const { scramble, caseId } = await generateTraining(
          { kind, caseIds: [c.id] },
          rng,
        );
        expect(caseId).toBe(c.id);
        const core = scramble
          .split(" ")
          .filter(
            (t, i, all) =>
              !(t.startsWith("U") && (i === 0 || i === all.length - 1)),
          )
          .join(" ");
        expect(LL_SETUPS[c.id]).toContain(core);
      }
  });
});
