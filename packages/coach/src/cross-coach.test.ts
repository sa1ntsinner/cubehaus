import { cubeState, solveCross } from "@cubehaus/cube";
import {
  byCentres,
  crossSolved,
  findPiece,
  slotsSolved,
} from "@cubehaus/cube/pieces";
import { randomTurns } from "@cubehaus/cube/plan";
import { expect, it } from "vitest";
import { fullTrace, seededRandom } from "./fixture";
import { seenTurns } from "./grip";
import {
  checkInspection,
  coachCross,
  INSPECTION_VISIBILITY,
  readPair,
} from "./index";

const trace = fullTrace();
const context = {
  scramble: trace.scramble,
  holding: "UF",
  colours: ["D", "F", "U", "R", "B", "L"],
} as const;
const yellow = { ...context, colours: ["D"] as const };
const actual = {
  colour: "D",
  moves: trace.moves.slice(0, 10).join(" "),
} as const;

it("compares the same colour, allowed optimum and worthwhile X-cross with actual next cases", async () => {
  const result = await coachCross(context, actual);
  expect(result.same.colour).toBe("D");
  expect(result.same.turns).toBe(solveCross(context.scramble, "D").length);
  expect(result.best.turns).toBe(
    Math.min(
      ...context.colours.map((c) => solveCross(context.scramble, c).length),
    ),
  );
  expect(result.xcross).toBeTruthy();
  for (const route of [
    result.same,
    result.best,
    result.xcross,
    result.actual,
  ]) {
    if (!route?.moves || !route.first) throw Error("missing first pair");
    const cube = cubeState(3, `${context.scramble} ${route.moves}`);
    expect(cube.D[4]).toBe(route.colour);
    const held = byCentres(cube);
    expect(crossSolved(held)).toBe(true);
    expect(slotsSolved(held)).toEqual(route.slots);
    const { slot, caseId, seconds, moves } = route.first;
    expect((await readPair(cube, slot))?.id).toBe(caseId);
    expect(seconds).toBeGreaterThan(0);
    expect(slotsSolved(cubeState(3, moves, held))).toContain(slot);
  }
  expect(result.xcross?.slots.length).toBeGreaterThan(0);
  expect(result.xcross?.turns).toBeLessThanOrEqual(
    solveCross(context.scramble, result.xcross?.colour ?? "D").length + 2,
  );
  expect(result.finding.lossSeconds).toBeGreaterThan(0);
  expect(result.finding.evidence.lossMoves).toBeGreaterThan(0);
});

