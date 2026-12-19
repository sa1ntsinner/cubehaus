import type { Solve } from "@cubehaus/core";
import type { ProgressScope } from "@cubehaus/storage";
import { splitPresets } from "./settings";

const routes = {
  Cross: "#/trainers/cross/practice/cross",
  F2L: "#/trainers/f2l/practice/cases",
  OLL: "#/trainers/oll/practice/cube",
  PLL: "#/trainers/pll/practice/cube",
};
type Phase = keyof typeof routes;
type Result = { name: Phase; previous: number; current: number; route: string };
type Sample = Pick<
  Solve,
  "sessionId" | "event" | "dnf" | "plus2" | "splits" | "timeMs"
>;
export function practiceSession(scope: ProgressScope | null, enabled: boolean) {
  return enabled && scope?.kind === "session" && scope.event === "333"
    ? scope.id
    : undefined;
}

// The page is newest first. Do not silently skip a gap, a change of split layout,
// or an unsuccessful solve to reach further into the session.
export function splitPractice(
  rows: readonly Sample[],
  sessionId: string,
): Result | null {
  if (rows.length !== 24) return null;
  const stages = Object.values(splitPresets).find(
    (preset) => preset.length === rows[0]?.splits?.length,
  );
  if (!stages) return null;
  const samples = stages.map(() => [] as number[]);
  for (const row of rows) {
    if (
      row.sessionId !== sessionId ||
      row.event !== "333" ||
      row.dnf ||
      row.plus2 ||
      row.splits?.length !== stages.length
    )
      return null;
    let sum = 0;
    for (const [i, part] of row.splits.entries()) {
      if (
        part.name !== stages[i] ||
        !Number.isSafeInteger(part.durationMs) ||
        part.durationMs <= 0
      )
        return null;
      samples[i]?.push(part.durationMs);
      sum += part.durationMs;
    }
    if (sum !== row.timeMs) return null;
  }
  const median = (values: number[]) => {
    values.sort((a, b) => a - b);
    return ((values[5] ?? 0) + (values[6] ?? 0)) / 2;
  };
  let result: Result | null = null;
  for (const [i, times] of samples.entries()) {
    const name = stages[i];
    if (!name || name === "LL") continue;
    const recent = times.slice(0, 12);
    const previous = median(times.slice(12));
    const current = median(recent);
    const delta = current - previous;
    if (
      delta < 300 ||
      delta * 5 < previous ||
      recent.filter((ms) => ms > previous).length < 9
    )
      continue;
    // A general slowdown is not a reason to train the longest part.
    const rest = times.map((ms, j) => (rows[j]?.timeMs ?? 0) - ms);
    if (median(rest.slice(0, 12)) > median(rest.slice(12)) * 1.05) continue;
    if (!result || delta > result.current - result.previous)
      result = {
        name,
        previous,
        current,
        route: routes[name],
      };
  }
  return result;
}
