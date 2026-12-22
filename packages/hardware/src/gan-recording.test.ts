import { expect, it } from "vitest";
import * as hardware from "./index";

it("keeps the original notification of each half through a history repair", () => {
  const together = hardware.parseGanCube(
    hardware.fromHex("0107640000000100600107a00000000200100000"),
  );
  expect(together?.kind).toBe("moves");
  if (together?.kind !== "moves") throw Error();
  expect(hardware).toHaveProperty("ganTurnLog");
  const log = hardware.ganTurnLog([
    { hostMs: 1, packet: { kind: "state", serial: 0 } },
    { hostMs: 90, packet: together },
    {
      hostMs: 290,
      packet: { kind: "moves", moves: [{ serial: 4, move: "L", cubeMs: 360 }] },
    },
    {
      hostMs: 390,
      packet: { kind: "history", moves: [{ serial: 3, move: "R'" }] },
    },
  ]);
  expect(log).toMatchObject({
    moves: ["R'", "L", "R'", "L"],
    offsets: [0, 60, 210, 260],
    clock: "cube-clock",
    recovered: 1,
    observations: {
      notifications: [1, 1, 3, 2],
      recoveredIndices: [2],
    },
  });
  expect(log.turns.map((t) => t.hostMs)).toEqual([90, 90, null, 290]);
});

it("requires a settled relative rotation and forgets the old hold at recentre", () => {
  expect(hardware).toHaveProperty("gripChanges");
  const sample = (ms: number, degrees: number) => {
    const angle = (degrees * Math.PI) / 360;
    return {
      ms,
      quaternion: { w: Math.cos(angle), x: Math.sin(angle), y: 0, z: 0 },
    };
  };
  const still = Array.from({ length: 35 }, (_, i) => sample(i * 100, i * 3));
  const result = hardware.gripChanges([
    ...still,
    sample(3500, 192),
    sample(3600, 102), // brief tilt
    sample(3700, 195),
    sample(3800, 555), // antipodes
    { ms: 3900, recentre: true },
    sample(4000, 0),
    sample(4100, 0),
    sample(4200, -90),
    sample(4300, -91),
  ]);
  expect(result.rotations).toEqual([
    { move: "x", ms: 3700 },
    { move: "x'", ms: 4200 },
  ]);
  expect(result.steady[0]).toEqual({ from: 0, to: 3400 });
  expect(result.steady).not.toContainEqual({ from: 3500, to: 3600 });
});
