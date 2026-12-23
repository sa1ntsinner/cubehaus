import { cubeState } from "@cubehaus/cube";
import { describe, expect, it } from "vitest";
import { topOf } from "./angles";
import { fixedFrame } from "./family";
import { loadTrainerSet, trainerSetIds } from "./load-set";
import { lastSlotPictures, lastSlotTop, pictureOf } from "./pictures";
import { recogniseAt } from "./recognise-at";
import { startOf, U_TURN, yFoldOf } from "./start";
import { applyTwo, sameTwo } from "./two";
import { goalOf } from "./two-build";
import { stateFromKey, upright } from "./two-cases";
import type { TrainerCaseData } from "./types";

const undo = (move: string) =>
  /2'?$/.test(move)
    ? move.replace(/'$/, "")
    : move.endsWith("'")
      ? move.slice(0, -1)
      : `${move}'`;
const inverse = (alg: string) =>
  alg.split(/\s+/).filter(Boolean).reverse().map(undo).join(" ");

/** The 24 ways to hold a cube, as turns of the whole cube. */
const HOLDS = ["", "x", "x2", "x'", "z", "z'"].flatMap((a) =>
  ["", "y", "y2", "y'"].map((b) => `${a} ${b}`.trim()),
);

/**
 * The top a 3×3 stands with when `moves` solve it (a final U turn `j` after): the moves
 * undone from a solved cube, held so that its centres stand as at the start (U on top, F
 * in front), as the person holds it when the algorithm begins.
 */
function topsBefore(moves: string, j: number): string[] {
  const tops: string[] = [];
  // An algorithm that ends with the cube turned on its side (one-handed, `z`) leaves the
  // top colour on another face: the closing turn is of whichever face holds it.
  for (const face of j === 0 ? "U" : "UFRBLD") {
    const close = j === 0 ? "" : `${face}${["", "", "2", "'"][j]}`;
    for (const hold of HOLDS) {
      const state = cubeState(3, `${hold} ${close} ${inverse(moves)}`);
      if (state.U[4] === "U" && state.F[4] === "F") tops.push(topOf(state));
    }
  }
  return tops;
}
const topBefore = (moves: string, j: number) =>
  topsBefore(moves, j)[0] as string;

const CORNERS = [0, 2, 6, 8, 9, 11, 12, 14, 15, 17, 18, 20];
/** What a set's algorithm makes right, read off a 21-letter top. */
function maskOf(set: string, top: string): string {
  const plain = set.replace(/^oh-/, "").replace(/-right$/, "");
  return [...top]
    .map((letter, i) => {
      if (plain === "pll") return letter;
      if (plain === "oll") return letter === "U" ? "U" : "x";
      if (CORNERS.includes(i) || i === 4) return letter;
      // COLL keeps the edges oriented; CMLL does not read them.
      return plain === "coll" ? (letter === "U" ? "U" : "x") : "x";
    })
    .join("");
}

const everyAlg = (c: TrainerCaseData) => [...c.algs, ...(c.retiredAlgs ?? [])];

describe("an algorithm's start", () => {
  it("folds the turn before, a leading top turn and a leading y, and keeps a closing turn", () => {
    expect(startOf({ moves: "U' R U R' U", auf: 0 })).toEqual({
      turns: 3,
      rotation: 0,
      moves: "R U R' U",
      dropped: 1,
    });
    expect(startOf({ moves: "y U2 R U R'", auf: 1 })).toEqual({
      turns: 0,
      rotation: 0,
      moves: "R U R'",
      dropped: 1,
    });
    expect(startOf({ moves: "y' R U R'", auf: 0 }, "whole")).toEqual({
      turns: 0,
      rotation: 3,
      moves: "R U R'",
      dropped: 0,
    });
    expect(startOf({ moves: "y R U R'", auf: 2 }, "none")).toEqual({
      turns: 2,
      rotation: 0,
      moves: "y R U R'",
      dropped: 0,
    });
    expect(startOf({ moves: "R U R'", auf: 0 }).moves).toBe("R U R'");
  });

  it("the picture at the start and the moves shown solve every case of every set, by model", async () => {
    const failures: string[] = [];
    let checked = 0;
    for (const set of trainerSetIds) {
      const cases = await loadTrainerSet(set);
      for (const c of cases)
        for (const alg of everyAlg(c)) {
          const start = startOf(alg, yFoldOf(set));
          const where = `${set} ${c.label}: ${alg.moves}`;
          // Nothing but the head is taken off, and the turns add up.
          const head = alg.moves.trim().split(/\s+/);
          expect(
            head.slice(head.length - start.moves.split(" ").length),
          ).toEqual(start.moves.split(" "));
          if (/^(pll|oll|coll|cmll|oh-)/.test(set)) {
            const drawn = maskOf(set, pictureOf(c, start.turns));
            const ok = [0, 1, 2, 3].some((j) =>
              topsBefore(start.moves, j).some(
                (top) => maskOf(set, top) === drawn,
              ),
            );
            if (!ok) failures.push(where);
            checked++;
          } else if (set.startsWith("two-")) {
            const two = set as Parameters<typeof goalOf>[0];
            const goal = goalOf(two);
            const s = applyTwo(
              stateFromKey(c.state),
              [U_TURN[start.turns], ...Array(start.rotation).fill("U D'")]
                .join(" ")
                .trim(),
            );
            const after = upright(
              applyTwo(s, fixedFrame(start.moves).join(" ")),
            );
            if (!goal.some((g) => sameTwo(g, after))) failures.push(where);
            checked++;
          } else if (set.startsWith("ls-")) {
            // The last slot: the pair inserted and the corners oriented; the picture says
            // where the pair and the top colour are, nothing more.
            const drawn = lsMask(lastSlotPictures(c, start.turns).top);
            const made = lsMask(topBefore(start.moves, 0));
            if (drawn !== made) failures.push(where);
            expect(lastSlotTop(c, start.turns)).toHaveLength(21);
            checked++;
          } else {
            // F2L and the big cubes: the shipped data is verified with its turn before
            // (algs.test.ts, big.test.ts); the fold only moves leading U turns into it.
            expect(start.turns).toBe(
              ((alg.auf ?? 0) +
                head
                  .slice(0, head.length - start.moves.split(" ").length)
                  .reduce(
                    (sum, m) =>
                      sum + (m === "U'" ? 3 : m.startsWith("U2") ? 2 : 1),
                    0,
                  )) %
                4,
            );
          }
        }
    }
    expect(failures).toEqual([]);
    expect(checked).toBeGreaterThan(1000);
  }, 120_000);

  it("a last-slot case's pictures turn and come back as shipped", async () => {
    for (const set of ["ls-right", "ls-front"] as const)
      for (const c of await loadTrainerSet(set))
        for (const k of [1, 2, 3]) {
          const turned = { ...c, pictures: lastSlotPictures(c, k) };
          expect(lastSlotPictures(turned, 4 - k), `${c.label} ${k}`).toEqual(
            c.pictures,
          );
        }
  });
});

/**
 * A last-slot top as it is read: a piece with no top colour on it is the pair, in its
 * colours; every other sticker says only whether it shows the top colour, an edge nothing.
 */
const ROW_PLACES = [6, 7, 8, 8, 5, 2, 2, 1, 0, 0, 3, 6];
function lsMask(top: string): string {
  const place = (i: number) => (i < 9 ? i : (ROW_PLACES[i - 9] as number));
  const pair = (p: number) =>
    ![...top].some((l, i) => place(i) === p && l === "U");
  return [...top]
    .map((letter, i) => {
      if (place(i) === 4) return "U";
      if (pair(place(i))) return letter;
      const edge = i < 9 ? i % 2 === 1 : (i - 9) % 3 === 1;
      return !edge && letter === "U" ? "U" : "x";
    })
    .join("");
}

describe("recognition at the start's angle", () => {
  it("a note that names sides follows the picture, in both languages", async () => {
    const lost: string[] = [];
    for (const set of trainerSetIds) {
      const cases = await loadTrainerSet(set);
      for (const c of cases) {
        if (!c.recognise) continue;
        for (const k of [1, 2, 3]) {
          const note = recogniseAt(set, c, cases, k);
          if (!note) lost.push(`${set} ${c.label} @${k}`);
          else {
            expect(note.en.length).toBeGreaterThan(0);
            expect(note.ru.length).toBeGreaterThan(0);
          }
        }
      }
    }
    expect(lost).toEqual([]);
  }, 120_000);

  it("names the side the bar has turned to", async () => {
    const pll = await loadTrainerSet("pll");
    const ja = pll.find((c) => c.label === "Ja") as TrainerCaseData;
    expect(ja.recognise?.en).toMatch(/bar on the left/i);
    // After U the left side is at the back.
    expect(recogniseAt("pll", ja, pll, 1)?.en).toMatch(/bar at the back/i);
    expect(recogniseAt("pll", ja, pll, 1)?.ru).toMatch(/полоска сзади/i);
  });
});
