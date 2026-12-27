import { useEffect, useRef, useState } from "react";

type Coming<T> = { task: T; after: number; by: readonly unknown[] };
const same = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((each, i) => Object.is(each, b[i]));

/**
 * The task after this one, drawn while its result still stands (`wanted`: on a smart cube
 * alone), so that the cube is led to it with nothing pressed (DESIGN.md section 14c). One
 * drawn by other choices than those in force (`by`) is not used.
 */
export function useComing<T>(
  wanted: boolean,
  round: number,
  by: readonly unknown[],
  draw: () => Promise<T>,
): {
  /** For the screen: the task whose scramble stands beside the result. */
  coming: T | null;
  /** For the round after: the same task, if it was drawn for it. */
  take(round: number): T | null;
} {
  const [held, setHeld] = useState<Coming<T> | null>(null);
  const latest = useRef({ held, by, draw });
  latest.current = { held, by, draw };
  // biome-ignore lint/correctness/useExhaustiveDependencies: another choice, another task.
  useEffect(() => {
    if (!wanted) return;
    let stale = false;
    const { held, by, draw } = latest.current;
    // The cube was gone for a while: the one it was half way through stays.
    if (held?.after === round && same(held.by, by)) return;
    draw().then(
      (task) => {
        if (!stale) setHeld({ task, after: round, by });
      },
      // None could be drawn: the next round asks again, and says so.
      () => undefined,
    );
    return () => {
      stale = true;
    };
  }, [wanted, round, ...by]);
  return {
    coming:
      wanted && held?.after === round && same(held.by, by) ? held.task : null,
    take(round) {
      const { held, by } = latest.current;
      return held?.after === round - 1 && same(held.by, by) ? held.task : null;
    },
  };
}
