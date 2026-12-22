import { decodeTurns, encodeTurns } from "@cubehaus/core";
import { inverseMove } from "@cubehaus/cube";
import { expect, it } from "vitest";
import { caseMetrics } from "./case-metrics";
import { analyseSolve, analyze, interpretTurns, type Trace } from "./index";
import { algorithmMetrics } from "./rhythm";
import { segments } from "./segments";

function recorded(
  word: string,
  rotations: { move: string; ms: number }[] = [],
  recovered = 0,
) {
  const moves = word.split(" ");
  const offsets = moves.map((_, i) => i * 75);
  const scramble = moves.map(inverseMove).reverse().join(" ");
  const turnStream = encodeTurns({
    device: "gan-i4",
    clock: "cube-clock",
    recovered,
    moves,
    offsets,
    rotations,
  });
  return {
    moves,
    offsets,
    scramble,
    ms: offsets.at(-1) as number,
    turnStream,
    timingQuality: "cube-clock" as const,
  };
}
const perm = "M2 U M U2 M' U M2";
const sensor = "R L' R L' D R L' F F R' L D L' R R L'";
function written(raw: Trace, word: string, ends: number[]): Trace {
  const { ms, scramble } = raw;
  return {
    moves: word.split(" "),
    offsets: ends.map((i) => raw.offsets[i] as number),
    ms,
    scramble,
    timingQuality: "cube-clock",
  };
}

it("stores untouched stage 2 bytes and a replaceable reading with STM timing", async () => {
  const trace = recorded(sensor);
  const saved = structuredClone(trace);
  const record = await analyseSolve(trace);
  expect(record.steps.flatMap((s) => s.moves).join(" ")).toBe(perm);
  expect(record.input).toMatchObject({
    moves: saved.moves,
    timestamps: saved.offsets,
    turnStream: saved.turnStream,
  });
  expect(record.interpretation?.counts).toMatchObject({
    stm: 7,
    htm: 11,
    qtm: 16,
    rotations: 0,
    tps: 7 / 1.125,
  });
  const stream = decodeTurns(record.input.turnStream);
  if (!stream) throw Error();
  expect(
    interpretTurns(
      { ...stream, scramble: trace.scramble },
      record.interpretation?.settings,
    ),
  ).toEqual(record.interpretation);
  expect(record.steps.at(-1)).toMatchObject({
    caseId: "pll-01323012",
    moveCount: 7,
    measuredMs: trace.ms,
  });
  expect(trace).toEqual(saved);
  expect(analyze([trace]).last).toMatchObject({
    moveCount: 7,
    tps: 7 / 1.125,
    htm: 11,
    qtm: 16,
    rotations: 0,
  });
  expect(caseMetrics(trace)).toEqual([
    { caseId: "pll-01323012", algorithm: perm, start: 0, end: 7, ms: trace.ms },
  ]);
});

it("gives direct slices and sensor pairs the same advice, rhythm, steps and case readings", async () => {
  const raw = recorded(sensor);
  const direct = written(raw, perm, [0, 4, 6, 8, 10, 11, 15]);
  const a = await analyseSolve(raw),
    b = await analyseSolve(direct);
  expect(a.steps).toEqual(b.steps);
  expect(a.findings).toEqual(b.findings);
  expect(a.advice).toEqual(b.advice);
  expect(analyze([raw]).last).toEqual(analyze([direct]).last);
  expect(algorithmMetrics([raw, direct, raw])[0]?.moves).toBe(perm);
  expect(segments(raw.scramble, raw.moves, raw.offsets)).toEqual(
    segments(direct.scramble, direct.moves, direct.offsets),
  );
  expect(caseMetrics(raw)).toEqual(caseMetrics(direct));
});

it("keeps M prime as a single turn in OLL and measures over the right raw range", async () => {
  const trace = recorded("D R U R' U' R' L F R F' L'");
  const direct = written(
    trace,
    "D R U R' U' M' U R U' r'",
    [0, 1, 2, 3, 4, 6, 7, 8, 9, 10],
  );
  const r = await analyseSolve(trace);
  expect(r.steps).toEqual((await analyseSolve(direct)).steps);
  expect(r.steps.at(-1)).toMatchObject({
    kind: "oll",
    caseId: "oll-01010000",
    moveCount: 9,
    measuredMs: 750,
  });
  expect(caseMetrics(trace)).toEqual([
    {
      caseId: "oll-01010000",
      algorithm: "R U R' U' M' U R U' r'",
      start: 1,
      end: 10,
      ms: 675,
    },
  ]);
});

