import { cubeState } from "@cubehaus/cube";
import { describe, expect, it } from "vitest";
import { acrossArrow, pllArrows } from "./arrows";
import { pictureOf, trainerSet } from "./index";
import { loadTrainerSet } from "./load-set";
import { recolour } from "./show";
import { startOf } from "./start";
import { applyTwo } from "./two";
import { stateFromKey } from "./two-cases";

const pll = trainerSet("pll");
const byLabel = (label: string) => {
  const c = pll.find((x) => x.label === label);
  if (!c) throw new Error(label);
  return c;
};
const key = (a: { piece: string; from: number; to: number; both: boolean }) =>
  `${a.piece}:${a.both ? [a.from, a.to].sort().join("<>") : `${a.from}>${a.to}`}`;

describe("PLL arrows", () => {
  it("arrows follow each case's permutation", () => {
    for (const c of pll) {
      const arrows = pllArrows(pictureOf(c));
      const corners = arrows.filter((a) => a.piece === "corner");
      const edges = arrows.filter((a) => a.piece === "edge");
      expect(arrows.length, c.label).toBeGreaterThan(0);
      if (c.group === "edges") expect(corners, c.label).toHaveLength(0);
      if (c.group === "corners") expect(edges, c.label).toHaveLength(0);
      if (c.group !== "edges")
        expect(corners.length, c.label).toBeGreaterThan(0);
      if (c.group !== "corners")
        expect(edges.length, c.label).toBeGreaterThan(0);
      // An arrow never points at its own start, and each place is left at most once.
      for (const a of arrows) expect(a.from).not.toBe(a.to);
      const starts = arrows.flatMap((a) =>
        a.both ? [a.from, a.to] : [a.from],
      );
      expect(new Set(starts).size, c.label).toBe(starts.length);
    }
  });

  it("a swap is one arrow with two heads; a three-cycle is three arrows", () => {
    // T, bar on the left: the two right corners swap, and so do the left and right edges.
    expect(
      pllArrows(pictureOf(byLabel("T")))
        .map(key)
        .sort(),
    ).toEqual(["corner:2<>8", "edge:3<>5"]);
    const h = pllArrows(pictureOf(byLabel("H")));
    expect(h.map(key).sort()).toEqual(["edge:1<>7", "edge:3<>5"]);
    const aa = pllArrows(pictureOf(byLabel("Aa")));
    expect(aa).toHaveLength(3);
    expect(aa.every((a) => a.piece === "corner" && !a.both)).toBe(true);
    const ua = pllArrows(pictureOf(byLabel("Ua")));
    expect(ua).toHaveLength(3);
    expect(ua.every((a) => a.piece === "edge" && !a.both)).toBe(true);
  });

  it("a recoloured picture has the same arrows, a turned one the same arrows turned", () => {
    // A U turn moves the top's places: back left to back right, and so on round.
    const turn: Record<number, number> = {
      0: 2,
      2: 8,
      8: 6,
      6: 0,
      1: 5,
      5: 7,
      7: 3,
      3: 1,
    };
    const moved = (picture: string) =>
      pllArrows(picture).reduce((n, a) => n + (a.both ? 2 : 1), 0);
    for (const c of pll) {
      const arrows = pllArrows(pictureOf(c)).map(key).sort();
      for (let k = 1; k < 4; k++)
        expect(
          pllArrows(recolour(pictureOf(c), k))
            .map(key)
            .sort(),
        ).toEqual(arrows);
      // Turned, as many pieces move. N and the like read two ways (the same case with
      // another U turn after); a case with one reading turns its arrows with it.
      expect(moved(pictureOf(c, 1)), c.label).toBe(moved(pictureOf(c)));
    }
    const aa = pllArrows(pictureOf(byLabel("Aa")))
      .map((a) => ({
        ...a,
        from: turn[a.from] as number,
        to: turn[a.to] as number,
      }))
      .map(key)
      .sort();
    expect(
      pllArrows(pictureOf(byLabel("Aa"), 1))
        .map(key)
        .sort(),
    ).toEqual(aa);
  });
});

it("every PLL algorithm moves the indicated pieces together up to one final top turn", async () => {
  const rotate = [6, 3, 0, 7, 4, 1, 8, 5, 2];
  for (const set of ["pll", "oh-pll", "oh-pll-right"] as const) {
    for (const c of await loadTrainerSet(set)) {
      for (const alg of c.algs) {
        const { turns, moves } = startOf(alg);
        const destinations = Array.from({ length: 9 }, (_, i) => i);
        for (const a of pllArrows(pictureOf(c, turns))) {
          destinations[a.from] = a.to;
          if (a.both) destinations[a.to] = a.from;
        }
        // Mark one sticker at a time. Even a regrip takes it to the face with the U centre.
        const landed = destinations.map((_, i) => {
          if (i === 4) return 4;
          const marked = cubeState(3, "");
          marked.U[i] = "F";
          return Object.values(cubeState(3, moves, marked))
            .find((face) => face[4] === "U")
            ?.indexOf("F");
        });
        let expected = destinations;
        for (
          let turn = 0;
          turn < 3 && !expected.every((to, i) => to === landed[i]);
          turn++
        )
          expected = expected.map((i) => rotate[i] ?? -1);
        expect(landed, `${set} ${c.label} ${moves}`).toEqual(expected);
      }
    }
  }
});

it("Anti-CLL points across only when opposite pieces stand across at the algorithm's start", async () => {
  for (const c of await loadTrainerSet("two-anti")) {
    for (const alg of c.algs) {
      const { turns, rotation } = startOf(alg, "whole");
      const start = applyTwo(
        stateFromKey(c.state),
        "U ".repeat((turns + rotation) % 4).trim(),
      );
      // Top places in the model run clockwise from the front right.
      const opposite =
        Math.abs(Number(start.cp[2]) - Number(start.cp[0])) === 2;
      const arrow = acrossArrow(pictureOf(c, turns, rotation));
      expect(arrow, c.label).toEqual(
        opposite ? { piece: "corner", from: 0, to: 8, both: true } : null,
      );
    }
  }
});
