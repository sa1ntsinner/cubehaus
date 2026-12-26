import { cube3x3x3 } from "cubing/puzzles";
import { expect, test, vi } from "vitest";
import {
  attachCube,
  type CubeReading,
  cubeAttempt,
  type Stream,
  trackCube,
} from "./smart-cube";

test("the position arms the clock, the next move starts it, and only the solved position stops it", async () => {
  const solved = (await cube3x3x3.kpuzzle()).defaultPattern();
  const run = cubeAttempt(solved, "R U2");
  expect(run.move("R", 100).phase).toBe("setup");
  expect(run.move("U", 200).phase).toBe("setup");
  expect(run.move("U", 230).phase).toBe("ready");
  expect(run.move("U2", 1300).phase).toBe("running");
  const result = run.move("R'", 3456);
  expect(result).toMatchObject({
    phase: "done",
    ms: 2156,
    offsets: [0, 2156],
    moves: ["U2", "R'"],
  });
  expect(run.move("R", 3500)).toEqual(result);
});

test("unsolved initial state, invalid moves and broken timestamps cannot qualify", async () => {
  const solved = (await cube3x3x3.kpuzzle()).defaultPattern();
  const first = cubeAttempt(solved.applyMove("B"), "R U");
  expect(first.move("R", 1).phase).toBe("setup");
  const second = cubeAttempt(solved, "R U");
  second.move("R", 1);
  second.move("U", 2);
  second.move("U'", 200);
  expect(second.move("R'", 190).phase).toBe("invalid");
  expect(second.move("R'", 300).phase).toBe("invalid");
  expect(cubeAttempt(solved, "R U").move("???", 2).phase).toBe("invalid");
  expect(() => cubeAttempt(solved, "")).toThrow();
});

test("a conflicting position reported by the cube stops replay", async () => {
  const solved = (await cube3x3x3.kpuzzle()).defaultPattern();
  const run = cubeAttempt(solved, "R U");
  expect(run.move("R", 1, solved.applyMove("U")).phase).toBe("invalid");
});

test("one connection handles consecutive scrambles and ignores packets after abort", async () => {
  const solved = (await cube3x3x3.kpuzzle()).defaultPattern();
  const abort = new AbortController();
  const seen: string[] = [];
  let disconnects = 0;
  let send = (_move: string, _at: number) => {};
  const device = Object.assign(new EventTarget(), {
    name: () => "Test",
    disconnect: () => {
      disconnects++;
    },
    getPattern: async () => solved,
    addAlgLeafListener: (
      on: (e: {
        latestAlgLeaf: { toString(): string };
        timeStamp: number;
      }) => void,
    ) => {
      send = (move, at) => on({ latestAlgLeaf: move, timeStamp: at });
    },
  });
  const link = await attachCube(
    device,
    "R U",
    (v) => seen.push(v.phase),
    abort.signal,
  );
  for (const [i, t] of ["R", "U", "U'", "R'"].entries()) send(t, 10 * i);
  expect(seen).toEqual(["setup", "setup", "ready", "running", "done"]);
  link.reset("U R");
  send("U", 40);
  send("R", 50);
  abort.abort();
  send("R'", 60);
  send("U'", 70);
  link.disconnect();
  expect(disconnects).toBe(1);
  expect(seen.slice(5)).toEqual(["setup", "setup", "ready"]);
});
test("setup guidance follows the physical position through a wrong turn and split half turn", async () => {
  const solved = (await cube3x3x3.kpuzzle()).defaultPattern();
  const run = cubeAttempt(solved, "R U2 F");
  expect(run.position()).toBe("");
  expect(run.read()).toEqual({ phase: "setup", next: "R" });
  expect(run.move("R", 1)).toEqual({ phase: "setup", next: "U2" });
  expect(run.move("B", 2)).toEqual({ phase: "setup" });
  expect(run.position()).toBe("R B");
  expect(run.move("B'", 3)).toEqual({ phase: "setup", next: "U2" });
  expect(run.move("U'", 4)).toEqual({ phase: "setup", next: "U'" });
  expect(run.move("U'", 5)).toEqual({ phase: "setup", next: "F" });
  expect(run.move("F", 6)).toEqual({ phase: "ready" });
});
/** A cube on a connection of its own, its clock and its radio as each check sets them. */
async function onAir(scramble: string) {
  const solved = (await cube3x3x3.kpuzzle()).defaultPattern();
  let send: Parameters<Stream["addAlgLeafListener"]>[0] = () => {};
  const device = Object.assign(new EventTarget(), {
    name: () => "Test",
    tag: "gan-i4" as const,
    disconnect() {},
    getPattern: async () => solved,
    addAlgLeafListener(listener: typeof send) {
      send = listener;
    },
  });
  const seen: CubeReading[] = [];
  await attachCube(
    device,
    scramble,
    (reading) => seen.push(reading),
    new AbortController().signal,
  );
  const turn = (move: string, cubeMs: number, arrival: number, lost = false) =>
    send({
      latestAlgLeaf: move,
      timeStamp: cubeMs,
      arrival,
      gan: { cubeMs, hostMs: lost ? null : arrival },
    });
  return { seen, turn, device };
}

