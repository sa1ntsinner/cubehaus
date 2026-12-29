import { cubeState, inverseMove } from "@cubehaus/cube";
import { HOLDINGS, holdingFaces, renameTurns } from "@cubehaus/cube/holding";
import { crossSolved, slotsSolved } from "@cubehaus/cube/pieces";
import { expect, it } from "vitest";
import { fullTrace } from "./fixture";
import { seenTurns } from "./grip";
import {
  ANALYSER_VERSION,
  analyseSolve,
  correctStep,
  rankFindings,
} from "./index";
import { heldFor, planSolve } from "./solve-advice";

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

it.each([
  ["R U R' U R U2", "U R'", "U' R' F R2 U' R' U' R U R' F'"],
  ["F R U R' U'", "R U' R'", "U' R U R' F' R U R' U' R' F R F'"],
])(
  "withholds both comparisons when the last turn cancels after %s",
  async (oll, start, finish) => {
    const f2l = "F R' D' L2 F' D R' U' R L U L' U2 L' U' L U R U' R'";
    const pll = `${start} F F' B B' F F' B B' ${finish}`;
    const solution = `${f2l} ${oll} ${pll}`;
    const moves = solution.split(" ");
    const scramble = moves.map(inverseMove).reverse().join(" ");
    const offsets = moves.map((_, i) => i * 100);
    for (const record of [
      await analyseSolve({
        scramble: `U' ${scramble}`,
        solution: `${solution} U`,
        holding: "UF",
        colours: ["D"],
      }),
      await analyseSolve({ scramble, solution, holding: "UF", colours: ["D"] }),
      await analyseSolve({
        scramble,
        moves,
        offsets,
        ms: offsets.at(-1) as number,
      }),
    ]) {
      const adjusted = record.input.moves.at(-1) === "U";
      if (adjusted)
        expect(record.steps.at(-1)).toMatchObject({
          kind: "auf",
          moves: ["U"],
        });
      const last = record.steps.filter((s) => s.kind !== "auf").slice(-2);
      if (record.advice.kind !== "review") throw Error(record.advice.kind);
      for (const step of ["oll", "pll"]) {
        expect(record.advice.steps.map((s) => s.step)).not.toContain(step);
        expect(record.findings.some((f) => f.step === step)).toBe(false);
      }
      expect(last.map((s) => s.kind)).toEqual(["oll", "pll"]);
      expect(last.map((s) => s.moves.join(" "))).toEqual([oll, pll]);
      expect(last.map((s) => s.lossSeconds)).toEqual([null, null]);
      expect(last.map((s) => s.moveCount)).toEqual([
        oll.split(" ").length,
        pll.split(" ").length,
      ]);
    }
  },
);

it("continues from the exact first pair it proposed for a scramble", async () => {
  const scramble =
    "D2 L2 D L D L' D' L' D' L' D L' F D L D' L' F' L D L' D' L D L' D' R' D R D2 R D' R' D L' D L D' U B R U2 F' L";
  const { cross, first, next } = await planSolve({
    scramble,
    solution: null,
    holding: "DF",
    colours: ["U", "D"],
  });
  if (!cross || !first || !next) throw new Error("Missing plan");
  expect(cross).toMatchObject({ colour: "U", front: "F" });
  const start = cubeState(3, heldFor(scramble, "DF"));
  const one = cubeState(3, [cross.moves, first.moves].join(" "), start);
  expect(slotsSolved(one)).toContain(first.slot);
  const two = cubeState(3, next.moves, one);
  expect(crossSolved(two)).toBe(true);
  expect(slotsSolved(two)).toEqual(
    expect.arrayContaining([first.slot, next.slot]),
  );
  // This continuation takes seven moves and the pair was not already joined.
  expect(next.setup).toBeNull();
});

it.each([
  ["coll-01230222", "R U' R U R U R U' R' U' R2"],
  ["zbll-0132000012302202", ""],
])("only accepts %s where the step left that result", async (caseId, after) => {
  const read = (finish: string) => {
    const solution = [SUNE, finish].filter(Boolean).join(" ");
    return {
      solution,
      scramble: solution.split(" ").reverse().map(inverseMove).join(" "),
      holding: "UF",
      colours: ["D"] as const,
    };
  };
  const original = await analyseSolve(read(after));
  const index = original.steps.findIndex((step) => step.kind === "oll");
  const { correction } = correctStep(original, index, { caseId });
  const learned = [correction];
  const repeated = await analyseSolve({ ...read(after), learned });
  expect(repeated.steps[index]?.caseId).toBe(caseId);

  // A T perm still to do means the same Sune left the corners out of place.
  const request = read("R U R' U' R' F R2 U' R' U' R U R' F'");
  const other = await analyseSolve(request);
  const startingCase = caseId.startsWith("coll-")
    ? "coll-01322220"
    : "zbll-0132000013020222";
  for (const id of [caseId, startingCase])
    expect(() => correctStep(other, index, { caseId: id })).toThrow(RangeError);
  expect(
    (await analyseSolve({ ...request, learned })).steps[index]?.caseId,
  ).toBe(other.steps[index]?.caseId);
});

