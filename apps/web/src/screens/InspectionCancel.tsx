import { type PointerEvent, useRef, useState } from "react";
import { haptic } from "../feel/haptics";
import { createCancelTap } from "../input/cancel-tap";

/**
 * Inspection's way out on a touch screen: a capsule centred at the foot (DESIGN.md section 7).
 * It stays mounted while `shown` is false, so it leaves with the screen's own fade.
 *
 * A finger on it holds the timer as anywhere else (input/touch.ts takes it); it is a tap
 * only when it lets go on the button before the hold has armed (input/cancel-tap.ts).
 * `holdMs` is the hold time the timer itself uses for this attempt.
 */
export function InspectionCancel({
  label,
  onCancel,
  holdMs,
  shown = true,
}: {
  label: string;
  onCancel(): void;
  holdMs: number;
  shown?: boolean;
}) {
  const [tap] = useState(createCancelTap);
  // A touch answered on its release also makes a click; that click is the same press.
  const answeredAt = useRef(-Infinity);
  const act = () => {
    haptic("toggle");
    onCancel();
  };
  const finger = (event: PointerEvent) =>
    event.pointerType === "touch" || event.pointerType === "pen";
  // Read only while the contact may still be a tap: a layout read per move otherwise.
  const inside = (event: PointerEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    const { clientX: x, clientY: y } = event;
    return () => {
      const { left, right, top, bottom } = button.getBoundingClientRect();
      return x >= left && x <= right && y >= top && y <= bottom;
    };
  };
  return (
    <button
      type="button"
      data-action="inspection-cancel"
      data-look="capsule"
      data-no-timer
      data-attempt-control=""
      data-shown={shown || undefined}
      aria-hidden={shown ? undefined : true}
      tabIndex={shown ? undefined : -1}
      onPointerDown={(event) => {
        if (tap.down(event))
          event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => tap.move(event, inside(event))}
      onPointerUp={(event) => {
        // A second finger does not generate a click while the first holds the timer.
        if (!finger(event)) return;
        answeredAt.current = event.timeStamp;
        const button = event.currentTarget;
        const within = inside(event);
        if (
          tap.up(
            event,
            holdMs,
            () => button.hasPointerCapture(event.pointerId) && within(),
          )
        )
          act();
      }}
      onPointerCancel={(event) => tap.end(event)}
      onClick={(event) => {
        if (event.timeStamp - answeredAt.current < 1000) return;
        act();
      }}
    >
      {label}
    </button>
  );
}
