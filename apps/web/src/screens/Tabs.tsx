import { type KeyboardEvent, useRef } from "react";
import { usePlateRow } from "./plate-row";
import "../design/tabs.css";

/**
 * One row of tabs for every screen (DESIGN.md sections 17a and 17c): Settings' sections,
 * the trainers and their modes, Algorithms' modes. A row of views in the segmented look
 * (design/controls.css): a rounded track, the view in sight on a brighter plate that
 * slides to the next one chosen. A row a little too long for the screen draws its words
 * closer, down to 8 px of room each side, so it fits whole (Russian on a 393 px phone);
 * one that still does not fit (Russian at 320 px) scrolls sideways, fades out at the edge
 * where words go on, and keeps the chosen word in view. Tab semantics (`tablist`, ← →
 * Home End, one Tab stop); a choice that is not a view is `Segmented`.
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
  orientation,
}: {
  ids: readonly Id[];
  /** Null while it is not known yet: the row stands, none of it chosen. */
  selected: Id | null;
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
  /** `vertical`: the views stand in a column (a sidebar); ↑ ↓ walk it as ← → do. */
  orientation?: "vertical" | undefined;
}) {
  const row = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const names = ids.map(name).join("|");

  // A row a little too long draws its words closer, down to 8 px each side, before it
  // has to scroll (Russian on a 393 px phone).
  const fit = (scroller: HTMLElement) => {
    const widest =
      Number.parseFloat(
        getComputedStyle(scroller).getPropertyValue("--tab-pad-max"),
      ) || 14;
    const now =
      Number.parseFloat(
        getComputedStyle(scroller).getPropertyValue("--tab-pad"),
      ) || widest;
    // Both are whole pixels: a row that ends on a part of one seems a pixel too long.
    const past = scroller.scrollWidth - scroller.clientWidth;
    const over = past <= 1 && past > 0 ? 0 : past;
    const pad = Math.max(
      TIGHTEST,
      Math.min(widest, Math.floor((now - over / (2 * ids.length)) * 2) / 2),
    );
    if (Math.abs(pad - now) >= 0.5)
      scroller.style.setProperty("--tab-pad", `${pad}px`);
  };
  // The bright plate is one shape cut to the chosen word, moved by CSS (plate-row.ts).
  usePlateRow(row, list, `${selected}|${names}`, fit);

  function keys(event: KeyboardEvent<HTMLDivElement>) {
    const at = selected === null ? -1 : ids.indexOf(selected);
    const vertical = orientation === "vertical";
    const next =
      event.key === "ArrowRight" || (vertical && event.key === "ArrowDown")
        ? ids[Math.min(at + 1, ids.length - 1)]
        : event.key === "ArrowLeft" || (vertical && event.key === "ArrowUp")
          ? ids[Math.max(at - 1, 0)]
          : event.key === "Home"
            ? ids[0]
            : event.key === "End"
              ? ids[ids.length - 1]
              : undefined;
    if (next === undefined) return;
    event.preventDefault();
    // Back on the open one, the keyboard still leaves the neighbour it stood on.
    if (next !== selected) choose(next);
    list.current
      ?.querySelectorAll<HTMLElement>('[data-part="plate-option"]')
      [ids.indexOf(next)]?.focus({ preventScroll: true });
  }

  return (
    <div
      ref={row}
      data-part={part}
      data-tabs=""
      data-look="segmented"
      data-size="compact"
      data-orientation={orientation}
    >
      <div
        ref={list}
        role="tablist"
        aria-label={label}
        aria-orientation={orientation}
        data-part="plate-list"
        onKeyDown={keys}
      >
        <span data-part="plate-ground" aria-hidden="true" />
        {ids.map((id) => {
          const text = name(id);
          const on = id === selected;
          const common = {
            role: "tab",
            "aria-selected": on,
            "aria-controls": panel,
            tabIndex: on ? 0 : -1,
            "data-label": text,
            "data-part": "plate-option",
            "data-on": on ? "" : undefined,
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
