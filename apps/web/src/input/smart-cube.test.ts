import { decodeTurns, type EventId, type Solve } from "@cubehaus/core";
import { cube3x3x3 } from "cubing/puzzles";
import { expect, test, vi } from "vitest";
import * as hardware from "../hardware/smart-cube";
import { createTimerController } from "../useTimer";
import * as input from "./smart-cube";

async function setup({
  inspection = true,
  event = "333",
  oriented = true,
  scramble = "R U",
}: {
  inspection?: boolean;
  event?: EventId;
  oriented?: boolean;
  scramble?: string;
} = {}) {
  const cube = input.createCubeInput();
  const solves: Solve[] = [];
  const timer = createTimerController({
    clock: () => ({ wall: 200000, perf: 20000 }),
    scramble: () => scramble,
    session: () => ({ event, id: "s" }),
    config: () => ({
      inspectionMs: inspection ? 15000 : null,
      holdMs: 0,
      minSolveMs: 60,
    }),
    onSolve: (solve) => solves.push(cube.record(solve)),
    onChange: (next, previous) => cube.changed(next, previous),
  });
  let send: Parameters<hardware.Stream["addAlgLeafListener"]>[0] = () => {};
  const device = Object.assign(new EventTarget(), {
    name: () => "fake",
    disconnect() {},
    getPattern: async () => (await cube3x3x3.kpuzzle()).defaultPattern(),
    addAlgLeafListener(listener: typeof send) {
      send = listener;
    },
    oriented: () => oriented,
    tag: "gan-i4" as const,
  });
  cube.configure({ timer, scramble, event, inspection, enabled: true });
  const controller = new AbortController();
  cube.adopt(await hardware.trackCube(device, controller.signal));
  const move = (
    latestAlgLeaf: string,
    timeStamp: number,
    hostMs?: number | null,
    arrival?: number,
  ) =>
    send({
      latestAlgLeaf,
      timeStamp,
      ...(arrival !== undefined ? { arrival } : {}),
      ...(hostMs !== undefined ? { gan: { cubeMs: timeStamp, hostMs } } : {}),
    });
  return {
    cube,
    move,
    timer,
    solves,
    device,
    startGyro: () => {
      oriented = true;
    },
    abort: () => controller.abort(),
    drop: () => device.dispatchEvent(new Event("disconnect")),
  };
}
test.each([14999, 15000, 17000])(
  "arms on state, inspects for %i and times from cube packets",
  async (delay) => {
    const { cube, move, timer, solves } = await setup();
    move("R", 100, 500);
    move("F", 200, 600);
    move("D'", 300, 700);
    expect(cube.correction()).toEqual(["D", "F'"]);
    move("D", 400, 800);
    expect(cube.correction()).toEqual(["F'"]);
    move("F'", 500, 900);
    move("U", 600, 1000);
    expect(cube.read().phase).toBe("armed");
    expect(timer.state.phase).toBe("inspecting");
    move("U'", 600 + delay, 1000 + delay);
    expect(timer.runningInput).toBe("smart-cube");
    move("B", 700 + delay, null);
    move("B'", 800 + delay, 1180 + delay);
    move("R'", 900 + delay, 1350 + delay);
    expect(solves).toMatchObject([
      {
        timeMs: 300,
        inspectionMs: delay,
        input: "smart-cube",
        dnf: delay >= 17000,
        plus2: delay === 15000 ? 1 : 0,
      },
    ]);
    expect(decodeTurns(solves[0]?.turnStream)).toMatchObject({
      device: "gan-i4",
      clock: "cube-clock",
      recovered: 1,
      moves: ["U'", "B", "B'", "R'"],
      offsets: [0, 100, 200, 300],
    });
  },
);
test("gyro-less OH maps a rotated scramble and solution back to the displayed frame", async () => {
  const { cube, move, solves } = await setup({
    event: "333oh",
    inspection: false,
    oriented: false,
  });
  move("F", 10);
  move("U", 100);
  expect(cube.read().phase).toBe("armed");
  move("U'", 200);
  move("F'", 330);
  expect(solves[0]).toMatchObject({
    event: "333oh",
    inspectionMs: null,
    timeMs: 130,
  });
  expect(decodeTurns(solves[0]?.turnStream)).toMatchObject({
    moves: ["U'", "R'"],
    clock: "arrival",
  });
});
test("a reported orientation needs the exact frame, and other events never arm", async () => {
  for (const event of ["222", "333"] as const) {
    const { cube, move, timer } = await setup({ event });
    move(event === "222" ? "R" : "F", 10);
    move("U", 100);
    expect(cube.read().phase).not.toBe("armed");
    expect(timer.state.phase).toBe("idle");
  }
});
test("Space owns its time and gets the cube turns even when it stops later", async () => {
  const { move, timer, solves } = await setup({ inspection: false });
  move("R", 10);
  move("U", 100);
  timer.dispatch({ type: "press", at: 200 }, "keyboard");
  timer.dispatch({ type: "release", at: 250 }, "keyboard");
  move("U'", 500);
  move("R'", 630);
  expect(timer.runningInput).toBe("keyboard");
  timer.dispatch({ type: "press", at: 900 }, "keyboard");
  expect(solves).toMatchObject([{ timeMs: 650, input: "keyboard" }]);
  expect(decodeTurns(solves[0]?.turnStream)).toMatchObject({
    offsets: [0, 130],
  });
});
test.each([
  ["keyboard", "press"],
  ["touch", "press"],
  ["touch", "activate"],
  ["keyboard", "stop"],
] as const)(
  "a %s %s ends a cube's solve on the app's clock, with its turns so far",
  async (source, type) => {
    const { cube, move, timer, solves } = await setup({ inspection: false });
    move("R", 10, 1010);
    move("U", 100, 1100);
    move("U'", 200, 1200);
    expect(timer.runningInput).toBe("smart-cube");
    timer.dispatch({ type, at: 2700 }, source);
    if (type === "press") timer.dispatch({ type: "release", at: 2750 }, source);
    expect(solves).toMatchObject([{ timeMs: 1500, input: "smart-cube" }]);
    expect(decodeTurns(solves[0]?.turnStream)).toMatchObject({
      quality: "interrupted",
      moves: ["U'"],
    });
    if (type === "press") {
      // The next attempt starts as after any other stop.
      timer.dispatch({ type: "press", at: 4000 }, "keyboard");
      timer.dispatch({ type: "release", at: 4100 }, "keyboard");
      expect(timer.runningInput).toBe("keyboard");
    }
    expect(cube.read().phase).not.toBe("interrupted");
  },
);

