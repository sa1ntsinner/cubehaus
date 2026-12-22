import { type RefObject, useLayoutEffect } from "react";

/**
 * Marks a surface a finger is held on (`data-over`) while it is taller than its room, or
 * than the screen where it has no room of its own. Only there does a drag on it scroll
 * (input/train-behavior.css, competition and rooms behavior.css): where all is in sight a
 * hold must not turn into a scroll, and where it is not nothing may be out of reach.
 */
export function useOver(
  box: RefObject<HTMLElement | null>,
  /** Whatever puts another element on the page in its place. */
  shown?: unknown,
): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: `shown` says the element may be another one.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => {
      const style = getComputedStyle(element);
      const page = document.scrollingElement;
      const own = style.display !== "contents" && style.overflowY !== "visible";
      const over = own
        ? element.scrollHeight > element.clientHeight + 1
        : page !== null && page.scrollHeight > window.innerHeight + 1;
      element.toggleAttribute("data-over", over);
    };
    const sizes = new ResizeObserver(measure);
    const watch = () => {
      sizes.disconnect();
      sizes.observe(element);
      for (const child of element.children) sizes.observe(child);
      measure();
    };
    watch();
    const parts = new MutationObserver(watch);
    parts.observe(element, { childList: true, subtree: true });
    window.addEventListener("resize", measure);
    return () => {
      sizes.disconnect();
      parts.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [box, shown]);
}
