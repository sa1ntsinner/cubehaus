import { cubeState } from "@cubehaus/cube";
import { findPiece, SLOTS, slotEdge } from "@cubehaus/cube/pieces";
import {
  bestLength,
  checkSolution,
  pairsAfter,
  planOf,
  randomTurns,
  SCRAMBLE_TURNS,
} from "@cubehaus/cube/plan";
import { describe, expect, it } from "vitest";
import { type Block, EXAMPLES, GUIDES, readFor } from "./guides";

const kind = (block: Block) => Object.keys(block)[0];

describe("the guides' examples, played on the model", () => {
  it("a pair for free: the cross given is a shortest one and solves the pair too", () => {
    const { held, cross, xcross } = EXAMPLES.free;
    const plan = planOf(held);
    expect(cross.split(" ")).toHaveLength(plan.cross.length);
    expect(xcross.moves).toBe(cross);
    const checked = checkSolution(held, cross);
    expect(checked.cross).toBe(true);
    expect(checked.slots).toContain(xcross.slot);
    expect(bestLength(plan)).toBe(plan.cross.length);
  });

  it("a pair for one move: both answers are shortest, a move apart", () => {
    const { held, cross, xcross, after, track } = EXAMPLES.plus;
    const plan = planOf(held);
    const crossMoves = cross.split(" ");
    expect(crossMoves).toHaveLength(plan.cross.length);
    expect(checkSolution(held, cross).cross).toBe(true);
    expect(checkSolution(held, cross).slots).toEqual([]);
    const whole = checkSolution(held, xcross.moves);
    expect(whole.cross).toBe(true);
    expect(whole.slots).toContain(xcross.slot);
    expect(whole.count).toBe(plan.slots[xcross.slot].length);
    expect(whole.count).toBe(bestLength(plan));
    expect(whole.count).toBe(crossMoves.length + 1);
    // The guide's text: six moves for the cross, seven with the pair.
    expect([crossMoves.length, whole.count]).toEqual([6, 7]);

    // The edge followed through the cross, move by move.
    const path = crossMoves.map(
      (_, index) =>
        findPiece(
          cubeState(3, `${held} ${crossMoves.slice(0, index + 1).join(" ")}`),
          slotEdge(track.slot),
        ).name,
    );
    expect([
      findPiece(cubeState(3, held), slotEdge(track.slot)).name,
      ...path,
    ]).toEqual([...track.path]);
    // "U takes it …, the next four moves do not move it, B takes it …".
    expect(crossMoves[0]).toBe("U");
    expect(crossMoves.at(-1)).toBe("B");

    // After this cross the pair named is the quickest, and the moves given solve it.
    const pairs = pairsAfter(held, crossMoves);
    const quickest = Math.min(...SLOTS.map((slot) => pairs[slot].length));
    expect(pairs[after.slot]).toHaveLength(quickest);
    expect(SLOTS.filter((slot) => pairs[slot].length === quickest)).toEqual([
      after.slot,
    ]);
    expect(after.moves.split(" ")).toHaveLength(quickest);
    expect(checkSolution(held, `${cross} ${after.moves}`).slots).toContain(
      after.slot,
    );
  });

  it("the shortest xcross is never shorter than the cross, and on most scrambles one or two moves longer", () => {
    let seed = 77;
    const rng = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    let oneOrTwo = 0;
    const rounds = 300;
    for (let round = 0; round < rounds; round++) {
      const plan = planOf(randomTurns(SCRAMBLE_TURNS, rng).join(" "));
      const over = bestLength(plan) - plan.cross.length;
      expect(over).toBeGreaterThanOrEqual(0);
      if (over === 1 || over === 2) oneOrTwo++;
    }
    expect(oneOrTwo / rounds).toBeGreaterThan(0.7);
  });
});

describe("the guides in two languages", () => {
  it("have the same parts in the same order, with the same examples, tables and links", () => {
    for (const id of [
      "cross",
      "xcross",
      "pair",
      "pll",
      "oll",
      "slow",
    ] as const) {
      const en = GUIDES.en[id];
      const ru = GUIDES.ru[id];
      expect(ru.blocks.map(kind), id).toEqual(en.blocks.map(kind));
      en.blocks.forEach((block, index) => {
        const other = ru.blocks[index] as Block;
        if ("example" in block && "example" in other) {
          expect(other.example).toBe(block.example);
          expect(other.lines.map(([, moves]) => moves)).toEqual(
            block.lines.map(([, moves]) => moves),
          );
        }
        if ("table" in block && "table" in other)
          expect(other.table).toBe(block.table);
        if ("links" in block && "links" in other)
          expect(other.links.map((link) => link.href)).toEqual(
            block.links.map((link) => link.href),
          );
        if ("steps" in block && "steps" in other)
          expect(other.steps).toHaveLength(block.steps.length);
      });
      // Russian is written in Russian, with moves in Latin letters.
      const text = JSON.stringify(ru.blocks);
      expect(text).toMatch(/[а-я]/);
      for (const code of text.match(/`[^`]+`/g) ?? [])
        expect(code).not.toMatch(/[а-яё]/i);
    }
  });

  it("say nothing about keys where there are none", () => {
    for (const language of ["en", "ru"] as const)
      for (const guide of Object.values(GUIDES[language])) {
        const said = guide.blocks.flatMap((block) =>
          "p" in block ? [block.p] : "steps" in block ? [...block.steps] : [],
        );
        const touch = said.map((text) => readFor(text, false)).join(" ");
        const typed = said.map((text) => readFor(text, true)).join(" ");
        expect(touch).not.toMatch(
          /any key|digit|Space|Enter|клавиш|пробел|[↑↓←→]/i,
        );
        expect(touch + typed).not.toMatch(/\[\[|\]\]/);
      }
  });

  it("link only to pages over https", () => {
    for (const language of ["en", "ru"] as const)
      for (const guide of Object.values(GUIDES[language]))
        for (const block of guide.blocks)
          if ("links" in block)
            for (const link of block.links)
              expect(link.href).toMatch(/^https:\/\/[a-z.]+\//);
  });
});
