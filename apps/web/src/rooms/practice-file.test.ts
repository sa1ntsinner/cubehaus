import { expect, test } from "vitest";
import { practiceFile, readPractice } from "./practice-file";

const trace = {
  scramble: "R U F",
  moves: ["F'", "U'", "R'"],
  offsets: [0, 125, 325],
  ms: 325,
};
test("practice files preserve the raw clock and only carry move data", async () => {
  const file = practiceFile([{ ...trace, extra: "ignored" } as typeof trace]);
  expect(JSON.parse(file)).toEqual({
    format: "cubehaus-turns-v1",
    solves: [trace],
  });
  expect(await readPractice(file)).toEqual([trace]);
});
test("verify the whole file, including the final position and time, before replacing practice", async () => {
  for (const bad of [
    { ms: 326 },
    { moves: ["F'", "U'", "R"] },
    { offsets: [0, 500, 325] },
    { offsets: [1, 125, 325] },
    { moves: ["F'", "U'", "R'", "R", "R'"], offsets: [0, 45, 95, 160, 325] },
    { scramble: "(R)9999" },
  ]) {
    await expect(
      readPractice(practiceFile([trace, { ...trace, ...bad }])),
    ).rejects.toThrow();
  }
  await expect(
    readPractice(practiceFile(Array(101).fill(trace))),
  ).rejects.toThrow();
});
test("round-trip the optional cube clock source without metadata or old-file changes", async () => {
  const tagged = { ...trace, timingQuality: "cube-clock" as const };
  expect(await readPractice(practiceFile([tagged, trace]))).toEqual([
    tagged,
    trace,
  ]);
  const file = practiceFile([tagged]).replace("cube-clock", "unknown");
  await expect(readPractice(file)).rejects.toThrow();
});

test("practice and timer share a stream with rotation events and recovery quality", async () => {
  const { encodeTurns } = await import("@cubehaus/core");
  const turnStream = encodeTurns({
    ...trace,
    device: "gan-i4",
    clock: "cube-clock",
    recovered: 1,
    rotations: [{ move: "x", ms: 100 }],
  });
  const tagged = { ...trace, turnStream, timingQuality: "cube-clock" as const };
  const file = practiceFile([tagged]);
  expect(JSON.parse(file).solves[0].turnStream).toBe(turnStream);
  expect(await readPractice(file)).toEqual([tagged]);
  await expect(
    readPractice(file.replace(turnStream, turnStream.slice(1))),
  ).rejects.toThrow();
});

test("a +2 travels beside the raw time, and only as one", async () => {
  const late = { ...trace, plus2: true as const };
  const file = practiceFile([late, trace]);
  expect(JSON.parse(file).solves).toEqual([{ ...trace, plus2: true }, trace]);
  expect(await readPractice(file)).toEqual([late, trace]);
  await expect(
    readPractice(file.replace('"plus2":true', '"plus2":2')),
  ).rejects.toThrow();
});
