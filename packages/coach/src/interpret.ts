import { type Face, moveCount, turnsPerSecond } from "@cubehaus/cube";
import { holdingFaces } from "@cubehaus/cube/holding";
import { type CaseContext, caseReadings, preview } from "./case-readings";
import { heldRotation, type KnownStep, motionFor, wide } from "./reading";
import {
  afterMove,
  asHeld,
  doubled,
  type PairGap,
  type SensorTurns,
  SLICE_WINDOW_MS,
  sliceCandidates,
  sliceName,
} from "./slices";
export const INTERPRETER_VERSION = 1;
export type InterpretSettings = {
  windowMs?: number;
  steps?: readonly KnownStep[];
  finalFrame?: string;
};
export type InterpretedMove = {
  move: string;
  /** Half-open interval in the original stream. A rotation covers no turns. */
  from: number;
  to: number;
  ms: number;
  before: string;
  after: string;
  evidence:
    | "sensor"
    | "time"
    | "packet"
    | "recovered"
    | "gyro"
    | "algorithm"
    | "user";
  confidence: "high" | "medium" | "low";
};
export function moveMetrics(
  moves: readonly string[],
  ms: number,
  approximate = false,
) {
  const count = (metric: "stm" | "htm" | "qtm") =>
    moves.reduce((sum, m) => sum + moveCount(m, metric, 3), 0);
  const stm = count("stm");
  return {
    stm,
    htm: count("htm"),
    qtm: count("qtm"),
    rotations: moves.length - stm,
    tps: turnsPerSecond(stm, ms),
    approximate,
  };
}
export type Interpretation = {
  version: number;
  settings: InterpretSettings;
  moves: InterpretedMove[];
  finalFrame: string;
  pairGaps: PairGap[];
  counts: ReturnType<typeof moveMetrics>;
};

export function interpretTurns(
  raw: SensorTurns,
  settings: InterpretSettings = {},
): Interpretation {
  return interpretSensor(raw, settings);
}
export function interpretSensor(
  raw: SensorTurns,
  settings: InterpretSettings = {},
  context?: CaseContext,
): Interpretation {
  const { windowMs = SLICE_WINDOW_MS } = settings;
  const { moves, offsets } = raw;
  if (
    !Number.isFinite(windowMs) ||
    windowMs < 0 ||
    moves.length !== offsets.length ||
    moves.some(
      (t, i) =>
        !/^[URFDLB]2?'?$/.test(t) ||
        !Number.isFinite(offsets[i]) ||
        (offsets[i] as number) < (offsets[i - 1] ?? 0),
    )
  )
    throw new RangeError("Invalid sensor stream");
  const options = { ...settings, windowMs };
  const reading = read(raw, options, context);
  if (!settings.finalFrame || settings.finalFrame === reading.finalFrame)
    return reading;
  // A solved fixed-frame cube alone says nothing about the last hold.
  // A separately observed last hold vetoes contradictory inferences.
  return read(raw, options, context, true);
}

/** The shortest turn of the cube that brings a colour to the bottom from this grip. */
const bottomTo = (frame: string, colour: Face) =>
  ["x", "x'", "z", "z'", "x2"].find(
    (turn) => holdingFaces(afterMove(frame, turn)).D === colour,
  ) ?? "";

