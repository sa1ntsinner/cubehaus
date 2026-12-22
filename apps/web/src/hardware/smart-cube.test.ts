import { cube3x3x3 } from "cubing/puzzles";
import { expect, test } from "vitest";
import { attachCube, cubeAttempt } from "./smart-cube";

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
test("clock drift is fitted per solve without the setup turns", async () => {
  const solved = (await cube3x3x3.kpuzzle()).defaultPattern();
  const run = cubeAttempt(solved, "R U F");
  for (const [i, move] of ["R", "U", "F", "F'", "U'", "R'"].entries()) {
    const cubeMs = 1000 * i;
    run.move(move, cubeMs, undefined, {
      cubeMs,
      hostMs: i < 3 ? 10 * i : 10000 + cubeMs * 1.01,
    });
  }
  expect(run.read()).toMatchObject({
    phase: "done",
    timingQuality: "cube-clock",
    ms: 2020,
    offsets: [0, 1010, 2020],
  });
});
