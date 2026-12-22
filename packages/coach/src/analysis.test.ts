import { inverseMove } from "@cubehaus/cube";
import { HOLDINGS, holdingFaces, renameTurns } from "@cubehaus/cube/holding";
import { expect, it } from "vitest";
import { fullTrace } from "./fixture";
import { seenTurns } from "./grip";
import {
  ANALYSER_VERSION,
  analyseSolve,
  correctStep,
  rankFindings,
} from "./index";

it("keeps measured intervals, case ids, model costs and ranked evidence together", async () => {
  const trace = fullTrace();
  const record = await analyseSolve(trace);
  expect(record.version).toBe(ANALYSER_VERSION);
  expect(record.input).toMatchObject({
    source: "smart-cube",
    moves: trace.moves,
    timestamps: trace.offsets,
  });
  expect(record.steps.map((s) => s.kind)).toEqual([
    "cross",
    "pair",
    "pair",
    "pair",
    "pair",
    "oll",
    "pll",
    "auf",
  ]);
  expect(record.steps.flatMap((s) => s.moves)).toEqual(trace.moves);
  expect(record.steps.reduce((sum, s) => sum + (s.measuredMs ?? 0), 0)).toBe(
    trace.ms,
  );
  expect(record.steps[2]).toMatchObject({
    slot: "BL",
    caseId: expect.stringMatching(/^f2l-back-left-/),
    moveCount: 3,
    measuredMs: 1200,
  });
  expect(record.steps[5]?.caseId).toMatch(/^oll-/);
  expect(record.steps[6]?.caseId).toMatch(/^pll-/);
  expect(record.steps[6]?.lossSeconds).toBeGreaterThan(0);
  expect(record.steps.every((s) => s.modelSeconds > 0)).toBe(true);
  expect(record.findings.map((f) => f.step)).toEqual(
    expect.arrayContaining(["rhythm", "cross", "oll", "pll"]),
  );
  expect(record.findings[0]).toMatchObject({
    step: "rhythm",
    lossSeconds: 0.9,
    evidence: { index: 13 },
  });
  expect(
    record.findings.every((f) => f.exercise.startsWith("#/trainers/")),
  ).toBe(true);
  const first = record.findings[0];
  if (!first) throw Error();
  const a = { ...first, lossSeconds: 1, confidence: 0.4 };
  const b = { ...first, lossSeconds: 0.5, confidence: 1 };
  expect(rankFindings([a, b])).toEqual([b, a]);
});

it("uses named splits only where they measure a single step", async () => {
  const { moves, scramble } = fullTrace();
  const request = {
    solution: moves.join(" "),
    scramble,
    holding: "UF",
    colours: ["D"] as const,
  };
  const record = await analyseSolve({
    ...request,
    splits: ["Cross", "F2L", "OLL", "PLL"].map((name, i) => ({
      name,
      durationMs: 1000 + i,
    })),
  });
  expect(record.input.source).toBe("reconstruction");
  expect(record.steps.map((s) => s.measuredMs)).toEqual([
    1000,
    null,
    null,
    null,
    null,
    1002,
    null,
    null,
  ]);
  expect(
    (await analyseSolve(request)).steps.every((s) => s.measuredMs === null),
  ).toBe(true);
  expect((await analyseSolve({ ...request, solution: "R U" })).steps).toEqual(
    [],
  );
});

it("plans each allowed cross colour and only worthwhile X-crosses without claiming observed losses", async () => {
  const r = await analyseSolve({
    scramble: "R2 F' U' R U2 F2 R' F2 R2 U2 R2 U' R' F2 U2 F2 R U2 F R'",
    solution: null,
    holding: "DF",
    colours: ["U", "D"],
  });
  expect(r.input.source).toBe("scramble");
  expect(r.steps).toEqual([]);
  expect(r.findings.filter((f) => f.step === "cross")).toHaveLength(2);
  expect(r.findings.some((f) => f.step === "xcross")).toBe(true);
  expect(r.findings.every((f) => f.lossSeconds === 0)).toBe(true);
  expect(r.advice.kind).toBe("plan");
});

it("rejects malformed clocks and withholds measured steps on batched delivery", async () => {
  const t = fullTrace();
  await expect(analyseSolve({ ...t, ms: t.ms + 1 })).rejects.toThrow();
  t.offsets[1] = 0;
  const r = await analyseSolve(t);
  expect(r.steps.every((s) => s.measuredMs === null)).toBe(true);
});

it("recognises the mismatched pieces used in an actual pseudo insertion", async () => {
  const r = await analyseSolve({
    scramble: "D R U R' D'",
    moves: "D R U' R' D'".split(" "),
    offsets: [0, 80, 160, 240, 320],
    ms: 320,
  });
  expect(r.steps.at(-1)?.pseudo).toMatchObject({ corner: "DFL", edge: "FR" });
});

