import { type RefObject, useLayoutEffect } from "react";

/**
 * The bright plate of a segmented row (design/controls.css; DESIGN.md section 17c), shared
 * by the segmented choice and the tabs: it measures the plate in use (`[data-on]`) and
 * hands its edges to CSS, which moves the one ground shape to it, so a second choice in
 * mid-move turns it from where it stands. A row too long for its room scrolls; its ends
 * are marked where plates go on, and the plate in use is kept whole in view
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
      // By the plates themselves: the room round them is nothing that goes on.
      const { left } = row.getBoundingClientRect();
      const start = left + row.clientLeft;
      const first = plates.querySelector(":scope > :not([aria-hidden])");
      const last = plates.lastElementChild;
      if (!first || !last) return;
      row.toggleAttribute(
        "data-more-start",
        first.getBoundingClientRect().left < start - 1,
      );
      row.toggleAttribute(
        "data-more-end",
        last.getBoundingClientRect().right > start + row.clientWidth + 1,
      );
    };
    let disposed = false;
    let frame: number | undefined;
    const place = () => {
      if (disposed) return;
      fit?.(row);
      edges();
      const on = plates.querySelector<HTMLElement>(":scope > [data-on]");
      plates.toggleAttribute("data-none", !on);
      if (!on) return;
      const left = on.offsetLeft;
      // The last plate ends with the row. Counted in whole pixels its end could pass a row
      // that ends on a part of one, and the row cut the ring there. On a second line
      // the last word can end well before the edge of the list.
      const right =
        on.nextElementSibling || on.offsetTop > 0
          ? plates.offsetWidth - left - on.offsetWidth
          : 0;
      plates.style.setProperty("--plate-l", `${left}px`);
      plates.style.setProperty("--plate-r", `${right}px`);
      // The same cut across, for a row that stands upright (a sidebar).
      const top = on.offsetTop;
      plates.style.setProperty("--plate-t", `${top}px`);
      plates.style.setProperty(
        "--plate-b",
        `${plates.offsetHeight - top - on.offsetHeight}px`,
      );
      if (frame === undefined && !plates.hasAttribute("data-placed"))
        frame = requestAnimationFrame(() =>
          plates.setAttribute("data-placed", ""),
        );
      if (row.scrollWidth <= row.clientWidth + 1) return;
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
        '[data-value], [data-part="plate-option"]',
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
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(plates);
    observer.observe(row);
    row.addEventListener("scroll", edges, { passive: true });
    if (document.fonts?.status === "loading")
      void document.fonts.ready.then(place);
    return () => {
      disposed = true;
      if (frame !== undefined) cancelAnimationFrame(frame);
      observer.disconnect();
      row.removeEventListener("scroll", edges);
    };
  }, [key]);
}

// Batch style changes so all natural widths come from one layout pass.
export function naturalWidths(options: readonly HTMLElement[]) {
  const original = options.map(({ style }) => ({
    flex: style.flex,
    width: style.width,
  }));
  for (const { style } of options) {
    style.flex = "none";
    style.width = "max-content";
  }
  try {
    return options.map((option) => option.offsetWidth);
  } finally {
    options.forEach(({ style }, i) => {
      Object.assign(style, original[i]);
    });
  }
}
