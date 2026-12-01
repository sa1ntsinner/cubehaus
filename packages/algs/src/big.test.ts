import { readFileSync, writeFileSync } from "node:fs";
import { cubeState } from "@cubehaus/cube";
import { describe, expect, it } from "vitest";
import {
  allTwoEdges,
  aufFrom,
  caseOfBig,
  centreCases,
  closed,
  edgesKind,
  goal,
  invert,
  parityClasses,
  seen,
  sizeOf,
} from "./big";
import { BIG_ALGS, buildBig, renderBig } from "./big-build";
import { cubingState } from "./big-cubing";
import { BIG_SETS, type BigSetId, bigShape, turnBig } from "./big-picture";
import { pictureOf, trainerSet } from "./index";
import { MAIN_BEFORE_SCORE } from "./replaced";

const AUF = ["", "U", "U2", "U'"];
const dataFile = (set: BigSetId) =>
  new URL(`./data/${set}.ts`, import.meta.url);

/** The shipped file must be what the candidates build to; ALGS_WRITE=1 writes it. */
function rebuilt(set: BigSetId) {
  const built = buildBig(set);
  const text = renderBig(built);
  if (process.env.ALGS_WRITE === "1") writeFileSync(dataFile(set), text);
  expect(readFileSync(dataFile(set), "utf8")).toBe(text);
  return built;
}

describe("the two cube models", () => {
  it.each([4, 5])(
    "agree on every sticker of a %i×%i after random algorithms in the notation shipped",
    async (n) => {
      let seed = 0xb16 + n;
      const pick = <T>(items: readonly T[]): T => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return items[Math.floor((seed / 2 ** 32) * items.length)] as T;
      };
      const layers = ["", "w", "3w", "2", ...(n === 5 ? ["3"] : [])];
      const turn = () => {
        if (pick([0, 0, 0, 0, 0, 1]) === 1)
          return `${pick(["x", "y", "z"])}${pick(["", "2", "'"])}`;
        const face = pick(["U", "D", "L", "R", "F", "B"]);
        const layer = pick(layers);
        const name =
          layer === "w"
            ? `${face}w`
            : layer === "3w"
              ? `3${face}w`
              : layer
                ? `${layer}${face}`
                : face;
        return `${name}${pick(["", "2", "'"])}`;
      };
      expect(await cubingState(n, "")).toEqual(cubeState(n, ""));
      for (let i = 0; i < 60; i++) {
        const alg = Array.from({ length: 25 }, turn).join(" ");
        expect(await cubingState(n, alg), alg).toEqual(cubeState(n, alg));
      }
    },
  );
});

describe("big-cube cases, counted without an algorithm", () => {
  it("PLL parity has 22 cases up to U turns before and after", () => {
    expect(parityClasses()).toHaveLength(22);
  });

  it("the last two centres have 4 cases on a 4×4 and 19 on a 5×5", () => {
    expect(centreCases(4)).toHaveLength(4);
    expect(centreCases(5)).toHaveLength(19);
  });

  it("the last two edges' pieces lie 24 ways on a 4×4 and 96 on a 5×5", () => {
    expect(allTwoEdges(4)).toHaveLength(24);
    expect(allTwoEdges(5)).toHaveLength(96);
    // Up to turning either edge over and the cube half round: one way not joined on a
    // 4×4, seven on a 5×5.
    expect(new Set(allTwoEdges(4).map(edgesKind)).size).toBe(2);
    expect(new Set(allTwoEdges(5).map(edgesKind)).size).toBe(8);
  });
});

