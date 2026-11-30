/** Coalesces writes. A timer transition or sign-out cancels network work in flight. */
export function scheduler(
  work: (signal: AbortSignal) => Promise<void>,
  delay = 2000,
) {
  let running: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let enabled = false;
  let busy = false;
  let queued = false;

  function schedule(after: number) {
    queued = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (!enabled || busy || running) return;
    timer = setTimeout(() => {
      timer = undefined;
      queued = false;
      const job = new AbortController();
      running = job;
      void work(job.signal).finally(() => {
        running = undefined;
        if (queued) schedule(delay);
      });
    }, after);
  }
  return {
    change: () => schedule(delay),
    wake: () => schedule(0),
    enable(value: boolean) {
      enabled = value;
      if (value) schedule(0);
      else {
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
        queued = false;
        running?.abort();
      }
    },
    busy(value: boolean) {
      if (busy === value) return;
      busy = value;
      if (busy && running) {
        queued = true;
        running.abort();
      }
      if (queued) schedule(busy ? delay : 0);
    },
  };
}