it("scores the same solve alike in every grip of a cube that reports no rotations", async () => {
  const original = fullTrace();
  const row = ({ steps }: Awaited<ReturnType<typeof analyseSolve>>) =>
    steps.map((s) => [
      s.kind,
      s.caseId,
      Number(s.modelSeconds.toFixed(6)),
      s.lossSeconds === null ? null : Number(s.lossSeconds.toFixed(6)),
    ]);
  const baseline = await analyseSolve(original);
  // The last layer starts with F F' B B' and R R' B B': four turns wasted on each.
  const [oll, pll] = baseline.steps.slice(5);
  expect(oll?.lossSeconds).toBeGreaterThan(0.3);
  expect(pll?.lossSeconds).toBeGreaterThan(0.3);
  for (const holding of HOLDINGS) {
    const faces = holdingFaces(holding);
    const r = await analyseSolve({
      ...original,
      scramble: renameTurns(original.scramble, faces),
      moves: renameTurns(original.moves.join(" "), faces).split(" "),
    });
    expect(r.colour).toBe(faces.D);
    expect(row(r), holding).toEqual(row(baseline));
  }
});

it("does not offer a person the algorithm they played on a cube held another way", async () => {
  // Cross on U with no rotation written, T perm played exactly as starred.
  const solution =
    "U' F' U2 L D L' R' D' R R D R' L' D' L D L D L' D L D2 L' D2 L D L' D' L' F L2 D' L' D' L D L' F' D";
  const r = await analyseSolve({
    scramble: solution.split(" ").reverse().map(inverseMove).join(" "),
    solution,
    holding: "UF",
    colours: ["U"],
    choices: {},
  });
  expect(r.colour).toBe("U");
  expect(r.steps.find((s) => s.kind === "pll")).toMatchObject({
    lossSeconds: 0,
  });
  if (r.advice.kind !== "review") throw Error(r.advice.kind);
  expect(r.advice.steps.filter((s) => s.step === "pll")).toEqual([]);
});

it("reviews a solve up to the turn that solved it", async () => {
  const { moves, scramble } = fullTrace();
  const request = { scramble, holding: "UF", colours: ["D"] as const };
  const solved = await analyseSolve({ ...request, solution: moves.join(" ") });
  expect(solved.advice.kind).toBe("review");
  for (const extra of ["U", "U U'", "y'", "R R'", "x2 y"]) {
    const r = await analyseSolve({
      ...request,
      solution: `${moves.join(" ")} ${extra}`,
    });
    expect(r.advice, extra).toEqual(solved.advice);
    expect(
      r.steps.map((s) => [s.kind, s.moveCount, s.lossSeconds]),
      extra,
    ).toEqual(solved.steps.map((s) => [s.kind, s.moveCount, s.lossSeconds]));
  }
});

it("weighs both sides of a one-handed step with the same hand", async () => {
  const star = "x R' U R' D2 R U' R' D2 R2 x'";
  const r = await analyseSolve({
    scramble: "x R2 D2 R U R' D2 R U' R x'",
    solution: star,
    holding: "UF",
    colours: ["D"],
    style: "oh-left",
    choices: {},
  });
  expect(r.steps.find((s) => s.kind === "pll")?.lossSeconds).toBe(0);
});

it("sets a symmetric case up with the turn that costs least", async () => {
  // OLL 55 looks the same from the front and the back. The star needs no U2 here.
  const r = await analyseSolve({
    scramble: "U2 L2 D' R2 D' R' F' R' F' B D2 R' D' L R' F R D B L",
    solution:
      "x2 y2 B L R' U R F R y L U L' F' U2 F R U R' y' y' R U R2 U' R U' R' U R y y y R' U2 R2 U2 R' U' R' U' R y' y2 U2 L' U L U2 L' U2 L U R' F U R U' R2 F' R2 U R' U' R R' U2 R U2 R' F R U R' U' R' F' R2 U'",
    holding: "UF",
    colours: ["D", "U"],
    choices: {},
  });
  if (r.advice.kind !== "review") throw Error(r.advice.kind);
  const oll = r.advice.steps.find((s) => s.step === "oll");
  expect(oll?.better.moves).toBe("R U2 R2 U' R U' R' U2 F R F'");
  expect(oll?.better.seconds).toBeCloseTo(0.828, 3);
});

it("reads a pair and the next one joined in one half turn as two", async () => {
  const t = "R U R' U' R' F R2 U' R' U' R U R' F'";
  const solution = `R U R2 U' R ${t}`;
  const r = await analyseSolve({
    scramble: solution.split(" ").reverse().map(inverseMove).join(" "),
    solution,
    holding: "UF",
    colours: ["D"],
    choices: {},
  });
  const pairs = r.steps.filter((s) => s.kind === "pair");
  expect(pairs.map((s) => [s.slot, s.turns, s.moves])).toEqual([
    ["FR", ["R", "U", "R'"], ["R", "U", "R2"]],
    ["BR", ["R'", "U'", "R"], ["U'", "R"]],
  ]);
  expect(pairs.every((s) => s.caseId && s.lossSeconds === 0)).toBe(true);
  expect(r.steps.flatMap((s) => s.moves).join(" ")).toBe(solution);
});

