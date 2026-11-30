import { type KeyboardEvent, useLayoutEffect, useRef } from "react";
import "../design/tabs.css";

/**
 * One row of tabs for every screen (DESIGN.md section 17a, *Tabs*): Settings' sections,
 * Progress's views on a phone, the trainer's modes. Plain words (owner, 2026-11-25,
 * sketch C): the word in view stands on a slightly lighter ground, which slides to the
 * next word when another is chosen. A row a little too long for the screen draws its words closer, down to 8 px of
 * room each side, so it fits whole (Russian on a 393 px phone); one that still does not
 * fit (Russian at 320 px) scrolls sideways, fades out at the edge where words go on, and
 * keeps the chosen word in view.
 */
const TIGHTEST = 8;
export function Tabs<Id extends string>({
  ids,
  selected,
  label,
  name,
  panel,
  choose,
  part,
  href,
  item,
}: {
  ids: readonly Id[];
  selected: Id;
  label: string;
  name: (id: Id) => string;
  /** The id of the panel the tabs show, where there is one. */
  panel?: string;
  choose: (id: Id) => void;
  /** The row's own hook (`data-part`), beside the shared `data-tabs`. */
  part: string;
  /** A tab that is a place has its address; the others are buttons. */
  href?: (id: Id) => string;
  /** Each tab's own id and hooks (`data-section`, `data-view`, `data-action` …). */
  item: (id: Id) => Record<string, string>;
}) {
  const row = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const names = ids.map(name).join("|");

  // The ground is one shape cut to the chosen word: measured here, moved by CSS, so a
  // second choice mid-move turns it from where it is.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the words' widths follow `names`.
  useLayoutEffect(() => {
    const scroller = row.current;
    const tabs = list.current;
    if (!scroller || !tabs) return;
    const fit = () => {
      const widest =
        Number.parseFloat(
          getComputedStyle(scroller).getPropertyValue("--tab-pad-max"),
        ) || 14;
      const now =
        Number.parseFloat(
          getComputedStyle(scroller).getPropertyValue("--tab-pad"),
        ) || widest;
      // Each step of room changes the row's width by two per word, less the two at its
      // ends that the column's edge takes back.
      const per = Math.max(1, 2 * ids.length - 2);
      const over = scroller.scrollWidth - scroller.clientWidth;
      const pad = Math.max(
        TIGHTEST,
        Math.min(widest, Math.floor((now - over / per) * 2) / 2),
      );
      if (Math.abs(pad - now) >= 0.5)
        scroller.style.setProperty("--tab-pad", `${pad}px`);
    };
    const edges = () => {
      const view = scroller.scrollLeft;
      const more = scroller.scrollWidth - scroller.clientWidth;
      scroller.toggleAttribute("data-more-start", view > 1);
      scroller.toggleAttribute("data-more-end", view < more - 1);
    };
    const place = () => {
      fit();
      edges();
      const tab = tabs.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!tab) return;
      const left = tab.offsetLeft;
      const right = tabs.offsetWidth - left - tab.offsetWidth;
      tabs.style.setProperty("--tab-l", `${left}px`);
      tabs.style.setProperty("--tab-r", `${right}px`);
      // Keep the chosen word whole in view, with its neighbour's edge showing when there
      // is one, so the row says it goes on.
      const peek = 44;
      const start = left - (left > 0 ? peek : 0);
      const end = left + tab.offsetWidth + (right > 0 ? peek : 0);
      const view = scroller.scrollLeft;
      const width = scroller.clientWidth;
      const target =
        start < view ? start : end > view + width ? end - width : view;
      if (target !== view) {
        const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
        const first = !tabs.hasAttribute("data-placed");
        scroller.scrollTo({
          left: target,
          behavior: still || first ? "instant" : "smooth",
        });
      }
      if (!tabs.hasAttribute("data-placed"))
        // The first place is taken without a move; from the next frame on, it slides.
        requestAnimationFrame(() => tabs.setAttribute("data-placed", ""));
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(tabs);
    observer.observe(scroller);
    scroller.addEventListener("scroll", edges, { passive: true });
    void document.fonts?.ready.then(place);
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", edges);
    };
  }, [selected, names]);

  function keys(event: KeyboardEvent<HTMLDivElement>) {
    const at = ids.indexOf(selected);
    const next =
      event.key === "ArrowRight"
        ? ids[Math.min(at + 1, ids.length - 1)]
        : event.key === "ArrowLeft"
          ? ids[Math.max(at - 1, 0)]
          : event.key === "Home"
            ? ids[0]
            : event.key === "End"
              ? ids[ids.length - 1]
              : undefined;
    if (next === undefined) return;
    event.preventDefault();
    if (next === selected) return;
    choose(next);
    list.current
      ?.querySelectorAll<HTMLElement>('[role="tab"]')
      [ids.indexOf(next)]?.focus({ preventScroll: true });
  }

  return (
    <div ref={row} data-part={part} data-tabs="">
      <div ref={list} role="tablist" aria-label={label} onKeyDown={keys}>
        <span data-part="tab-ground" aria-hidden="true" />
        {ids.map((id) => {
          const text = name(id);
          const on = id === selected;
          const common = {
            role: "tab",
            "aria-selected": on,
            "aria-controls": panel,
            tabIndex: on ? 0 : -1,
            "data-label": text,
            ...item(id),
          } as const;
          return href ? (
            <a
              key={id}
              href={href(id)}
              {...common}
              onClick={(event) => {
                event.preventDefault();
                if (!on) choose(id);
              }}
            >
              {text}
            </a>
          ) : (
            <button
              key={id}
              type="button"
              {...common}
              onClick={() => {
                if (!on) choose(id);
              }}
            >
              {text}
            </button>
          );
        })}
      </div>
    </div>
  );
}
