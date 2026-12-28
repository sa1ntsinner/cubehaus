import {
  createContext,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { haptic } from "../feel/haptics";
import { wayBackTo } from "../feel/screens";
import { holdToAnchor } from "../input/anchored";
import { moveInMenu } from "../input/menu";
import { isFirst } from "../nav/destinations";
import { goBack, type Step, TIMER, type Trail } from "../navigation";
import { Back } from "./Back";

/**
 * The trail of the screen being drawn and the names of its steps. It comes down with the
 * screen (App.tsx), so one that is leaving keeps its own way back to the last frame.
 */
export const TrailContext = createContext<{
  trail: Trail;
  phoneBar: boolean;
  rail: boolean;
  nameOf(step: Step): string;
}>({
  trail: { steps: [], here: { route: TIMER, at: 0 } },
  nameOf: () => "",
  phoneBar: false,
  rail: false,
});

/** A place's first screen needs no second link to the timer in its header. */
function usePlaceTitle(): boolean {
  const { trail, phoneBar, rail } = useContext(TrailContext);
  const parent = trail.steps.at(-1);
  return (
    isFirst(trail.here.route) &&
    ((rail && !parent) || (phoneBar && (!parent || parent.route === TIMER)))
  );
}

/** As long as a session tile's press. */
const HOLD_MS = 450;
/** A finger that strays this far is not holding. */
const STRAY_PX = 10;

/**
 * A screen's way back: the name of the screen it was opened from, one press or one swipe
 * from the left edge away. Held (or right-clicked), it opens the levels above, the nearest
 * first and the timer last; the finger may slide onto one and let go. Two levels or more
 * lie a press away this way, so there is no second gesture for home.
 */
export function WayBack({
  children,
  count,
  always = false,
  ...rest
}: {
  /** Also on a place's first screen: the rail and the row are not there meanwhile. */
  always?: boolean;
  /** The step's name where this screen knows it better than the step does. */
  children?: string | undefined;
  /** Drawn after the name, and read instead of it. */
  count?: { shown: ReactNode; read: string } | null;
} & Record<`data-${string}`, string | boolean | undefined>) {
  const { trail, nameOf } = useContext(TrailContext);
  const first = usePlaceTitle();
  // Opened by its address, a screen has no timer under it; it still leads there.
  const levels: (Step | null)[] = [...trail.steps].reverse();
  if (trail.steps[0]?.route !== TIMER) levels.push(null);
  const timer: Step = { route: TIMER, at: 0 };
  const below = levels[0] ?? timer;
  const names = levels.map((step, i) =>
    i === 0 && children ? children : nameOf(step ?? timer),
  );
  const [open, setOpen] = useState<{
    left: number;
    top: number;
    /** Opened by a finger that may still slide to a level. */
    touched: boolean;
  } | null>(null);
  const place = useRef<HTMLElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const held = useRef(false);

  const show = (touched: boolean) => {
    const box = place.current?.getBoundingClientRect();
    if (!box) return;
    haptic("lift");
    setOpen({ left: Math.max(8, box.left), top: box.bottom, touched });
  };
  const close = (focus = true) => {
    setOpen(null);
    if (focus) place.current?.focus({ preventScroll: true });
  };
  const choose = (index: number, touched: boolean) => {
    const step = levels[index];
    if (step === undefined) return;
    haptic("toggle");
    setOpen(null);
    wayBackTo(step, touched);
  };
  const latest = useRef({ choose, show });
  latest.current = { choose, show };

  // A finger or a mouse held on it; then the same finger over the levels.
  const press = (down: ReactPointerEvent) => {
    held.current = false;
    if (!down.isPrimary || down.button !== 0) return;
    const { pointerId, clientX, clientY, pointerType } = down;
    const touched = pointerType !== "mouse";
    let opened = false;
    let over: HTMLElement | null = null;
    const at = (event: PointerEvent) =>
      document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>('[data-menu="levels"] [role="menuitem"]') ??
      null;
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      if (!opened) {
        if (
          Math.hypot(event.clientX - clientX, event.clientY - clientY) >
          STRAY_PX
        )
          off();
        return;
      }
      const next = at(event);
      if (next === over) return;
      over?.removeAttribute("data-under");
      over = next;
      over?.setAttribute("data-under", "");
      if (over) haptic("step");
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      off();
      const item = opened ? at(event) : null;
      if (item) latest.current.choose(Number(item.dataset.level), touched);
    };
    const off = () => {
      clearTimeout(hold);
      over?.removeAttribute("data-under");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", off);
    };
    const hold = setTimeout(() => {
      opened = true;
      held.current = true;
      latest.current.show(touched);
    }, HOLD_MS);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", off);
  };

  useLayoutEffect(() => {
    if (!open) return;
    if (!open.touched)
      menu.current
        ?.querySelector<HTMLElement>('[role="menuitem"]')
        ?.focus({ preventScroll: true });
    const away = (down: PointerEvent) => {
      if (down.target instanceof Node && menu.current?.contains(down.target))
        return;
      down.preventDefault();
      down.stopPropagation();
      // The press that closes the menu does nothing else.
      const swallow = (click: Event) => {
        click.preventDefault();
        click.stopPropagation();
      };
      document.addEventListener("click", swallow, {
        capture: true,
        once: true,
      });
      setTimeout(
        () => document.removeEventListener("click", swallow, true),
        600,
      );
      setOpen(null);
    };
    // Before the screen's own Escape, which would leave it.
    const key = (event: KeyboardEvent) => {
      if (menu.current?.contains(event.target as Node)) return;
      event.stopImmediatePropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(null);
      } else moveInMenu(menu.current, event);
    };
    const shut = () => setOpen(null);
    const letGo = holdToAnchor(() => place.current, {
      moved: () => {
        const box = place.current?.getBoundingClientRect();
        if (box)
          setOpen(
            (now) =>
              now && { ...now, left: Math.max(8, box.left), top: box.bottom },
          );
      },
      gone: shut,
    });
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", shut);
    window.addEventListener("popstate", shut);
    return () => {
      letGo();
      document.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", shut);
      window.removeEventListener("popstate", shut);
    };
  }, [open]);

  const keys = (key: ReactKeyboardEvent<HTMLDivElement>) => {
    if (moveInMenu(menu.current, key)) return;
    if (key.key === "Escape" || key.key === "Tab") {
      key.preventDefault();
      close();
    }
    key.stopPropagation();
    key.nativeEvent.stopImmediatePropagation();
  };

  if (first && !always) return null;
  return (
    <>
      <Back
        {...rest}
        {...(count && !children
          ? { "aria-label": count.read, count: count.shown }
          : {})}
        ref={place}
        href={below.route}
        data-back=""
        aria-haspopup="menu"
        aria-expanded={open !== null}
        draggable={false}
        onPointerDown={press}
        onClickCapture={(click) => {
          // The release that ends a hold is not a press of the link.
          if (!held.current) return;
          held.current = false;
          click.preventDefault();
          click.stopPropagation();
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          if (!open) show(false);
        }}
      >
        {names[0]}
      </Back>
      {open &&
        createPortal(
          <div
            ref={menu}
            data-part="pop-menu"
            data-menu="levels"
            data-side="below-start"
            data-no-timer=""
            role="menu"
            tabIndex={-1}
            style={{ left: open.left, top: open.top }}
            onKeyDown={keys}
            onContextMenu={(event) => event.preventDefault()}
          >
            {levels.map((step, i) => (
              <button
                key={step?.at ?? "timer"}
                type="button"
                role="menuitem"
                data-level={i}
                onClick={(click) => choose(i, open.touched && click.detail > 0)}
              >
                {names[i]}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

/**
 * Escape goes the way the screen's way back goes. Out of a long text it leaves the field
 * first, so that a slip of the hand does not cost what was written there. Not while
 * `off`: a seat in a match is not left by a key.
 */
export function useEscapeBack(off = false) {
  useLayoutEffect(() => {
    if (off) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.repeat)
        return;
      // An open dialog closes itself.
      if (document.querySelector("dialog[open]")) return;
      if (event.target instanceof HTMLTextAreaElement && event.target.value) {
        event.target.blur();
        return;
      }
      goBack();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [off]);
}
