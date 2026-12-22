import { decodeTurns } from "@cubehaus/core";
import { cubeState, isSolved } from "@cubehaus/cube";
import type { CaseContext } from "./case-readings";
import { faceMove } from "./face-turns";
import {
  INTERPRETER_VERSION,
  type Interpretation,
  type InterpretSettings,
  interpretSensor,
  moveMetrics,
} from "./interpret";
import { afterMove, type SensorTurns } from "./slices";
import type { AdviceRequest } from "./solve-advice";

/** What the turns alone do not say: the hand, the cross colours, the algorithms chosen. */
export type Asked = Partial<
  Pick<AdviceRequest, "style" | "colours" | "holding" | "choices" | "learned">
>;
export type Trace = SensorTurns & {
  asked?: Asked;
  turnStream?: string;
  timingQuality?: "cube-clock";
  ms: number;
  scramble: string;
  settings?: InterpretSettings;
};

const token = (t: unknown) =>
  typeof t === "string" && /^([URFDLB]w?|[MESurfdlbxyz])2?'?$/.test(t);

// A trace containing explicit slices, wide moves or rotations is already
// in solver notation. Never apply the sensor frame a second time.
export function readMoves(
  raw: SensorTurns,
  settings: InterpretSettings = {},
  context?: CaseContext,
): Interpretation {
  if (raw.moves.every(faceMove)) return interpretSensor(raw, settings, context);
  let frame = "UF";
  const moves = raw.moves.map((move, i) => {
    const before = frame;
    frame = afterMove(frame, move);
    return {
      move,
      before,
      after: frame,
      ms: raw.offsets[i] as number,
      from: i,
      to: i + 1,
      evidence: "user" as const,
      confidence: "high" as const,
    };
  });
  return {
    version: INTERPRETER_VERSION,
    settings,
    moves,
    finalFrame: frame,
    pairGaps: [],
    counts: moveMetrics(raw.moves, raw.offsets.at(-1) ?? 0),
  };
}

export function validated(trace: Trace) {
  if (
    !trace ||
    !Array.isArray(trace.moves) ||
    !Array.isArray(trace.offsets) ||
    trace.moves.length < 2 ||
    trace.moves.length > 1000 ||
    trace.offsets.length !== trace.moves.length ||
    trace.offsets[0] !== 0 ||
    !Number.isSafeInteger(trace.ms) ||
    trace.ms <= 0 ||
    trace.ms !== trace.offsets.at(-1) ||
    typeof trace.scramble !== "string" ||
    trace.scramble.length > 512 ||
    !trace.scramble.trim().split(/\s+/).every(faceMove)
  )
    return null;
  for (const [i, t] of trace.offsets.entries()) {
    if (
      !Number.isSafeInteger(t) ||
      t < (trace.offsets[i - 1] ?? 0) ||
      !token(trace.moves[i])
    )
      return null;
  }
  const stream = decodeTurns(trace.turnStream);
  if (
    trace.turnStream !== undefined &&
    (!stream ||
      stream.moves.join(" ") !== trace.moves.join(" ") ||
      stream.offsets.join() !== trace.offsets.join() ||
      (trace.timingQuality && trace.timingQuality !== stream.clock))
  )
    return null;
  const start = cubeState(3, trace.scramble);
  if (isSolved(start) || !isSolved(cubeState(3, trace.moves.join(" "), start)))
    return null;
  const raw = {
    ...trace,
    ...stream,
    // An estimated solve holds times of the app's clock among the cube's.
    clock:
      (stream?.quality ? ("arrival" as const) : stream?.clock) ??
      trace.clock ??
      trace.timingQuality ??
      ("arrival" as const),
  };
  return raw;
}
export function readTrace(trace: Trace) {
  const raw = validated(trace);
  return raw ? interpretTrace(raw) : null;
}
export function interpretTrace(
  raw: NonNullable<ReturnType<typeof validated>>,
  context?: CaseContext,
) {
  const reading = readMoves(raw, raw.settings, context);
  return {
    reading,
    recovered: !!raw.recovered || !!raw.observations?.recoveredIndices?.length,
    clock: raw.clock,
  };
}

// Keep the first-to-last timing convention even when a slice opens the
// solve. Interior moves end on the final sensor tick they cover.
export function playback(reading: Interpretation, includeRotations = true) {
  const events = includeRotations
    ? reading.moves
    : reading.moves.filter((m) => !/^([xyz])/.test(m.move));
  return {
    moves: events.map((m) => m.move),
    offsets: events.map((m, i) => (i === 0 && events.length > 1 ? 0 : m.ms)),
  };
}
