import { cubeState } from "@cubehaus/cube";
import { LL_SETUPS } from "@cubehaus/scramble/ll-setups";
import { Alg } from "cubing/alg";
import { describe, expect, it } from "vitest";
import {
  angleFromScramble,
  angleViews,
  lookOf,
  looksOf,
  topOf,
  turnTop,
} from "./angles";
import { trainerSet } from "./index";
import { pictureOf } from "./pictures";
import { canonOf, viewOf } from "./recognition";
import { turnScramble } from "./show";
import type { TrainerCaseData } from "./types";

const TURNS = ["", "U", "U2", "U'"] as const;
const pll = trainerSet("pll");
const oll = trainerSet("oll");
const coll = trainerSet("coll");
const inverse = (moves: string) => new Alg(moves).invert().toString();
/**
 * An algorithm of the case in outer turns only (the cube held still, as a scramble is
 * written), or the inverse of the drill's first setup for the few OLLs that have none.
 */
function solving(c: TrainerCaseData): string {
  const plain = c.algs.find((alg) =>
    alg.moves.split(/\s+/).every((m) => /^[URFDLB]['2]?$/.test(m)),
  );
  // An algorithm's own U turn before it, counted from the picture, is part of it.
  if (plain) return `${TURNS[plain.auf]} ${plain.moves}`.trim();
  // The setup leaves the case at some angle, found by where the top colour is.
  const setup = LL_SETUPS[c.id]?.[0] ?? "";
  const mask = (top: string) =>
    [...top].map((letter) => (letter === "U" ? "U" : "x")).join("");
  const seen = mask(topOf(cubeState(3, setup)));
  const at = [0, 1, 2, 3].find((a) => mask(pictureOf(c, a)) === seen) ?? 0;
  const moves = `${TURNS[at]} ${inverse(setup)}`.trim();
  if (!moves) throw new Error(`no algorithm for ${c.id}`);
  return moves;
}

describe("PLL from four angles", () => {
  it("has 21 cases at 4 angles: 84 views, each drawn as the cube shows it", () => {
    const views = angleViews(pll, "pll");
    expect(views).toHaveLength(84);
    expect(new Set(views.map((v) => `${v.caseId}@${v.angle}`)).size).toBe(84);
    for (const v of views) {
      const c = pll.find((each) => each.id === v.caseId);
      if (!c) throw new Error(`no ${v.caseId}`);
      // The case's inverse algorithm, then the view's U turns: one of the four tops left
      // before it (the turn the algorithm ends on) gives exactly the picture drawn.
      const cube = TURNS.map((before) =>
        topOf(
          cubeState(3, `${before} ${inverse(solving(c))} ${TURNS[v.angle]}`),
        ),
      );
      expect(cube, `${c.label} at ${v.angle}`).toContain(pictureOf(c, v.angle));
      // The question shows the top and two sides of that same cube.
      expect(v.view).toBe(viewOf(c, v.angle));
      expect(cube.map((top) => top.slice(0, 15))).toContain(v.view);
    }
  });

  it("joins only angles that look the same, and says which they are", () => {
    const looks = new Map(pll.map((c) => [c.label, looksOf(c, "pll")]));
    expect(looks.get("H")).toEqual([[0, 1, 2, 3]]);
    expect(looks.get("Na")).toEqual([[0, 1, 2, 3]]);
    expect(looks.get("Nb")).toEqual([[0, 1, 2, 3]]);
    expect(looks.get("Z")).toEqual([
      [0, 2],
      [1, 3],
    ]);
    expect(looks.get("E")).toEqual([
      [0, 2],
      [1, 3],
    ]);
    const distinct = [...looks.values()].reduce((n, l) => n + l.length, 0);
    expect(distinct).toBe(71);
    // Joined exactly when the two sides shown read alike in some colours.
    for (const c of pll)
      for (let a = 0; a < 4; a++)
        for (let b = 0; b < 4; b++)
          expect(lookOf(c, a, "pll") === lookOf(c, b, "pll")).toBe(
            canonOf(viewOf(c, a)) === canonOf(viewOf(c, b)),
          );
  });

  it("OLL: 57 cases at 4 angles, joined where the top colour shows alike", () => {
    expect(angleViews(oll, "oll")).toHaveLength(228);
    for (const c of oll)
      for (let a = 0; a < 4; a++)
        for (let b = 0; b < 4; b++)
          expect(lookOf(c, a, "oll") === lookOf(c, b, "oll")).toBe(
            viewOf(c, a, 0, true) === viewOf(c, b, 0, true),
          );
  });
});

describe("the angle of a scramble on the real cube", () => {
  it("does not give away a solution by undoing a merged writing", () => {
    const setups = new Set(Object.values(LL_SETUPS).flat());
    for (const c of [...oll, ...pll, ...coll])
      for (const a of c.algs)
        for (const moves of a.aliases ?? []) {
          const core = moves.replace(/^(U2?'? )+|( U2?'?)+$/g, "");
          expect(setups.has(inverse(core)), `${c.id} ${moves}`).toBe(false);
        }
  });

  it("is read back for every case, every angle, every top before it and every colour held", () => {
    for (const [set, cases] of [
      ["pll", pll],
      ["oll", oll],
      ["coll", coll],
    ] as const)
      for (const c of cases) {
        for (let angle = 0; angle < 4; angle++)
          for (const before of TURNS)
            for (let colour = 0; colour < 4; colour++) {
              const scramble = turnScramble(
                `${before} ${inverse(solving(c))} ${TURNS[angle]}`,
                colour,
              );
              expect(
                angleFromScramble(c, scramble, set),
                `${c.label} ${angle} ${before} ${colour}`,
              ).toBe(lookOf(c, (angle + colour) % 4, set));
            }
      }
  });

  it("is unknown for a scramble of another case", () => {
    const [t, y] = [
      pll.find((c) => c.label === "T"),
      pll.find((c) => c.label === "Y"),
    ];
    if (!t || !y) throw new Error("no T or Y");
    expect(angleFromScramble(t, inverse(solving(y)), "pll")).toBeNull();
  });

  it("the drill's setups meet each case from every angle evenly: each setup at four U turns after it gives four angles", () => {
    for (const [set, cases] of [
      ["pll", pll],
      ["oll", oll],
      ["coll", coll],
    ] as const)
      for (const c of cases) {
        const setups = LL_SETUPS[c.id];
        expect(setups?.length, c.id).toBeGreaterThan(0);
        for (const setup of setups ?? []) {
          const angles = TURNS.map((after) =>
            angleFromScramble(c, `${setup} ${after}`, set),
          );
          expect(angles, `${c.label} ${setup}`).not.toContain(null);
          // As many distinct angles as the case has looks: every one of them, once each.
          expect(new Set(angles).size).toBe(looksOf(c, set).length);
        }
      }
  });

  it("is aimed at an angle by turning the top at the end, merged with a last U", () => {
    expect(turnTop("R U R' U", 1)).toBe("R U R' U2");
    expect(turnTop("R U R' U", 3)).toBe("R U R'");
    expect(turnTop("R U R'", 2)).toBe("R U R' U2");
    expect(turnTop("R U R' U'", 0)).toBe("R U R' U'");
    for (const c of pll) {
      const setup = LL_SETUPS[c.id]?.[0] as string;
      const from = angleFromScramble(c, setup, "pll") as number;
      for (let to = 0; to < 4; to++)
        expect(angleFromScramble(c, turnTop(setup, to - from), "pll")).toBe(
          lookOf(c, to, "pll"),
        );
    }
  });
});
