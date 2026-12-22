import { executionId } from "@cubehaus/algs/steps";
import {
  type CubeState,
  cubeState,
  inverseMove,
  type Part,
} from "@cubehaus/cube";
import { byCentres, type Slot } from "@cubehaus/cube/pieces";
import {
  AUF,
  combineAuf,
  inOrder,
  join,
  regrip,
  SPINS,
  seenTurns,
  slotAfter,
} from "./grip";

const quarters = (turn = "") =>
  /^U/.test(turn) ? (turn.endsWith("2") ? 2 : turn.endsWith("'") ? 3 : 1) : 0;

/** One way a step may have been held: the cube as it stood then, and its turns. */
export type Reading = {
  /** The turn about the vertical from the first way of holding it. */
  spin: string;
  start: CubeState;
  slots: Slot[];
  moves: string[];
  /** Turns of a smart cube: which hand turns made them is not known. */
  seen: boolean;
  /** Those turns as slices and wide turns, where that is how they were read. */
  hands?: string[];
};

/**
 * The grips a step may have been made in. A written solve names its own grip, so there is
 * one, unless leading rotations could belong to the algorithm (`y' R' U2 R ...`): then the
 * grip before each of them follows, and after one that lays the cross down any front does,
 * as `x2` and an algorithm's own `y2` are written `z2`. A solve with the cross left on another face has no
 * grip written, and a smart cube never sees one: then any of the four fronts, cross down.
 * `written` is a smart cube's step as slices and wide turns, in the colours' own grip.
 */
export function readingsOf(
  part: Part,
  loose: boolean,
  seen: boolean,
  written?: readonly string[],
): Reading[] {
  const own = part.turns.slice(part.lead);
  if (loose) {
    const held = regrip(seen ? seenTurns(own) : own, part.tilt);
    const hands = written && regrip(written, part.tilt);
    return SPINS.map((spin) => ({
      spin,
      seen,
      ...(hands ? { hands: regrip(hands, spin) } : {}),
      start: spin ? byCentres(cubeState(3, spin, part.start)) : part.start,
      slots: part.slots.map((slot) => slotAfter(slot, spin)),
      // Opposite faces turn in either order: whichever came first weighs the same.
      moves: seen ? inOrder(regrip(held, spin)) : regrip(held, spin),
    }));
  }
  const readings = [
    { spin: "", seen, start: part.start, slots: part.slots, moves: own },
  ];
  const from = (spin: string, moves: string[]) =>
    readings.push({
      spin,
      seen,
      start: byCentres(cubeState(3, spin, part.start)),
      slots: part.slots.map((slot) => slotAfter(slot, spin)),
      moves,
    });
  const lead = part.turns.slice(0, part.lead);
  if (lead.some((turn) => /^[xz]/.test(turn)))
    for (const spin of SPINS.slice(1)) from(spin, [inverseMove(spin), ...own]);
  else {
    let back = "";
    for (let at = part.lead - 1; at >= 0; at--) {
      back = join(back, inverseMove(part.turns[at] as string));
      from(back, part.turns.slice(at));
    }
  }
  return readings;
}

/** A writing as the turns a smart cube reports, without its turns of the top at the ends. */
const seenAs = new Map<string, { core: string[]; first: number }>();
function coreOf(writing: string) {
  let known = seenAs.get(writing);
  if (!known) {
    const core = inOrder(seenTurns(writing.split(" ")));
    const first = quarters(core[0]);
    if (first) core.shift();
    if (quarters(core.at(-1))) core.pop();
    known = { core, first };
    seenAs.set(writing, known);
  }
  return known;
}

export type Played = {
  /** Turns before the writing that belong to neither it nor its setup. */
  extra: string;
  /** The turn of the top the person started it with, in quarters. */
  before: number;
};

/** Whether the person played this writing, and what they turned before it; else null. */
export function played(reading: Reading, writing: string): Played | null {
  if (!reading.seen) {
    if (executionId(reading.moves.join(" ")) !== executionId(writing))
      return null;
    const head = (moves: readonly string[]) => quarters(seenTurns(moves)[0]);
    return {
      extra: "",
      before: (head(reading.moves) - head(writing.split(" ")) + 4) % 4,
    };
  }
  const own = inOrder(reading.moves);
  const { core, first } = coreOf(writing);
  const at = own.length - core.length;
  if (at < 0 || core.some((turn, i) => own[at + i] !== turn)) return null;
  const rest = own.slice(0, at);
  const turned = quarters(rest.at(-1));
  if (turned) rest.pop();
  return { extra: rest.join(" "), before: (turned - first + 4) % 4 };
}

/** The writing as the person played it, with the turns before it. */
export const wordsOf = ({ extra, before }: Played, writing: string) =>
  combineAuf(join(extra, AUF[before] as string, writing));
