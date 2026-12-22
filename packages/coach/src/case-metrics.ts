import { trainerSet } from "@cubehaus/algs";
import { readLastLayer } from "@cubehaus/algs/base";
import { type CubeState, cubeState, isSolved } from "@cubehaus/cube";
import { byCentres, crossSolved, slotsSolved } from "@cubehaus/cube/pieces";
import { inOrder, outerTurns, regrip, SPINS, seenTurns } from "./grip";
import { inColours } from "./slices";
import { playback, readTrace, type Trace } from "./trace";

type Execution = {
  caseId: string;
  algorithm: string;
  ms: number;
  start: number;
  end: number;
};

const oriented = (state: CubeState) => state.U.every((s) => s === "U");
const f2l = (state: CubeState) =>
  crossSolved(state) && slotsSolved(state).length === 4;

/** Turns alike for every front: the cube does not say how it was held. */
const turnKey = (moves: readonly string[]) => {
  const turns = seenTurns(moves);
  return SPINS.map((spin) => inOrder(regrip(turns, spin)).join(" ")).sort()[0];
};
type Writing = { caseId: string; algorithm: string };
function candidates(set: "oll" | "pll") {
  const found = new Map<string, Writing[]>();
  for (const { id, algs } of trainerSet(set))
    for (const { moves, aliases } of algs)
      for (const algorithm of [moves, ...(aliases ?? [])]) {
        const key = turnKey(algorithm.split(" ")) ?? "";
        const row = found.get(key) ?? [];
        row.push({ caseId: id, algorithm });
        found.set(key, row);
      }
  return found;
}
const pll = candidates("pll");
const oll = candidates("oll");
/** More moves than any algorithm of the last layer has. */
const LONGEST = 30;

/**
 * Exact executions in the interpreted sequence. Indices start at zero, end exclusive.
 * Measure the interval between first and last turn, excluding the preceding
 * recognition gap. A U adjustment may separate the steps or finish the solve.
 */
export function caseMetrics(trace: Trace): Execution[] {
  const result = readTrace(trace);
  if (!result || result.recovered || result.reading.moves.length > 120)
    return [];
  const { moves, offsets } = playback(result.reading);
  const colours = result.reading.moves.map(({ move, before }) =>
    outerTurns(inColours(move, before)),
  );
  const timed = playback(result.reading, false).offsets;
  if (timed.some((ms, i) => i > 0 && ms - (timed[i - 1] ?? 0) < 20)) return [];
  let state = cubeState(3, trace.scramble);
  const states: CubeState[] = [];
  for (const move of moves) {
    if (isSolved(state) && !/^[xyz]/.test(move)) return [];
    states.push(byCentres(state));
    state = cubeState(3, move, state);
  }
  states.push(byCentres(state));

  // The catalogue is verified against the cube. For a fixed sequence leading
  // to solved (up to AUF) the pre-PLL permutation is unique. For OLL, leading
  // to oriented similarly determines the pre-OLL orientation, not permutation.
  function match(set: "oll" | "pll", until: number): Execution | undefined {
    const found: Execution[] = [];
    const last = (at: number) => {
      while (at > 0 && !colours[at - 1]?.length) at--;
      return at;
    };
    const whole = last(until);
    const ends = moves[whole - 1]?.startsWith("U")
      ? [whole, last(whole - 1)]
      : [whole];
    for (const end of ends) {
      const after = states[end];
      if (!after || !oriented(after) || !f2l(after)) continue;
      for (let start = end - 1; start >= Math.max(0, end - LONGEST); start--) {
        // The turns begin and end on a turn, not on a change of grip.
        if (!colours[start]?.length || !colours[end - 1]?.length) continue;
        const word = moves.slice(start, end).join(" ");
        const rows = (set === "pll" ? pll : oll).get(
          turnKey(colours.slice(start, end).flat()) ?? "",
        );
        const caseId = rows && readLastLayer(states[start] as CubeState)?.[set];
        const same = rows?.filter((row) => row.caseId === caseId) ?? [];
        const [first] = same;
        if (!first) continue;
        found.push({
          caseId: first.caseId,
          algorithm: (same.find((r) => r.algorithm === word) ?? first)
            .algorithm,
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
