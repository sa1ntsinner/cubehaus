import type { EventId, Solve } from "@cubehaus/core";
import type { TimerEffect, TimerInput } from "@cubehaus/timer";
import { expect, test } from "vitest";
import { createCaller } from "./calls";
import type { Settings } from "./settings";
import {
  createTimerController,
  sessionTimerConfig,
  solveFromEffect,
} from "./useTimer";

test("dates the solve from the wall clock at the effect, without changing elapsed time", () => {
  const solve = solveFromEffect(
    {
      type: "solve",
      timeMs: 12345,
      startedAt: 400.4,
      inspectionMs: null,
      plus2: 0,
      dnf: false,
    },
    {
      sessionId: "current-session",
      event: "222",
      wallNow: 1_700_000_100_000,
      perfNow: 12_745.9,
      scramble: "R U",
      input: "touch",
    },
  );
  expect(solve).toMatchObject({
    event: "222",
    sessionId: "current-session",
    timeMs: 12345,
    plus2: 0,
    dnf: false,
    scramble: "R U",
    // 1_700_000_100_000 − (12_745.9 − 400.4) = 1_700_000_087_654.5
    startedAt: 1_700_000_087_655,
    inspectionMs: null,
    comment: null,
    input: "touch",
  });
  expect(solve.id).toMatch(/^[0-9a-f-]{36}$/);
});

function controller() {
  const solves: Solve[] = [];
  const starts: number[] = [];
  const timer = createTimerController({
    clock: () => ({ wall: 1_700_000_000_000, perf: 1_000_000 }),
    scramble: () => "R U",
    session: () => ({ id: "current-session", event: "333" }),
    onChange: (state) => {
      if (state.phase === "running" && state.startedAt !== null)
        starts.push(state.startedAt);
    },
    onSolve: (solve) => solves.push(solve),
  });
  const send = (
    source: "keyboard" | "touch",
    type: Exclude<TimerInput, { type: "deviceStop" | "slept" }>["type"],
    at: number,
  ) => timer.dispatch({ type, at }, source);
  return { timer, solves, starts, send };
}

test("only the binding that started a hold can release it", () => {
  const { timer, starts, send } = controller();
  send("touch", "press", 0);
  send("keyboard", "press", 100);
  send("keyboard", "release", 150);
  send("touch", "release", 400);
  expect(starts).toEqual([400]);
  expect(timer.state).toMatchObject({ phase: "running", startedAt: 400 });
});

test("a solve records the binding that started it", () => {
  const { solves, send } = controller();
  send("touch", "press", 0);
  send("touch", "release", 400);
  send("keyboard", "press", 1400);
  expect(solves).toHaveLength(1);
  expect(solves[0]).toMatchObject({
    timeMs: 1000,
    input: "touch",
    scramble: "R U",
  });
});

test("the other binding can still cancel a hold", () => {
  const { timer, send } = controller();
  send("touch", "press", 0);
  send("keyboard", "cancel", 100);
  expect(timer.state.phase).toBe("idle");
});

test("ownership ends with the hold", () => {
  const { starts, send } = controller();
  send("touch", "press", 0);
  send("touch", "release", 100);
  send("keyboard", "press", 200);
  send("keyboard", "release", 600);
  expect(starts).toEqual([600]);
});

function officialAttempt({
  event = "333",
  inspection = "official",
  mode = "tick",
}: {
  event?: EventId;
  inspection?: Settings["inspection"];
  mode?: Settings["calls"];
} = {}) {
  let scramble = "R U";
  const solves: Solve[] = [];
  const effects: string[] = [];
  const noise: number[] = [];
  const caller = createCaller(() => ({ mode, language: "en" }), {
    noise: (count) => noise.push(count),
  });
  const timer = createTimerController({
    clock: () => ({ wall: 1_700_000_000_000, perf: 20_000 }),
    scramble: () => scramble,
    session: () => ({ id: "session", event }),
    config: () => sessionTimerConfig(event, { inspection, holdMs: 300 }),
    onChange: () => {},
    onSolve: (solve) => solves.push(solve),
    onEffect: (effect: TimerEffect) => {
      effects.push(effect.type);
      if (effect.type === "call") caller.call(effect.seconds);
    },
  });
  return {
    timer,
    solves,
    effects,
    noise,
    send: (
      type: Exclude<TimerInput, { type: "deviceStop" | "slept" }>["type"],
      at: number,
    ) => timer.dispatch({ type, at }, "keyboard"),
    replace: () => {
      scramble = "F D";
    },
  };
}

