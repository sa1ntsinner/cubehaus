import { describe, expect, it } from "vitest";
import {
  createExternalGuard,
  createTimerState,
  type ExternalEvent,
  OFFICIAL_TIMER_CONFIG,
  reduceTimer,
  type TimerEffect,
  type TimerInput,
} from "./index";

const accepted = (events: ExternalEvent[]) => {
  const guard = createExternalGuard();
  return events.flatMap((event) => {
    const kept = guard.accept(event);
    return kept ? [kept] : [];
  });
};
const stops = (events: ExternalEvent[]) =>
  accepted(events)
    .filter((e) => e.type === "stopped")
    .map((e) => (e.type === "stopped" ? e.timeMs : 0));

describe("the one-result-per-solve guard", () => {
  it("passes a solve it saw from reset to stop, once", () => {
    expect(
      stops([
        { type: "reset", at: 0 },
        { type: "ready", at: 1 },
        { type: "running", at: 2 },
        { type: "stopped", timeMs: 9000, at: 3 },
        { type: "stopped", timeMs: 9000, at: 4 },
      ]),
    ).toEqual([9000]);
  });

  it("ignores a stop seen without its start: connected mid-solve or already stopped", () => {
    expect(stops([{ type: "stopped", timeMs: 9000, at: 0 }])).toEqual([]);
    expect(
      stops([
        { type: "running", at: 0 },
        { type: "stopped", timeMs: 9000, at: 1 },
      ]),
    ).toEqual([]);
  });

  it("drops a stop after a disconnect, and arms again only on a reset", () => {
    expect(
      stops([
        { type: "reset", at: 0 },
        { type: "running", at: 1 },
        { type: "disconnected", at: 2 },
        { type: "stopped", timeMs: 4000, at: 3 },
        { type: "running", at: 4 },
        { type: "stopped", timeMs: 5000, at: 5 },
        { type: "reset", at: 6 },
        { type: "running", at: 7 },
        { type: "stopped", timeMs: 6000, at: 8 },
      ]),
    ).toEqual([6000]);
  });

  it("never takes a device record number twice, even after a reset", () => {
    expect(
      stops([
        { type: "reset", at: 0 },
        { type: "running", at: 1 },
        { type: "stopped", timeMs: 5292, seq: 1, at: 2 },
        { type: "reset", at: 3 },
        { type: "running", at: 4 },
        { type: "stopped", timeMs: 5292, seq: 1, at: 5 },
        { type: "stopped", timeMs: 7346, seq: 2, at: 6 },
      ]),
    ).toEqual([5292, 7346]);
  });

  it("does not let a hand or ready hint interrupt a running solve", () => {
    expect(
      accepted([
        { type: "reset", at: 0 },
        { type: "running", at: 1 },
        { type: "ready", at: 2 },
        { type: "hands", left: true, right: true, at: 3 },
      ]).map((e) => e.type),
    ).toEqual(["reset", "running"]);
  });
});

describe("a device timer in the timer machine", () => {
  const run = (inputs: TimerInput[]) => {
    let state = createTimerState();
    const effects: TimerEffect[] = [];
    for (const input of inputs) {
      const result = reduceTimer(state, input, OFFICIAL_TIMER_CONFIG);
      state = result.state;
      effects.push(...result.effects);
    }
    return { state, effects };
  };

  it("records the device's time, not the gap between its events", () => {
    const { state, effects } = run([
      { type: "deviceReady", at: 100 },
      { type: "deviceStart", at: 1000 },
      { type: "deviceStop", at: 9999, timeMs: 7346 },
    ]);
    expect(state.phase).toBe("stopped");
    expect(effects).toEqual([
      {
        type: "solve",
        timeMs: 7346,
        startedAt: 1000,
        inspectionMs: null,
        plus2: 0,
        dnf: false,
      },
    ]);
  });

  it("keeps inspection from the keyboard: a start after 16 s is +2", () => {
    const { effects } = run([
      { type: "press", at: 0 },
      { type: "release", at: 10 },
      { type: "deviceReady", at: 15_000 },
      { type: "deviceUnready", at: 15_200 },
      { type: "deviceReady", at: 15_500 },
      { type: "deviceStart", at: 16_010 },
      { type: "deviceStop", at: 30_000, timeMs: 12_000 },
    ]);
    expect(effects.at(-1)).toMatchObject({
      type: "solve",
      timeMs: 12_000,
      inspectionMs: 16_000,
      plus2: 1,
      dnf: false,
    });
  });

  it("treats a stop under 60 ms as no solve and ignores a stop while idle", () => {
    expect(
      run([
        { type: "deviceStart", at: 0 },
        { type: "deviceStop", at: 10, timeMs: 7 },
      ]).effects,
    ).toEqual([{ type: "tooShort", timeMs: 7 }]);
    expect(run([{ type: "deviceStop", at: 10, timeMs: 7000 }]).effects).toEqual(
      [],
    );
  });
});

describe("a device reset", () => {
  it("clears a stopped timer and keeps its result on screen", () => {
    let state = createTimerState();
    for (const input of [
      { type: "deviceStart", at: 0 },
      { type: "deviceStop", at: 5000, timeMs: 4999 },
      { type: "deviceReset", at: 6000 },
    ] as TimerInput[])
      state = reduceTimer(state, input, OFFICIAL_TIMER_CONFIG).state;
    expect(state).toMatchObject({ phase: "idle", resultMs: 4999 });
  });
});

it("does not arm on a hands-off notification after reconnect", () => {
  expect(
    stops([
      { type: "disconnected", at: 10 },
      { type: "unready", at: 11 },
      { type: "running", at: 12 },
      { type: "stopped", timeMs: 5000, at: 13 },
    ]),
  ).toEqual([]);
});

it("discards a run when the device resets before sending a time", () => {
  const started = reduceTimer(createTimerState(), {
    type: "deviceStart",
    at: 0,
  });
  const reset = reduceTimer(started.state, { type: "deviceReset", at: 100 });
  expect(reset.state.phase).toBe("idle");
  // As it stood, for an undo.
  expect(reset.effects).toMatchObject([
    { type: "discarded", kept: { timeMs: 100, startedAt: 0 } },
  ]);
  const lost = reduceTimer(started.state, {
    type: "deviceReset",
    at: 5230,
    lost: true,
  });
  expect(lost.effects).toMatchObject([
    { type: "discarded", lost: true, kept: { timeMs: 5230 } },
  ]);
  expect(
    reduceTimer(reset.state, { type: "deviceStop", at: 1000, timeMs: 500 })
      .effects,
  ).toEqual([]);
});