it("respects disallowed colours, unknown pieces, and zero-loss tolerance", async () => {
  const restricted = { ...context, colours: ["F"] as const };
  const count = await coachCross(restricted, { colour: "D", moveCount: 14 });
  expect(count.best.colour).toBe("F");
  expect(count.same.colour).toBe("D");
  expect(count.actual).toMatchObject({
    moves: null,
    first: null,
    slots: null,
    seconds: null,
  });
  expect(count.finding.evidence.lossMoves).toBe(14 - count.best.turns);
  expect(count.finding.lossSeconds).toBeGreaterThan(0);
  expect(count.finding.confidence).toBeLessThan(0.7);
  const { best } = await coachCross(yellow, actual);
  const extra = best.moves.replace(
    /\b([ULFRBD])(2|')?(?= |$)/,
    (_, face, power) =>
      power === "2"
        ? `${face} ${face}`
        : power
          ? `${face}2 ${face}`
          : `${face}2 ${face}'`,
  );
  const near = await coachCross(yellow, { moves: extra });
  expect(near.actual.turns).toBe(best.turns + 1);
  expect(near.finding).toMatchObject({
    lossSeconds: 0,
    evidence: { lossMoves: 0 },
  });
  await expect(coachCross(yellow, { colour: "D", moves: "R" })).rejects.toThrow(
    RangeError,
  );
  await expect(
    coachCross(yellow, { colour: "D", moveCount: -1 }),
  ).rejects.toThrow(RangeError);
});

it("compares physical planned turns through rotations and recognises colour-only and unknown follow-through", async () => {
  const ctx = { ...yellow, scramble: "R" };
  expect(
    await checkInspection(
      ctx,
      { colour: "D", moves: "R'" },
      { colour: "D", moves: "y F'" },
    ),
  ).toMatchObject({ followed: true, betterInSight: false, better: null });
  expect(
    (await checkInspection(ctx, { colour: "D" }, { colour: "D", moveCount: 3 }))
      .followed,
  ).toBe(true);
  expect(
    (await checkInspection(ctx, { colour: "D" }, { colour: "F", moveCount: 2 }))
      .followed,
  ).toBe(false);
  expect(
    (
      await checkInspection(
        ctx,
        { colour: "D", moves: "R'" },
        { colour: "D", moveCount: 1 },
      )
    ).followed,
  ).toBeNull();
  const result = await checkInspection(yellow, actual, {
    colour: "D",
    moves: solveCross(context.scramble, "D").moves.join(" "),
  });
  expect(result.followed).toBe(false);
  expect(result.betterInSight).toBe(true);
  expect(result.better?.turns).toBeLessThanOrEqual(8);
});

it("only credits a visible X when both pieces are outside the bottom layer at inspection", async () => {
  expect(INSPECTION_VISIBILITY).toEqual({ xcross: 9 });
  for (const [scramble, visible] of [
    ["U R2 U L' D' F R2 D2 F U2 L' B'", true],
    ["R' B R' F U' B2 R U' D F' D' L2", false],
  ] as const) {
    const ctx = { ...yellow, scramble };
    const input = { colour: "D", moveCount: 8 } as const;
    const { best, xcross } = await coachCross(ctx, input);
    const slot = xcross?.slots[0];
    if (!slot || !xcross || !best.first) throw Error();
    expect(xcross.seconds).toBeLessThan(best.seconds + best.first.seconds);
    const before = byCentres(
      cubeState(
        3,
        scramble +
          " " +
          xcross.moves
            .split(" ")
            .filter((t) => /^[xyz]/.test(t))
            .join(" "),
      ),
    );
    expect(
      [slot, `D${slot}`].every((p) => !findPiece(before, p).name.includes("D")),
    ).toBe(visible);
    // A plan with turns to spare. The X is named only where it could be seen.
    const long = {
      colour: "D",
      moves: `${best.moves}${" U U'".repeat(8)}`,
    } as const;
    const result = await checkInspection(ctx, long, input);
    expect(result.better?.kind).toBe(visible ? "xcross" : "cross");
    if (visible) expect(result.better).toEqual(xcross);
  }
});

it("does not recommend a shorter bare cross that loses time getting to the same pair milestone", async () => {
  const ctx = { ...yellow, scramble: "U D2 F' R2 B' D L' B L' U2 F U" };
  const planned = { colour: "D", moves: "y' U' R' B2 D R' F2" } as const;
  const result = await checkInspection(ctx, planned, planned);
  expect(result).toEqual({
    followed: true,
    betterInSight: false,
    better: null,
  });
});

it("leaves an unavailable X empty and does not infer a pair from a count", async () => {
  const ctx = { ...yellow, scramble: "B' L2 D B' U' D2 F' U2 R U' D L2" };
  const result = await coachCross(ctx, {
    colour: "D",
    moveCount: solveCross(ctx.scramble, "D").length + 1,
  });
  expect(result.xcross).toBeNull();
  expect(result.finding).toMatchObject({
    lossSeconds: 0,
    evidence: { lossMoves: 0 },
  });
});

it("finds nothing better in sight than the cross coach's own best", async () => {
  const random = seededRandom(60);
  for (let i = 0; i < 20; i++) {
    const colours = [["D"], ["D", "U"], context.colours][
      i % 3
    ] as typeof context.colours;
    const style = i % 2 ? ("oh-left" as const) : ("fast" as const);
    const ctx = {
      ...context,
      colours,
      style,
      scramble: randomTurns(22, random).join(" "),
    };
    const { best, finding } = await coachCross(ctx, {
      colour: "D",
      moveCount: 9,
    });
    expect(finding.lossSeconds).toBeGreaterThanOrEqual(0);
    const plan = { colour: best.colour, moves: best.moves };
    expect(await checkInspection(ctx, plan, plan)).toEqual({
      followed: true,
      betterInSight: false,
      better: null,
    });
    // The same cross reported by a cube, which sees no change of grip.
    const seen = seenTurns(best.moves.split(" ")).join(" ");
    const report = await coachCross(ctx, {
      ...{ colour: best.colour, moves: seen },
      seen: true,
    });
    expect(report.actual.seconds).toBeLessThanOrEqual(best.seconds + 1e-9);
    expect(report.finding.lossSeconds).toBe(0);
  }
});
