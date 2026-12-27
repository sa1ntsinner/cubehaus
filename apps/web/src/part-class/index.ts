/**
 * The styles pick elements by `data-part` and `data-action`. A browser files an attribute
 * selector under the attribute's name alone, so each of the thousands of `[data-part="…"]`
 * rules was tried on every part of the page, and a change anywhere that a `:has()` might
 * hear of styled every part anew: a line more in a list took 12 ms on a desktop. A class is
 * filed under its own name. So the build writes both hooks in the styles as classes
 * (`stylesheet.ts`), and every element that carries one gets its class as it is made
 * (`jsx-runtime.ts`; `setPart` for the few made by hand). A class weighs what an attribute
 * does, so no rule wins that did not win before. The source, the styles as written and
 * whatever looks for the attributes stay as they are.
 */
export const partClass = (part: string): string => `part-${part}`;
export const actionClass = (action: string): string => `act-${action}`;

/** Names a part made or copied outside a component, with its class. */
export function setPart(element: HTMLElement | SVGElement, part: string): void {
  const { part: before } = element.dataset;
  if (before) element.classList.remove(partClass(before));
  element.dataset.part = part;
  element.classList.add(partClass(part));
}

/** An element's props with the classes of its hooks. */
export function withHooks<Props extends Record<string, unknown>>(
  type: unknown,
  props: Props,
): Props {
  if (typeof type !== "string") return props;
  const part = props["data-part"];
  const action = props["data-action"];
  const named = typeof part === "string" && part !== "";
  const acts = typeof action === "string" && action !== "";
  if (!named && !acts) return props;
  const classes = `${named ? partClass(part) : ""}${named && acts ? " " : ""}${acts ? actionClass(action) : ""}`;
  const own = props.className;
  return {
    ...props,
    className: typeof own === "string" && own ? `${own} ${classes}` : classes,
  };
}
