import { cubeState } from "@cubehaus/cube";
import { CROSS_MOVES } from "@cubehaus/cube/cross";
import { crossSolved } from "@cubehaus/cube/pieces";
import { drawCross } from "@cubehaus/cube/plan";
import { describe, expect, test } from "vitest";
import {
  bestFront,
  crossAnswers,
  crossesOfLength,
  crossSeconds,
  frontsOf,
  turnsFor,
} from "./cross-answers";
import { executionFloor, scoreExecution } from "./execution";

/** A fixed sequence, so a failure can be run again. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * The cube engine's word: the scramble and the answer, both written for the holding, leave
 * the cross on the held bottom solved (the engine reads the letters as held, as the cross
 * trainer's own check does).
 */
const solvesFrom = (held: string, moves: readonly string[]) =>
  crossSolved(cubeState(3, `${held} ${moves.join(" ")}`));

describe("the four fronts", () => {
  test("every answer, from the front it is written for, solves the cross", () => {
    const rng = seeded(12);
    for (let i = 0; i < 100; i++) {
      const plan = drawCross("any", rng);
      const holding = ["DF", "UF", "FU", "RB"][i % 4] as string;
      const fronts = frontsOf(holding);
      for (const answer of crossAnswers(plan.held, holding, fronts)) {
        expect(fronts).toContain(answer.holding);
        const held = turnsFor(plan.held.split(" "), holding, answer.holding);
        expect(solvesFrom(held.join(" "), answer.moves)).toBe(true);
        // The same turns, written for the scramble's own front, solve it from there.
        const own = turnsFor(answer.moves, answer.holding, holding);
        expect(solvesFrom(plan.held, own)).toBe(true);
      }
    }
    // A slow machine takes several times a laptop's time for the searches.
  }, 120_000);

  test("the four fronts keep the top and are the four sides in turn, the person's own first", () => {
    expect(frontsOf("DF")).toEqual(["DF", "DR", "DB", "DL"]);
    expect(frontsOf("DB")).toEqual(["DB", "DL", "DF", "DR"]);
  });

  test("an answer is shown once: the same turns from another front are not another row", () => {
    const rng = seeded(5);
    for (let i = 0; i < 60; i++) {
      const plan = drawCross("any", rng);
      const answers = crossAnswers(plan.held, "DF", frontsOf("DF"), {
        most: 12,
      });
      // Each written back for the person's own front: no two the same.
      const own = answers.map((answer) =>
        turnsFor(answer.moves, answer.holding, "DF").join(" "),
      );
      expect(new Set(own).size).toBe(own.length);
    }
  });

  test("a front fixed in the settings is the only front", () => {
    const plan = drawCross("seven", seeded(9));
    for (const answer of crossAnswers(plan.held, "DR", ["DR"]))
      expect(answer.holding).toBe("DR");
  });

  test("the shortest answer is always offered, and every answer is at most two turns over it", () => {
    const rng = seeded(31);
    for (let i = 0; i < 80; i++) {
      const plan = drawCross("any", rng);
      const answers = crossAnswers(plan.held, "DF", frontsOf("DF"));
      const shortest = plan.cross.length;
      expect(answers.some((a) => a.moves.length === shortest)).toBe(true);
      for (const answer of answers)
        expect(answer.moves.length).toBeLessThanOrEqual(shortest + 2);
      expect(answers.length).toBeGreaterThan(0);
    }
  });

  test("the order is the model's time, quickest first, and the pruned search finds what weighing every answer finds", () => {
    const rng = seeded(77);
    for (let i = 0; i < 25; i++) {
      const plan = drawCross("any", rng);
      const fronts = frontsOf("DF");
      const answers = crossAnswers(plan.held, "DF", fronts, { extra: 1 });
      const seconds = answers.map((a) => a.seconds);
      expect(seconds).toEqual([...seconds].sort((a, b) => a - b));
      // Every answer up to one turn over, each from its best front, weighed in full.
      const shortest = plan.cross.length;
      const every = [
        ...(crossesOfLength(plan.held, shortest, 1e9) ?? []),
        ...(crossesOfLength(plan.held, shortest + 1, 1e9) ?? []),
      ]
        .map((moves) => bestFront(moves, "DF", fronts).seconds)
        .sort((a, b) => a - b);
      expect(seconds[0]).toBeCloseTo(every[0] as number, 9);
    }
  });

  test("no answer turns the whole cube", () => {
    const plan = drawCross("eight", seeded(3));
    for (const answer of crossAnswers(plan.held, "DF", frontsOf("DF")))
      for (const move of answer.moves) expect(CROSS_MOVES).toContain(move);
  });

  test("the floor the search prunes by is never above the time", () => {
    const rng = seeded(41);
    const turns = CROSS_MOVES;
    for (let i = 0; i < 400; i++) {
      const moves: string[] = [];
      while (moves.length < 3 + (i % 6)) {
        const move = turns[Math.floor(rng() * turns.length)] as string;
        if (moves.at(-1)?.[0] !== move[0]) moves.push(move);
      }
      expect(executionFloor(moves, "cross")).toBeLessThanOrEqual(
        crossSeconds(moves) + 1e-12,
      );
    }
  });
});

