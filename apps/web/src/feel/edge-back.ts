/**
 * A window that covers the whole screen and has a way back (the drill's results) behaves
 * as a screen of its own does on a touch screen (feel/screens.ts, DESIGN.md section 15a):
 * it comes in from the right on the sheet spring, and a finger from the left edge takes it
 * back off, one to one. Let go, a flick decides: carried past half the width (or thrown)
 * it leaves at the finger's speed and closes; short, it springs home. Its way back sends
 * it off along the same path. A pointer's screen, keys and reduced motion change at once.
 *
 * Pointer events, not touch events: the window scrolls up and down (`touch-action: pan-y`
 * in input/behavior.css), so a sideways move stays the page's to read.
 */
import { useCallback, useLayoutEffect, useRef } from "react";
import { haptic } from "./haptics";
import { projection, reducedMotion, SPRINGS, springCurve } from "./spring";

/** How near the left edge a finger must land to take the window. */
const EDGE_PX = 24;
const CLAIM_PX = 10;
/** The share of the width a flick must be heading past to go back. */
const BACK_SHARE = 0.5;
/** A flick this fast goes back from anywhere (px per ms, rightward). */
const BACK_SPEED = 0.5;

const coarse = () =>
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** Whether the window moves: a touch screen that has not asked for less motion. */
const moves = () => coarse() && !reducedMotion();

function standing(element: HTMLElement): number {
  const value = getComputedStyle(element).translate;
  if (!value || value === "none") return 0;
  const x = value.split(" ")[0] ?? "0";
  if (x.endsWith("%"))
    return (Number.parseFloat(x) / 100) * element.getBoundingClientRect().width;
  return Number.parseFloat(x) || 0;
}

/** Moves the window from `from` to `to` px on the sheet spring, starting at `speed` px/ms. */
function settle(
  element: HTMLElement,
  from: number,
  to: number,
  speed: number,
): Promise<void> {
  for (const running of element.getAnimations()) running.cancel();
  element.style.translate = to === 0 ? "" : `${to}px 0`;
  if (Math.abs(to - from) < 1) return Promise.resolve();
  const curve = springCurve({
    ...SPRINGS.sheet,
    velocity: (speed * 1000) / (to - from),
  });
  return element
    .animate([{ translate: `${from}px 0` }, { translate: `${to}px 0` }], {
      duration: curve.duration,
      easing: curve.easing,
    })
    .finished.then(
      () => {},
      () => Promise.reject(new Error("caught")),
    );
}

function rubber(over: number, size: number): number {
  const c = 0.55;
  return (over * size * c) / (size + c * over);
}

/**
 * The behaviour for a full-screen dialog: give it `ref`, and close it with `back()`
 * (its way back), which slides it off first where windows move.
 */
export function useEdgeBack<T extends HTMLElement>(onBack: () => void) {
  const ref = useRef<T>(null);
  const backed = useRef(onBack);
  backed.current = onBack;
  const gone = useRef(false);

  const leave = useCallback((from: number, speed: number) => {
    const element = ref.current;
    if (gone.current) return;
    gone.current = true;
    if (!element || !moves()) {
      backed.current();
      return;
    }
    element.style.pointerEvents = "none";
    const width = element.getBoundingClientRect().width || innerWidth;
    const done = () => backed.current();
    settle(element, from, width, Math.max(speed, 0)).then(done, done);
  }, []);

  /** The way back: off to the right where windows move, at once elsewhere. */
  const back = useCallback(() => {
    const element = ref.current;
    leave(element ? standing(element) : 0, 0);
  }, [leave]);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    // A dialog opens as a modal one, so the page behind takes no keys and no finger.
    if (element instanceof HTMLDialogElement && !element.open)
      element.showModal();
    // The keys are the window's from the start, and no control is ringed until Tab. The
    // window itself takes the focus: iOS scrolled a focused box inside it to the top of
    // the screen, under the status bar, past the way back and the title (2026-12-05).
    if (!element.hasAttribute("tabindex")) element.tabIndex = -1;
    element.focus({ preventScroll: true });
    element.scrollTop = 0;
    // Pushed in from the right, as a screen is.
    if (moves()) {
      element.dataset.push = "";
      const width = element.getBoundingClientRect().width || innerWidth;
      void settle(element, width, 0, 0).catch(() => {});
    }
    let take: {
      id: number;
      x: number;
      y: number;
      from: number;
      width: number;
      claimed: boolean;
      armed: boolean;
      history: { x: number; t: number }[];
    } | null = null;

    const down = (event: PointerEvent) => {
      if (event.pointerType !== "touch" || !event.isPrimary || gone.current)
        return;
      const inset =
        Number.parseFloat(getComputedStyle(element).paddingLeft) || 0;
      // The edge band, or the safe area's own margin where the screen is notched sideways.
      if (event.clientX > Math.max(EDGE_PX, Math.min(inset, 48))) return;
      take = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        from: standing(element),
        width: element.getBoundingClientRect().width || innerWidth,
        claimed: false,
        armed: false,
        history: [],
      };
    };
    const move = (event: PointerEvent) => {
      const current = take;
      if (!current || event.pointerId !== current.id) return;
      const dx = event.clientX - current.x;
      const dy = event.clientY - current.y;
      if (!current.claimed) {
        if (Math.abs(dy) > CLAIM_PX || dx < -CLAIM_PX) {
          take = null;
          return;
        }
        if (dx < CLAIM_PX || dx < Math.abs(dy)) return;
        current.claimed = true;
        for (const running of element.getAnimations()) running.cancel();
        element.setPointerCapture?.(event.pointerId);
        element.dataset.moving = "";
      }
      event.preventDefault();
      const raw = current.from + dx;
      const x = raw < 0 ? -rubber(-raw, current.width) : raw;
      element.style.translate = `${x}px 0`;
      current.history.push({ x: raw, t: performance.now() });
      if (current.history.length > 6) current.history.shift();
      const armed = x > current.width * BACK_SHARE;
      if (armed !== current.armed) {
        current.armed = armed;
        if (armed) haptic("detent");
      }
    };
    const speedOf = (history: { x: number; t: number }[]) => {
      const last = history[history.length - 1];
      if (!last || performance.now() - last.t > 80) return 0;
      const first = history.find(({ t }) => last.t - t <= 80) ?? last;
      const span = last.t - first.t;
      return span > 0 ? (last.x - first.x) / span : 0;
    };
    const up = (event: PointerEvent) => {
      const current = take;
      if (!current || event.pointerId !== current.id) return;
      take = null;
      if (!current.claimed) return;
      delete element.dataset.moving;
      // The press that follows a drag is no tap on what the finger let go over.
      const swallow = (click: Event) => {
        click.preventDefault();
        click.stopPropagation();
      };
      element.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(
        () => element.removeEventListener("click", swallow, { capture: true }),
        400,
      );
      const x = standing(element);
      const cancelled = event.type === "pointercancel";
      const speed = cancelled ? 0 : speedOf(current.history);
      const heading = x + projection(speed, 0.99);
      if (
        !cancelled &&
        speed > -0.1 &&
        (heading > current.width * BACK_SHARE || speed > BACK_SPEED)
      ) {
        leave(x, speed);
        return;
      }
      void settle(element, x, 0, Math.min(speed, 0)).catch(() => {});
    };
    element.addEventListener("pointerdown", down);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", up);
    return () => {
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
    };
  }, [leave]);

  return { ref, back };
}