describe.each(BIG_SETS)("%s", (set) => {
  const n = sizeOf(set);
  it("ships what its candidates build to, every algorithm under the case it solves", async () => {
    const built = rebuilt(set);
    const cases = trainerSet(set);
    expect(cases.length).toBeGreaterThan(0);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(new Set(cases.map((c) => c.label)).size).toBe(cases.length);
    const all = cases.flatMap((c) => c.algs.map((a) => a.moves));
    // No algorithm stands under two cases or twice under one.
    expect(new Set(all).size).toBe(all.length);
    for (const c of cases) {
      const key = c.id.slice(set.length + 1);
      expect(c.algs.length, c.label).toBeGreaterThanOrEqual(1);
      expect(c.algs.length, c.label).toBeLessThanOrEqual(BIG_ALGS);
      // An algorithm written to end with the cube turned is played with the turn back.
      const whole = (moves: string) => closed(set, moves) as string;
      const main = MAIN_BEFORE_SCORE[c.id] ?? (c.algs[0]?.moves as string);
      const setup = invert(whole(main));
      // The picture is what our model shows after the main algorithm's inverse.
      expect(seen(set, cubeState(n, setup))).toEqual({
        key,
        picture: c.state,
      });
      expect(c.algs.find((a) => a.moves === main)?.auf).toBe(0);
      for (const alg of c.algs) {
        // WCA notation only: no lowercase letter, whose meaning the sources disagree on.
        expect(alg.moves, c.label).toMatch(
          /^((\d?[URFDLB]w?|[xyz])2?'?)( ((\d?[URFDLB]w?|[xyz])2?'?))*$/,
        );
        // Backward: its inverse on a solved cube makes this very case.
        const made = caseOfBig(set, whole(alg.moves));
        expect(made.ok && made.key, `${c.label}: ${alg.moves}`).toBe(key);
        // Forward: from the case as drawn, after its U turn, the set's goal holds.
        expect(aufFrom(set, key, setup, whole(alg.moves)), alg.moves).toBe(
          alg.auf,
        );
        const played = `${setup} ${AUF[alg.auf]} ${whole(alg.moves)}`;
        const ours = cubeState(n, played);
        expect(
          AUF.some((last) => goal(set, key, cubeState(n, `${played} ${last}`))),
          alg.moves,
        ).toBe(true);
        // The second model shows the same cube, sticker for sticker.
        expect(await cubingState(n, played), alg.moves).toEqual(ours);
      }
      // Every drill scramble makes the case, on both models.
      expect(c.scrambles?.length, c.label).toBeGreaterThanOrEqual(1);
      for (const scramble of c.scrambles ?? []) {
        expect(scramble, c.label).not.toMatch(/[xyz]/);
        expect(seen(set, cubeState(n, scramble))?.key, scramble).toBe(key);
        expect(seen(set, await cubingState(n, scramble))?.key, scramble).toBe(
          key,
        );
      }
      // The picture turns with the cube: after a U turn it is the turned cube's picture.
      // Two edges are drawn in colours of their own (big.ts), so there the turned cube
      // need only show the same case.
      for (let k = 1; k < 4; k++) {
        const turned = seen(set, cubeState(n, `${setup} ${AUF[k]}`));
        if (!turned) continue;
        expect(turned.key, `${c.label} ${k}`).toBe(key);
        if (!set.endsWith("l2e"))
          expect(pictureOf(c, k), `${c.label} ${k}`).toBe(turned.picture);
      }
      expect(pictureOf(c)).toBe(c.state);
      expect(pictureOf(c, 4)).toBe(c.state);
      expect(c.state).toHaveLength(
        bigShape(set) === "fold" ? 2 * n * n : n * n + 4 * n,
      );
      expect(turnBig(c.state, n, bigShape(set), 2)).toBe(pictureOf(c, 2));
    }
    expect(built.cases.map((c) => c.id)).toEqual(cases.map((c) => c.id));
  }, 120_000);
});

describe("what each big-cube set holds", () => {
  it("4×4 parity: OLL parity and all 22 PLL parity cases", () => {
    const cases = trainerSet("four-parity");
    expect(cases.map((c) => c.id.slice("four-parity-".length)).sort()).toEqual(
      ["flip", ...parityClasses()].sort(),
    );
    const count = (group: string) =>
      cases.filter((c) => c.group === group).length;
    expect(["oll", "edges", "adjacent", "diagonal"].map(count)).toEqual([
      1, 5, 12, 5,
    ]);
    // The usual algorithms lead.
    expect(
      cases.find((c) => c.label === "OLL")?.algs.map((a) => a.moves),
    ).toContain("Rw U2 x Rw U2 Rw U2 Rw' U2 Lw U2 Rw' U2 Rw U2 Rw' U2 Rw'");
    expect(
      cases.find((c) => c.label === "Opp")?.algs.map((a) => a.moves),
    ).toContain("2R2 U2 2R2 Uw2 2R2 Uw2");
  });

  it.each([
    ["four-l2c", 4],
    ["five-l2c", 5],
  ] as const)(
    "%s: every case of the last two centres, in the order counted",
    (set, n) => {
      expect(trainerSet(set).map((c) => c.id)).toEqual(
        centreCases(n).map((c) => `${set}-${c.key}`),
      );
      expect(trainerSet(set).map((c) => c.label)).toEqual(
        centreCases(n).map((_, i) => `L2C ${i + 1}`),
      );
    },
  );

  it("the last two edges: 13 cases on a 5×5 as cubers number them, 2 on a 4×4", () => {
    expect(trainerSet("five-l2e")).toHaveLength(13);
    expect(trainerSet("four-l2e")).toHaveLength(2);
    expect(trainerSet("five-l2e")[0]?.algs.map((a) => a.moves)).toContain(
      "Rw' U' R' U R' F R F' Rw",
    );
  });
});
