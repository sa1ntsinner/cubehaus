// A suggestion from a solve belongs to the current visit only.
// The URL can lose its trailing /cross or /all after the trainer mounts.
let visit: {
  route: string;
  values: Map<string, string>;
  focus: { set: string; caseId: string } | undefined;
} | null = null;
export function beginExercise(
  route: string,
  choices: readonly [string, string][],
  focus?: { set: string; caseId: string },
) {
  const values = new Map(choices);
  if (route === "#/trainers/cross/practice/cross")
    values.set("trainers.cross.mode", "cross");
  const group = route.match(
    /^#\/trainers\/pll\/practice\/recognise\/([a-z-]+)$/,
  )?.[1];
  if (group) values.set("trainers.pll.group", group);
  visit = { route, values, focus };
}
export function exerciseCase(set: string, cases: readonly { id: string }[]) {
  const focus = visit?.focus;
  return focus?.set === set && cases.some((c) => c.id === focus.caseId)
    ? focus.caseId
    : null;
}
export function moveExercise(next: string) {
  if (
    visit &&
    next !== visit.route &&
    next !== visit.route.replace(/\/(cross|all)$/, "")
  )
    visit = null;
}
export function exerciseChoice(key: string) {
  return visit?.values.get(key);
}
export function isExercise() {
  return visit !== null;
}