it("retains a case for each slot of a simultaneous insertion without splitting its duration", async () => {
  const r = await analyseSolve({
    scramble: "D R U R' D'",
    moves: "D R U' R' D'".split(" "),
    offsets: [0, 80, 160, 240, 320],
    ms: 320,
  });
  expect(r.steps.at(-1)?.pairs).toMatchObject([
    { slot: "FR", caseId: expect.stringMatching(/^f2l-/), free: ["FL"] },
    { slot: "FL", caseId: expect.stringMatching(/^f2l-left-/), free: ["FR"] },
  ]);
  expect(r.steps.at(-1)?.measuredMs).toBe(320);
});

it("measures a one-look finish without giving a standalone OLL correction", async () => {
  const r = await analyseSolve({
    scramble: "R U2 R' U' R U' R'",
    solution: "F F' B B' R U R' U R U2 R'",
    holding: "UF",
    colours: ["D"],
  });
  expect(r.steps.at(-1)?.caseId).toMatch(/^oll-/);
  expect(r.advice).toMatchObject({ kind: "review", steps: [] });
});

it("keeps the last of two equally long pauses first in practice", async () => {
  const t = fullTrace();
  const offsets = t.offsets.map((ms, i) => (i >= 20 ? ms + 900 : ms));
  const r = await analyseSolve({ ...t, offsets, ms: t.ms + 900 });
  expect(
    r.findings.find((f) => f.evidence.kind === "pause")?.evidence,
  ).toMatchObject({ index: 20 });
});

const SUNE = "R U R' U R U2 R'";
it("takes a person's word for a step and refuses moves the cube did not make", async () => {
  const trace = fullTrace();
  const original = await analyseSolve(trace);
  const { record, correction } = correctStep(original, 5, {
    moves: SUNE,
    caseId: "oll-own",
  });
  expect(record.steps[5]).toMatchObject({
    caseId: "oll-own",
    moves: SUNE.split(" "),
    moveCount: 7,
    measuredMs: original.steps[5]?.measuredMs,
  });
  expect(record.input.moves).toEqual(trace.moves);
  expect(record.findings.some((f) => f.step === "oll")).toBe(false);
  expect(original.steps[5]?.caseId).not.toBe("oll-own");
  const again = await analyseSolve({
    ...trace,
    asked: { learned: [correction] },
  });
  expect(again.steps[5]).toEqual(record.steps[5]);
  const pair = correctStep(original, 2, { caseId: "my-pair" });
  expect(pair.record.steps[2]?.pairs?.[0]?.caseId).toBe("my-pair");
  for (const wrong of ["R", "oops", "", "R U R' U R U R'"])
    expect(() => correctStep(original, 5, { moves: wrong }), wrong).toThrow();
  expect(() => correctStep(original, -1, { caseId: "pll" })).toThrow();
});

it("remembers a correction at every angle, in every grip and for either way of writing it", async () => {
  const trace = fullTrace();
  const { correction } = correctStep(await analyseSolve(trace), 5, {
    moves: SUNE,
    caseId: "oll-own",
  });
  const before = trace.moves.slice(
    0,
    trace.moves.join(" ").split(" F F' B B'")[0]?.split(" ").length,
  );
  const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
  for (const auf of ["", "U ", "U2 ", "U' "])
    for (const spin of ["", "y ", "y2 ", "y' "])
      for (const own of [`F F' B B' ${SUNE}`, SUNE]) {
        const solution = `${before.join(" ")} ${spin}${auf}${own} ${T}`;
        const scramble = seenTurns(solution.split(" "))
          .reverse()
          .map(inverseMove)
          .join(" ");
        const typed = {
          scramble,
          solution,
          holding: "UF",
          colours: ["D"],
        } as const;
        const moves = seenTurns(solution.split(" "));
        const seen = {
          scramble,
          moves,
          offsets: moves.map((_, i) => i * 200),
          ms: (moves.length - 1) * 200,
        };
        for (const r of [
          await analyseSolve({ ...typed, learned: [correction] }),
          await analyseSolve({ ...seen, asked: { learned: [correction] } }),
        ]) {
          const step = r.steps.find((s) => s.kind === "oll");
          expect(step?.caseId, solution).toBe("oll-own");
          expect(step?.moves.join(" "), solution).toContain(SUNE);
        }
      }
}, 60_000);

it("weighs a one-handed solve from a cube with that hand and the person's own choice", async () => {
  const star = "R2 U2 R U2 R2 U2 R2 U2 R U2 R2";
  const moves = star.split(" ");
  const trace = {
    scramble: [...moves].reverse().join(" "),
    moves,
    offsets: moves.map((_, i) => i * 200),
    ms: 2000,
  };
  const two = await analyseSolve(trace);
  expect(two.findings.some((f) => f.step === "pll")).toBe(true);
  const one = await analyseSolve({ ...trace, asked: { style: "oh-left" } });
  expect(one.steps.at(-1)).toMatchObject({ kind: "pll", lossSeconds: 0 });
  expect(one.findings.some((f) => f.step === "pll")).toBe(false);
  const id = two.steps.at(-1)?.caseId;
  const own = await analyseSolve({
    ...trace,
    asked: { choices: { [`pll/${id}`]: star } },
  });
  expect(own.findings.some((f) => f.step === "pll")).toBe(false);
});
