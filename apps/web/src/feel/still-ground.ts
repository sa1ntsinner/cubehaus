/**
 * A tap right after a flick over ground that does not scroll.
 *
 * Where `touch-action` keeps the page still (the timer, a drill that all fits),
 * Chromium still turns a quick drag into a fling of its own, one that moves nothing. Until
 * that fling has died down, up to half a second, it takes the next touch for the one that
 * stops a moving page: the control under it gets its pointer events and no click. On a
 * phone a flick over the drill followed by a tap on Start did nothing.
 *
 * A move that the page takes for itself makes no fling. So a finger that comes down on
 * such ground and sets off has its moves taken, for that one touch and only there: a
 * listener that may hold a move back slows every scroll it lies on. Safari and the iPhone
 * app click such a tap as they are, and keep their moves untouched.
 */

/** Shorter than this a move may still be a tap, which keeps its click. */
const DRAG_PX = 12;
/** As near the left edge as feel/screens.ts listens. */
const EDGE_PX = 24;

/** Whether nothing pans under a finger here: `touch-action` counts up to the nearest scroller. */
function isStill(from: Element): boolean {
  for (let node: Element | null = from; node; node = node.parentElement) {
    const { touchAction, overflowX, overflowY } = getComputedStyle(node);
    if (touchAction === "none") return true;
    if (/auto|scroll/.test(`${overflowX} ${overflowY}`)) return false;
  }
  return false;
}

export function installStillGround(doc: Document): void {
  // Safari can zoom despite touch-action. Leave individual touches to the app.
  const preventZoom = (event: Event) => event.preventDefault();
  for (const type of ["gesturestart", "gesturechange"])
    doc.addEventListener(type, preventZoom, { capture: true, passive: false });
  if ("GestureEvent" in globalThis) return;
  doc.addEventListener(
    "touchstart",
    (event) => {
      const ground = event.target;
      const start = event.changedTouches[0];
      // A slider is moved by the browser itself, from these same moves.
      if (
        !(ground instanceof Element) ||
        !start ||
        event.touches.length !== 1 ||
        // From the left edge the finger may take the whole screen (feel/screens.ts), which
        // takes its moves itself.
        (start.clientX <= EDGE_PX &&
          ground.closest('[data-part="screen-layer"]')) ||
        ground.closest("input, textarea, select") ||
        !isStill(ground)
      )
        return;
      const move = (moved: Event) => {
        const touch = (moved as TouchEvent).touches[0];
        if (
          (moved as TouchEvent).touches.length === 1 &&
          touch &&
          moved.cancelable &&
          Math.hypot(
            touch.clientX - start.clientX,
            touch.clientY - start.clientY,
          ) >= DRAG_PX
        )
          moved.preventDefault();
      };
      const end = () => {
        ground.removeEventListener("touchmove", move);
        ground.removeEventListener("touchend", end);
        ground.removeEventListener("touchcancel", end);
      };
      ground.addEventListener("touchmove", move, { passive: false });
      ground.addEventListener("touchend", end);
      ground.addEventListener("touchcancel", end);
    },
    { capture: true, passive: true },
  );
}