/**
 * What cubers write about turning a cross (docs/algorithm-scoring.md, "Sources and what
 * they say"), as claims on the model's times.
 */
describe("comfortable turns", () => {
  const s = (moves: string) => crossSeconds(moves.split(" "));

  test("R, U and L are the quick turns: each is quicker than F, and F than B", () => {
    for (const quick of ["R", "R'", "U", "U'", "L", "L'"])
      expect(s(quick)).toBeLessThan(s("F"));
    expect(s("F")).toBeLessThan(s("B"));
    expect(s("F'")).toBeLessThan(s("B'"));
  });

  test("D and D' are both usable from home grip: each about a flick, both quicker than F", () => {
    expect(Math.abs(s("D") - s("D'"))).toBeLessThan(0.01);
    expect(s("D")).toBeLessThan(s("F"));
    expect(s("D'")).toBeLessThan(s("F"));
  });

  test("F2 costs more than F; B2 the most of all", () => {
    expect(s("F2")).toBeGreaterThan(s("F"));
    for (const turn of ["R2", "U2", "L2", "D2", "F2"])
      expect(s("B2")).toBeGreaterThan(s(turn));
  });

  test("an answer with B' is slower than the same answer seen from the opposite front", () => {
    for (const answer of ["R B' D2", "B' R D", "L' B U' D2", "U B D' R2"]) {
      const moves = answer.split(" ");
      const fromBehind = turnsFor(moves, "DF", "DB");
      expect(crossSeconds(fromBehind)).toBeLessThan(crossSeconds(moves));
    }
  });

  test("a turn more is worth it to save a B turn: B alone costs more than two turns of R and U", () => {
    for (const back of ["B", "B'"])
      for (const two of ["R U", "U R", "R U'", "U' R'", "R' U'"])
        expect(s(back)).toBeGreaterThan(s(two));
    expect(s("D2 U' R")).toBeLessThan(s("D2 B'"));
  });

  test("one turn of R or U more beats a regrip", () => {
    // The same five turns but one; the third R in a row needs a regrip.
    expect(scoreExecution("R U R U R", { set: "cross" }).regrips).toBe(1);
    expect(s("R U R' U R U'")).toBeLessThan(s("R U R U R"));
    expect(s("D R D R' D R U")).toBeLessThan(s("D R D R D R"));
  });

  test("ending with the hands at home beats ending thumb under", () => {
    // Both start from home; the second leaves the right thumb under the cube.
    expect(s("R U R'")).toBeLessThan(s("R' U R'"));
    expect(s("U R' U' R")).toBeLessThan(s("U R U' R"));
  });
});
