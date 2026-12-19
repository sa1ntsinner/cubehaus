import { type DaySnapshot, stateOf } from "./days";

const targets = [1, 7, 30, 50, 100, 250, 365, 500, 1000];

export function milestones(
  days: ReadonlyMap<string, DaySnapshot>,
  today: string,
) {
  const kept = [...days]
    .filter(([day, snapshot]) => day <= today && stateOf(snapshot) === "done")
    .map(([day]) => day)
    .sort();
  return {
    count: kept.length,
    reached: targets.flatMap((target) => {
      const day = kept[target - 1];
      return day ? [{ target, day }] : [];
    }),
    next: targets.find((target) => target > kept.length),
  };
}
