import {
  type GestureId,
  type HintMemory,
  nextHint,
  readHints,
  shownHint,
  usedGesture,
  writeHints,
} from "../gesture-hints";
import { deviceStorage } from "./touch-screen";

/** This device's gesture memory, read once per page and written on each change. */
let memory: HintMemory | null = null;

function current(): HintMemory {
  memory ??= readHints(deviceStorage());
  return memory;
}

function keep(next: HintMemory) {
  if (next === memory) return;
  memory = next;
  writeHints(deviceStorage(), next);
}

/** A gesture was used: its hint is not shown again. */
export function learnGesture(id: GestureId): void {
  keep(usedGesture(current(), id));
}

/** The hint to show now, if any, counted as shown. */
export function takeHint(
  available: readonly GestureId[],
  solvesSinceHint: number,
): GestureId | null {
  const id = nextHint(current(), available, solvesSinceHint);
  if (id) keep(shownHint(current(), id));
  return id;
}

/** How far each gesture's place goes when it shows the way. */
const NUDGE: Record<string, string> = {
  left: "-12px 0px",
  right: "12px 0px",
  up: "0px -12px",
  down: "0px 10px",
};
const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";

/**
 * A gesture's place shows the way once: a few pixels and back. A Web Animation, not a
 * CSS one: the timer's own `animation` rules (the hold's rising ink) would replace a CSS
 * nudge mid-way and drop the part back in one frame.
 */
export function nudge(part: Element | null | undefined, direction: string) {
  const by = NUDGE[direction];
  if (
    !part ||
    !by ||
    typeof part.animate !== "function" ||
    (typeof matchMedia === "function" &&
      matchMedia("(prefers-reduced-motion: reduce)").matches)
  )
    return () => {};
  part.setAttribute("data-nudge", direction);
  const move = part.animate(
    [
      { translate: "0px", easing: EASE },
      { translate: by, offset: 0.35, easing: EASE },
      { translate: "0px" },
    ],
    { duration: 900 },
  );
  move.id = "nudge";
  const done = () => part.removeAttribute("data-nudge");
  move.finished.then(done, done);
  return () => {
    if (move.playState !== "running") return done();
    // Cut short (a hold began, the hint went): back from where it stands, as everything
    // comes back (DESIGN.md section 15, 140 ms), never in one frame. This runs after the
    // timer's phase has changed, so the start waits for nothing.
    const at = getComputedStyle(part).translate;
    move.cancel();
    if (at && at !== "none")
      part.animate([{ translate: at }, { translate: "0px" }], {
        duration: 140,
        easing: "ease",
      });
  };
}
