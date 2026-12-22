import { expect, test } from "vitest";
import { ganCommand } from "./gan-cube";
import { clockRate, GanMoves, ganOffsets } from "./gan-moves";
import { hex } from "./recording";

const turn = (serial: number, cubeMs: number) => ({
  kind: "moves" as const,
  moves: [{ move: "U", serial, cubeMs }],
});
const state = (serial: number) => ({ kind: "state" as const, serial });
const history = (...ids: number[]) => ({
  kind: "history" as const,
  moves: ids.map((serial) => ({ serial, move: "B" })),
});

test("ignore early and repeated turns, hold a gap, then release the whole run in serial order", () => {
  const stream = new GanMoves();
  expect(stream.receive(turn(6, 123), 100).moves).toEqual([]);
  stream.receive(state(5), 125);
  stream.receive(turn(6, 140), 130);
  expect(stream.receive(turn(6, 140), 134).moves).toEqual([]);
  const gap = stream.receive(turn(9, 220), 200);
  expect(gap.moves).toEqual([]);
  expect(gap.requests).toEqual([{ serial: 9, count: 4 }]);
  const request = gap.requests[0];
  if (!request) throw new Error("Missing history request");
  expect(hex(ganCommand(request))).toBe("d104090004".padEnd(40, "0"));
  const { moves, requests } = stream.receive(history(9, 8, 7, 6), 289);
  expect(moves.map((m) => [m.serial, m.move, m.cubeMs, m.hostMs])).toEqual([
    [7, "B", 167, null],
    [8, "B", 193, null],
    [9, "U", 220, 200],
  ]);
  expect(requests).toEqual([]);
  expect(stream.receive(history(9, 8, 7, 6), 290).moves).toEqual([]);
});
test("split history at the firmware boundary and unwrap a 32-bit clock", () => {
  const stream = new GanMoves();
  stream.receive(state(253), 0);
  stream.receive(turn(254, 0xffffff00), 400);
  expect(stream.receive(turn(2, 44), 700).requests).toEqual([
    { serial: 255, count: 2 },
    { serial: 1, count: 2 },
  ]);
  expect(stream.receive(history(1, 0), 750).moves).toEqual([]);
  const { moves } = stream.receive(history(255, 254), 770);
  expect(moves.map((m) => m.serial)).toEqual([255, 0, 1, 2]);
  expect(moves.map((m) => m.cubeMs)).toEqual([
    4294967040 + 150,
    4294967040 + 200,
    4294967040 + 250,
    4294967040 + 300,
  ]);
  expect(stream.receive(turn(255, 5), 800).moves).toEqual([]);
});
test("recover a lost last move after quiet, including an even serial, and fail closed on overflow", () => {
  const stream = new GanMoves();
  stream.receive(state(10), 0);
  stream.receive(turn(11, 1000), 5);
  expect(stream.receive(state(12), 490).requests).toEqual([]);
  expect(stream.receive(state(12), 510).requests).toEqual([
    { serial: 13, count: 2 },
  ]);
  expect(stream.receive(history(13, 12), 610).moves).toEqual([
    { move: "B", serial: 12, hostMs: null, cubeMs: 1050 },
  ]);
  expect(() => stream.receive(turn(31, 1300), 690)).toThrow();
});
test("the rate comes from a whole connection and never from a clock gone wrong", () => {
  const rateOf = (n: number, step: number, drift: number) => {
    const clock = clockRate();
    for (let i = 0; i < n; i++)
      clock.add({
        cubeMs: 60000 + i * step,
        hostMs: i === 4 ? null : 8000 + i * step * drift + (i % 2) * 10,
      });
    return clock.rate;
  };
  expect(rateOf(40, 1000, 1.01)).toBeCloseTo(1.01, 3);
  expect(rateOf(6, 1000, 1.01)).toBe(1);
  expect(rateOf(40, 100, 1.01)).toBe(1);
  expect(rateOf(40, 1000, 1.3)).toBe(1);
});
test("a batch keeps the cube's own intervals", () => {
  expect(
    ganOffsets(
      [
        { cubeMs: 10, hostMs: 300 },
        { cubeMs: 82, hostMs: 300 },
      ],
      1,
    ),
  ).toEqual([0, 72]);
});
test("a first turn recovered before any clock sample has no uptime in the solve", () => {
  expect(
    ganOffsets(
      [
        { cubeMs: 0, hostMs: null },
        { cubeMs: 50000, hostMs: 3000 },
        { cubeMs: 50100, hostMs: 3100 },
      ],
      1,
    ),
  ).toEqual([0, 50, 150]);
});
