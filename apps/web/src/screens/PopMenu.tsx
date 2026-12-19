import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { menuRoom, moveInMenu } from "../input/menu";

/**
 * A plate that opens a short list of words over it (DESIGN.md section 8, *The solve
 * window*): the solve's rarer actions behind one "more", the mark's names behind the mark.
 * The list stands by its plate (`side`), on the ground with a hairline, as the session's
 * menu does. It takes the focus on its first item; ↑ ↓ walk the items, Escape closes it
 * and gives the focus back to the plate, and a touch beside it closes it and does
 * nothing else.
 */
export function PopMenu({
  part,
  label,
  trigger,
  look,
  side,
  heading,
  children,
}: {
  /** The menu's own hook: the plate is `${part}`, both stand in `${part}-place`. */
  part: string;
  /** The plate's name for a screen reader and its tip. */
  label: string;
  trigger: ReactNode;
  /** The plate's look (`data-look`, `data-size` …). */
  look: Record<string, string | undefined>;
  /** Where the list stands: under or over the plate, along its start or its end edge. */
  side: "below-start" | "below-end" | "above-start" | "above-end";
  /** A quiet line at the list's top that is not an action. */
  heading?: ReactNode;
  /** The items; `close` closes the list and gives the focus back to the plate. */
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const plate = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // The list keeps inside the window that holds it (a dialog clips what leaves it): what
  // does not fit in the room on its side scrolls.
  useLayoutEffect(() => {
    const menu = list.current;
    const from = plate.current;
    if (!open || !menu || !from) return;
    const place = () => {
      const frame = from.closest("dialog")?.getBoundingClientRect();
      const box = from.getBoundingClientRect();
      const top = Math.max(0, frame?.top ?? 0);
      const bottom = Math.min(
        window.innerHeight,
        frame?.bottom ?? window.innerHeight,
      );
      const { above, height } = menuRoom(
        side.startsWith("above") ? "above" : "below",
        box.top - top,
        bottom - box.bottom,
        menu.scrollHeight + 2,
      );
      menu.dataset.side = `${above ? "above" : "below"}-${side.endsWith("end") ? "end" : "start"}`;
      menu.style.maxHeight = `${height}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, side]);
  useEffect(() => {
    if (!open) return;
    list.current
      ?.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')
      ?.focus({ preventScroll: true });
    const away = (down: PointerEvent) => {
      const target = down.target instanceof Node ? down.target : null;
      if (list.current?.contains(target) || plate.current?.contains(target))
        return;
      down.stopPropagation();
      down.preventDefault();
      setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);
  const close = () => {
    setOpen(false);
    plate.current?.focus({ preventScroll: true });
  };
  const keys = (key: ReactKeyboardEvent<HTMLDivElement>) => {
    if (moveInMenu(list.current, key)) return;
    if (key.key === "Escape" || key.key === "Tab") {
      if (key.key === "Escape") {
        key.preventDefault();
        key.stopPropagation();
      }
      close();
    } else key.stopPropagation();
  };
  return (
    <span data-part={`${part}-place`} data-open={open || undefined}>
      <button
        ref={plate}
        type="button"
        data-action={part}
        {...look}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        {trigger}
      </button>
      {open && (
        <div
          ref={list}
          data-part="pop-menu"
          data-side={side}
          role="menu"
          aria-label={label}
          onKeyDown={keys}
          // A finger held on an item as long as a hold to start still presses it: the
          // long press's menu would swallow the release and its click.
          onContextMenu={(menu) => menu.preventDefault()}
        >
          {heading && (
            <p data-part="pop-menu-heading" role="presentation">
              {heading}
            </p>
          )}
          {children(close)}
        </div>
      )}
    </span>
  );
}
