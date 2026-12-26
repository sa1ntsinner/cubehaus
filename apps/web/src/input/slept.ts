/**
 * How long the device slept while the page was hidden. Input events and `performance.now()`
 * are stamped by a clock that stands still in that time (a locked phone), so a solve that
 * runs through it would come out too short. The wall clock does not stand still: how much
 * further it went than the other one is the sleep.
 *
 * Only across a hidden page, and only from a second up, so that the small corrections a
 * system makes to its clock never change a time.
 */
const LEAST_MS = 1000;

export type Clock = () => { wall: number; mono: number };
const browserClock: Clock = () => ({
  wall: Date.now(),
  mono: performance.now(),
});

export function sleepMeter(clock: Clock = browserClock) {
  let ahead: number | null = null;
  const now = () => {
    const { wall, mono } = clock();
    return wall - mono;
  };
  return {
    hidden() {
      ahead ??= now();
    },
    /** The sleep so far while the page is still hidden. */
    sofar(): number {
      const ms = ahead === null ? 0 : Math.round(now() - ahead);
      return ms >= LEAST_MS ? ms : 0;
    },
    /** The sleep since the page was hidden, in whole milliseconds; 0 for none. */
    shown(): number {
      if (ahead === null) return 0;
      const ms = Math.round(now() - ahead);
      ahead = null;
      return ms >= LEAST_MS ? ms : 0;
    },
  };
}

type Host = Pick<
  Document,
  "hidden" | "addEventListener" | "removeEventListener"
>;

/** Tells `slept` of every sleep, as the page is shown again. */
export function watchSleep(
  slept: (ms: number) => void,
  doc: Host = document,
  clock?: Clock,
): () => void {
  const meter = sleepMeter(clock);
  if (doc.hidden) meter.hidden();
  const change = () => {
    if (doc.hidden) {
      meter.hidden();
      return;
    }
    const ms = meter.shown();
    if (ms > 0) slept(ms);
  };
  // Before the screen's own word on being shown again, which reads what this corrects.
  doc.addEventListener("visibilitychange", change, true);
  return () => doc.removeEventListener("visibilitychange", change, true);
}

/**
 * All the sleep since it was made, for what times itself by when things arrive (a cube
 * with no clock of its own). A turn can come before the page hears that it is shown again,
 * so sleep that is not over yet counts too.
 */
export function sleepTotal(
  doc: Host | undefined = globalThis.document,
  clock?: Clock,
): { read(): number; stop(): void } {
  if (!doc) return { read: () => 0, stop: () => {} };
  const meter = sleepMeter(clock);
  let total = 0;
  const change = () => {
    if (doc.hidden) meter.hidden();
    else total += meter.shown();
  };
  if (doc.hidden) meter.hidden();
  doc.addEventListener("visibilitychange", change, true);
  return {
    read: () => total + meter.sofar(),
    stop: () => doc.removeEventListener("visibilitychange", change, true),
  };
}