it("uses recorded gyro changes without counting rotations in TPS or introducing batches", async () => {
  const trace = recorded("L F R' F'", [{ move: "x", ms: 65 }]);
  const r = await analyseSolve(trace);
  expect(r.interpretation?.moves.map((m) => m.move)).toEqual([
    "r",
    "U",
    "R'",
    "U'",
  ]);
  expect(analyze([trace]).last?.stages.flatMap((g) => g.moves)).toEqual([
    "r",
    "U",
    "R'",
    "U'",
  ]);
  const turn = recorded("U F R");
  turn.offsets = [0, 600, 700];
  turn.ms = 700;
  turn.turnStream = encodeTurns({
    ...turn,
    device: "gan-i4",
    clock: "cube-clock",
    recovered: 0,
    rotations: [{ move: "x", ms: 280 }],
  });
  expect(analyze([turn]).last).toMatchObject({
    rotations: 1,
    moveCount: 3,
    tps: 3 / 0.7,
    batched: [],
  });
  expect((await analyseSolve(turn)).steps.flatMap((s) => s.moves)).toEqual([
    "U",
    "x",
    "U",
    "R",
  ]);
  turn.turnStream = turn.turnStream.slice(1);
  expect(analyze([turn]).last).toBeNull();
});

it("does not claim measured losses or fast case executions from estimated gaps", async () => {
  const input = recorded(sensor, [], 1);
  const record = await analyseSolve(input);
  expect(record.steps.at(-1)).toMatchObject({ measuredMs: null, moveCount: 7 });
  expect(
    record.interpretation?.pairGaps.every((g) => g.quality === "recovered"),
  ).toBe(true);
  expect(record.findings.some((f) => f.step === "rhythm")).toBe(false);
  expect(caseMetrics(input)).toEqual([]);
});

it("counts slice quarters separately during Roux last six edges", () => {
  const t = recorded("R' L F2 R2 L2 B2 R' L");
  const parts = segments(t.scramble, t.moves, t.offsets, "roux");
  expect(parts.at(-1)).toMatchObject({
    label: "LSE",
    moves: ["M'", "U2", "M2", "U2", "M'"],
    ms: t.ms,
    sliceTps: 3 / 0.525,
    sliceQuarterTps: 4 / 0.525,
  });
});

it("replays the recorded evidence independently of mutable caller arrays", async () => {
  const trace = {
    ...recorded("L F R' F'"),
    rotations: [{ move: "x", ms: 65 }],
    clock: "cube-clock" as const,
    observations: { notifications: [1, 2, 3, 4] },
  };
  const { turnStream: _, ...raw } = trace;
  const r = await analyseSolve(raw);
  raw.rotations.length = 0;
  raw.observations.notifications[0] = 5;
  expect(r.input.rotations).toEqual([{ move: "x", ms: 65 }]);
  expect(r.input.observations?.notifications?.[0]).toBe(1);
  expect(
    interpretTurns(
      { ...r.input, offsets: r.input.timestamps ?? [] },
      r.interpretation?.settings,
    ),
  ).toEqual(r.interpretation);
});

it("can replay the same raw turns with a different personal window", async () => {
  const raw = recorded("R' L F");
  const a = await analyseSolve(raw);
  const b = await analyseSolve({ ...raw, settings: { windowMs: 65 } });
  expect(a.interpretation?.counts.stm).toBe(2);
  expect(b.interpretation?.counts.stm).toBe(3);
  expect(a.input).toEqual(b.input);
  expect(a.interpretation?.moves.map((m) => m.move)).toEqual(["M'", "U"]);
  expect(b.interpretation?.moves.map((m) => m.move)).toEqual(["R'", "L", "F"]);
});

it("reads a simultaneous pair insertion from the full base and saves enough to replay it", async () => {
  const raw = recorded("U F' U2 F D' L' U L D");
  const record = await analyseSolve(raw);
  expect(record.steps.at(-1)?.moves.join(" ")).toBe("d R' U2 R y D' L' U L D");
  const stream = decodeTurns(raw.turnStream);
  if (!stream) throw Error();
  expect(
    interpretTurns(
      { ...stream, scramble: raw.scramble },
      record.interpretation?.settings,
    ),
  ).toEqual(record.interpretation);
});
