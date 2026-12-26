import { inspectionPenalty, type SplitPart } from "@cubehaus/core";

export type TimerPhase =
  | "idle"
  | "inspecting"
  | "holding"
  | "ready"
  | "running"
  | "stopped";

export interface TimerState {
  phase: TimerPhase;
  // Set from the release that starts inspection until the solve starts or
  // inspection is cancelled, through holding and ready.
  inspectionStartedAt: number | null;
  // The last call already made: 0, then 8, then 12.
  called: 0 | 8 | 12;
  // In `idle` with inspection on, the press that will start inspection when
  // it is released.
  holdStartedAt: number | null;
  startedAt: number | null;
  // Inspection of the running solve, kept until it stops.
  inspectionMs: number | null;
  resultMs: number | null;
  splitNames?: readonly string[];
  splits?: readonly SplitPart[];
  /** The last accepted split press, in the input clock's units. */
  lastSplitAt?: number;
}

export type TimerInput =
  | { type: "activate"; at: number }
  | { type: "press"; at: number }
  // The app is quitting: a running clock stops here, as a press would stop it, even with
  // parts still to time (only the parts begun are kept). Anything else is left as it is.
  | { type: "stop"; at: number }
  | { type: "release"; at: number }
  | { type: "tick"; at: number }
  | { type: "cancel"; at: number }
  // The window lost the keys (another window took the focus): a hold ends, as its release
  // will not come, but inspection and a solve go on (2026-12-15, decision D6).
  | { type: "blur"; at: number }
  // The page was hidden (another app, a locked screen): inspection is cancelled too.
  | { type: "hidden"; at: number }
  // The device slept for `ms` and the clock the inputs are stamped by stood still: what
  // was running ran on, so it began that much earlier on that clock.
  | { type: "slept"; ms: number }
  // A timer outside the app (external.ts): its green light, its start, and its stop
  // with the time it shows. The device's time is the result.
  | { type: "deviceReady"; at: number }
  | { type: "deviceUnready"; at: number }
  | { type: "deviceStart"; at: number; inspectionMs?: number }
  | { type: "deviceStop"; at: number; timeMs: number }
  // Set back to zero, or (`lost`) no longer heard: a solve it was timing has no end.
  | { type: "deviceReset"; at: number; lost?: true };

export type TimerEffect =
  | { type: "inspectionStarted"; at: number }
  | { type: "call"; seconds: 8 | 12 }
  | { type: "inspectionCancelled" }
  | {
      type: "solve";
      timeMs: number;
      startedAt: number;
      inspectionMs: number | null;
      plus2: number;
      dnf: boolean;
      splits?: readonly SplitPart[];
    }
  | { type: "tooShort"; timeMs: number }
  // Escape during a solve, or a device that went away in it. `kept` is the solve as it stood at that moment, for an undo;
  // none under the shortest solve.
  | {
      type: "discarded";
      kept?: Omit<SolveEffectFields, "splits">;
      /** The device's connection ended it, not the person. */
      lost?: true;
    };

type SolveEffectFields = Omit<Extract<TimerEffect, { type: "solve" }>, "type">;

export interface TimerConfig {
  holdMs: number;
  // 15000 for the official 15 seconds, or null for no inspection.
  inspectionMs: number | null;
  // A stop strictly below this is not a solve (A6b1: 60 ms).
  minSolveMs: number;
  splitNames?: readonly string[];
}

// What the timer does when nothing else is said: no inspection, every stop
// is a solve. The app's official settings use OFFICIAL_TIMER_CONFIG.
export const DEFAULT_TIMER_CONFIG: TimerConfig = {
  holdMs: 300,
  inspectionMs: null,
  minSolveMs: 0,
};

export const OFFICIAL_TIMER_CONFIG: TimerConfig = {
  holdMs: 300,
  inspectionMs: 15000,
  minSolveMs: 60,
};

export function createTimerState(): TimerState {
  return {
    phase: "idle",
    inspectionStartedAt: null,
    called: 0,
    holdStartedAt: null,
    startedAt: null,
    inspectionMs: null,
    resultMs: null,
  };
}

type Result = { state: TimerState; effects: readonly TimerEffect[] };

// Decimal timestamps can subtract to just below a whole millisecond. Only
// correct differences within the floating-point resolution of the inputs.
function difference(at: number, start: number) {
  const ms = at - start;
  const nearest = Math.round(ms);
  const resolution = Number.EPSILON * Math.max(Math.abs(at), Math.abs(start));
  return Math.abs(ms - nearest) <= resolution ? nearest : ms;
}

