import { isInteractive, isTyping } from "./target";

/**
 * How far a press must stand from the nearest control, or from anything else that is not
 * the timer's, to count as one on empty ground. A pointer that comes down just beside DNF
 * or a scramble's letters missed them; it did not mean to start an attempt.
 */
export const MISS_PX = 24;

const AROUND = [MISS_PX / 3, (MISS_PX * 2) / 3, MISS_PX].flatMap((reach) =>
  Array.from({ length: 8 }, (_, step) => {
    const turn = (step * Math.PI) / 4;
    return [reach * Math.cos(turn), reach * Math.sin(turn)] as const;
  }),
);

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
  return !AROUND.some(([x, y]) =>
    isInteractive(
      page.elementFromPoint(pointer.clientX + x, pointer.clientY + y),
    ),
  );
}
