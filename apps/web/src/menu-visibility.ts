export const standardSets = ["pll", "oll", "coll", "f2l", "ls"] as const;
export const shortcuts = ["train", "trainers", "today", "progress"] as const;
export const optionalTrainers = ["more", "slow"] as const;
export type MenuId =
  | (typeof optionalTrainers)[number]
  | (typeof standardSets)[number]
  | (typeof shortcuts)[number];
const allowed = new Set<string>([
  ...standardSets,
  ...shortcuts,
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