function read(
  raw: SensorTurns,
  settings: InterpretSettings & { windowMs: number },
  context?: CaseContext,
  conservative = false,
): Interpretation {
  const { moves, offsets } = raw;
  const known = context ?? preview(raw);
  // A step with no turn off the axis before it is the other half of a slice.
  const axis = (turn = "") =>
    ["RL", "UD", "FB"].findIndex((a) => a.includes(turn.charAt(0)));
  const steppedTo = known.split?.parts.filter(({ from, to }) =>
    moves.slice(from, to).some((turn) => axis(turn) !== axis(moves[from - 1])),
  );
  const candidates = sliceCandidates(
    raw,
    settings.windowMs,
    new Set([
      ...(steppedTo?.map((part) => part.from) ?? []),
      ...(settings.steps?.map((step) => step.from) ?? []),
    ]),
  );
  const steps = caseReadings(raw, candidates, settings.steps, known);
  const motion = motionFor(conservative ? { ...raw, rotations: [] } : raw);
  const stepStarts = new Set(known.split?.parts.map((part) => part.from));
  const result: InterpretedMove[] = [];
  let bottom: Face = "D";
  let frame = "UF",
    at = 0;
  function write(
    move: string,
    to: number,
    evidence: InterpretedMove["evidence"],
    confidence: InterpretedMove["confidence"],
    ms = offsets[to - 1] ?? 0,
  ) {
    const after = afterMove(frame, move);
    result.push({
      move,
      from: at,
      to,
      ms,
      before: frame,
      after,
      evidence,
      confidence,
    });
    frame = after;
    at = to;
  }
  while (true) {
    const event = motion.before(at);
    if (event) {
      write(heldRotation(frame, event.move), at, "gyro", "high", event.ms);
      continue;
    }
    if (at >= moves.length) break;
    // Without a gyro, a wide turn that no algorithm explains is taken for its opposite
    // face, and a slice beside it then leaves the grip read a turn off. Steps begin with
    // the bottom where it was, or with the cross there.
    if (!conservative && !raw.rotations?.length && stepStarts.has(at)) {
      const down = holdingFaces(frame).D;
      if (down === known.split?.colour) bottom = down;
      else if (down !== bottom) {
        write(bottomTo(frame, bottom), at, "algorithm", "low");
        continue;
      }
    }
    const from = at;
    const chosen = !conservative && steps.choose(at, frame);
    if (chosen) {
      const start = result.length;
      for (const { move, to, block } of chosen) {
        if (block) candidates.accept(block);
        const measured =
          afterMove(frame, move) !== frame && motion.evidence(frame, move, to);
        write(move, to, measured ? "gyro" : "algorithm", "high");
      }
      for (const gap of candidates.gaps) {
        if (gap.first >= from && gap.second < at && gap.reason !== "window")
          gap.reason = "algorithm";
      }
      if (motion.discard(at))
        for (const item of result.slice(start)) item.confidence = "medium";
      continue;
    }
    const first = moves[at] as string;
    const block = candidates.best[at];
    if (block) {
      const name = sliceName(frame, first, block);
      const confirmed = motion.evidence(frame, name, block.to);
      const still = motion.steady(at, block.to);
      if (confirmed || still) {
        for (const gap of block.pairs) gap.reason = "gyro";
      }
      if (confirmed || (name.startsWith("M") ? !still : still)) {
        candidates.accept(block);
        const repaired = block.pairs.some((g) => g.quality === "recovered");
        const packet = block.pairs.every((g) => g.samePacket);
        const drift = !confirmed && motion.discard(block.to, true);
        if (confirmed || still)
          for (const gap of block.pairs) gap.reason = "gyro";
        write(
          name,
          block.to,
          confirmed || still
            ? "gyro"
            : repaired
              ? "recovered"
              : packet
                ? "packet"
                : "time",
          drift || repaired
            ? "low"
            : confirmed
              ? "high"
              : raw.clock !== "cube-clock"
                ? "low"
                : "medium",
        );
        continue;
      }
    }
    const turn = asHeld(frame, first);
    const twice =
      doubled(raw, at) &&
      !steps.boundary(at + 1) &&
      (!candidates.best[at + 1] || !/^[RL]/.test(turn));
    const face = twice ? `${turn[0]}2` : turn;
    const to = at + (twice ? 2 : 1);
    const alternative = wide(face);
    const measured = motion.evidence(frame, alternative, to);
    write(
      measured ? alternative : face,
      to,
      measured ? "gyro" : "sensor",
      measured ? "high" : "medium",
    );
  }
  const approximate = candidates.gaps.some(
    (g) => !["window", "algorithm", "gyro"].includes(g.reason),
  );
  return {
    version: INTERPRETER_VERSION,
    settings: steps.selected.length
      ? { ...settings, steps: [...(settings.steps ?? []), ...steps.selected] }
      : settings,
    moves: result,
    finalFrame: frame,
    pairGaps: candidates.gaps,
    counts: moveMetrics(
      result.map((m) => m.move),
      offsets.at(-1) ?? 0,
      approximate,
    ),
  };
}
