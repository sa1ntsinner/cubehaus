import { loadBase, loadPairs, ranked } from "@cubehaus/algs/base";
import { crossAnswers } from "@cubehaus/algs/cross";
import { analyseSolve } from "@cubehaus/coach";
import { type AdviceRequest, heldFor, planSolve } from "@cubehaus/coach/advice";
import { crossOrder } from "@cubehaus/coach/cross-order";
import { type CubeState, cubeState, type Face } from "@cubehaus/cube";
import { renameTurns } from "@cubehaus/cube/holding";
import { describe, expect, it } from "vitest";
import { texts } from "../text";
import { reviewRows } from "./SolveAdvice";

const SCRAMBLE = "R2 D' B2 U F2 L2 D' R2 U' B2 U2 F' D' L' B R' U L2 F2 R' U'";
const FACES: readonly Face[] = ["U", "L", "F", "R", "B", "D"];
const solvedTop = (s: CubeState) => s.U.every((x) => x === "U");
const solved = (s: CubeState) => FACES.every((f) => s[f].every((x) => x === f));
const AUF = ["", "U", "U2", "U'"];
/** What the solve window gets: the advice of the record the worker makes. */
const adviseSolve = async (request: AdviceRequest) =>
  (await analyseSolve(request)).advice;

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
        for (const way of ranked(set, entry)
          .sort((a, b) => a.cost - b.cost)
          .slice(0, 1))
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
    const record = await analyseSolve({
      scramble: SCRAMBLE,
      solution: lines.join("\n"),
      holding: "DF",
      colours: ["U"],
    });
    expect(record.colour).toBe("U");
    const steps = record.steps
      .map((step) => step.kind)
      .filter((kind) => kind !== "auf");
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
    // Turn the insertion to the front. The back-face hold is slow enough
    // to warrant a suggestion even when the pair is recognised correctly.
    const moves = (lines[second] ?? "").replace(" // pair", "");
    lines[second] =
      `y' ${renameTurns(moves, { U: "U", D: "D", R: "B", F: "R", L: "F", B: "L" })} y // pair`;
    const { steps, advice } = await analyseSolve({
      scramble: SCRAMBLE,
      solution: lines.join("\n"),
      holding: "DF",
      colours: ["U"],
    });
    const pairs = steps.filter((step) => step.kind === "pair");
    expect(pairs.length).toBeGreaterThanOrEqual(2);
    expect(pairs.every((step) => step.slots.length >= 1)).toBe(true);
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
    // The second pair is weighed as the first is, unless the first brings it.
    if (advice.next?.moves) {
      expect(advice.next.seconds).toBeGreaterThan(0);
      expect(advice.next.turns).toBeGreaterThan(0);
    }
  });

  it("of two first pairs as quick, takes the one that leaves the better pair, and says why", async () => {
    const plan = (scramble: string) =>
      planSolve({ scramble, solution: null, holding: "DF", colours: ["U"] });
    for (const [scramble, slot, tie] of [
      // The base's quickest leaves the better pair: it stays first.
      [
        "R' U F U' R' U F' R2 U' F U' F' R U' R2 U' R2 U F2 U'",
        "BR",
        { other: "FR", why: "joined", next: "FR" },
      ],
      [
        "R' U F2 U' R' U F' R2 U' F U' F' R U' R2 U' R2 U F2 U'",
        "BL",
        { other: "FR", why: "easy", next: "FR" },
      ],
      // FR is a little quicker. Starting with BL leaves FR joined.
      [
        "R' U F U' R' U F' R2 U' F U2 F' R U' R2 U' R2 U F2 U'",
        "BL",
        { other: "FR", why: "joined", next: "FR" },
      ],
    ] as const) {
      const advice = await plan(scramble);
      expect(advice.first?.slot, scramble).toBe(slot);
      expect(advice.first?.tie, scramble).toEqual(tie);
      expect(advice.next?.slot, scramble).toBe(tie.next);
    }
    // Two as quick that differ only in moves: no word, the numbers show it.
    const moves = await plan(
      "U B' U' D2 B' U2 R2 B' L2 B2 U' F2 L2 R' B' U' R2 F2 D' L2",
    );
    expect(moves.first?.slot).toBe("BR");
    expect(moves.first?.tie).toBeUndefined();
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

describe("which of the cross and the X-cross leads", () => {
  const cross = {
    colour: "D",
    front: "F",
    moves: "U R2 F",
    seconds: 0.3,
    turns: 3,
  } as const;
  const xcross = (turns: number) => ({
    ...cross,
    slot: "BL" as const,
    crossTurns: 3,
    turns,
    moves: "x ".repeat(turns).trim(),
  });

  it("keeps the cross first where the X-cross costs two moves more", () => {
    expect(crossOrder({ cross, xcross: null })).toBe("cross");
    expect(crossOrder({ cross, xcross: xcross(5) })).toBe("cross");
  });

  it("leads with an X-cross one move over, and shows it alone where it costs none", () => {
    expect(crossOrder({ cross, xcross: xcross(4) })).toBe("xcross-first");
    expect(crossOrder({ cross, xcross: xcross(3) })).toBe("xcross-only");
    expect(crossOrder({ cross: null, xcross: xcross(4) })).toBe("xcross-only");
  });

  it("plans the first pair after an X-cross that leads, never its own pair", async () => {
    const scramble = "R2 F' U' R U2 F2 R' F2 R2 U2 R2 U2 R' F2 U2 F2 R U2 F R'";
    // Yellow: the X-cross with BL is the cross's own moves.
    const free = await planSolve({
      scramble,
      solution: null,
      holding: "DF",
      colours: ["D"],
    });
    if (free.kind !== "plan" || !free.xcross) throw new Error("no xcross");
    expect(free.xcross.moves).toBe(free.cross?.moves);
    expect(crossOrder(free)).toBe("xcross-only");
    expect(free.first?.slot).not.toBe(free.xcross.slot);
    // White: the X-cross with FR is one move over the cross.
    const near = await planSolve({
      scramble,
      solution: null,
      holding: "DF",
      colours: ["U"],
    });
    if (near.kind !== "plan" || !near.xcross || !near.cross)
      throw new Error("no xcross");
    expect(near.xcross.turns - near.cross.turns).toBe(1);
    expect(crossOrder(near)).toBe("xcross-first");
    expect(near.first?.slot).not.toBe(near.xcross.slot);
    expect(near.next?.slot).not.toBe(near.xcross.slot);
  });
});

it("calls a cross that takes a pair with it an X-cross, on its row and in the cell", () => {
  const way = { moves: "R U", turns: 2, seconds: 1 };
  const row = (uses?: "xcross") =>
    reviewRows(
      {
        kind: "review",
        steps: [{ step: "cross", uses, slot: "FR", better: way, mine: way }],
      } as unknown as Parameters<typeof reviewRows>[0],
      texts.ru,
    )[0];
  expect(row("xcross")).toMatchObject({ kind: "xcross", name: "X-кросс FR" });
  expect(row()).toMatchObject({ kind: "cross", name: "Крест" });
});
