import { detectSteps, parseReconstruction } from "@cubehaus/cube";
export function segments(
  scramble: string,
  moves: readonly string[],
  offsets: readonly number[],
) {
  const groups: { label: string; ms: number; moves: readonly string[] }[] = [];
  if (
    !moves.length ||
    moves.length !== offsets.length ||
    offsets[0] !== 0 ||
    offsets.some((t, i) => !Number.isFinite(t) || t < (offsets[i - 1] ?? 0))
  )
    return groups;
  // Reconstruction replays prefixes. Bound the work on unusually long solves.
  const labels =
    moves.length <= 120
      ? detectSteps(parseReconstruction(moves.join("\n"), 3), scramble, "cfop")
      : [];
  let from = 0;
  for (let i = 0; i < moves.length; i++) {
    const label = labels[i];
    if (!label && i < moves.length - 1) continue;
    groups.push({
      label: label ?? "",
      ms: (offsets[i] ?? 0) - (offsets[from - 1] ?? 0),
      moves: moves.slice(from, i + 1),
    });
    from = i + 1;
  }
  return groups;
}
