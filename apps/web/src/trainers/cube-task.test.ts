import { outerTurns } from "@cubehaus/coach/grip";
import { holdingFaces, renameTurns } from "@cubehaus/cube/holding";
import type { KPattern } from "cubing/kpuzzle";
import { cube3x3x3 } from "cubing/puzzles";
import { beforeAll, describe, expect, it } from "vitest";
import { practiceSet } from "./algorithms";
import { createCubeTask } from "./cube-task";
import { crossGoal, type Goal, goalOf, solvedGoal } from "./goals";

let solved: KPattern;
beforeAll(async () => {
  solved = (await cube3x3x3.kpuzzle()).defaultPattern();
});
const back = (moves: string) =>
  moves
    .split(" ")
    .reverse()
    .map((m) =>
      m.endsWith("2") ? m : m.endsWith("'") ? m.slice(0, -1) : `${m}'`,
    )
    .join(" ");
const quarters = (moves: string) =>
  moves
    .split(" ")
    .filter(Boolean)
    .flatMap((m) => (m.endsWith("2") ? [m[0] as string, m[0] as string] : [m]));

/** A cube turned by hand: what it tells is by its own colours, whoever holds it how. */
function hands({
  scramble,
  holding = "UF",
  held = holding,
  goal = solvedGoal,
  from = "",
  known,
}: {
  scramble: string;
  holding?: string;
  held?: string;
  goal?: Goal | null;
  from?: string;
  known?: string;
}) {
  let position = from ? solved.applyAlg(from) : solved;
  let at = 1000;
  const task = createCubeTask({
    feed: { tag: "gan-i4", rate: () => 1, position: () => position },
    scramble,
    holding,
    held: known,
    goal,
  });
  return {
    task,
    wait: (ms: number) => {
      at += ms;
    },
    turn(moves: string, gap = 200, recovered = false) {
      let view = task.read();
      for (const move of quarters(renameTurns(moves, holdingFaces(held)))) {
        at += gap;
        position = position.applyMove(move);
        view = task.move(
          {
            move,
            at,
            host: at + 5000,
            clock: { cubeMs: at, hostMs: at + 5000 },
            recovered,
          },
          position,
        );
      }
      return view;
    },
  };
}
const SCRAMBLE = "R2 U F' L D2 B";

