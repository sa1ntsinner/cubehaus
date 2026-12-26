import { expect, test } from "vitest";
import {
  createTimerState,
  DEFAULT_TIMER_CONFIG,
  reduceTimer,
  type TimerInput,
} from "./index";

type Step = [
  Exclude<TimerInput, { type: "deviceStop" | "slept" }>["type"],
  number,
];
function run(steps: Step[], holdMs = 300) {
  let result = { state: createTimerState(), effects: [] } as ReturnType<
    typeof reduceTimer
  >;
  for (const [type, at] of steps)
    result = reduceTimer(
      result.state,
      { type, at },
      { ...DEFAULT_TIMER_CONFIG, holdMs },
    );
  return result;
}
const start: Step[] = [
  ["press", 0],
  ["release", 400],
];
const stop: Step[] = [...start, ["press", 12745]];

test("short hold returns to idle", () => {
  expect(
    run([
      ["press", 0],
      ["release", 100],
    ]),
  ).toEqual({ state: createTimerState(), effects: [] });
});
test("hold is not ready at 299 ms", () => {
  expect(
    run([
      ["press", 0],
      ["tick", 299],
    ]).state.phase,
  ).toBe("holding");
});
test("hold becomes ready at 300 ms", () => {
  expect(
    run([
      ["press", 0],
      ["tick", 300],
    ]).state.phase,
  ).toBe("ready");
});
test("release starts without a tick", () => {
  expect(
    run([
      ["press", 0],
      ["release", 300],
    ]).state,
  ).toMatchObject({ phase: "running", startedAt: 300 });
});
test("stop subtracts input timestamps and emits a solve", () => {
  expect(run(stop)).toEqual({
    state: {
      ...createTimerState(),
      phase: "stopped",
      startedAt: 400,
      resultMs: 12345,
    },
    effects: [
      {
        type: "solve",
        timeMs: 12345,
        startedAt: 400,
        inspectionMs: null,
        plus2: 0,
        dnf: false,
      },
    ],
  });
});
test("release after stop returns to idle and keeps the result", () => {
  expect(run([...stop, ["release", 12800]])).toEqual({
    state: { ...createTimerState(), resultMs: 12345 },
    effects: [],
  });
});
test("press after stop and release starts holding", () => {
  expect(
    run([...stop, ["release", 12800], ["press", 13000]]).state,
  ).toMatchObject({
    phase: "holding",
    holdStartedAt: 13000,
    resultMs: 12345,
  });
});
test("cancel discards a running solve and keeps its time for an undo", () => {
  expect(run([...start, ["cancel", 900]])).toEqual({
    state: createTimerState(),
    effects: [
      {
        type: "discarded",
        kept: {
          timeMs: 500,
          startedAt: 400,
          inspectionMs: null,
          plus2: 0,
          dnf: false,
        },
      },
    ],
  });
});
test("a solve cancelled under the shortest solve keeps nothing", () => {
  let result = { state: createTimerState(), effects: [] } as ReturnType<
    typeof reduceTimer
  >;
  for (const [type, at] of [...start, ["cancel", 430]] as Step[])
    result = reduceTimer(
      result.state,
      { type, at },
      { ...DEFAULT_TIMER_CONFIG, minSolveMs: 60 },
    );
  expect(result.effects).toEqual([{ type: "discarded" }]);
});
test("cancel during a hold returns to idle without effects", () => {
  expect(
    run([
      ["press", 0],
      ["cancel", 100],
    ]),
  ).toEqual({ state: createTimerState(), effects: [] });
});
test("a release is judged by its own timestamp, not by a later tick", () => {
  expect(
    run([
      ["press", 0],
      ["tick", 400],
      ["release", 100],
    ]),
  ).toEqual({ state: createTimerState(), effects: [] });
});
test("a press during a hold starts a new hold", () => {
  expect(
    run([
      ["press", 0],
      ["tick", 400],
      ["press", 5000],
    ]).state,
  ).toMatchObject({ phase: "holding", holdStartedAt: 5000 });
});
test("a short tap after a lost release does not start a solve", () => {
  expect(
    run([
      ["press", 0],
      ["tick", 400],
      ["press", 5000],
      ["release", 5050],
    ]).state.phase,
  ).toBe("idle");
});
test("release from idle preserves the state object", () => {
  const state = createTimerState();
  expect(reduceTimer(state, { type: "release", at: 10 }).state).toBe(state);
});
test("press while stopped preserves the state object", () => {
  const { state } = run(stop);
  expect(reduceTimer(state, { type: "press", at: 12800 }).state).toBe(state);
});
test("blur during a hold returns to idle", () => {
  expect(
    run([
      ["press", 0],
      ["blur", 100],
    ]),
  ).toEqual({ state: createTimerState(), effects: [] });
});
test("blur during a solve leaves it running unchanged", () => {
  const { state } = run(start);
  const result = reduceTimer(state, { type: "blur", at: 900 });
  expect(result.state).toBe(state);
  expect(result.effects).toEqual([]);
});
test("blur after a stop returns to idle and keeps the result", () => {
  expect(run([...start, ["press", 700], ["blur", 750]])).toEqual({
    state: { ...createTimerState(), resultMs: 300 },
    effects: [],
  });
});
test("zero hold is immediately ready", () => {
  expect(run([["press", 0]], 0).state.phase).toBe("ready");
});
test("zero hold starts on release", () => {
  expect(
    run(
      [
        ["press", 0],
        ["release", 10],
      ],
      0,
    ).state,
  ).toMatchObject({ phase: "running", startedAt: 10 });
});
test("a stop timestamp before the start clamps the result to zero", () => {
  expect(run([...start, ["press", 399]]).state).toMatchObject({
    phase: "stopped",
    resultMs: 0,
  });
});
test("uses the fixed default config", () => {
  expect(DEFAULT_TIMER_CONFIG).toEqual({
    holdMs: 300,
    inspectionMs: null,
    minSolveMs: 0,
  });
});