it("withholds a clean verdict when neither side of a cancellation can be compared", async () => {
  const record = await analyseSolve({
    scramble: "U' F R U' R' U R U R2 F' R U R U R' U' R U' R'",
    solution:
      "R U R' U R U2 U R' F F' B B' L L' U' R' F R2 U' R' U' R U R' F' U",
    holding: "UF",
    colours: ["D"],
  });
  expect(record.advice).toMatchObject({
    kind: "review",
    steps: [],
    pseudo: null,
    withheld: true,
  });
});

it("keeps a shortcut that replaces the whole cancelled finish before the same top turn", async () => {
  const solution = "F R U' R' U' R U R' R U' R' U R U R2 F' R U R U' R' U";
  const record = await analyseSolve({
    scramble: "U' R U R' U' R' F R F'",
    solution,
    holding: "UF",
    colours: ["D"],
  });
  expect(record.advice).toMatchObject({
    kind: "review",
    steps: [
      {
        step: "oll",
        mine: { moves: solution.slice(0, -2), turns: 21 },
        better: { moves: "F R' F' R U R U' R'", turns: 8 },
      },
    ],
  });
  expect(record.steps.map((s) => s.moveCount)).toEqual([0, 21, 1]);
});

it.each(["fast", "oh-left", "oh-right"] as const)(
  "never starts a %s PLL inside R2",
  async (style) => {
    const record = await analyseSolve({
      scramble: "L' R' U2 R U R' U2 L U' R2 U2 R' U' R U' R'",
      solution: "R U R' U R U2 R2 U L' B B' L L' U2 R U' R' U2 R L",
      holding: "UF",
      colours: ["D"],
      style,
    });
    expect.soft(record.steps.at(-1)?.moveCount).toBe(13);
    expect(record.advice).toMatchObject({
      kind: "review",
      steps: [],
      withheld: true,
    });
    expect(record.findings).toEqual([]);
  },
);

it("counts the shared L2 in the cross only and never starts a pair halfway through", async () => {
  const record = await analyseSolve({
    scramble: "R' U2 R L U L' F' U F L' U' L U2 L U' L2",
    solution: "L2 U L' y' U2 F' U F y F' U' F L U' L' R' U2 R",
    holding: "UF",
    colours: ["D"],
  });
  expect.soft(record.steps.map((s) => s.moveCount)).toEqual([1, 6, 3, 3, 3]);
  if (record.advice.kind !== "review") throw Error(record.advice.kind);
  expect(record.advice.steps.some((s) => s.number === 1)).toBe(false);
  expect(record.advice.pseudo?.number).not.toBe(1);
});

it("does not print a PLL written for an unrecorded grip", async () => {
  const solution = "F F' B B' R D' R D R D R D' R' D' R2";
  const record = await analyseSolve({
    scramble: solution.split(" ").reverse().map(inverseMove).join(" "),
    solution,
    holding: "UF",
    colours: ["U"],
  });
  expect(record.colour).toBe("U");
  expect(record.advice).toMatchObject({
    kind: "review",
    steps: [],
    withheld: true,
  });
});

it.each(["", " U", " U2", " U'"])(
  "never prices a Sune as a whole finish before '%s'",
  async (top) => {
    const solution = `R U R' U R U R U R U R U' R' U' R2${top}`;
    const record = await analyseSolve({
      scramble: solution.split(" ").reverse().map(inverseMove).join(" "),
      solution,
      holding: "UF",
      colours: ["D"],
    });
    expect
      .soft(record.steps.find((s) => s.kind === "oll")?.lossSeconds)
      .toBeNull();
    expect(record.advice).toMatchObject({
      kind: "review",
      steps: [],
      withheld: true,
    });
    expect(record.findings).toEqual([]);
  },
);

it("does not count an unreadable favourite as evidence of a clean solve", async () => {
  const record = await analyseSolve({
    scramble: "R U2 R' U' R U' R'",
    solution: "F F' B B' R U R' U R U2 R'",
    holding: "UF",
    colours: ["D"],
    choices: { "oll/oll-00000222": "bad" },
  });
  expect(record.advice).toMatchObject({
    kind: "review",
    steps: [],
    withheld: true,
  });
});

