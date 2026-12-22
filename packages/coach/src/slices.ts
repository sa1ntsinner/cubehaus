import type { Rotation, TurnStream } from "@cubehaus/core";
import { cubeState, cubeTurn, type Face } from "@cubehaus/cube";
import { holdingFaces } from "@cubehaus/cube/holding";
import { grip, regrip, rotateTo } from "./grip";

export const SLICE_WINDOW_MS = 130;
/** Two quarter turns of one face this far apart are two turns: the hands had stopped. */
export const HALF_TURN_MS = 500;

export type SensorTurns = Pick<TurnStream, "moves" | "offsets"> & {
  scramble?: string;
  clock?: TurnStream["clock"];
  recovered?: number;
  rotations?: readonly Rotation[];
  observations?: {
    notifications?: readonly number[];
    recoveredIndices?: readonly number[];
    steady?: readonly { from: number; to: number }[];
  };
};

export type PairGap = {
  first: number;
  second: number;
  gapMs: number;
  quality: "cube-clock" | "arrival" | "recovered";
  samePacket: boolean;
  accepted: boolean;
  reason:
    | "window"
    | "interleaved"
    | "ambiguous"
    | "slice"
    | "double"
    | "algorithm"
    | "gyro";
};

type Timed = Pick<SensorTurns, "moves" | "offsets">;
/** Whether the turn and the one after it are one half turn. Of three alike, the closer two are. */
export function doubled(trace: Timed, at: number) {
  const { moves, offsets } = trace;
  const gap = (i: number) =>
    (offsets[i + 1] as number) - (offsets[i] as number);
  return (
    !moves[at]?.includes("2") &&
    moves[at] === moves[at + 1] &&
    gap(at) < HALF_TURN_MS &&
    !(
      moves[at] === moves[at + 2] &&
      moves[at] !== moves[at + 3] &&
      gap(at + 1) < gap(at)
    )
  );
}

