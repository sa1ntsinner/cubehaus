import type { SplitPart } from "@cubehaus/core";
import { type Reconstruction, stepOf } from "@cubehaus/cube";

const FAMILY: Record<string, string[]> = {
  cross: ["cross"],
  xcross: ["cross"],
  xxcross: ["cross"],
  xxxcross: ["cross"],
  xxxxcross: ["cross"],
  "1st pair": ["F2L"],
  "2nd pair": ["F2L"],
  "3rd pair": ["F2L"],
  "4th pair": ["F2L"],
  "left block": ["F2L"],
  "right block": ["F2L"],
  OLL: ["LL"],
  COLL: ["LL"],
  PLL: ["LL"],
  ZBLL: ["LL"],
  AUF: ["PLL", "LL"],
};
const squash = (name: string) => name.toLowerCase().replace(/\s+/g, "");

/**
 * The recorded splits beside the lines they timed: each split's time stands on the last
 * line of its part (`F2L` on the fourth pair). Only when every line with moves belongs
 * to exactly one split; otherwise no line gets a time, since a wrong one would be read
 * as true.
 */
export function splitTimes(
  recon: Reconstruction,
  splits: readonly SplitPart[] | undefined,
): (number | null)[] {
  const none = recon.lines.map(() => null);
  if (!splits || splits.length < 2) return none;
  const parts = splits.map((part) => stepOf(part.name) ?? squash(part.name));
  const last: number[] = parts.map(() => -1);
  for (const [index, line] of recon.lines.entries()) {
    if (line.to === line.from) continue;
    const step = stepOf(line.comment);
    if (step === "inspection") continue;
    const names = step
      ? step.split(" + ")
      : line.comment
        ? [squash(line.comment)]
        : [];
    const owners = new Set<number>();
    for (const name of names) {
      const fits = [name, ...(FAMILY[name] ?? [])];
      const owner = parts.findIndex((part) => fits.includes(part));
      if (owner < 0) return none;
      owners.add(owner);
    }
    if (owners.size !== 1) return none;
    const [owner] = owners as unknown as [number];
    // A part's lines come together and in the parts' order.
    if (last.some((at, part) => part > owner && at >= 0)) return none;
    last[owner] = index;
  }
  if (last.some((at) => at < 0)) return none;
  const times: (number | null)[] = none.slice();
  last.forEach((line, part) => {
    times[line] = (splits[part] as SplitPart).durationMs;
  });
  return times;
}