test("A3b2, A4d1+: inspection locks the shown scramble and saves the penalty", () => {
  const { send, replace, solves } = officialAttempt();
  send("press", 0);
  send("release", 10);
  replace();
  send("press", 14_710);
  send("release", 15_010);
  send("press", 25_010);
  expect(solves).toMatchObject([
    { scramble: "R U", inspectionMs: 15_000, plus2: 1, dnf: false },
  ]);
  send("release", 25_011);
  send("press", 26_000);
  send("release", 26_010);
  send("press", 26_700);
  send("release", 27_010);
  send("press", 37_010);
  expect(solves[1]?.scramble).toBe("F D");
});

test.each(["cancel", "hidden"] as const)(
  "%s during inspection emits cancellation, keeps the scramble and stores nothing",
  (end) => {
    const { send, timer, solves, effects } = officialAttempt();
    send("press", 0);
    send("release", 10);
    send(end, 2000);
    expect(timer.state.phase).toBe("idle");
    expect(solves).toEqual([]);
    expect(effects).toEqual(["inspectionStarted", "inspectionCancelled"]);
    send("press", 2100);
    send("release", 2110);
    send("press", 2300);
    send("release", 2600);
    send("press", 12_600);
    expect(solves[0]?.scramble).toBe("R U");
  },
);

test.each([
  { event: "333", inspection: "off" },
  { event: "444bf", inspection: "official" },
] as const)(
  "B1a: $event with inspection $inspection starts directly and locks on hold",
  (settings) => {
    const { send, replace, timer, solves } = officialAttempt(settings);
    send("press", 0);
    replace();
    send("release", 300);
    expect(timer.state.phase).toBe("running");
    send("press", 10_300);
    expect(solves).toMatchObject([{ inspectionMs: null, scramble: "R U" }]);
  },
);

test("A6b1: a 0.05 s stop stores nothing and offers a redo", () => {
  const { send, solves, effects } = officialAttempt({ inspection: "off" });
  send("press", 0);
  send("release", 300);
  send("press", 350);
  expect(solves).toEqual([]);
  expect(effects).toEqual(["tooShort"]);
});

test.each(["tick", "off"] as const)(
  "A3b3, A3b4: inspection calls once each at 8 s and 12 s with calls %s",
  (mode) => {
    const { send, noise } = officialAttempt({ mode });
    send("press", 0);
    send("release", 10);
    send("tick", 7910);
    expect(noise).toEqual([]);
    send("tick", 8010);
    send("tick", 8010);
    expect(noise).toEqual(mode === "tick" ? [1] : []);
    send("tick", 12_010);
    send("tick", 12_010);
    expect(noise).toEqual(mode === "tick" ? [1, 2] : []);
  },
);

test("a device timer that starts again from its stopped time still records the solve", () => {
  // The reset can be missed (a dialog was open, a packet was lost): the timer goes from
  // stopped to ready or running with no idle in between.
  const { timer, solves } = controller();
  timer.dispatch({ type: "deviceStart", at: 0 }, "stackmat");
  timer.dispatch({ type: "deviceStop", at: 5000, timeMs: 4321 }, "stackmat");
  timer.dispatch({ type: "deviceReady", at: 6000 }, "stackmat");
  expect(timer.state.phase).toBe("ready");
  timer.dispatch({ type: "deviceStart", at: 6500 }, "stackmat");
  timer.dispatch({ type: "deviceStop", at: 9000, timeMs: 2468 }, "stackmat");
  timer.dispatch({ type: "deviceStart", at: 10_000 }, "bluetooth");
  timer.dispatch({ type: "deviceStop", at: 12_000, timeMs: 1999 }, "bluetooth");
  expect(solves.map((s) => [s.timeMs, s.input])).toEqual([
    [4321, "stackmat"],
    [2468, "stackmat"],
    [1999, "bluetooth"],
  ]);
});

