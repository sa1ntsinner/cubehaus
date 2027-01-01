import {
  type PointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";

/** How long a finger's next tap still belongs to the arrow it has just pressed. */
const TAP_MS = 1000;

/**
 * The arrow at the end of a scramble's line moves with the line: the next scramble is
 * shorter or longer, and a pointer that had not moved missed it at the second press, about
 * every other time on a computer. So the place that was pressed goes on being that arrow,
 * unseen, until the pointer leaves it: a part inside the button (`step-hold`) lies there.
 * What is drawn stays where the line puts it.
 */
export function useStepHold(line: RefObject<HTMLElement | null>) {
  const held = useRef<{ button: HTMLElement; at: DOMRect } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const place = useCallback(() => {
    if (!held.current) return;
    const { button, at } = held.current;
    const hold = button.querySelector<HTMLElement>('[data-part="step-hold"]');
    if (!hold) return;
    const now = button.getBoundingClientRect();
    hold.hidden = now.width === 0;
    hold.style.left = `${at.left - now.left}px`;
    hold.style.top = `${at.top - now.top}px`;
    hold.style.width = `${at.width}px`;
    hold.style.height = `${at.height}px`;
  }, []);

  const release = useCallback(() => {
    clearTimeout(timer.current);
    const hold = held.current?.button.querySelector<HTMLElement>(
      '[data-part="step-hold"]',
    );
    if (hold) hold.hidden = true;
    held.current = null;
  }, []);
  useEffect(() => release, [release]);

  // Before the frame is painted, so the pointer never finds itself off the arrow: after each
  // drawing, and as the line takes another size by itself.
  useLayoutEffect(place);
  useLayoutEffect(() => {
    if (!line.current) return;
    const resize = new ResizeObserver(place);
    resize.observe(line.current);
    return () => resize.disconnect();
  }, [line, place]);

  return {
    onPointerDown(press: PointerEvent<HTMLElement>) {
      const button = press.currentTarget;
      const again = held.current?.button === button && press.target !== button;
      if (!again) {
        release();
        held.current = { button, at: button.getBoundingClientRect() };
      }
      clearTimeout(timer.current);
      if (press.pointerType !== "mouse")
        timer.current = setTimeout(release, TAP_MS);
    },
    // A finger leaves with every tap.
    onPointerLeave(leave: PointerEvent<HTMLElement>) {
      if (leave.pointerType === "mouse") release();
    },
  };
}