const frames = new Map<string, ReturnType<typeof holdingFaces>>();
function centres(frame: string) {
  let faces = frames.get(frame);
  if (!faces) {
    faces = holdingFaces(frame);
    frames.set(frame, faces);
  }
  return faces;
}
const localGrip = new Map<string, string>();
export function afterMove(frame: string, move: string) {
  if (/^[URFDLB]2?'?$/.test(move)) return frame;
  let next = localGrip.get(move);
  if (!next) {
    next = grip(cubeState(3, move));
    localGrip.set(move, next);
  }
  const faces = centres(frame);
  return faces[next[0] as Face] + faces[next[1] as Face];
}
export function asHeld(frame: string, turn: string) {
  const faces = centres(frame);
  const face = (Object.keys(faces) as Face[]).find((f) => faces[f] === turn[0]);
  if (!face) throw new RangeError("Invalid sensor turn");
  return face + turn.slice(1);
}

/** A move named in one grip, by the name it has with white up and green in front. */
export const inColours = (move: string, frame: string) =>
  regrip([move], rotateTo(cubeState(3, rotateTo(solved, frame)), "UF"));
const solved = cubeState(3, "");

type Block = { to: number; pairs: PairGap[] };
export function sliceName(frame: string, first: string, block: Block) {
  const turn = cubeTurn(asHeld(frame, first), 3);
  if (!turn) throw new RangeError("Invalid sensor turn");
  const name = "MES".charAt(turn.axis);
  // R L' reports M, U D' reports E, and B F' reports S.
  const forward = turn.axis === 2 ? 3 : 1;
  return (
    name +
    (block.pairs.length === 2 || turn.quarters === 2
      ? "2"
      : turn.quarters === forward
        ? ""
        : "'")
  );
}

/** `starts` holds the turns that begin a step: one move rarely ends a step and begins one. */
export function sliceCandidates(
  raw: SensorTurns,
  windowMs: number,
  starts: ReadonlySet<number> = new Set(),
) {
  const { moves, offsets, observations } = raw;
  const packets = observations?.notifications;
  const repaired = new Set(observations?.recoveredIndices);
  const missing = (raw.recovered ?? 0) > repaired.size;
  const turns = moves.map((m) => cubeTurn(m, 3));
  const gaps: PairGap[] = [];
  // Exact repairs carry estimated times. A legacy count alone cannot
  // tell us which gap was affected, so keep the upper bound in that case.
  const inWindow = (g: PairGap) =>
    g.samePacket ||
    repaired.has(g.first) ||
    repaired.has(g.second) ||
    g.gapMs <= windowMs;
  function pair(first: number, second: number, delayed = false) {
    const gapMs = (offsets[second] as number) - (offsets[first] as number);
    const samePacket =
      packets?.[first] !== undefined && packets[first] === packets[second];
    const estimated = missing || repaired.has(first) || repaired.has(second);
    const gap: PairGap = {
      first,
      second,
      gapMs,
      samePacket,
      quality: estimated ? "recovered" : (raw.clock ?? "arrival"),
      accepted: false,
      reason: delayed ? "interleaved" : "ambiguous",
    };
    if (!delayed && !inWindow(gap)) gap.reason = "window";
    return gap;
  }
  const opposite = (i: number, j: number) => {
    const a = turns[i],
      b = turns[j];
    return (
      !!a &&
      !!b &&
      a.axis === b.axis &&
      a.low !== b.low &&
      a.quarters === b.quarters
    );
  };
  const gapBefore = (at: number) =>
    (offsets[at] as number) - (offsets[at - 1] as number);
  const beats = moves
    .slice(1)
    .map((_, i) => gapBefore(i + 1))
    .sort((a, b) => a - b);
  const beat = beats[beats.length >> 1] ?? 0;
  // A step can begin in the middle of a slice, but far more often two turns meet there.
  // Only halves much closer than this solver's turns are taken for one move.
  const parted = (from: number, to: number) => {
    for (let at = from + 1; at < to; at++)
      if (
        starts.has(at) &&
        !(raw.clock === "cube-clock" && 2 * gapBefore(at) <= beat)
      )
        return true;
    return false;
  };
  const singles = moves.map((_, i): Block | undefined => {
    if (parted(i, i + 2)) return undefined;
    if (opposite(i, i + 1)) {
      const g = pair(i, i + 1);
      gaps.push(g);
      if (inWindow(g)) return { to: i + 2, pairs: [g] };
    }
    if (opposite(i, i + 2) && turns[i]?.axis !== turns[i + 1]?.axis) {
      const late = pair(i, i + 2, true);
      if (inWindow(late)) gaps.push(late);
    }
    return undefined;
  });
  // Each face's two ticks keep their own order, even when both ticks
  // on one face arrive before the first tick of its opposite.
  function double(i: number): Block | undefined {
    const first = turns[i];
    if (!first) return;
    const batch = turns.slice(i, i + 3);
    const half = batch.findIndex((t) => t?.quarters === 2);
    if (half >= 0) {
      const centre = i + half;
      const quarters = batch.flatMap((t, k) =>
        t?.quarters !== 2 ? [i + k] : [],
      );
      if (
        quarters.length !== 2 ||
        !quarters.every(
          (k) =>
            turns[k]?.axis === turns[centre]?.axis &&
            turns[k]?.low !== turns[centre]?.low &&
            moves[k] === moves[quarters[0] as number],
        )
      )
        return;
      const pairs = quarters.map((k) =>
        pair(Math.min(k, centre), Math.max(k, centre)),
      );
      return pairs.every(inWindow) ||
        [i, i + 1].every((k) => inWindow(pair(k, k + 1)))
        ? { to: i + 3, pairs }
        : undefined;
    }
    const a: number[] = [],
      b: number[] = [];
    for (let j = i; j < i + 4; j++) {
      const t = turns[j];
      if (!t || t.axis !== first.axis || t.quarters !== first.quarters) return;
      (t.low === first.low ? a : b).push(j);
    }
    if (a.length !== 2) return;
    const pairs = a.map((at, k) => {
      const other = b[k] as number;
      const left = Math.min(at, other),
        right = Math.max(at, other);
      return singles[left]?.to === right + 1
        ? (singles[left].pairs[0] as PairGap)
        : pair(left, right);
    });
    if (!pairs.every(inWindow)) {
      // For RR L'L' the middle gap alone cannot identify either half.
      // Require a continuous burst, never bridge a break in the run.
      for (let j = i; j < i + 3; j++) if (!inWindow(pair(j, j + 1))) return;
    }
    return { to: i + 4, pairs };
  }
  const doubles = moves.map((_, i) => {
    const block = double(i);
    return block && !parted(i, block.to) ? block : undefined;
  });
  // Maximise covered quarters over the run. Prefer complete doubles,
  // then the earlier pair. Axis changes cannot occur inside a block.
  const best: (Block | undefined)[] = [];
  const score: number[] = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    let high = score[i + 1] ?? 0;
    for (const block of [singles[i], doubles[i]]) {
      if (!block) continue;
      const covered = block.to - i + (score[block.to] ?? 0);
      if (covered >= high) {
        best[i] = block;
        high = covered;
      }
    }
    score[i] = high;
  }
  function accept(block: Block) {
    for (const gap of block.pairs) {
      gap.accepted = true;
      gap.reason = block.pairs.length === 2 ? "double" : "slice";
      if (block.pairs.length === 2 && !gaps.includes(gap)) gaps.push(gap);
    }
  }
  return { singles, doubles, best, gaps, accept };
}
