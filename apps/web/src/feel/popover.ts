/**
 * A popover that grows out of the control that opened it and goes back into it (DESIGN.md
 * section 10, the sessions over the dock, 2026-12-07). With a pointer on a wide screen the
 * session switch stands over the timer above the session plate, its middle on the plate's,
 * instead of covering the screen. It opens on the snappy spring from 0.94 of its size and
 * a little lower, its transform origin on the plate's middle, and leaves the same way in
 * a shorter time. Either can be cut short: a close mid-opening leaves from wherever the
 * opening had got to. Reduced motion: a plain fade.
 *
 * The motion runs on the Web Animations API, started in the same frame as the dialog
 * opens and held at its last frame until the dialog is gone, so no frame shows it
 * unplaced, whole before it grows, or back again after it has left.
 */
import { reducedMotion, SPRINGS, springCurve } from "./spring";

/** The room kept between the popover and the plate, and to the window's edges. */
const GAP = 10;
const EDGE = 16;

/** Whether a screen gets the popover: a pointer that hovers, on a wide window. */
export function popoverScreen(): boolean {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(hover: hover) and (pointer: fine) and (min-width: 700px)")
      .matches
  );
}

/**
 * Places the dialog over the anchor: its middle on the anchor's (kept inside the window),
 * so it covers the time the anchor stands under, its foot `GAP` above the anchor's top, its height what the window leaves above.
 * Marks it `data-anchored`; the look is the sheet's (design/grid.css).
 */
export function anchorPopover(
  dialog: HTMLElement,
  anchor: HTMLElement,
  width: number,
): void {
  const box = anchor.getBoundingClientRect();
  const room = window.innerWidth;
  const shown = Math.min(width, room - 2 * EDGE);
  const middle = box.left + box.width / 2 - shown / 2;
  const left = Math.max(EDGE, Math.min(middle, room - EDGE - shown));
  const bottom = window.innerHeight - box.top + GAP;
  dialog.style.setProperty("--pop-left", `${left}px`);
  dialog.style.setProperty("--pop-bottom", `${bottom}px`);
  dialog.style.setProperty("--pop-width", `${shown}px`);
  dialog.style.setProperty(
    "--pop-origin",
    `${box.left + box.width / 2 - left}px calc(100% + ${GAP}px)`,
  );
  dialog.setAttribute("data-anchored", "");
}

const motions = new WeakMap<HTMLElement, Animation>();

function frames(reduce: boolean): Keyframe[] {
  return reduce
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [
        { opacity: 0, transform: "translateY(8px) scale(0.94)" },
        { opacity: 1, transform: "none" },
      ];
}

/** The leave still playing: a popover opened again ends it at once. */
let leaving: { skipTransition?(): void } | null = null;

/** Grows the popover out of its anchor. Call in the frame it opens, before paint. */
export function growPopover(dialog: HTMLElement): void {
  leaving?.skipTransition?.();
  leaving = null;
  const reduce = reducedMotion();
  const curve = springCurve(SPRINGS.snappy);
  const motion = dialog.animate(frames(reduce), {
    duration: reduce ? 120 : curve.duration,
    easing: reduce ? "ease" : curve.easing,
    fill: "both",
  });
  motions.set(dialog, motion);
  // Once it stands, it holds no animation: a transform left on it would make every
  // fixed part inside it (a dragged card) place itself from the popover.
  motion.finished.then(
    () => {
      if (motions.get(dialog) === motion) {
        motion.cancel();
        motions.delete(dialog);
      }
    },
    () => {},
  );
}

type TransitionDocument = Document & {
  startViewTransition?(update: () => void): {
    finished: Promise<void>;
    ready?: Promise<void>;
    skipTransition?(): void;
  };
};

/**
 * Sends the popover back into its anchor and calls `then` (which must close it
 * synchronously, flushSync) at once: the switch is closed from that moment, the keys are
 * the timer's and S opens it again. What goes back into the plate is the browser's
 * picture of it (a view transition, design/grid.css), from wherever it stood, mid-opening
 * too. Without view transitions, or not anchored, it closes at once.
 */
export function leavePopover(dialog: HTMLElement, then: () => void): void {
  const doc = document as TransitionDocument;
  const start = doc.startViewTransition;
  if (!dialog.hasAttribute("data-anchored") || !start) {
    then();
    return;
  }
  // Mid-opening: it stays as it is seen now, and leaves from there.
  const opening = motions.get(dialog);
  if (opening) {
    // Held by hand, not commitStyles(): WebKit writes that as a style attribute, which
    // the page's Content-Security-Policy refuses.
    const seen = getComputedStyle(dialog);
    const { opacity, transform } = seen;
    opening.cancel();
    motions.delete(dialog);
    dialog.style.setProperty("opacity", opacity);
    dialog.style.setProperty("transform", transform);
  }
  const box = dialog.getBoundingClientRect();
  const origin = `${
    getComputedStyle(dialog).getPropertyValue("--pop-origin").split(" ")[0] ||
    `${box.width / 2}px`
  } ${box.height + GAP}px`;
  const reduce = reducedMotion();
  dialog.style.setProperty("view-transition-name", "switch-pop");
  const transition = start.call(doc, then);
  leaving = transition;
  const root = document.documentElement;
  // The motion is set on the transition's pictures from here, not in a stylesheet: the
  // page's own picture fades in the same time, and a click goes through to the page.
  void transition.ready
    ?.then(() => {
      const timing = {
        duration: reduce ? 100 : 170,
        easing: "cubic-bezier(0.4, 0, 1, 1)",
        fill: "forwards" as const,
      };
      root.animate(
        reduce
          ? [{ opacity: 1 }, { opacity: 0 }]
          : [
              { opacity: 1, transform: "none", transformOrigin: origin },
              {
                opacity: 0,
                transform: "translateY(8px) scale(0.94)",
                transformOrigin: origin,
              },
            ],
        { ...timing, pseudoElement: "::view-transition-old(switch-pop)" },
      );
      root.animate([{ opacity: 1 }, { opacity: 0 }], {
        ...timing,
        pseudoElement: "::view-transition-old(root)",
      });
      root.animate([{ opacity: 0 }, { opacity: 1 }], {
        ...timing,
        pseudoElement: "::view-transition-new(root)",
      });
      root.animate([{ pointerEvents: "none" }, { pointerEvents: "none" }], {
        ...timing,
        pseudoElement: "::view-transition",
      });
    })
    .catch(() => {});
  void transition.finished
    .catch(() => {})
    .finally(() => {
      if (leaving === transition) leaving = null;
    });
}