test("decimal input timestamps keep an exact 60 ms solve at the minimum", () => {
  const running = run(
    [
      ["press", 0],
      ["release", 70.2],
    ],
    0,
  ).state;
  const config = { ...DEFAULT_TIMER_CONFIG, minSolveMs: 60 };
  const stop = (at: number) =>
    reduceTimer(running, { type: "press", at }, config);
  expect(stop(130.2).effects).toMatchObject([{ type: "solve", timeMs: 60 }]);
  expect(stop(130.199).effects).toEqual([{ type: "tooShort", timeMs: 59 }]);
  expect(
    reduceTimer(running, { type: "cancel", at: 130.2 }, config).effects,
  ).toMatchObject([{ type: "discarded", kept: { timeMs: 60 } }]);
});

test("the full hold starts at decimal timestamp boundaries", () => {
  expect(
    run([
      ["press", 230.3],
      ["release", 530.3],
    ]).state.phase,
  ).toBe("running");
});

test("two split presses exactly 250 ms apart are not bounce", () => {
  const config = { ...DEFAULT_TIMER_CONFIG, splitNames: ["A", "B"] };
  const running = reduceTimer(
    createTimerState(),
    { type: "activate", at: 30.3 },
    config,
  ).state;
  const first = reduceTimer(running, { type: "press", at: 280.3 }, config);
  expect(
    reduceTimer(first.state, { type: "press", at: 530.3 }, config).effects,
  ).toMatchObject([
    {
      type: "solve",
      timeMs: 500,
      splits: [{ durationMs: 250 }, { durationMs: 250 }],
    },
  ]);
});

test("inspection counts the full 15 seconds at decimal timestamp boundaries", () => {
  const inspecting = {
    ...createTimerState(),
    phase: "inspecting" as const,
    inspectionStartedAt: 8400.1,
  };
  const began = reduceTimer(inspecting, { type: "deviceStart", at: 23400.1 });
  expect(began.state.inspectionMs).toBe(15000);
  const held = reduceTimer(inspecting, { type: "press", at: 23000 });
  const running = reduceTimer(held.state, { type: "release", at: 23400.1 });
  expect(
    reduceTimer(running.state, { type: "press", at: 30000 }).effects,
  ).toMatchObject([{ plus2: 1 }]);
});

test("floors fractional elapsed milliseconds in both state and effect", () => {
  const result = run([
    ["press", 0],
    ["release", 400.4],
    ["press", 12745.9],
  ]);
  expect(result.state.resultMs).toBe(12345);
  expect(result.effects).toEqual([
    {
      type: "solve",
      timeMs: 12345,
      startedAt: 400.4,
      inspectionMs: null,
      plus2: 0,
      dnf: false,
    },
  ]);
});

test("records parts from event timestamps, ignores bounce, and stops on the last part", () => {
  const config = {
    ...DEFAULT_TIMER_CONFIG,
    splitNames: ["Cross", "F2L", "LL"],
  };
  const press = (state: ReturnType<typeof createTimerState>, at: number) =>
    reduceTimer(state, { type: "press", at }, config);
  const running = run(start).state;
  const began = reduceTimer(
    press(createTimerState(), 0).state,
    { type: "release", at: 400.5 },
    config,
  ).state;
  expect(began.phase).toBe(running.phase);
  const first = press(began, 2225.25);
  expect(first.effects).toEqual([]);
  expect(first.state).toMatchObject({
    phase: "running",
    splits: [{ name: "Cross", durationMs: 1824 }],
  });
  expect(press(first.state, 2475).state).toBe(first.state);
  const second = press(first.state, 2475.25);
  expect(second.state.phase).toBe("running");
  const last = press(second.state, 5000);
  expect(last.state.phase).toBe("stopped");
  expect(last.effects).toMatchObject([
    {
      type: "solve",
      timeMs: 4599,
      splits: [
        { name: "Cross", durationMs: 1824 },
        { name: "F2L", durationMs: 250 },
        { name: "LL", durationMs: 2525 },
      ],
    },
  ]);
  const cancelled = reduceTimer(
    second.state,
    { type: "cancel", at: 3000 },
    config,
  );
  expect(cancelled.state).toEqual(createTimerState());
  // The undo keeps the time at Esc, without the parts not yet finished.
  expect(cancelled.effects).toEqual([
    {
      type: "discarded",
      kept: {
        timeMs: 2599,
        startedAt: 400.5,
        inspectionMs: null,
        plus2: 0,
        dnf: false,
      },
    },
  ]);
});

