import { useLayoutEffect, useState } from "react";
import { formatRunning, nextDigit } from "../running";
import type { Settings } from "../settings";
import { type Drill, drillElapsed } from "../train-state";

// Keep clock updates local: the picture, menus and statistics stay mounted and still.
export function DrillDigits({
  drill,
  running,
}: {
  drill: Drill;
  running: Settings["running"];
}) {
  const [digits, setDigits] = useState(() => formatRunning(0, running));
  useLayoutEffect(() => {
    let frame = 0;
    let timeout: number | undefined;
    const tick = () => {
      const elapsed = drillElapsed(drill, performance.now());
      if (elapsed === null) return;
      setDigits(formatRunning(elapsed, running));
      const delay = nextDigit(elapsed, running);
      if (delay === null) return;
      if (delay <= 16) frame = requestAnimationFrame(tick);
      else timeout = window.setTimeout(tick, delay);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
    };
  }, [drill, running]);
  return digits;
}