describe("a scramble followed on a smart cube", () => {
  it("counts its moves, a half turn in two either way round", () => {
    const { task, turn } = hands({ scramble: SCRAMBLE });
    expect(task.read()).toEqual({ phase: "setup", at: 0, back: [] });
    expect(turn("R'")).toEqual({ phase: "setup", at: 0, back: [] });
    expect(turn("R'")).toEqual({ phase: "setup", at: 1, back: [] });
    expect(turn("U F' L D2")).toEqual({ phase: "setup", at: 5, back: [] });
    expect(turn("B")).toEqual({ phase: "ready", at: 6 });
  });

  it("leads back from wrong turns, the last one first", () => {
    const { turn } = hands({ scramble: SCRAMBLE });
    turn("R2 U");
    expect(turn("F")).toEqual({ phase: "setup", at: 2, back: ["F'"] });
    expect(turn("L")).toEqual({ phase: "setup", at: 2, back: ["L'", "F'"] });
    expect(turn("L")).toEqual({ phase: "setup", at: 2, back: ["L2", "F'"] });
    expect(turn("L2")).toEqual({ phase: "setup", at: 2, back: ["F'"] });
    expect(turn("F'")).toEqual({ phase: "setup", at: 2, back: [] });
  });

  it("is read by the letters of the way the screen says to hold it", () => {
    const { turn } = hands({ scramble: SCRAMBLE, holding: "DF" });
    expect(turn("R2 U D")).toEqual({ phase: "setup", at: 2, back: ["D'"] });
    expect(turn("D' F' L D2 B")).toEqual({ phase: "ready", at: 6 });
  });

  it("finds out that the cube is held another way", () => {
    const { turn } = hands({ scramble: SCRAMBLE, holding: "DF", held: "UF" });
    turn("R2 U F'");
    expect(turn("L D2 B")).toEqual({ phase: "ready", at: 6 });
  });

  it("knows the way the cube was held for the scramble before", () => {
    const first = hands({ scramble: SCRAMBLE, holding: "DF", held: "UF" });
    first.turn(SCRAMBLE);
    expect(first.task.held()).toBe("UF");
    const next = hands({
      scramble: SCRAMBLE,
      holding: "DF",
      held: "UF",
      known: "UF",
    });
    expect(next.turn("R2")).toEqual({ phase: "setup", at: 1, back: [] });
    expect(next.turn("U F' L D2 B")).toEqual({ phase: "ready", at: 6 });
    // Turned back to the way the screen says, that is found out too.
    const again = hands({ scramble: SCRAMBLE, holding: "DF", known: "UF" });
    again.turn("R2 U F'");
    expect(again.turn("L D2 B")).toEqual({ phase: "ready", at: 6 });
    expect(again.task.held()).toBe("DF");
  });

  it("asks for a solved cube, and for one turn where only the top is off", () => {
    expect(hands({ scramble: SCRAMBLE, from: "R U F" }).task.read()).toEqual({
      phase: "away",
    });
    const top = hands({ scramble: SCRAMBLE, from: "U'" });
    expect(top.task.read()).toEqual({ phase: "setup", at: 0, back: ["U"] });
    expect(top.turn("U")).toEqual({ phase: "setup", at: 0, back: [] });
    // Solved in the hands, it is followed from there.
    const away = hands({ scramble: SCRAMBLE, from: "R U F" });
    expect(away.turn("F' U' R'")).toEqual({ phase: "setup", at: 0, back: [] });
  });
});

