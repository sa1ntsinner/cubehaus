import type { PointerEvent } from "react";

/** Keep a stationary press on the control that moved out from under it. */
export function keepPressOnMovingControl(down: PointerEvent<HTMLElement>) {
  if (down.button !== 0 || !(down.target instanceof Element)) return;
  const control = down.target.closest<HTMLElement>(
    "button, a[href], [role='button']",
  );
  if (
    !control ||
    !down.currentTarget
      .getAnimations({ subtree: true })
      .some((animation) => animation.playState === "running")
  )
    return;

  const { clientX: x, clientY: y } = down;
  const click = (event: MouseEvent) => {
    document.removeEventListener("click", click, true);
    clearTimeout(stale);
    if (!control.isConnected || control.matches(":disabled")) return;
    if (event.target instanceof Node && control.contains(event.target)) return;
    const { clientX, clientY, altKey, ctrlKey, metaKey, shiftKey } = event;
    if (Math.hypot(clientX - x, clientY - y) > 10) return;
    event.preventDefault();
    event.stopPropagation();
    control.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
        altKey,
        ctrlKey,
        metaKey,
        shiftKey,
      }),
    );
  };
  document.addEventListener("click", click, true);
  const stale = setTimeout(
    () => document.removeEventListener("click", click, true),
    2000,
  );
}