it.each([
  ["fast", "oll"],
  ["oh-left", "oh-oll"],
  ["oh-right", "oh-oll-right"],
] as const)(
  "refuses an unrelated %s OLL label on Sune before a T permutation",
  async (style, set) => {
    const solution = `${SUNE} R U R' U' R' F R2 U' R' U' R U R' F'`;
    const request = {
      scramble: solution.split(" ").reverse().map(inverseMove).join(" "),
      solution,
      style,
      holding: "UF",
      colours: ["D"] as const,
    };
    const record = await analyseSolve(request);
    const index = record.steps.findIndex((s) => s.kind === "oll");
    const { correction } = correctStep(record, index, {
      caseId: `${set}-00000222`,
    });
    const caseId = `${set}-01010120`;
    const pll = record.steps.findIndex((s) => s.kind === "pll");
    expect
      .soft(() =>
        correctStep(record, pll, {
          caseId: `${set.replace("oll", "pll")}-01320213`,
        }),
      )
      .toThrow(RangeError);
    expect
      .soft(() => correctStep(record, index, { caseId }))
      .toThrow(RangeError);
    const saved = await analyseSolve({
      ...request,
      learned: [{ ...correction, caseId }],
    });
    expect(saved.steps[index]?.caseId).toBe(`${set}-00000222`);
  },
);

it("does not infer a clean solve when a correction removes the only comparison", async () => {
  const solution = "R U' R U R U R U' R' U' R2 U";
  const record = await analyseSolve({
    scramble: solution.split(" ").reverse().map(inverseMove).join(" "),
    solution,
    holding: "UF",
    colours: ["D"],
  });
  expect(record.advice).toMatchObject({ steps: [{ step: "pll" }] });
  const index = record.steps.findIndex((s) => s.kind === "pll");
  const revised = correctStep(record, index, { caseId: "my-permutation" });
  expect(revised.record.advice).toMatchObject({ steps: [], withheld: true });
});

it("does not infer a clean solve when a joint insertion has no single-pair comparison", async () => {
  const record = await analyseSolve({
    scramble: "D R U R' D'",
    solution: "D R U' R' D'",
    holding: "UF",
    colours: ["D"],
  });
  expect(record.steps.at(-1)?.slots).toHaveLength(2);
  expect(record.advice).toMatchObject({ steps: [], withheld: true });
});

it.each(["R' R'", "R R", "R2"])(
  "checks the recorded pair boundary in %s",
  async (middle) => {
    for (const delay of ["", "U U' U U' U U' U U' "]) {
      const moves =
        `R U ${middle} ${delay}U' R U R U R' U' R' F R2 U' R' U' R U R' F'`.split(
          " ",
        );
      const record = await analyseSolve({
        scramble: moves.slice().reverse().map(inverseMove).join(" "),
        moves,
        offsets: moves.map((_, i) => i * 200),
        ms: (moves.length - 1) * 200,
      });
      if (record.advice.kind !== "review") throw Error(record.advice.kind);
      if (middle === "R' R'") {
        expect.soft(record.advice.withheld).toBeFalsy();
        if (delay) {
          const [pair] = record.advice.steps;
          expect(pair).toMatchObject({ step: "pair", slot: "BR" });
          if (!pair) throw Error("Missing pair");
          const start = cubeState(
            3,
            "R U R'",
            cubeState(3, record.input.scramble),
          );
          expect(
            slotsSolved(cubeState(3, pair.better.moves, start)),
          ).toHaveLength(4);
        } else expect(record.advice.steps).toEqual([]);
      } else {
        expect(record.advice.withheld).toBe(true);
        expect(record.advice.steps).toEqual([]);
      }
    }
  },
);

it("keeps every pair the recording finished at a shared turn", async () => {
  // At the first F of F F the insertion has finished both remaining pairs.
  const moves =
    "L L U B B L B B L B B D D B' L' D' R D F' R' F F D F' D F D' F' D' F' R F F D' F' D' F D F' R' F D F' D' F' R F R' D D".split(
      " ",
    );
  const record = await analyseSolve({
    scramble: moves.slice().reverse().map(inverseMove).join(" "),
    moves,
    offsets: moves.map((_, i) => i * 90),
    ms: (moves.length - 1) * 90,
  });
  if (record.advice.kind !== "review") throw Error(record.advice.kind);
  expect(record.steps[1]?.moves).toEqual("D' R D F' R' F".split(" "));
  expect(record.advice.steps).not.toContainEqual(
    expect.objectContaining({ step: "pair", number: 3 }),
  );
  expect(record.advice.withheld).toBe(true);
});

it("keeps a valid alternative starting before an opposite quarter", async () => {
  const moves =
    "R U U' U U' U U' U U' U R R U' R U R U R' U' R' F R2 U' R' U' R U R' F'".split(
      " ",
    );
  const record = await analyseSolve({
    scramble: moves.slice().reverse().map(inverseMove).join(" "),
    moves,
    offsets: moves.map((_, i) => i * 200),
    ms: (moves.length - 1) * 200,
  });
  if (record.advice.kind !== "review") throw Error(record.advice.kind);
  const [pair] = record.advice.steps;
  expect(pair).toMatchObject({ step: "pair", slot: "FR" });
  if (!pair) throw Error("Missing pair");
  expect(pair.mine.moves).toBe(record.steps[1]?.moves.join(" "));
  const start = cubeState(3, record.input.scramble);
  expect(slotsSolved(cubeState(3, pair.better.moves, start))).toEqual(
    expect.arrayContaining(["FR", "FL", "BL"]),
  );
  expect(record.advice.withheld).toBe(true);
});
