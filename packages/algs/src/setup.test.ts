import { cubeState } from "@cubehaus/cube";
import { crossSolved, type Slot, slotsSolved } from "@cubehaus/cube/pieces";
import { expect, it } from "vitest";
import { topOf } from "./angles";
import { aufFrom, closed, seen } from "./big";
import { type BigSetId, bigSize } from "./big-picture";
import { loadTrainerSet, trainerSetIds } from "./load-set";
import { inverse, pairFaces } from "./pair-state";
import { lastSlotTop, pictureOf, slotOf } from "./pictures";
import { startOf, yFoldOf } from "./start";
import { setupOf } from "./trainer";
import { applyTwo, SOLVED, twoStickers } from "./two";

it("matches each trainer picture after folding the head, including saved writings", async () => {
  for (const set of trainerSetIds)
    for (const c of await loadTrainerSet(set))
      for (const a of [...c.algs, ...(c.retiredAlgs ?? [])]) {
        const setup = setupOf(set, a);
        const start = startOf(a, yFoldOf(set));
        const picture = c.pictures
          ? lastSlotTop(c, start.turns)
          : pictureOf(c, start.turns, start.rotation);
        const label = `${c.id} ${setup} / ${start.moves}`;
        const n = bigSize(set),
          slot = slotOf(set);
        if (n) {
          const big = set as BigSetId;
          const word = closed(big, a.moves);
          expect.assert(word);
          const key = c.id.slice(set.length + 1);
          expect(aufFrom(big, key, setup, word), label).toBe(0);
          const made = seen(big, cubeState(n, setup));
          expect(made?.key, label).toBe(key);
          // Edge colours are named from their position. A U2 exchanges the
          // front and back labels without changing which wings match.
          const swapped = picture.replace(/[FB]/g, (s) =>
            s === "F" ? "B" : "F",
          );
          expect(
            set.endsWith("l2e") ? [picture, swapped] : [picture],
            label,
          ).toContain(made?.picture);
        } else if (set.startsWith("two-")) {
          expect(
            twoStickers(applyTwo(SOLVED, setup), picture.length === 20),
            label,
          ).toBe(picture);
        } else if (slot) {
          const at = slot.toUpperCase() as Slot;
          const state = cubeState(3, setup);
          expect(pairFaces(state, at), label).toBe(
            pairFaces(cubeState(3, inverse(start.moves)), at),
          );
          expect(crossSolved(state), label).toBe(true);
          expect(
            slotsSolved(cubeState(3, `${setup} ${start.moves}`)),
            label,
          ).toHaveLength(4);
        } else {
          const state = cubeState(3, setup);
          const shown = topOf(state);
          expect(state.U[4], label).toBe("U");
          expect(state.F[4], label).toBe("F");
          for (const [i, colour] of [...picture].entries()) {
            if (colour === "x") continue;
            if (set.includes("oll") && !set.includes("coll") && colour !== "U")
              continue;
            if (set === "coll" && [10, 13, 16, 19].includes(i)) continue;
            expect(shown[i], label).toBe(colour);
          }
        }
      }
}, 30000);

it("aligns OLLCP corners and oriented edge stickers with the folded picture", async () => {
  const { loadOllcp, ollcpPicture } = await import("./ollcp-set");
  for (const c of await loadOllcp())
    for (const a of [...c.algs, ...(c.retiredAlgs ?? [])]) {
      const target = ollcpPicture(c, startOf(a).turns);
      const actual = topOf(cubeState(3, setupOf("ollcp", a)));
      for (const [i, s] of [...target].entries())
        if (s !== "x") expect(actual[i], c.id).toBe(s);
    }
});
it("uses the listed setup when its colours and angle fit the trainer", async () => {
  const { loadBase } = await import("./base");
  for (const set of ["pll", "oll", "coll", "cmll"] as const) {
    const db = await loadBase(set);
    for (const c of await loadTrainerSet(set)) {
      const setup = db.byId(c.id)?.setups?.[0];
      expect.assert(setup);
      const observed = setup.split(" ").slice(1, -1).join(" ");
      for (const a of c.algs) expect(setupOf(set, a), c.id).toContain(observed);
    }
  }
});

it("starts the other catalogue writings in their own hold, with no extra U needed", async () => {
  const { loadBase, baseSets } = await import("./base");
  const { closeFrame, fixedFrame } = await import("./family");
  const { sameTwo } = await import("./two");
  for (const set of baseSets) {
    if (["oll", "pll", "cmll", "coll"].includes(set) || set.startsWith("f2l"))
      continue;
    const n = bigSize(set);
    for (const c of (await loadBase(set)).cases)
      for (const f of c.families)
        for (const v of f.variants) {
          const setup = setupOf(set, v);
          if (n) {
            const held = closed(set as BigSetId, v.moves);
            if (!held || aufFrom(set as BigSetId, c.key, setup, held) !== 0)
              throw Error(`${c.id} ${v.moves}`);
          } else if (set.startsWith("two-")) {
            if (
              !sameTwo(
                SOLVED,
                applyTwo(SOLVED, `${setup} ${fixedFrame(v.moves).join(" ")}`),
              )
            )
              throw Error(`${c.id} ${v.moves}`);
          } else {
            const result = cubeState(3, `${setup} ${closeFrame(v.moves)}`);
            if (
              Object.entries(result).some(([face, stickers]) =>
                stickers.some((s) => s !== face),
              )
            )
              throw Error(`${c.id} ${v.moves}`);
          }
        }
  }
}, 30000);
