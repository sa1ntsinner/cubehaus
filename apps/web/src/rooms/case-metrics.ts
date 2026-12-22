import { trainerSet } from "@cubehaus/algs";
import { type CubeState, cubeState, isSolved } from "@cubehaus/cube";
import { crossSolved, slotsSolved } from "@cubehaus/cube/pieces";
import type { Trace } from "./coach";

type Execution = {
  caseId: string;
  algorithm: string;
  ms: number;
  start: number;
  end: number;
};

const face = (token: unknown) =>
  typeof token === "string" && /^[URFDLB]2?'?$/.test(token);
const oriented = (state: CubeState) => state.U.every((s) => s === "U");
const f2l = (state: CubeState) =>
  crossSolved(state) && slotsSolved(state).length === 4;

function candidates(set: "oll" | "pll") {
  return trainerSet(set).flatMap(({ id, algs }) =>
    // A rotated writing can replace the fixed-frame turns in the trainer.
    // The trace still contains the original turns and their timestamps.
    algs.flatMap(({ moves, aliases }) =>
      [moves, ...(aliases ?? [])].flatMap((algorithm) => {
        const tokens = algorithm.split(" ");
        return tokens.every(face) ? [{ caseId: id, algorithm, tokens }] : [];
      }),
    ),
  );
}
const pll = candidates("pll");
const oll = candidates("oll");

/**
 * Exact fixed-frame executions only. Indices are zero-based, end exclusive.
 * Measure the interval between first and last turn, excluding the preceding
 * recognition gap. A U adjustment may separate the steps or finish the solve.
 */
export function caseMetrics(trace: Trace): Execution[] {
  if (!trace || !Array.isArray(trace.moves) || !Array.isArray(trace.offsets))
    return [];
  const { moves, offsets, ms, scramble } = trace;
  if (
    moves.length < 2 ||
    moves.length > 120 ||
    moves.length !== offsets.length ||
    offsets[0] !== 0 ||
    offsets.at(-1) !== ms ||
    typeof scramble !== "string" ||
    scramble.length > 512 ||
    !scramble.trim().split(/\s+/).every(face)
  )
    return [];
  let word = scramble;
  const states: CubeState[] = [];
  for (const [i, move] of moves.entries()) {
    if (
      !face(move) ||
      !Number.isSafeInteger(offsets[i]) ||
      (i > 0 && (offsets[i] ?? 0) - (offsets[i - 1] ?? 0) < 20)
    )
      return [];
    const state = cubeState(3, word);
    if (isSolved(state)) return [];
    states.push(state);
    word += ` ${move}`;
  }
  const final = cubeState(3, word);
  if (!isSolved(final)) return [];
  states.push(final);

  // The catalogue is verified against the cube. For a fixed sequence leading
  // to solved (up to AUF) the pre-PLL permutation is unique. For OLL, leading
  // to oriented similarly determines the pre-OLL orientation, not permutation.
  function match(set: "oll" | "pll", until: number): Execution | undefined {
    const found: Execution[] = [];
    const ends = moves[until - 1]?.startsWith("U")
      ? [until, until - 1]
      : [until];
    for (const end of ends) {
      const after = states[end];
      if (!after || !oriented(after) || !f2l(after)) continue;
      for (const { caseId, algorithm, tokens } of set === "pll" ? pll : oll) {
        const start = end - tokens.length;
        const before = states[start];
        if (!before || !tokens.every((t, i) => t === moves[start + i]))
          continue;
        if (!f2l(before) || oriented(before) !== (set === "pll")) continue;
        found.push({
          caseId,
          algorithm,
          start,
          end,
          ms: (offsets[end - 1] ?? 0) - (offsets[start] ?? 0),
        });
      }
    }
    return found.length === 1 ? found[0] : undefined;
  }
  const permutation = match("pll", moves.length);
  const orientation = match("oll", permutation?.start ?? moves.length);
  return [orientation, permutation].filter((row) => row !== undefined);
}
