export const standardSets = ["pll", "oll", "coll", "f2l", "ls"] as const;
export const shortcuts = ["trainers", "today", "progress"] as const;
export const optionalTrainers = ["more", "slow"] as const;
export type MenuId =
  | (typeof optionalTrainers)[number]
  | (typeof standardSets)[number]
  | (typeof shortcuts)[number]
  /** Algorithms' own picture on the timer, in an older build's settings. */
  | "train";
const allowed = new Set<string>([
  ...standardSets,
  ...shortcuts,
  "train",
  ...optionalTrainers,
]);
export function validHiddenMenus(value: unknown): value is MenuId[] {
  return (
    Array.isArray(value) &&
    value.every((id) => allowed.has(id)) &&
    new Set(value).size === value.length &&
    standardSets.some((id) => !value.includes(id))
  );
}
export function visibleMenus<T extends string>(
  ids: readonly T[],
  hidden: readonly MenuId[],
  current?: string,
) {
  const omit = new Set<string>(hidden);
  return ids.filter((id) => id === current || !omit.has(id));
}

/**
 * Practice was two pictures on the timer, Algorithms and the trainers. It is hidden for
 * the person who had hidden both, and for nobody else.
 */
export const practiceShown = (hidden: readonly MenuId[]) =>
  !(hidden.includes("train") && hidden.includes("trainers"));
/** The hidden menus with one of them shown or hidden. */
export function withMenu(
  hidden: readonly MenuId[],
  id: MenuId,
  shown: boolean,
): MenuId[] {
  const ids: readonly MenuId[] = id === "trainers" ? ["train", id] : [id];
  const rest = hidden.filter((each) => !ids.includes(each));
  return shown ? rest : [...rest, ...ids];
}
