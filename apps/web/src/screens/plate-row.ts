import { type RefObject, useLayoutEffect } from "react";

/**
 * The bright plate of a segmented row (design/controls.css; DESIGN.md section 17c), shared
 * by the segmented choice and the tabs: it measures the plate in use (`[data-on]`) and
 * hands its edges to CSS, which moves the one ground shape to it, so a second choice in
 * mid-move turns it from where it stands. A row too long for its room scrolls; its ends
 * are marked where plates go on (the fade), and the plate in use is kept whole in view
 * with the edge of its neighbour showing. `fit`, when given, runs first on every measure
 * (Tabs draws its words closer before the row has to scroll).
 */
export function usePlateRow(
  scroller: RefObject<HTMLElement | null>,
  list: RefObject<HTMLElement | null>,
  key: string,
  fit?: (scroller: HTMLElement) => void,
) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` names what changes the plates (the choice, the words); `fit` is the caller's and stable in effect.
  useLayoutEffect(() => {
    const row = scroller.current;
    const plates = list.current;
    if (!row || !plates) return;
    const edges = () => {
      const view = row.scrollLeft;
      const more = row.scrollWidth - row.clientWidth;
      row.toggleAttribute("data-more-start", more > 1 && view > 1);
      row.toggleAttribute("data-more-end", more > 1 && view < more - 1);
    };
    const place = () => {
      fit?.(row);
      edges();
      const on = plates.querySelector<HTMLElement>(":scope > [data-on]");
      plates.toggleAttribute("data-none", !on);
      if (!on) return;
      const left = on.offsetLeft;
      const right = plates.offsetWidth - left - on.offsetWidth;
      plates.style.setProperty("--plate-l", `${left}px`);
      plates.style.setProperty("--plate-r", `${right}px`);
      // The same cut across, for a row that stands upright (a sidebar).
      const top = on.offsetTop;
      plates.style.setProperty("--plate-t", `${top}px`);
      plates.style.setProperty(
        "--plate-b",
        `${plates.offsetHeight - top - on.offsetHeight}px`,
      );
      // Keep the plate in use whole in view, with its neighbour's edge showing when there
      // is one, so the row says it goes on.
      // In the scroller's own measure (its inset round the list counts): the first plate
      // scrolls to the very start, the last to the very end.
      const peek = 44;
      const view = row.scrollLeft;
      const at =
        on.getBoundingClientRect().left -
        row.getBoundingClientRect().left +
        view;
      const start = on.previousElementSibling?.matches(
        '[data-value], [role="tab"]',
      )
        ? at - peek
        : 0;
      const end = on.nextElementSibling
        ? at + on.offsetWidth + peek
        : row.scrollWidth;
      const width = row.clientWidth;
      const target =
        start < view ? start : end > view + width ? end - width : view;
      if (target !== view && row.scrollWidth > width + 1) {
        const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
        const first = !plates.hasAttribute("data-placed");
        row.scrollTo({
          left: target,
          behavior: still || first ? "instant" : "smooth",
        });
      }
      if (!plates.hasAttribute("data-placed"))
        // The first place is taken without a move; from the next frame on, it slides.
        requestAnimationFrame(() => plates.setAttribute("data-placed", ""));
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(plates);
    observer.observe(row);
    row.addEventListener("scroll", edges, { passive: true });
    void document.fonts?.ready.then(place);
    return () => {
      observer.disconnect();
      row.removeEventListener("scroll", edges);
    };
  }, [key]);
}
