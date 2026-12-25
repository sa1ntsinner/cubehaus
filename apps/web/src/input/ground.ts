import { isInteractive, isTyping } from "./target";

/**
 * How far a press must stand from the nearest control, or from anything else that is not
 * the timer's, to count as one on empty ground. A pointer that comes down just beside DNF
 * or a scramble's letters missed them; it did not mean to start an attempt.
 */
export const MISS_PX = 24;

/** Everything a press may be meant for, as `isInteractive` knows it. */
const CONTROLS =
  "button, a, input, textarea, select, [contenteditable], [data-no-timer]";

/**
 * Whether a control's nearest point is within reach of the press, and is the control's: one
 * that is hidden, covered or lets presses through is not in the way. Read only as a press
 * comes down at rest, never while the time runs.
 */
function besideControl(page: Document, x: number, y: number): boolean {
  for (const control of page.querySelectorAll(CONTROLS)) {
    const { left, top, right, bottom } = control.getBoundingClientRect();
    if (right - left < 1 || bottom - top < 1) continue;
    const near = {
      x: Math.min(Math.max(x, left), right),
      y: Math.min(Math.max(y, top), bottom),
    };
    if (Math.hypot(near.x - x, near.y - y) > MISS_PX) continue;
    // Inside its edge, and inside a rounded corner.
    const inset = Math.min(8, (right - left) / 2, (bottom - top) / 2);
    const there = page.elementFromPoint(
      Math.min(Math.max(near.x, left + inset), right - inset),
      Math.min(Math.max(near.y, top + inset), bottom - inset),
    );
    if (there && control.contains(there) && isInteractive(there)) return true;
  }
  return false;
}

/**
 * Whether a mouse or trackpad press at rest is on the timer's own empty ground, where it
 * holds as a finger does. `ground` finds the stage's elements themselves: what stands on
 * them (a line of text, a column, a plate) is not ground, whether it answers a press or
 * not. A press that only leaves a field or lets go of selected text does that alone.
 */
export function onGround(pointer: PointerEvent, ground: string): boolean {
  const target = pointer.target as Element | null;
  if (!target?.matches?.(ground)) return false;
  const page = target.ownerDocument;
  const active = page.activeElement;
  if (active?.tagName !== "SELECT" && isTyping(active)) return false;
  const selection = page.getSelection();
  if (selection?.type === "Range") {
    // The ground takes no selection of its own, so the browser may keep the old one.
    selection.removeAllRanges();
    return false;
  }
  return !besideControl(page, pointer.clientX, pointer.clientY);
}

/** This far over and under the time a finger still means the time. */
const ROW_PX = 16;

/**
 * Whether a finger on the stage is on the time's row, by where the time stands at rest: one
 * still springing back from a swipe is up to 80 px from there, and the next swipe begins
 * where the time belongs, not where it is drawn. The stage is the time's offset parent.
 */
export function onTimeRow(
  stage: Pick<HTMLElement, "getBoundingClientRect">,
  time: Pick<HTMLElement, "offsetTop" | "offsetHeight">,
  y: number,
): boolean {
  const top = stage.getBoundingClientRect().top + time.offsetTop;
  return y >= top - ROW_PX && y <= top + time.offsetHeight + ROW_PX;
}