test("a quit stops a running clock as a press would, with the parts begun, and nothing else", () => {
  const stopAt = (steps: Step[], at: number, config = DEFAULT_TIMER_CONFIG) =>
    reduceTimer(run(steps).state, { type: "stop", at }, config);
  expect(stopAt(start, 12745)).toEqual(run(stop));
  for (const steps of [[], [["press", 0]], start.slice(0, 1)] as Step[][]) {
    const before = run(steps).state;
    expect(reduceTimer(before, { type: "stop", at: 900 }).state).toBe(before);
  }
  const config = {
    ...DEFAULT_TIMER_CONFIG,
    splitNames: ["Cross", "F2L", "LL"],
  };
  const began = reduceTimer(
    reduceTimer(createTimerState(), { type: "press", at: 0 }, config).state,
    { type: "release", at: 400 },
    config,
  ).state;
  // In the first part: no division to keep.
  expect(
    reduceTimer(began, { type: "stop", at: 1400 }, config).effects,
  ).toEqual([
    {
      type: "solve",
      timeMs: 1000,
      startedAt: 400,
      inspectionMs: null,
      plus2: 0,
      dnf: false,
    },
  ]);
  // In the second, even within the bounce time of the last press: two parts.
  const cross = reduceTimer(began, { type: "press", at: 2400 }, config).state;
  const quit = reduceTimer(cross, { type: "stop", at: 2500 }, config);
  expect(quit.state.phase).toBe("stopped");
  expect(quit.effects).toMatchObject([
    {
      type: "solve",
      timeMs: 2100,
      splits: [
        { name: "Cross", durationMs: 2000 },
        { name: "F2L", durationMs: 100 },
      ],
    },
  ]);
  expect(
    reduceTimer(began, { type: "stop", at: 430 }, { ...config, minSolveMs: 60 })
      .effects,
  ).toEqual([{ type: "tooShort", timeMs: 30 }]);
});

test("a sleep in the middle of a solve counts: 7 s awake and 60 s asleep is 67.00", () => {
  const config = { ...DEFAULT_TIMER_CONFIG, inspectionMs: null };
  const running = run([
    ["press", 0],
    ["release", 400],
  ]).state;
  const woken = reduceTimer(running, { type: "slept", ms: 60_000 }, config);
  expect(woken.effects).toEqual([]);
  const stopped = reduceTimer(woken.state, { type: "press", at: 7400 }, config);
  expect(stopped.effects).toMatchObject([
    { type: "solve", timeMs: 67_000, startedAt: -59_600 },
  ]);
});
test("a sleep belongs to the part of the solve it fell in", () => {
  const config = {
    ...DEFAULT_TIMER_CONFIG,
    splitNames: ["Cross", "F2L", "LL"],
  };
  let state = createTimerState();
  const send = (input: TimerInput) => {
    const next = reduceTimer(state, input, config);
    state = next.state;
    return next.effects;
  };
  send({ type: "press", at: 0 });
  send({ type: "release", at: 1000 });
  send({ type: "press", at: 3000 });
  send({ type: "slept", ms: 10_000 });
  send({ type: "press", at: 7000 });
  expect(send({ type: "press", at: 8000 })).toMatchObject([
    {
      timeMs: 17_000,
      splits: [
        { name: "Cross", durationMs: 2000 },
        { name: "F2L", durationMs: 14_000 },
        { name: "LL", durationMs: 1000 },
      ],
    },
  ]);
});
test("a sleep uses up inspection and touches nothing at rest", () => {
  const config = {
    ...DEFAULT_TIMER_CONFIG,
    holdMs: 0,
    inspectionMs: 15_000,
  };
  const idle = createTimerState();
  expect(reduceTimer(idle, { type: "slept", ms: 9000 }, config).state).toBe(
    idle,
  );
  let state = idle;
  for (const input of [
    { type: "press", at: 0 },
    { type: "release", at: 100 },
    { type: "slept", ms: 16_000 },
    { type: "press", at: 1100 },
    { type: "release", at: 1200 },
  ] satisfies TimerInput[])
    state = reduceTimer(state, input, config).state;
  expect(state).toMatchObject({ phase: "running", inspectionMs: 17_100 });
});
