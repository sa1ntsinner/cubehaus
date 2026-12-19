export function menuIndex(from: number, key: string, count: number) {
  if (count === 0) return null;
  switch (key) {
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "ArrowUp":
      return from <= 0 ? count - 1 : from - 1;
    case "ArrowDown":
      return (from + 1) % count;
    default:
      return null;
  }
}
export function moveInMenu(
  menu: HTMLElement | null,
  event: Pick<KeyboardEvent, "key" | "preventDefault" | "stopPropagation">,
) {
  if (!menu) return false;
  const items = [
    ...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)'),
  ];
  const next = menuIndex(
    items.indexOf(document.activeElement as HTMLElement),
    event.key,
    items.length,
  );
  if (next === null) return false;
  event.preventDefault();
  event.stopPropagation();
  items[next]?.focus();
  return true;
}
// Leave four pixels by the trigger and eight at the far edge.
export function menuRoom(
  prefer: "above" | "below",
  before: number,
  after: number,
  needed: number,
) {
  const above =
    prefer === "above"
      ? before >= needed + 12 || before >= after
      : after < needed + 12 && before > after;
  return { above, height: Math.max(0, (above ? before : after) - 12) };
}