function calls(state: TimerState, at: number): Result {
  if (state.inspectionStartedAt === null) return { state, effects: [] };
  const elapsed = difference(at, state.inspectionStartedAt);
  const effects: TimerEffect[] = [];
  let called = state.called;
  if (called < 8 && elapsed >= 8000) {
    effects.push({ type: "call", seconds: 8 });
    called = 8;
  }
  if (called < 12 && elapsed >= 12000) {
    effects.push({ type: "call", seconds: 12 });
    called = 12;
  }
  return effects.length === 0
    ? { state, effects }
    : { state: { ...state, called }, effects };
}

export function reduceTimer(
  state: TimerState,
  input: TimerInput,
  config: TimerConfig = DEFAULT_TIMER_CONFIG,
): Result {
  const unchanged = { state, effects: [] };
  const idle = { ...createTimerState(), resultMs: state.resultMs };
  const inspecting = state.inspectionStartedAt !== null;

  if (input.type === "slept") {
    const back = (at: number | null) => (at === null ? null : at - input.ms);
    if (state.phase === "running")
      return {
        state: {
          ...state,
          startedAt: back(state.startedAt),
          ...(state.lastSplitAt === undefined
            ? {}
            : { lastSplitAt: state.lastSplitAt - input.ms }),
        },
        effects: [],
      };
    return inspecting
      ? {
          state: {
            ...state,
            inspectionStartedAt: back(state.inspectionStartedAt),
          },
          effects: [],
        }
      : unchanged;
  }

  // Standard button activation has one timestamp and no hold threshold.
  // Reuse the normal inspection, split and penalty rules.
  if (input.type === "activate") {
    if (state.holdStartedAt !== null || state.phase === "ready")
      return unchanged;
    const at = input.at;
    const pressed = reduceTimer(state, { type: "press", at }, config);
    if (state.phase === "running") return pressed;
    return reduceTimer(
      pressed.state,
      { type: "release", at },
      { ...config, holdMs: 0 },
    );
  }

  if (input.type === "blur" && inspecting)
    return state.phase === "holding" || state.phase === "ready"
      ? {
          state: { ...state, phase: "inspecting", holdStartedAt: null },
          effects: [],
        }
      : unchanged;
  if (
    input.type === "cancel" ||
    input.type === "blur" ||
    input.type === "hidden"
  ) {
    if (inspecting)
      return { state: idle, effects: [{ type: "inspectionCancelled" }] };
    if (state.phase === "idle")
      return state.holdStartedAt === null
        ? unchanged
        : { state: idle, effects: [] };
    if (state.phase === "running") {
      if (input.type !== "cancel") return unchanged;
      const timeMs =
        state.startedAt === null
          ? 0
          : Math.max(0, Math.floor(difference(input.at, state.startedAt)));
      const kept =
        state.startedAt !== null && timeMs >= config.minSolveMs
          ? {
              timeMs,
              startedAt: state.startedAt,
              inspectionMs: state.inspectionMs,
              ...inspectionPenalty(
                state.inspectionMs === null
                  ? null
                  : Math.floor(state.inspectionMs / 10) * 10,
              ),
            }
          : undefined;
      return {
        state: idle,
        effects: [{ type: "discarded", ...(kept ? { kept } : {}) }],
      };
    }
    return { state: idle, effects: [] };
  }

  if (input.type === "deviceReady") {
    // From a stopped time too: a device that went back to zero unseen is ready again.
    if (state.phase === "stopped")
      return {
        state: { ...idle, phase: "ready", holdStartedAt: input.at },
        effects: [],
      };
    if (state.phase !== "idle" && state.phase !== "inspecting")
      return unchanged;
    return {
      state: { ...state, phase: "ready", holdStartedAt: input.at },
      effects: [],
    };
  }
  if (input.type === "deviceUnready") {
    if (state.phase !== "ready" && state.phase !== "holding") return unchanged;
    return inspecting
      ? {
          state: { ...state, phase: "inspecting", holdStartedAt: null },
          effects: [],
        }
      : { state: idle, effects: [] };
  }
  if (input.type === "deviceReset") {
    if (state.phase === "running") {
      const [effect] = reduceTimer(
        state,
        { type: "cancel", at: input.at },
        config,
      ).effects;
      return {
        state: idle,
        effects:
          effect?.type === "discarded" && input.lost
            ? [{ ...effect, lost: true }]
            : effect
              ? [effect]
              : [],
      };
    }
    if (state.phase === "stopped") return { state: idle, effects: [] };
    if (state.phase === "ready")
      return reduceTimer(
        state,
        { type: "deviceUnready", at: input.at },
        config,
      );
    return unchanged;
  }
  if (input.type === "deviceStart") {
    if (state.phase === "running") return unchanged;
    return {
      state: {
        ...idle,
        phase: "running",
        startedAt: input.at,
        resultMs: null,
        inspectionMs:
          state.inspectionStartedAt === null
            ? null
            : (input.inspectionMs ??
              Math.max(
                0,
                Math.floor(difference(input.at, state.inspectionStartedAt)),
              )),
      },
      effects: [],
    };
  }
  if (input.type === "deviceStop") {
    if (state.phase !== "running" || state.startedAt === null) return unchanged;
    const timeMs = Math.floor(input.timeMs);
    if (timeMs < config.minSolveMs)
      return { state: idle, effects: [{ type: "tooShort", timeMs }] };
    const penalty = inspectionPenalty(
      state.inspectionMs === null
        ? null
        : Math.floor(state.inspectionMs / 10) * 10,
    );
    return {
      state: { ...state, phase: "stopped", resultMs: timeMs },
      effects: [
        {
          type: "solve",
          timeMs,
          startedAt: state.startedAt,
          inspectionMs: state.inspectionMs,
          ...penalty,
        },
      ],
    };
  }

  const hold = {
    state: {
      ...state,
      phase: config.holdMs === 0 ? "ready" : "holding",
      holdStartedAt: input.at,
    } satisfies TimerState,
    effects: [],
  };

  switch (state.phase) {
    case "idle": {
      if (config.inspectionMs === null)
        return input.type === "press" ? hold : unchanged;
      // With inspection, one press and release starts it, however long the
      // press. Only a release that follows a press here counts.
      if (input.type === "press")
        return { state: { ...state, holdStartedAt: input.at }, effects: [] };
      if (input.type === "release" && state.holdStartedAt !== null)
        return {
          state: {
            ...idle,
            phase: "inspecting",
            inspectionStartedAt: input.at,
          },
          effects: [{ type: "inspectionStarted", at: input.at }],
        };
      return unchanged;
    }
    case "inspecting":
      if (input.type === "press") return hold;
      if (input.type === "tick") return calls(state, input.at);
      return unchanged;
    case "holding":
    case "ready": {
      // A press here means the previous release was lost: start the hold again.
      if (input.type === "press") return hold;
      // Each input is judged by its own timestamp. The `ready` phase is for
      // display only and never decides whether a release starts a solve.
      const ready =
        state.holdStartedAt !== null &&
        difference(input.at, state.holdStartedAt) >= config.holdMs;
      if (input.type === "tick") {
        const called = calls(state, input.at);
        return state.phase === "holding" && ready
          ? {
              state: { ...called.state, phase: "ready" },
              effects: called.effects,
            }
          : called;
      }
      if (input.type !== "release") return unchanged;
      if (!ready)
        return inspecting
          ? {
              state: { ...state, phase: "inspecting", holdStartedAt: null },
              effects: [],
            }
          : { state: idle, effects: [] };
      return {
        state: {
          ...idle,
          phase: "running",
          startedAt: input.at,
          resultMs: null,
          ...(config.splitNames && config.splitNames.length >= 2
            ? { splitNames: [...config.splitNames] }
            : {}),
          inspectionMs:
            state.inspectionStartedAt === null
              ? null
              : Math.floor(difference(input.at, state.inspectionStartedAt)),
        },
        effects: [],
      };
    }
    case "running": {
      if (
        (input.type !== "press" && input.type !== "stop") ||
        state.startedAt === null
      )
        return unchanged;
      const startedAt = state.startedAt;
      const elapsed = (at: number) =>
        Math.max(0, Math.floor(difference(at, startedAt)));
      const timeMs = elapsed(input.at);
      let splits: SplitPart[] | undefined;
      const finished = state.splits ?? [];
      const name = state.splitNames?.[finished.length];
      if (name !== undefined) {
        const last = state.lastSplitAt;
        const quitting = input.type === "stop";
        if (!quitting && last !== undefined && difference(input.at, last) < 250)
          return unchanged;
        const durationMs = timeMs - (last === undefined ? 0 : elapsed(last));
        splits = [...finished, { name, durationMs }];
        if (!quitting && splits.length < (state.splitNames?.length ?? 0))
          return {
            state: { ...state, lastSplitAt: input.at, splits },
            effects: [],
          };
        // A single part is no division of the solve.
        if (splits.length < 2) splits = undefined;
      }
      if (timeMs < config.minSolveMs)
        return { state: idle, effects: [{ type: "tooShort", timeMs }] };
      // Inspection is read as a judge's stopwatch shows it, in hundredths.
      const penalty = inspectionPenalty(
        state.inspectionMs === null
          ? null
          : Math.floor(state.inspectionMs / 10) * 10,
      );
      return {
        state: {
          ...state,
          phase: "stopped",
          resultMs: timeMs,
          ...(splits ? { splits } : {}),
        },
        effects: [
          {
            type: "solve",
            timeMs,
            startedAt: state.startedAt,
            inspectionMs: state.inspectionMs,
            ...penalty,
            ...(splits ? { splits } : {}),
          },
        ],
      };
    }
    case "stopped":
      return input.type === "release"
        ? { state: idle, effects: [] }
        : unchanged;
  }
}
