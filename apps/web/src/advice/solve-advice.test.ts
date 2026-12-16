import { loadBase, loadPairs, ranked } from "@cubehaus/algs/base";
import { crossAnswers } from "@cubehaus/algs/cross";
import { type CubeState, cubeState, type Face } from "@cubehaus/cube";
import { renameTurns } from "@cubehaus/cube/holding";
import { describe, expect, it } from "vitest";
import { adviseSolve, heldFor, splitSolve } from "./solve-advice";

const SCRAMBLE = "R2 D' B2 U F2 L2 D' R2 U' B2 U2 F' D' L' B R' U L2 F2 R' U'";
const FACES: readonly Face[] = ["U", "L", "F", "R", "B", "D"];
const solvedTop = (s: CubeState) => s.U.every((x) => x === "U");
const solved = (s: CubeState) => FACES.every((f) => s[f].every((x) => x === f));
const AUF = ["", "U", "U2", "U'"];

/**
 * A solve the base itself would make, held yellow on top (white cross): its quickest
 * cross, its best pair each time, and the last layer by the base's best algorithms.
 */
async function baseSolve(): Promise<string[]> {
  const held = heldFor(SCRAMBLE, "DF");
  const cross = crossAnswers(held, "DF", ["DF"], { most: 1 })[0]?.moves ?? [];
  const lines = ["z2 // inspection", `${cross.join(" ")} // cross`];
  let done = `${held} ${cross.join(" ")}`;
  const pairs = await loadPairs();
  for (let n = 0; n < 4; n++) {
    const best = pairs.rankPairs(cubeState(3, done))[0];
    if (!best) break;
    lines.push(`${best.moves} // pair`);
    done += ` ${best.moves}`;
  }
  for (const set of ["oll", "pll"] as const) {
    const base = await loadBase(set);
    const found = (() => {
      for (const entry of base.cases)
        for (const way of ranked(set, entry).slice(0, 1))
          for (const before of AUF)
            for (const after of set === "pll" ? AUF : [""]) {
              const moves = [before, way.moves, after]
                .filter(Boolean)
                .join(" ");
              const state = cubeState(3, `${done} ${moves}`);
              if (set === "oll" ? solvedTop(state) : solved(state))
                return moves;
            }
      return null;
    })();
    if (found === null) throw new Error(`no ${set}`);
    if (found) lines.push(`${found} // ${set}`);
    done += ` ${found}`;
  }
  return lines;
}

describe("advice after a solve", () => {
  it("cuts a typed solve where the cube says each step ended", async () => {
    const lines = await baseSolve();
    const split = splitSolve(SCRAMBLE, lines.join("\n"));
    expect(split?.colour).toBe("U");
    const steps = split?.parts.map((part) => part.step) ?? [];
    expect(steps[0]).toMatch(/cross/);
    expect(steps.filter((step) => step === "pair").length).toBeGreaterThan(0);
    expect(steps.slice(-2)).toEqual(["oll", "pll"]);
  });

  it("says nothing of a solve made as the base would make it", async () => {
    const lines = await baseSolve();
    const advice = await adviseSolve({
      scramble: SCRAMBLE,
      solution: lines.join("\n"),
      holding: "DF",
      colours: ["U"],
    });
    expect(advice.kind).toBe("review");
    if (advice.kind !== "review") return;
    const said = advice.steps.filter((step) => step.uses !== "xcross");
    expect(said).toEqual([]);
  });

  it("names the step that took the long way, and only it", async () => {
    const lines = await baseSolve();
    // The first pair with a wasted R R' before it: two turns more, never quicker.
    const first = lines.findIndex((line) => line.endsWith("// pair"));
    lines[first] = `R R' ${lines[first]}`;
    const advice = await adviseSolve({
      scramble: SCRAMBLE,
      solution: lines.join("\n"),
      holding: "DF",
      colours: ["U"],
    });
    if (advice.kind !== "review") throw new Error(advice.kind);
    const said = advice.steps.filter((step) => step.uses !== "xcross");
    expect(said.map((step) => [step.step, step.number])).toEqual([["pair", 1]]);
    const [pair] = said;
    expect(
      (pair?.mine.turns ?? 0) - (pair?.better.turns ?? 0),
    ).toBeGreaterThanOrEqual(2);
  });

  it("follows a turn of the whole cube before a pair", async () => {
    const lines = await baseSolve();
    const second = lines.findIndex(
      (line, index) =>
        line.endsWith("// pair") &&
        index > lines.findIndex((each) => each.endsWith("// pair")),
    );
    // The same pair made after a y (each face's turn named as it is held then), the
    // cube turned back after it.
    const moves = (lines[second] ?? "").replace(" // pair", "");
    lines[second] =
      `y ${renameTurns(moves, { U: "U", D: "D", R: "F", F: "L", L: "B", B: "R" })} y' // pair`;
    const split = splitSolve(SCRAMBLE, lines.join("\n"));
    const pairs = split?.parts.filter((part) => part.step === "pair") ?? [];
    expect(pairs.every((part) => part.slots.length >= 1)).toBe(true);
    const advice = await adviseSolve({
      scramble: SCRAMBLE,
      solution: lines.join("\n"),
      holding: "DF",
      colours: ["U"],
    });
    if (advice.kind !== "review") throw new Error(advice.kind);
    expect(advice.steps.filter((step) => step.uses !== "xcross")).toEqual([]);
  });

  it("plans the cross and the first two pairs without a reconstruction", async () => {
    const advice = await adviseSolve({
      scramble: SCRAMBLE,
      solution: null,
      holding: "DF",
      colours: ["U", "D"],
    });
    if (advice.kind !== "plan") throw new Error(advice.kind);
    expect(advice.cross?.turns).toBeGreaterThan(0);
    expect(advice.cross?.turns).toBeLessThanOrEqual(8);
    expect(advice.first?.slot).toBeDefined();
    expect(advice.next?.slot).not.toBe(advice.first?.slot);
  });

  it("names an X-cross missed only when it was at most a turn over the cross made", async () => {
    const lines = await baseSolve();
    for (const padded of [false, true]) {
      // The same cross with a wasted D D' in it: two turns longer than it was.
      const typed = lines.map((line) =>
        padded && line.endsWith("// cross") ? `D D' ${line}` : line,
      );
      const advice = await adviseSolve({
        scramble: SCRAMBLE,
        solution: typed.join("\n"),
        holding: "DF",
        colours: ["U"],
      });
      if (advice.kind !== "review") throw new Error(advice.kind);
      for (const step of advice.steps.filter((each) => each.uses === "xcross"))
        expect(step.better.turns).toBeLessThanOrEqual(step.mine.turns + 1);
    }
  });

  it("weighs a one-handed solve as the chosen hand turns", async () => {
    const lines = await baseSolve();
    const advice = await adviseSolve({
      scramble: SCRAMBLE,
      solution: lines.join("\n"),
      holding: "DF",
      colours: ["U"],
      style: "oh-right",
    });
    expect(advice.kind).toBe("review");
  });

  it("does not judge a solve the cube cannot read", async () => {
    const advice = await adviseSolve({
      scramble: SCRAMBLE,
      solution: "R U R' U'",
      holding: "DF",
      colours: ["U"],
    });
    expect(advice.kind).toBe("none");
  });
});
