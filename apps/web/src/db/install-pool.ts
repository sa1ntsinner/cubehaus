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

/**
 * The engine's load (a separate file, fetched by the worker) failed in the network, in
 * WebKit's, Chromium's and Firefox's words, as Emscripten passes them on.
 */
function cutOff(error: unknown): boolean {
  return /NetworkError|Failed to fetch|Load failed|network error/i.test(
    String(error),
  );
}

const LOAD_PAUSES = [250, 500, 1000, 2000, 4000, 8000];

/**
 * The engine is fetched again when its load is cut off: the library tries a second way
 * when its streamed load fails, and gives up when that one fails too, for good in that
 * worker. A dropped connection on a first visit, before the engine is kept for offline
 * use, does that. About fifteen seconds of tries; any other failure is passed on at once.
 */
export async function loadAgain<T>(
  load: () => Promise<T>,
  {
    sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  }: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await load();
    } catch (error) {
      const pause = LOAD_PAUSES[attempt];
      if (pause === undefined || !cutOff(error)) throw error;
      await sleep(pause);
    }
  }
}

/** The library's own first size: room for one database, its journal and a few more. */
const USUAL_CAPACITY = 6;

type Slots = {
  getFileCount(): number;
  reserveMinimumCapacity(min: number): Promise<number>;
};

/**
 * The pool makes its slots one by one, and only on a start that finds none: a page left
 * in between (a reload in the first moments of the very first visit) leaves fewer, and
 * no later start adds any. With one slot the database takes it and its journal finds
 * none, so nothing can be written again ("SAH pool is full"). So every start fills the
 * pool up to its usual size, and keeps two slots beyond the files it holds (a journal,
 * and a recovered copy's). `reserveMinimumCapacity` is the library's way to do this on
 * each start; it adds nothing when the room is there.
 */
export async function keepRoom<T extends Slots>(pool: T): Promise<T> {
  try {
    await pool.reserveMinimumCapacity(
      Math.max(USUAL_CAPACITY, pool.getFileCount() + 2),
    );
  } catch {
    // A pool that cannot grow (a full disk) is still the history: opened as it is, it
    // reads, and a write that finds no room fails and its solve stays pending.
  }
  return pool;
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
