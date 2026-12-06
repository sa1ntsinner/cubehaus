import { expect, test } from "vitest";
import { installWhileHeld, keepRoom, loadAgain } from "./install-pool";

const held = () =>
  new DOMException(
    "Access Handles cannot be created if there is another open Access Handle",
    "NoModificationAllowedError",
  );

test("a pool still held by the page before a reload is installed once it lets go", async () => {
  const tries: boolean[] = [];
  const waits: number[] = [];
  const pool = await installWhileHeld(
    async (again) => {
      tries.push(again);
      if (tries.length < 4) throw held();
      return "pool";
    },
    { sleep: async (ms) => void waits.push(ms) },
  );
  expect(pool).toBe("pool");
  // The library caches a failed install; every try after the first asks it to start over.
  expect(tries).toEqual([false, true, true, true]);
  expect(waits).toEqual([50, 100, 200]);
});

test("sqlite's own wording of the refusal counts too, in Chromium's and WebKit's names", async () => {
  for (const message of [
    "opfs-sahpool: NoModificationAllowedError: Failed to execute 'createSyncAccessHandle'",
    "opfs-sahpool: InvalidStateError: The object is in an invalid state.",
  ]) {
    let tries = 0;
    await installWhileHeld(
      async () => {
        if (++tries === 1) throw new Error(message);
        return "pool";
      },
      { sleep: async () => {} },
    );
    expect(tries).toBe(2);
  }
});

test("a pool held for good fails after about ten seconds of waiting", async () => {
  const waits: number[] = [];
  const error = held();
  await expect(
    installWhileHeld(
      async () => {
        throw error;
      },
      { sleep: async (ms) => void waits.push(ms) },
    ),
  ).rejects.toBe(error);
  const total = waits.reduce((sum, ms) => sum + ms, 0);
  expect(total).toBeGreaterThanOrEqual(9_000);
  expect(total).toBeLessThanOrEqual(10_000);
});

test("any other failure is not waited for", async () => {
  const waits: number[] = [];
  const error = new Error("Missing required OPFS APIs.");
  await expect(
    installWhileHeld(
      async () => {
        throw error;
      },
      { sleep: async (ms) => void waits.push(ms) },
    ),
  ).rejects.toBe(error);
  expect(waits).toEqual([]);
});

/** A pool as the library keeps it: its slots, and the names given out of them. */
function slots(capacity: number, files: number) {
  return {
    capacity,
    getFileCount: () => files,
    async reserveMinimumCapacity(min: number) {
      this.capacity = Math.max(this.capacity, min);
      return this.capacity;
    },
  };
}

test("a pool whose first making was cut off is filled up to its usual size", async () => {
  // The library makes its slots one by one, only when it finds none, and a page left in
  // between leaves one: the database takes it, and its journal has none (2026-12-06).
  const pool = slots(1, 1);
  expect(await keepRoom(pool)).toBe(pool);
  expect(pool.capacity).toBe(6);
});

test("a pool with more files than its usual size keeps room for a journal", async () => {
  const pool = slots(6, 6);
  await keepRoom(pool);
  expect(pool.capacity).toBe(8);
  const roomy = slots(10, 2);
  await keepRoom(roomy);
  expect(roomy.capacity).toBe(10);
});

test("a pool that cannot grow is still opened as it is", async () => {
  const pool = {
    getFileCount: () => 1,
    reserveMinimumCapacity: async () => {
      throw new DOMException("full", "QuotaExceededError");
    },
  };
  expect(await keepRoom(pool)).toBe(pool);
});

test("an engine whose load is cut off is fetched again", async () => {
  const waits: number[] = [];
  let tries = 0;
  const engine = await loadAgain(
    async () => {
      // WebKit's words, after the library's second way failed too (monkey seed 1001).
      if (++tries < 3)
        throw new Error(
          "RuntimeError: Aborted(NetworkError:  A network error occurred.)",
        );
      return "engine";
    },
    { sleep: async (ms) => void waits.push(ms) },
  );
  expect(engine).toBe("engine");
  expect(waits).toEqual([250, 500]);
});

test("an engine that does not load for other reasons fails at once, and a cut-off one in time", async () => {
  const waits: number[] = [];
  const broken = new Error("RuntimeError: Aborted(CompileError)");
  await expect(
    loadAgain(
      async () => {
        throw broken;
      },
      { sleep: async (ms) => void waits.push(ms) },
    ),
  ).rejects.toBe(broken);
  expect(waits).toEqual([]);
  const offline = new TypeError("Failed to fetch");
  await expect(
    loadAgain(
      async () => {
        throw offline;
      },
      { sleep: async (ms) => void waits.push(ms) },
    ),
  ).rejects.toBe(offline);
  const total = waits.reduce((sum, ms) => sum + ms, 0);
  expect(total).toBeGreaterThanOrEqual(10_000);
  expect(total).toBeLessThanOrEqual(20_000);
});
