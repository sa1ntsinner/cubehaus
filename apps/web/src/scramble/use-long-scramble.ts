import { type RefObject, useLayoutEffect, useState } from "react";
import { lineCount, readFromLines } from "./reading";

/**
 * Whether a scramble on show stands on six lines or more, five on a screen wider than tall
 * (DESIGN.md section 18a): the lines are counted as they stand, on this screen in this size, not by puzzle, and again
 * whenever the line's box changes size. Only the moves are counted, so a glyph placed by
 * the line does not count towards its own reason to be there.
 */
export function useLongScramble(
  line: RefObject<HTMLElement | null>,
  scramble: string | null,
): boolean {
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const element = line.current;
    if (!element || scramble === null) {
      setLong(false);
      return;
    }
    const count = () =>
      setLong(
        lineCount(
          [
            ...element.querySelectorAll(
              ':scope > [data-part="scramble-moves"] [data-n]',
            ),
          ].map((move) => move.getBoundingClientRect().top),
        ) >= readFromLines(innerHeight > innerWidth),
      );
    count();
    const watch = new ResizeObserver(count);
    watch.observe(element);
    return () => watch.disconnect();
  }, [line, scramble]);
  return long;
}
