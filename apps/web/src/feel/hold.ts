import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { onAttempt, settled } from "../input/attempt";
import { haptic } from "./haptics";

/** As long as the press that opens the way back's levels (screens/WayBack.tsx). */
const HOLD_MS = 450;
/** A finger that strays this far is not holding. */
const STRAY_PX = 10;

/**
 * A control that does one more thing when it is held, or right-clicked: `run` once, felt
 * under the finger, and the press it ends with does nothing. Spread over the control.
 */
export function heldTo(run: () => void) {
  const go = () => {
    haptic("lift");
    run();
  };
  return {
    onPointerDown(down: ReactPointerEvent) {
      if (!down.isPrimary || down.button !== 0 || !settled()) return;
      const { clientX, clientY, pointerId } = down;
      const off = () => {
        clearTimeout(timer);
        overtaken();
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", off);
        window.removeEventListener("pointercancel", off);
      };
      const move = (event: PointerEvent) => {
        if (
          event.pointerId === pointerId &&
          Math.hypot(event.clientX - clientX, event.clientY - clientY) >
            STRAY_PX
        )
          off();
      };
      const overtaken = onAttempt(() => off());
      const timer = setTimeout(() => {
        off();
        // The finger lifts over the screen that has come: that is no press on it.
        const swallow = (click: Event) => {
          click.preventDefault();
          click.stopPropagation();
        };
        const lift = () => {
          window.removeEventListener("pointerup", lift, true);
          window.removeEventListener("pointercancel", lift, true);
          setTimeout(
            () => window.removeEventListener("click", swallow, true),
            50,
          );
        };
        window.addEventListener("click", swallow, true);
        window.addEventListener("pointerup", lift, true);
        window.addEventListener("pointercancel", lift, true);
        go();
      }, HOLD_MS);
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", off);
      window.addEventListener("pointercancel", off);
    },
    onContextMenu(event: ReactMouseEvent) {
      event.preventDefault();
      // A long press of a finger opens it by itself; a mouse asks with its other button.
      const { pointerType } = event.nativeEvent as PointerEvent;
      if (event.button === 2 && pointerType !== "touch") go();
    },
  };
}
