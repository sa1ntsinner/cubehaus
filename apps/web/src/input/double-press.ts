/** A finger's second tap this soon after the first belongs to it. */
const DOUBLE_MS = 400;
/** Farther than this from the first it is a press of its own, however soon. */
const DOUBLE_PX = 24;

/** Where and when a finger pressed; null for a mouse, whose own count says it. */
export type FingerPress = { at: number; x: number; y: number } | null;

type Press = {
  timeStamp: number;
  detail?: number;
  clientX: number;
  clientY: number;
};

export const pressOf = (press: Press, touch: boolean): FingerPress =>
  touch ? { at: press.timeStamp, x: press.clientX, y: press.clientY } : null;

/**
 * The second press of a double one: the plates change under the finger, and what stands
 * there by then was not what was meant. `anywhere` where no second tap counts at all.
 */
export const secondPress = (
  press: Press,
  first: FingerPress,
  anywhere = false,
): boolean =>
  (press.detail ?? 0) > 1 ||
  (first !== null &&
    press.timeStamp - first.at < DOUBLE_MS &&
    (anywhere ||
      Math.hypot(press.clientX - first.x, press.clientY - first.y) <=
        DOUBLE_PX));

/**
 * One press heard: whether it is a double one's second, and the press the next is measured
 * from. A refused tap counts too, so a finger drumming on one place does one step.
 */
export const hearPress = (
  press: Press,
  first: FingerPress,
  touch: boolean,
): { again: boolean; last: FingerPress } => ({
  again: secondPress(press, touch ? first : null),
  last: pressOf(press, touch),
});