test("standard activation runs inspection, splits and stop on the actual input clock", () => {
  const solves: Solve[] = [];
  const timer = createTimerController({
    clock: () => ({ wall: 1_700_000_000_000, perf: 20000 }),
    scramble: () => "R",
    session: () => ({ id: "s", event: "333" }),
    onChange: () => {},
    config: () => ({
      holdMs: 1000,
      inspectionMs: 15000,
      minSolveMs: 60,
      splitNames: ["A", "B"],
    }),
    onSolve: (solve) => solves.push(solve),
  });
  const activate = (at: number) =>
    timer.dispatch({ type: "activate", at }, "touch");
  activate(100);
  expect(timer.state.phase).toBe("inspecting");
  activate(15200);
  activate(16200);
  activate(16300);
  activate(18200);
  expect(solves).toHaveLength(1);
  expect(solves[0]).toMatchObject({
    timeMs: 3000,
    inspectionMs: 15100,
    plus2: 1,
    splits: [{ durationMs: 1000 }, { durationMs: 2000 }],
  });
  activate(19200);
  expect(timer.state.phase).toBe("inspecting");
});

test("the owner of a running solve decides which hardware events may finish it", () => {
  const { timer, solves } = controller();
  timer.dispatch({ type: "deviceStart", at: 0 }, "stackmat");
  timer.dispatch({ type: "deviceStop", at: 1000, timeMs: 900 }, "bluetooth");
  timer.dispatch({ type: "stop", at: 1200 });
  expect(solves).toEqual([]);
  timer.dispatch({ type: "deviceStop", at: 1500, timeMs: 1250 }, "stackmat");
  expect(solves[0]?.timeMs).toBe(1250);
  timer.dispatch({ type: "release", at: 1550 }, "touch");
  timer.dispatch({ type: "press", at: 1700 }, "touch");
  timer.dispatch({ type: "release", at: 2100 }, "touch");
  timer.dispatch({ type: "deviceStop", at: 3200, timeMs: 980 }, "stackmat");
  timer.dispatch({ type: "deviceReset", at: 3210 }, "stackmat");
  expect(timer.state.phase).toBe("running");
  timer.dispatch({ type: "press", at: 3300 }, "touch");
  expect(solves[1]?.timeMs).toBe(1200);
});

test("the first press after a Stackmat's stop starts the next hold", () => {
  const { timer } = controller();
  timer.dispatch({ type: "deviceStart", at: 0 }, "stackmat");
  timer.dispatch({ type: "deviceStop", at: 9000, timeMs: 8990 }, "stackmat");
  expect(timer.state.phase).toBe("stopped");
  timer.dispatch({ type: "press", at: 12_000 }, "keyboard");
  expect(timer.state.phase).toBe("holding");
});

test("a solve cut off by a lost Stackmat is handed on as it stood, and said to be cut off", () => {
  const cut: [number, boolean, boolean][] = [];
  const timer = createTimerController({
    clock: () => ({ wall: 1_700_000_000_000, perf: 6000 }),
    scramble: () => "R U",
    session: () => ({ id: "session", event: "333" }),
    onChange: () => {},
    onSolve: () => {},
    onDiscarded: (solve, lost) => cut.push([solve.timeMs, solve.dnf, lost]),
  });
  timer.dispatch({ type: "deviceStart", at: 0 }, "stackmat");
  timer.dispatch({ type: "deviceReset", at: 5230, lost: true }, "stackmat");
  timer.dispatch({ type: "deviceStart", at: 6000 }, "stackmat");
  timer.dispatch({ type: "cancel", at: 7000 });
  expect(cut).toEqual([
    // Its end is not known: it must never be a best.
    [5230, true, true],
    [1000, false, false],
  ]);
});

test("7 s awake and a minute asleep is 67.00, dated by its true start", () => {
  const solves: Solve[] = [];
  const timer = createTimerController({
    clock: () => ({ wall: 1_700_000_067_000, perf: 7000 }),
    scramble: () => "R U",
    session: () => ({ id: "session", event: "333" }),
    onChange: () => {},
    onSolve: (solve) => solves.push(solve),
  });
  timer.dispatch({ type: "press", at: -400 }, "touch");
  timer.dispatch({ type: "release", at: 0 }, "touch");
  timer.dispatch({ type: "hidden", at: 1000 });
  timer.dispatch({ type: "slept", ms: 60_000 });
  timer.dispatch({ type: "press", at: 7000 }, "touch");
  expect(solves[0]).toMatchObject({
    timeMs: 67_000,
    startedAt: 1_700_000_000_000,
  });
});
