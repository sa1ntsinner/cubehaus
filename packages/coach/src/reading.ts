import type { Rotation } from "@cubehaus/core";
import { cubeTurn, type Face } from "@cubehaus/cube";
import { renameTurns } from "@cubehaus/cube/holding";
import {
  afterMove,
  asHeld,
  type SensorTurns,
  type sliceCandidates,
  sliceName,
} from "./slices";

type Candidates = ReturnType<typeof sliceCandidates>;
export type KnownStep = {
  /** The case at this raw interval has already been read from the stickers. */
  from: number;
  to: number;
  algorithms: readonly string[];
};
export type Reading = {
  move: string;
  to: number;
  block?: NonNullable<Candidates["best"][number]>;
};

const opposite: Record<Face, string> = {
  U: "d",
  D: "u",
  R: "l",
  L: "r",
  F: "b",
  B: "f",
};
export function wide(turn: string) {
  return opposite[turn[0] as Face] + turn.slice(1);
}

export function heldRotation(frame: string, move: string) {
  const faces = Object.fromEntries(
    [..."URFDLB"].map((f) => [f, asHeld(frame, f)]),
  ) as Record<Face, Face>;
  return renameTurns(move, faces);
}

function match(
  raw: SensorTurns,
  candidates: Candidates,
  frame: string,
  step: KnownStep,
  word: string,
) {
  let at = step.from;
  const reading: Reading[] = [];
  for (const move of word.split(" ")) {
    if (!/^([URFDLB]w?|[urfdlbMESxyz])2?'?$/.test(move)) return;
    if (/^[xyz]/.test(move)) reading.push({ move, to: at });
    else {
      const first = raw.moves[at];
      if (!first || at >= step.to) return;
      if (/^[MES]/.test(move)) {
        const block =
          move.includes("2") && !first.includes("2")
            ? candidates.doubles[at]
            : (candidates.singles[at] ?? candidates.doubles[at]);
        if (
          !block ||
          sliceName(frame, first, block) !== move.replace("2'", "2")
        )
          return;
        at = block.to;
        reading.push({ move, to: at, block });
      } else {
        const turn = asHeld(frame, first);
        const required = move
          .replace(/^([URFDLB])w/, (_, f: string) => f.toLowerCase())
          .replace("2'", "2");
        const actual = /^[urfdlb]/.test(required) ? wide(turn) : turn;
        if (required === actual.replace("2'", "2")) at++;
        else if (
          required === `${actual[0]}2` &&
          first === raw.moves[at + 1] &&
          !first.includes("2")
        )
          at += 2;
        else return;
        reading.push({ move, to: at });
      }
    }
    frame = afterMove(frame, move);
  }
  return at === step.to ? reading : undefined;
}

// Keep an outer writing when both are in the case. A catalogue hit must
// account for every turn, including order and direction, not just the end state.
export function chooseWriting(
  raw: SensorTurns,
  candidates: Candidates,
  frame: string,
  step: KnownStep,
) {
  let best: Reading[] | undefined;
  let cost = Infinity;
  for (const word of step.algorithms) {
    const found = match(raw, candidates, frame, step, word);
    if (!found) continue;
    let held = frame,
      from = step.from,
      unexplained = 0,
      confirmed = 0;
    const trial = motionFor(raw);
    for (const { move, to } of found) {
      const after = afterMove(held, move);
      if (after !== held) {
        while (trial.before(from)) {
          /* skip events from earlier turns */
        }
        if (trial.evidence(held, move, to)) confirmed++;
        else unexplained++;
      }
      held = after;
      from = to;
    }
    const score = unexplained - confirmed * 2;
    if (score < cost) {
      best = found;
      cost = score;
    }
  }
  return best;
}

// At 10 Hz the settled sample can land one sample after a face event.
// A rotation is evidence only once, even when a double has two samples.
const LAG_MS = 125;
const LEAD_MS = 40;
export function motionFor(raw: SensorTurns) {
  const events = raw.rotations ?? [];
  let next = 0;
  function before(at: number) {
    const r = events[next];
    if (!r) return;
    const turn = raw.moves[at];
    const aligned =
      turn && cubeTurn(turn, 3)?.axis === cubeTurn(r.move, 3)?.axis;
    if (r.ms < (raw.offsets[at] ?? Infinity) - (aligned ? LEAD_MS : 0)) {
      next++;
      return r;
    }
  }
  function nearby(to: number) {
    const limit = (raw.offsets[to - 1] ?? 0) + LAG_MS;
    let end = next;
    while (end < events.length && (events[end] as Rotation).ms <= limit) end++;
    return events.slice(next, end);
  }
  function evidence(frame: string, move: string, to: number) {
    const expected = afterMove(frame, move);
    const events = nearby(to);
    let held = frame;
    for (const [i, event] of events.entries()) {
      held = afterMove(held, heldRotation(held, event.move));
      if (held === expected) {
        next += i + 1;
        return true;
      }
    }
    return false;
  }
  function discard(to: number, slice = false) {
    const n = nearby(to).filter(
      (r) => slice || r.ms < (raw.offsets[to] ?? Infinity) - LEAD_MS,
    ).length;
    next += n;
    return n > 0;
  }
  function steady(from: number, to: number) {
    return (
      raw.observations?.steady?.some(
        (s) =>
          s.from <= (raw.offsets[from] as number) &&
          s.to >= (raw.offsets[to - 1] as number),
      ) ?? false
    );
  }
  return { before, evidence, discard, steady };
}
