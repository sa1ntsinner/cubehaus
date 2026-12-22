import {
  detectSteps,
  type Method,
  parseReconstruction,
  turnsPerSecond,
} from "@cubehaus/cube";
import type { Interpretation } from "./interpret";
import { playback, readMoves } from "./trace";

type Group = {
  label: string;
  ms: number;
  moves: readonly string[];
  sliceTps?: number | null;
  sliceQuarterTps?: number | null;
};
export function segments(
  scramble: string,
  moves: readonly string[],
  offsets: readonly number[],
  method: Method = "cfop",
): Group[] {
  if (
    !moves.length ||
    moves.length !== offsets.length ||
    offsets[0] !== 0 ||
    offsets.some((t, i) => !Number.isFinite(t) || t < (offsets[i - 1] ?? 0))
  )
    return [];
  return groupMoves(scramble, readMoves({ scramble, moves, offsets }), method);
}
export function groupMoves(
  scramble: string,
  reading: Interpretation,
  method: Method = "cfop",
): Group[] {
  const { moves, offsets } = playback(reading);
  const groups: Group[] = [];
  // Reconstruction replays prefixes. Bound the work on unusually long solves.
  const labels =
    moves.length <= 120
      ? detectSteps(parseReconstruction(moves.join("\n"), 3), scramble, method)
      : [];
  let from = 0;
  for (let i = 0; i < moves.length; i++) {
    const label = labels[i];
    if (!label && i < moves.length - 1) continue;
    const group: Group = {
      label: label ?? "",
      ms: (offsets[i] ?? 0) - (offsets[from - 1] ?? 0),
      moves: moves.slice(from, i + 1),
    };
    if (label?.split(" + ").includes("LSE")) {
      const slices = group.moves.filter((m) => /^[MES]/.test(m));
      const quarters = slices.reduce(
        (n, m) => n + (m.includes("2") ? 2 : 1),
        0,
      );
      group.sliceTps = turnsPerSecond(slices.length, group.ms);
      group.sliceQuarterTps = turnsPerSecond(quarters, group.ms);
    }
    groups.push(group);
    from = i + 1;
  }
  return groups;
}
