import { type Split, splitSolve } from "@cubehaus/cube";
import { outerTurns } from "./grip";
import { doubled, type SensorTurns } from "./slices";

type Timed = Pick<SensorTurns, "moves" | "offsets">;
export const faceMove = (t: unknown) =>
  typeof t === "string" && /^[URFDLB]2?'?$/.test(t);

/**
 * The face turns of a trace, whichever way it was written, so that every step is found
 * and weighed the same for `M'` and for `R' L`, for `L2` and for the two quarter turns a
 * cube reports. `first` holds, for each move of the trace, the index of its first face
 * turn, and the count of them all at the end.
 */
export function faceTurns(trace: Timed) {
  const own = trace.moves.every(faceMove)
    ? { ...trace, first: [...trace.moves.keys()], slices: new Set<number>() }
    : spelled(trace);
  const moves: string[] = [];
  const offsets: number[] = [];
  const quarters = new Map<number, string>();
  /** For each face turn, the one it ends up in. */
  const joined: number[] = [];
  for (let i = 0; i < own.moves.length; i++) {
    const move = own.moves[i] as string;
    joined.push(moves.length);
    // Half a slice is not half of the turn beside it.
    const double =
      doubled(own, i) && !own.slices.has(i) && !own.slices.has(i + 1);
    if (double) {
      quarters.set(moves.length, move);
      joined.push(moves.length);
      i++;
    }
    moves.push(double ? `${move[0]}2` : move);
    offsets.push(own.offsets[i] as number);
  }
  joined.push(moves.length);
  return {
    moves,
    quarters,
    offsets,
    first: [...own.first, own.moves.length].map((i) => joined[i] as number),
  };
}

/** Slices, wide turns and rotations as the turns of the outer faces they are. */
function spelled({ moves, offsets }: Timed) {
  const turns: string[] = [];
  const at: number[] = [];
  const first: number[] = [];
  const slices = new Set<number>();
  for (const [i, ms] of offsets.entries()) {
    first.push(turns.length);
    const made = outerTurns(moves.slice(0, i + 1)).slice(turns.length);
    if (made.length > 1)
      for (const k of made.keys()) slices.add(turns.length + k);
    turns.push(...made);
    at.push(...made.map(() => ms));
  }
  return { moves: turns, offsets: at, first, slices };
}

/**
 * Cuts a trace into its steps. `ends` holds where each step ends in the trace's own moves:
 * a half turn that two steps share is often two moves there, and each step has its own.
 * `shares` names the steps that have a part of one move.
 */
export function cutTrace(scramble: string, trace: Timed) {
  const { moves, first, quarters } = faceTurns(trace);
  const split: Split | null = splitSolve(scramble, moves.join(" "));
  const parts = split?.parts ?? [];
  const shares = new Set<number>();
  const uncertain = new Set<number>();
  const ends = parts.map(({ to, turns, written }, i) => {
    const past = first.findIndex((index) => index >= to);
    const end = past < 0 || i === parts.length - 1 ? trace.moves.length : past;
    if (turns.at(-1) === written.at(-1)) return end;
    // The step before the boundary still starts in the recorded position.
    // Use its real last turn. Only the step after it depends on the split
    // having picked the right direction for the intermediate position.
    const recorded = quarters.get(to - 1);
    if (!recorded) uncertain.add(i).add(i + 1);
    else if (recorded !== turns.at(-1)) {
      turns[turns.length - 1] = recorded;
      uncertain.add(i + 1);
    }
    if (first[end - 1] === first[end - 2]) return end - 1;
    shares.add(i).add(i + 1);
    return end;
  });
  return { solution: moves.join(" "), split, ends, shares, uncertain };
}
