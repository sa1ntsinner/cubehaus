import { describe, expect, it } from "vitest";
import { solveCross } from "./cross";
import { cubeState } from "./cube";
import {
  crossSolved,
  findPiece,
  pieceMask,
  SLOTS,
  slotCorner,
  slotEdge,
  slotsSolved,
} from "./pieces";
import {
  bestLength,
  checkSolution,
  drawPlan,
  fitsLevel,
  pairsAfter,
  parseTurns,
  planOf,
  randomTurns,
  SCRAMBLE_TURNS,
  scrambleFor,
  slotsByLength,
  trackPair,
  X_LEVELS,
} from "./plan";
import { solveXCross } from "./xcross";

function seeded(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 2 ** 32;
  };
}

describe("pieces on the model", () => {
  it("finds every piece at home on a solved cube, and marks its stickers", () => {
    const solved = cubeState(3, "");
    expect(crossSolved(solved)).toBe(true);
    expect(slotsSolved(solved)).toEqual([...SLOTS]);
    for (const slot of SLOTS) {
      expect(findPiece(solved, slotCorner(slot))).toMatchObject({
        kind: "corner",
        name: slotCorner(slot),
        home: true,
      });
      const mask = pieceMask(solved, [slotCorner(slot), slotEdge(slot)]);
      expect(mask).toHaveLength(54);
      expect(mask.filter(Boolean)).toHaveLength(5);
    }
  });

  it("follows a piece through a turn", () => {
    // R carries the front right edge up to the back of the top's right side.
    const state = cubeState(3, "R");
    expect(findPiece(state, "FR")).toMatchObject({ name: "UR", home: false });
    expect(findPiece(state, "FR").facing).toEqual({ F: "U", R: "R" });
    expect(findPiece(state, "DFR")).toMatchObject({ name: "UFR" });
    expect(findPiece(state, "DFR").facing).toEqual({ D: "F", F: "U", R: "R" });
    expect(slotsSolved(state)).toEqual(["FL", "BL"]);
    expect(crossSolved(state)).toBe(false);
  });
});

describe("a plan", () => {
  const rng = seeded(4);
  const scrambles = Array.from({ length: 30 }, () =>
    randomTurns(SCRAMBLE_TURNS, rng).join(" "),
  );

  it("draws scrambles of the length asked, no face twice running", () => {
    for (const scramble of scrambles) {
      const turns = scramble.split(" ");
      expect(turns).toHaveLength(SCRAMBLE_TURNS);
      for (let i = 1; i < turns.length; i++)
        expect(turns[i]?.[0]).not.toBe(turns[i - 1]?.[0]);
    }
  });

  it("answers the cross and every slot with turns that solve them on the model", () => {
    for (const held of scrambles) {
      const plan = planOf(held);
      expect(plan.cross).toHaveLength(solveCross(held, "D").length);
      expect(checkSolution(held, plan.cross.join(" ")).cross).toBe(true);
      for (const slot of SLOTS) {
        const checked = checkSolution(held, plan.slots[slot].join(" "));
        expect(checked.cross, `${held} / ${slot}`).toBe(true);
        expect(checked.slots).toContain(slot);
        expect(checked.count).toBe(plan.slots[slot].length);
        expect(plan.slots[slot].length).toBeGreaterThanOrEqual(
          plan.cross.length,
        );
      }
      expect(bestLength(plan)).toBe(solveXCross(held, "D")?.length);
      const order = slotsByLength(plan).map((slot) => plan.slots[slot].length);
      expect(order).toEqual([...order].sort((a, b) => a - b));
    }
  });

  it("draws a scramble that fits each level", () => {
    const draw = seeded(12);
    for (const level of X_LEVELS) {
      const plan = drawPlan(level, draw);
      expect(fitsLevel(plan, level), level).toBe(true);
      const best = bestLength(plan);
      const over = best - plan.cross.length;
      if (level === "free") expect(over).toBe(0);
      if (level === "plus1") expect(over).toBe(1);
      if (level === "five") expect(best).toBeLessThanOrEqual(5);
      if (level === "six") expect(best).toBe(6);
      if (level === "seven") expect(best).toBe(7);
    }
  });

  it("shows the scramble for another holding: the same cross on another face", () => {
    for (const held of scrambles.slice(0, 8)) {
      expect(scrambleFor(held, "UF")).toBe(held);
      // Held with the scrambling top at the bottom: the cross planned is that face's.
      const shown = scrambleFor(held, "DF");
      expect(shown).not.toBe(held);
      expect(solveCross(shown, "U")).toHaveLength(solveCross(held, "D").length);
      expect(solveCross(scrambleFor(held, "RU"), "L")).toHaveLength(
        solveCross(held, "D").length,
      );
    }
  });
});

describe("a typed solution", () => {
  it("reads turns however they are typed, and refuses what is not a turn", () => {
    expect(parseTurns("R U’ (F2) x y' Rw")).toEqual([
      "R",
      "U'",
      "F2",
      "x",
      "y'",
      "Rw",
    ]);
    expect(parseTurns("R Q")).toBeNull();
    expect(checkSolution("R", "hello")).toMatchObject({
      moves: null,
      cross: false,
    });
  });

  it("checks the cross and the pairs on the model, and does not count cube turns", () => {
    expect(checkSolution("R U R' U'", "U R U' R'")).toEqual({
      moves: ["U", "R", "U'", "R'"],
      count: 4,
      cross: true,
      slots: [...SLOTS],
    });
    const open = checkSolution("R U R'", "U");
    expect(open.cross).toBe(true);
    expect(open.slots).toEqual(["FL", "BL", "BR"]);
    expect(checkSolution("F", "R").cross).toBe(false);
    // A cube turn is not counted; what follows it is read in the new holding.
    const turned = checkSolution("R", "y F'");
    expect(turned.count).toBe(1);
    expect(turned.cross).toBe(true);
  });
});

describe("the first pair after the cross", () => {
  const rng = seeded(21);
  it("says where the pair is as the model has it, and solves each pair", () => {
    for (let round = 0; round < 20; round++) {
      const held = randomTurns(SCRAMBLE_TURNS, rng).join(" ");
      const plan = planOf(held);
      const after = cubeState(3, `${held} ${plan.cross.join(" ")}`);
      const pairs = pairsAfter(held, plan.cross);
      for (const slot of SLOTS) {
        const tracked = trackPair(held, plan.cross, slot);
        expect(tracked.corner.after).toEqual(
          findPiece(after, slotCorner(slot)),
        );
        expect(tracked.edge.after).toEqual(findPiece(after, slotEdge(slot)));
        expect(tracked.corner.before).toEqual(
          findPiece(cubeState(3, held), slotCorner(slot)),
        );
        const done = checkSolution(
          held,
          [...plan.cross, ...pairs[slot]].join(" "),
        );
        expect(done.cross).toBe(true);
        expect(done.slots).toContain(slot);
        // With the slot's own xcross the pair ends at home.
        const whole = trackPair(held, plan.slots[slot], slot);
        expect(whole.corner.after.home && whole.edge.after.home).toBe(true);
      }
    }
  });
});
