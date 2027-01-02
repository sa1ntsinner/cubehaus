import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { holdToAnchor } from "../input/anchored";
import { attemptOn, onAttempt } from "../input/attempt";
import { menuRoom, moveInMenu } from "../input/menu";

/**
 * The press that closes a menu does nothing else: its click, which follows the release (a
 * touch's a moment later), reaches nothing. One that never comes leaves the next alone.
 */
function takeClick() {
  let late: ReturnType<typeof setTimeout> | undefined;
  const events: Record<string, (event: Event) => void> = {
    click(click) {
      click.preventDefault();
      click.stopPropagation();
      off();
    },
    pointerup() {
      late = setTimeout(off, 400);
    },
    pointercancel: () => off(),
    pointerdown: () => off(),
  };
  const off = () => {
    clearTimeout(late);
    for (const [name, act] of Object.entries(events))
      document.removeEventListener(name, act, true);
  };
  for (const [name, act] of Object.entries(events))
    document.addEventListener(name, act, true);
}

/**
 * ← → in a list of two columns (design/solve-plate.css): the item beside the one with the
 * focus, which keeps it where nothing stands that way.
 */
function moveBeside(
  menu: HTMLElement | null,
  key: ReactKeyboardEvent<HTMLDivElement>,
) {
  const way = key.key === "ArrowRight" ? 1 : key.key === "ArrowLeft" ? -1 : 0;
  const from = document.activeElement;
  if (way === 0 || !menu || !(from instanceof HTMLElement)) return;
  key.preventDefault();
  [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')]
    .find(
      (item) =>
        item.offsetTop === from.offsetTop &&
        (item.offsetLeft - from.offsetLeft) * way > 0,
    )
    ?.focus();
}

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
      const dialog = from.closest("dialog");
      const frame = dialog?.getBoundingClientRect();
      const box = from.getBoundingClientRect();
      const head = dialog?.querySelector('[data-part="solve-window-head"]');
      const top = Math.max(
        0,
        frame?.top ?? 0,
        head && !head.contains(from) ? head.getBoundingClientRect().bottom : 0,
      );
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
    const letGo = holdToAnchor(() => plate.current, {
      moved: place,
      gone: () => setOpen(false),
    });
    return () => {
      letGo();
      window.removeEventListener("resize", place);
    };
  }, [open, side]);
  useLayoutEffect(() => {
    if (!open) return;
    const overtaken = onAttempt(() => setOpen(false));
    list.current
      ?.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')
      ?.focus({ preventScroll: true });
    const away = (down: PointerEvent) => {
      const target = down.target instanceof Node ? down.target : null;
      if (list.current?.contains(target) || plate.current?.contains(target))
        return;
      down.stopPropagation();
      down.preventDefault();
      takeClick();
      setOpen(false);
    };
    // Safari takes the focus off an item that is pressed: Escape is still the menu's.
    const leave = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return;
      if (key.target instanceof Node && list.current?.contains(key.target))
        return;
      key.preventDefault();
      key.stopPropagation();
      setOpen(false);
      plate.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", leave, true);
    return () => {
      overtaken();
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", leave, true);
    };
  }, [open]);
  const close = () => {
    setOpen(false);
    plate.current?.focus({ preventScroll: true });
  };
  // What an item calls when it is done, at once or a moment later: it closes the list it
  // was pressed in and no other, and takes the keys from nothing they have gone on to.
  const opening = useRef(0);
  const mine = opening.current;
  const done = () => {
    if (opening.current !== mine || !list.current) return;
    const has = document.activeElement;
    if (
      has === document.body ||
      has?.contains(list.current) ||
      list.current.contains(has)
    )
      close();
    else setOpen(false);
  };
  const keys = (key: ReactKeyboardEvent<HTMLDivElement>) => {
    if (moveInMenu(list.current, key)) return;
    if (key.key === "Escape" || key.key === "Tab") {
      if (key.key === "Escape") {
        key.preventDefault();
        key.stopPropagation();
      }
      close();
    } else {
      moveBeside(list.current, key);
      key.stopPropagation();
    }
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
        onClick={() => {
          if (attemptOn()) return;
          opening.current += 1;
          setOpen((was) => !was);
        }}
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
          {children(done)}
        </div>
      )}
    </span>
  );
}