test("the cube's clock is set to the app's by every turn of the connection", async () => {
  const scramble = "R U F D L B R U F D L B";
  const { seen, turn } = await onAir(scramble);
  const inverse = scramble
    .split(" ")
    .reverse()
    .map((move) => `${move}'`);
  let cubeMs = 0;
  for (const [i, move] of [...scramble.split(" "), ...inverse].entries()) {
    cubeMs += i < 12 ? 700 : 5000;
    turn(move, cubeMs, 40_000 + cubeMs / 0.99 + (i % 3) * 8);
  }
  const done = seen.at(-1);
  if (done?.phase !== "done") throw Error(done?.phase);
  // 55 s on a clock one per cent slow, with uneven radio delays.
  expect(done.ms).toBeGreaterThan(55_520);
  expect(done.ms).toBeLessThan(55_590);
  expect(done.offsets.at(-1)).toBe(done.ms);
});

test("too few turns to tell drift from radio delay leave the cube's clock as it is", async () => {
  const { seen, turn } = await onAir("R U");
  turn("R", 0, 100);
  turn("U", 400, 560);
  turn("U'", 1000, 1130);
  turn("R'", 1700, 1900);
  expect(seen.at(-1)).toMatchObject({ phase: "done", ms: 700 });
});

test("a solve that ended while the radio was gone gets no time in practice", async () => {
  const { seen, turn, device } = await onAir("R U");
  turn("R", 0, 100);
  turn("U", 400, 500);
  turn("U'", 1000, 1100);
  device.dispatchEvent(new Event("paused"));
  turn("R'", 1050, 9000, true);
  expect(seen.at(-1)).toEqual({ phase: "invalid" });
});

test("a cube called back in the middle of a solve is said to be away until it is back", async () => {
  const { seen, turn, device } = await onAir("R U");
  turn("R", 0, 100);
  turn("U", 400, 500);
  turn("U'", 1000, 1100);
  device.dispatchEvent(new Event("paused"));
  expect(seen.at(-1)).toEqual({ phase: "running", away: true });
  device.dispatchEvent(new Event("resumed"));
  expect(seen.at(-1)).toEqual({ phase: "running" });
  turn("R'", 1700, 1900);
  expect(seen.at(-1)).toMatchObject({ phase: "done", ms: 700 });
});

test("a cube that drops before the first turn is lost at once in practice", async () => {
  const { seen, turn, device } = await onAir("R U");
  turn("R", 0, 100);
  device.dispatchEvent(new Event("paused"));
  expect(seen.at(-1)).toEqual({ phase: "invalid" });
});

test("the stored turn stream is the practice trace even for a keyboard time", async () => {
  const { traceFor } = await import("./smart-cube");
  const { encodeTurns } = await import("@cubehaus/core");
  const moves = ["U'", "R'"],
    offsets = [0, 125];
  const turnStream = encodeTurns({
    moves,
    offsets,
    clock: "cube-clock",
    device: "gan-i4",
    rotations: [],
    recovered: 1,
  });
  expect(traceFor({ turnStream, scramble: "R U" })).toMatchObject({
    scramble: "R U",
    moves,
    offsets,
    timingQuality: "cube-clock",
    ms: 125,
  });
  expect(traceFor({ turnStream: "bad", scramble: "R U" })).toBeNull();
  // Turns that do not solve the scramble say nothing of the solve.
  expect(traceFor({ turnStream, scramble: "R U F" })).toBeNull();
  const partial = encodeTurns({
    moves,
    offsets,
    clock: "cube-clock",
    quality: "interrupted",
    device: "gan-i4",
    rotations: [],
    recovered: 0,
  });
  expect(traceFor({ turnStream: partial, scramble: "R U" })).toBeNull();
});

test("a cube without a clock of its own has a locked phone's sleep in its times", async () => {
  const doc = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal("document", doc);
  let wall = 1_700_000_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => wall);
  const show = (hidden: boolean) => {
    doc.hidden = hidden;
    doc.dispatchEvent(new Event("visibilitychange"));
  };
  try {
    type Listen = Parameters<Stream["addAlgLeafListener"]>[0];
    let send: Listen = () => {};
    const solved = (await cube3x3x3.kpuzzle()).defaultPattern();
    const device = Object.assign(new EventTarget(), {
      name: () => "GiC",
      disconnect() {},
      getPattern: async () => solved,
      addAlgLeafListener(listener: Listen) {
        send = listener;
      },
    });
    const at: number[] = [];
    const feed = await trackCube(device, new AbortController().signal);
    feed.listen({
      move: (turn) => at.push(turn.at),
      rotate() {},
      lost() {},
    });
    send({ latestAlgLeaf: "R", timeStamp: 1000 });
    show(true);
    wall += 60_000;
    show(false);
    send({ latestAlgLeaf: "U", timeStamp: 5000 });
    expect((at[1] ?? 0) - (at[0] ?? 0)).toBeGreaterThan(63_000);
    feed.disconnect();
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
