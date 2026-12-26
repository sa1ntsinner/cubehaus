import { type RefObject, useEffect, useRef } from "react";

/**
 * Puts a picked mark away at a press beside it: a finger has no way to leave a chart, so
 * what it picked would stay for good. Only while something is picked. A press in a window
 * over the page (the solves the mark opened) is not beside it.
 */
export function usePressOutside(
  ref: RefObject<Element | null>,
  picked: boolean,
  clear: () => void,
) {
  const act = useRef(clear);
  act.current = clear;
  useEffect(() => {
    if (!picked) return;
    const press = (event: PointerEvent) => {
      const mark = ref.current;
      const target = event.target;
      if (!mark || !(target instanceof Element) || mark.contains(target))
        return;
      const over = target.closest("dialog");
      if (over && !over.contains(mark)) return;
      act.current();
    };
    window.addEventListener("pointerdown", press, true);
    return () => window.removeEventListener("pointerdown", press, true);
  }, [ref, picked]);
}