test("a lost radio keeps the clock running for the person to stop", async () => {
  const { cube, move, timer, drop, solves } = await setup({
    inspection: false,
  });
  move("R", 10, 1010);
  move("U", 100, 1100);
  move("U'", 200, 1200);
  drop();
  move("R'", 400, 1400);
  expect(timer.runningInput).toBe("smart-cube");
  expect(cube.read().phase).toBe("interrupted");
  timer.dispatch({ type: "press", at: 15200 }, "touch");
  expect(solves).toMatchObject([{ timeMs: 14000, input: "smart-cube" }]);
  expect(decodeTurns(solves[0]?.turnStream)).toMatchObject({
    quality: "interrupted",
    moves: ["U'"],
  });
  expect(cube.read().phase).toBe("off");
});

test("Escape after a lost radio discards the solve with an undo", async () => {
  const { cube, move, timer, drop, solves } = await setup({
    inspection: false,
  });
  move("R", 10);
  move("U", 100);
  move("U'", 200);
  drop();
  timer.dispatch({ type: "cancel", at: 900 });
  expect(timer.state.phase).toBe("idle");
  expect(solves).toEqual([]);
  expect(cube.read().phase).toBe("off");
});

test("a cube that comes back gives the turns it kept, and ends the solve itself", async () => {
  const { cube, move, solves, device } = await setup({
    inspection: false,
    scramble: "R U F",
  });
  for (const [i, turn] of ["R", "U", "F"].entries()) move(turn, i, 1000 + i);
  move("F'", 1000, 2000);
  device.dispatchEvent(new Event("paused"));
  expect(cube.read().phase).toBe("interrupted");
  move("U'", 3950, null);
  device.dispatchEvent(new Event("resumed"));
  expect(cube.read().phase).toBe("running");
  move("R'", 4000, 5000);
  expect(solves).toMatchObject([{ timeMs: 3000 }]);
  const stream = decodeTurns(solves[0]?.turnStream);
  expect(stream).toMatchObject({ recovered: 1, moves: ["F'", "U'", "R'"] });
  expect(stream?.quality).toBeUndefined();
});

test("a solve finished while the radio was gone waits for the person's stop", async () => {
  const { move, timer, solves, device } = await setup({ inspection: false });
  move("R", 10, 1010);
  move("U", 100, 1100);
  move("U'", 200, 1200);
  device.dispatchEvent(new Event("paused"));
  move("R'", 250, null);
  device.dispatchEvent(new Event("resumed"));
  expect(timer.runningInput).toBe("smart-cube");
  timer.dispatch({ type: "press", at: 4200 }, "keyboard");
  expect(solves).toMatchObject([{ timeMs: 3000 }]);
  expect(decodeTurns(solves[0]?.turnStream)?.moves).toEqual(["U'", "R'"]);
});