describe("a round on a smart cube", () => {
  it("runs from the first turn to the one that ends it, by the cube's clock", () => {
    const { task, turn, wait } = hands({ scramble: SCRAMBLE });
    turn(SCRAMBLE);
    expect(task.round()).toBeNull();
    wait(1300);
    expect(turn("B'")).toEqual({ phase: "turning" });
    expect(turn(back("R2 U F' L D2"))).toEqual({ phase: "done" });
    const round = task.round();
    expect(round).toMatchObject({ lookMs: 1500, ms: 7 * 200 });
    expect(round?.moves.join(" ")).toBe("B' D D L' F U' R R");
  });

  it("does not know when it ended if the last turn came after a gap", () => {
    const { task, turn } = hands({ scramble: "R U" });
    turn("R U");
    turn("U'");
    expect(task.round()?.late).toBe(false);
    task.paused();
    expect(turn("R'", 200, true)).toEqual({ phase: "done" });
    expect(task.round()?.late).toBe(true);
  });

  it("knows its end when one turn was only missed for a moment with the cube in reach", () => {
    const { task, turn } = hands({ scramble: "R U" });
    turn("R U U'");
    expect(turn("R'", 200, true)).toEqual({ phase: "done" });
    expect(task.round()?.late).toBe(false);
  });

  it("is none when its first turns were made out of reach: nobody knows when it began", () => {
    const { task, turn } = hands({ scramble: "R U F" });
    turn("R U F");
    task.paused();
    expect(turn("F'", 200, true)).toEqual({ phase: "away" });
    expect(turn("L")).toEqual({ phase: "away" });
    expect(task.round()).toBeNull();
    // Solved, the same scramble is followed again.
    turn("L' U'");
    expect(turn("R'")).toEqual({ phase: "setup", at: 0, back: [] });
    expect(turn("R U F")).toEqual({ phase: "ready", at: 3 });
    turn("F' U'");
    expect(task.round()?.late).toBe(false);
  });

  it("starts no clock on a first turn told later, the link never seen to go", () => {
    const { task, turn } = hands({ scramble: "R U F" });
    turn("R U F");
    expect(turn("F'", 200, true)).toEqual({ phase: "away" });
    expect(task.round()).toBeNull();
  });

  it("does not know the look after a scramble finished out of reach", () => {
    const { task, turn, wait } = hands({ scramble: "R U F" });
    turn("R U");
    task.paused();
    expect(turn("F", 200, true)).toEqual({ phase: "ready", at: 3 });
    wait(500);
    turn("F'");
    expect(task.round()).toMatchObject({ lookMs: null, late: false });
  });

  it("finds how it is held when the first turns fit both ways", () => {
    const { turn } = hands({ scramble: "U D2 R F2 L B' R2", held: "UB" });
    turn("U D2 R F2");
    expect(turn("L")).toEqual({ phase: "setup", at: 5, back: [] });
    expect(turn("B' R2")).toEqual({ phase: "ready", at: 7 });
  });

  it("finds it also when more than three turns fit both ways", () => {
    const { turn } = hands({ scramble: "F2 L R B2 R F U2 B", held: "DF" });
    turn("F2 L R B2");
    turn("R F");
    expect(turn("U2")).toEqual({ phase: "setup", at: 7, back: [] });
    expect(turn("B")).toEqual({ phase: "ready", at: 8 });
  });

  it("does not take a rest for a look", () => {
    const { task, turn, wait } = hands({ scramble: "R U" });
    turn("R U");
    wait(40_000);
    turn("U'");
    expect(task.round()?.lookMs).toBeNull();
  });

  it("ends a cross of any colour, by the letters of the scramble", () => {
    // White on the bottom: the cross lies on U as the scramble is written.
    const cross = hands({ scramble: "U R D2", goal: crossGoal(false, "U") });
    cross.turn("U R D2");
    expect(cross.turn("D2 R'").phase).toBe("turning");
    expect(cross.turn("U'").phase).toBe("done");
  });

  it("ends a cross with its last edge, and with a pair only with the pair", () => {
    const cross = hands({ scramble: "D R", goal: crossGoal(false) });
    cross.turn("D R");
    expect(cross.turn("R'").phase).toBe("turning");
    expect(cross.turn("D'").phase).toBe("done");
    // Three moves take one corner of every slot but leave the cross.
    const pair = hands({ scramble: "R U R' F2", goal: crossGoal(true) });
    pair.turn("R U R' F2");
    expect(pair.turn("F2").phase).toBe("done");
  });

  for (const set of [
    "pll",
    "oll",
    "coll",
    "f2l",
    "vls",
    "ollcp",
    "zbll",
    "ls-right",
    "ls-front",
  ] as const)
    it(`ends each ${set} case where its algorithm ends, and never inside it`, async () => {
      const goal = goalOf(set);
      const cases = await practiceSet(set, null);
      let ended = 0;
      let tried = 0;
      for (const c of cases.slice(0, 60)) {
        const alg = c.algs[0]?.moves;
        if (!alg) continue;
        tried++;
        // Turns of the outer faces, as the cube tells them; the centres stay.
        const turns = outerTurns(alg.split(" ")).join(" ");
        const { turn, task } = hands({ scramble: back(turns), goal });
        turn(back(turns));
        if (task.read().phase !== "ready") continue;
        const list = quarters(turns);
        const at = list.findIndex((move) => turn(move).phase === "done");
        expect(at, `${set} ${c.id} ${alg}`).toBeGreaterThan(-1);
        ended++;
        // Only a last turn of the top may be left.
        expect(
          list.slice(at + 1).every((move) => move[0] === "U"),
          `${set} ${c.id} ${alg} at ${at}`,
        ).toBe(true);
      }
      expect({ set, ended }).toEqual({ set, ended: tried });
      expect(tried).toBeGreaterThan(5);
    });
});
