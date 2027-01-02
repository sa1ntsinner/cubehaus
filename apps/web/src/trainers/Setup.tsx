import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import "./setup.css";

/** The header's place for the round plate, at its right in every exercise and window. */
export const ToolsPlace = createContext<HTMLElement | null>(null);

/**
 * What is set once for an exercise, behind one round plate at the top right
 * (DESIGN.md section 14c): the hand, the slots, the clock. The screen keeps the one choice changed
 * between rounds; the rest stands in this panel, a name and its control on each line. On
 * a phone it lies along the screen's foot, with a pointer it grows out of its plate.
 *
 * The keys stay with the panel while it is open, so none of them drives the exercise
 * behind it. Escape, a press beside it and leaving it with Tab close it.
 */
export function Setup({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const place = useContext(ToolsPlace);
  const [open, setOpen] = useState(false);
  const plate = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = (back: boolean) => {
    setOpen(false);
    if (back) plate.current?.focus({ preventScroll: true });
  };
  // With a pointer the panel stands over its plate, or under it where there is no room
  // above, and never past the window's edge.
  useLayoutEffect(() => {
    const at = panel.current;
    const from = plate.current;
    if (!open || !at || !from) return;
    const lay = () => {
      const box = from.getBoundingClientRect();
      const width = at.offsetWidth;
      const room = document.documentElement.clientWidth;
      const middle = box.left + box.width / 2;
      const left = Math.min(
        Math.max(16, middle - width / 2),
        Math.max(16, room - 16 - width),
      );
      const above = box.top > at.offsetHeight + 24;
      at.dataset.above = String(above);
      at.style.setProperty("--at-left", `${left}px`);
      at.style.setProperty(
        "--at-top",
        `${above ? box.top - 8 - at.offsetHeight : box.bottom + 8}px`,
      );
      at.style.setProperty("--at-origin", `${middle - left}px`);
    };
    lay();
    window.addEventListener("resize", lay);
    window.addEventListener("scroll", lay, true);
    return () => {
      window.removeEventListener("resize", lay);
      window.removeEventListener("scroll", lay, true);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    panel.current?.focus({ preventScroll: true });
    const away = (down: PointerEvent) => {
      const target = down.target instanceof Node ? down.target : null;
      if (panel.current?.contains(target) || plate.current?.contains(target))
        return;
      down.preventDefault();
      down.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    // The browser's Back, by input/window-levels.ts.
    const at = panel.current;
    const back = (cancel: Event) => {
      if (cancel.target !== at) return;
      setOpen(false);
      plate.current?.focus({ preventScroll: true });
    };
    at?.addEventListener("cancel", back);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      at?.removeEventListener("cancel", back);
    };
  }, [open]);
  const keys = (key: KeyboardEvent<HTMLDivElement>) => {
    key.stopPropagation();
    if (key.key !== "Escape") return;
    key.preventDefault();
    close(true);
  };
  const all = (
    <>
      <button
        ref={plate}
        type="button"
        data-look="plate"
        data-action="tr-setup"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close(true) : setOpen(true))}
      >
        <Sliders />
      </button>
      {open && (
        <>
          <div data-part="tr-setup-ground" aria-hidden="true" />
          <div
            ref={panel}
            role="dialog"
            aria-label={label}
            data-part="tr-setup-panel"
            data-level=""
            data-no-timer
            tabIndex={-1}
            onKeyDown={keys}
            onKeyUp={(key) => key.stopPropagation()}
            onBlur={(blur) => {
              const to = blur.relatedTarget;
              if (to instanceof Node && !blur.currentTarget.contains(to))
                setOpen(false);
            }}
          >
            {children}
          </div>
        </>
      )}
    </>
  );
  return place ? createPortal(all, place) : all;
}

/** One line of the panel: its name at the left, its control at the right. */
export function SetupRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div data-part="tr-setup-row">
      <span aria-hidden="true">{label}</span>
      {children}
    </div>
  );
}

const Sliders = () => (
  <svg
    width="24"
    viewBox="0 0 24 24"
    aria-hidden="true"
    focusable="false"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
  >
    <path d="M4 8h8.5M18.5 8H20M4 16h1.5M11.5 16H20" />
    <circle cx="15.5" cy="8" r="2.6" />
    <circle cx="8.5" cy="16" r="2.6" />
  </svg>
);