test("a lost last turn is timed by the app's clock and the solve is marked", async () => {
  const { cube, move, solves } = await setup({ inspection: false });
  move("R", 10, 1010);
  move("U", 100, 1100);
  move("U'", 9000, 10000);
  // It was made at 12.9 s; the app hears of it at 13.4 s.
  move("R'", 9050, null, 13400);
  expect(solves).toMatchObject([{ timeMs: 3400 }]);
  expect(cube.read()).toMatchObject({ phase: "done", estimated: true });
  expect(decodeTurns(solves[0]?.turnStream)).toMatchObject({
    quality: "estimated",
    offsets: [0, 3400],
  });
});

test("a lost first turn marks the solve and never gives less than the turns that came", async () => {
  const { cube, move, solves } = await setup({
    inspection: false,
    scramble: "R U F",
  });
  for (const [i, turn] of ["R", "U", "F"].entries()) move(turn, i, 1000 + i);
  // Turned at 5 s, heard of with the next turn at 6.5 s.
  move("F'", 6450, null, 6500);
  move("U'", 6500, 6500, 6500);
  move("R'", 8000, 8000, 8000);
  expect(solves).toMatchObject([{ timeMs: 1550 }]);
  expect(cube.read()).toMatchObject({ phase: "done", estimated: true });
  expect(decodeTurns(solves[0]?.turnStream)?.quality).toBe("estimated");
});

test("a cube scrambled before inspection waits for it, then arms", async () => {
  const { cube, move, timer, solves } = await setup();
  const settings = {
    timer,
    scramble: "R U",
    event: "333" as const,
    inspection: true,
  };
  cube.configure({ ...settings, enabled: false });
  move("R", 10, 1010);
  move("U", 100, 1100);
  cube.configure({ ...settings, enabled: true });
  expect(cube.read().phase).toBe("matched");
  timer.dispatch({ type: "press", at: 3000 }, "touch");
  timer.dispatch({ type: "release", at: 3050 }, "touch");
  expect(timer.state.phase).toBe("inspecting");
  expect(cube.read().phase).toBe("armed");
  // A window over the timer changes nothing.
  cube.configure({ ...settings, enabled: false });
  cube.configure({ ...settings, enabled: true });
  expect(timer.state.phase).toBe("inspecting");
  expect(cube.read().phase).toBe("armed");
  move("U'", 10000, 11050);
  move("R'", 12000, 13050);
  expect(solves).toMatchObject([
    { timeMs: 2000, inspectionMs: 8000, input: "smart-cube" },
  ]);
});

test("turns from another position are not stored as the solve", async () => {
  const { move, timer, solves } = await setup({
    inspection: false,
    scramble: "R U F",
  });
  move("R", 10);
  move("U", 100);
  timer.dispatch({ type: "press", at: 200 }, "keyboard");
  timer.dispatch({ type: "release", at: 250 }, "keyboard");
  move("U'", 500);
  move("R'", 630);
  timer.dispatch({ type: "press", at: 900 }, "keyboard");
  expect(solves).toMatchObject([{ timeMs: 650, input: "keyboard" }]);
  expect(solves[0]?.turnStream).toBeUndefined();
});

test("guidance names turns as the screen does, and only from the scramble's path", async () => {
  const turned = await setup({ scramble: "R F L B", oriented: false });
  // Held with another side in front, the same hand turn is F of the cube.
  turned.move("F", 10);
  expect(turned.cube.read()).toMatchObject({ next: "F" });
  turned.move("B", 20);
  expect(turned.cube.correction()).toEqual(["L'"]);

  const lost = await setup({ scramble: "R F L B" });
  lost.cube.disconnect();
  const solved = (await cube3x3x3.kpuzzle()).defaultPattern();
  lost.device.getPattern = async () => solved.applyMove("F");
  lost.cube.adopt(
    await hardware.trackCube(lost.device, new AbortController().signal),
  );
  lost.move("D", 10);
  expect(lost.cube.correction()).toEqual([]);
});

