/**
 * The OPFS pool's files take one access handle each, and a second is refused while the
 * first is open. The Web Lock says that no living page owns the database, but a page
 * that just left (a reload, a closed tab) lets the lock go before its worker has closed
 * the handles; on a busy machine that takes seconds. Opened then, the pool would fail
 * and the solves would go to memory only. So a refusal of that kind is waited out, for
 * about ten seconds, before it counts as a failure.
 */
const PAUSES = [50, 100, 200, 400, ...Array<number>(18).fill(500)];

// Chromium names the refusal NoModificationAllowedError, WebKit InvalidStateError; sqlite
// passes it on as a DOMException or inside its own message.
const HELD = ["NoModificationAllowedError", "InvalidStateError"];

function heldElsewhere(error: unknown): boolean {
  if (error instanceof DOMException && HELD.includes(error.name)) return true;
  const text = String(error);
  return HELD.some((name) => text.includes(name));
}

export async function installWhileHeld<T>(
  /** `again` is true on every try after the first: the library caches a failure. */
  install: (again: boolean) => Promise<T>,
  {
    sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  }: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await install(attempt > 0);
    } catch (error) {
      const pause = PAUSES[attempt];
      if (pause === undefined || !heldElsewhere(error)) throw error;
      await sleep(pause);
    }
  }
}
