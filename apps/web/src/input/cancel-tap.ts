/**
 * Inspection's Cancel under a finger (DESIGN.md section 7, 2026-11-27, owner). The capsule
 * stands where a resting thumb lands, so a finger on it holds the timer as anywhere else
 * on the stage (input/touch.ts) and is a tap on the button only until that hold has armed:
 * let go on the button before then and inspection is cancelled; held until armed, the
 * contact is the timer's and its release starts the solve. Both are judged on the same two
 * timestamps with the same hold time, so a release is always exactly one of the two.
 *
 * A finger that leaves the button before the hold has armed is no longer a tap, coming
 * back or not: it is a hold like any other, and letting go early cancels nothing. A finger
 * that comes down while another is on the glass is never a tap: the other one is holding
 * the timer, and the capsule leaves with the rest of the screen once that hold arms.
 */
export interface CancelPointer {
  pointerId: number;
  pointerType: string;
  timeStamp: number;
  isPrimary: boolean;
  button: number;
}

export interface CancelTap {
  /** A contact came down on the button: whether it may be a tap (capture it then). */
  down(pointer: CancelPointer): boolean;
  /** The contact moved; `inside` is read only while it may still be a tap. */
  move(pointer: Pick<CancelPointer, "pointerId">, inside: () => boolean): void;
  /** The contact let go: whether that cancels inspection. */
  up(
    pointer: Pick<CancelPointer, "pointerId" | "timeStamp">,
    holdMs: number,
    inside: () => boolean,
  ): boolean;
  /** The system took the contact (pointercancel): it is no tap. */
  end(pointer: Pick<CancelPointer, "pointerId">): void;
}

export function createCancelTap(): CancelTap {
  let tap: { id: number; at: number } | null = null;
  return {
    down(pointer) {
      if (
        pointer.button !== 0 ||
        (pointer.pointerType !== "touch" && pointer.pointerType !== "pen")
      )
        return false;
      if (!pointer.isPrimary) return false;
      tap = { id: pointer.pointerId, at: pointer.timeStamp };
      return true;
    },
    move(pointer, inside) {
      if (tap?.id === pointer.pointerId && !inside()) tap = null;
    },
    up(pointer, holdMs, inside) {
      if (tap?.id !== pointer.pointerId) return false;
      const { at } = tap;
      tap = null;
      // At a hold time of 0 the capsule never times (input/touch.ts): any tap cancels.
      return (holdMs <= 0 || pointer.timeStamp - at < holdMs) && inside();
    },
    end(pointer) {
      if (tap?.id === pointer.pointerId) tap = null;
    },
  };
}