test("the first Space hold after a cube stop starts the very next attempt", async () => {
  const { cube, move, timer, solves } = await setup({ inspection: false });
  move("R", 10);
  move("U", 20);
  move("U'", 100);
  move("R'", 300);
  expect(solves[0]?.input).toBe("smart-cube");
  cube.configure({
    timer,
    scramble: "F L",
    event: "333",
    inspection: false,
    enabled: true,
  });
  move("F", 500);
  move("L", 600);
  timer.dispatch({ type: "press", at: 800 }, "keyboard");
  timer.dispatch({ type: "release", at: 850 }, "keyboard");
  expect(timer.runningInput).toBe("keyboard");
});

test("cancelling inspection requires a fresh scramble match", async () => {
  const { cube, move, timer } = await setup();
  move("R", 10);
  move("U", 20);
  timer.dispatch({ type: "cancel", at: 40 });
  expect(cube.read().phase).toBe("matched");
  move("U'", 200);
  expect(timer.state.phase).toBe("idle");
  move("U", 400);
  expect(timer.state.inspectionStartedAt).toBe(400);
});

test("repeating the same scramble reuses the connection", async () => {
  const { move, solves } = await setup({ inspection: false });
  for (const start of [0, 500]) {
    move("R", start + 10);
    move("U", start + 20);
    move("U'", start + 100);
    move("R'", start + 300);
  }
  expect(solves.map((s) => s.timeMs)).toEqual([200, 200]);
});

test("leaving the timer stops delivering turns to the old controller", async () => {
  const { cube, move, timer } = await setup();
  cube.detach(timer);
  move("R", 10);
  move("U", 20);
  expect(cube.read().phase).toBe("inactive");
  expect(timer.state.phase).toBe("idle");
});

test("aborting a connection releases its inspection and removes the feed", async () => {
  const { cube, move, timer, abort } = await setup();
  move("R", 10);
  move("U", 20);
  abort();
  expect(cube.read().phase).toBe("off");
  expect(timer.state.phase).toBe("idle");
});

test("late orientation rules out a different holding before the first turn", async () => {
  const { move, startGyro, timer, cube } = await setup({ oriented: false });
  move("F", 10);
  move("U", 20);
  expect(cube.read().phase).toBe("armed");
  startGyro();
  move("U'", 100);
  expect(timer.state.phase).toBe("idle");
  expect(cube.read().phase).toBe("setup");
});

test("a completed recording survives a disconnect before a keyboard stop", async () => {
  const { move, timer, solves, drop } = await setup({ inspection: false });
  move("R", 10);
  move("U", 100);
  timer.dispatch({ type: "press", at: 200 }, "keyboard");
  timer.dispatch({ type: "release", at: 250 }, "keyboard");
  move("U'", 500);
  move("R'", 630);
  drop();
  timer.dispatch({ type: "press", at: 900 }, "keyboard");
  expect(decodeTurns(solves[0]?.turnStream)?.moves).toEqual(["U'", "R'"]);
});

test("a late pairing cannot replace a cancelled connection", async () => {
  const { cube, device } = await setup();
  const open = vi.spyOn(hardware, "openCube").mockResolvedValue(device);
  try {
    const pairing = cube.connect(new AbortController().signal);
    cube.disconnect();
    await expect(pairing).rejects.toMatchObject({ name: "AbortError" });
    expect(cube.read().phase).toBe("off");
  } finally {
    open.mockRestore();
  }
});

test("a lent cube is the exercise's alone and the timer's again after it", async () => {
  const { cube, move, timer } = await setup();
  const turns: string[] = [];
  const back = cube.lend({
    move: (turn) => turns.push(turn.move),
    changed() {},
  });
  move("R", 100, 500);
  move("U", 200, 600);
  expect(turns).toEqual(["R", "U"]);
  expect(timer.state.phase).toBe("idle");
  back();
  expect(cube.read().phase).toBe("matched");
  move("D", 300, 700);
  expect(turns).toHaveLength(2);
  expect(cube.correction()).toEqual(["D'"]);
});

test("an exercise shown beneath for a moment gives the cube back to the one it was taken from", async () => {
  const { cube, move } = await setup();
  const heard: string[] = [];
  const borrower = (name: string) => ({
    move: () => void heard.push(name),
    changed: (feed: unknown) => void (feed && heard.push(`${name} has it`)),
  });
  const first = cube.lend(borrower("first"));
  const second = cube.lend(borrower("second"));
  move("R", 100, 500);
  second();
  move("U", 200, 600);
  expect(heard).toEqual([
    "first has it",
    "second has it",
    "second",
    "first has it",
    "first",
  ]);
  // Left while another is over it, it does not come back.
  const over = cube.lend(borrower("over"));
  first();
  over();
  move("U'", 300, 700);
  expect(heard.at(-1)).toBe("over has it");
});
