import { useEffect, useState } from "react";
import { formatRunning, nextDigit } from "../running";
import type { Settings } from "../settings";

/** The least time between two paints of hundredths: nobody reads them one by one. */
const LEAST_MS = 32;

/**
 * A running time, for the eye alone. It wakes when what it shows changes and at no other
 * time, and draws nothing but itself: whole seconds once a second, a hidden time never.
 */
export function Ticking({
  since,
  shows,
}: {
  since: number;
  shows: Settings["running"];
}) {
  const [now, tick] = useState(() => performance.now());
  useEffect(() => {
    let id: ReturnType<typeof setTimeout> | undefined;
    const next = () => {
      const at = performance.now();
      tick(at);
      const wait = nextDigit(Math.max(0, at - since), shows);
      if (wait !== null) id = setTimeout(next, Math.max(LEAST_MS, wait));
    };
    next();
    return () => clearTimeout(id);
  }, [since, shows]);
  return formatRunning(Math.max(1, now - since), shows);
}
