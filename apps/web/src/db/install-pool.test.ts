import { expect, test } from "vitest";
import { installWhileHeld } from "./install-pool";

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
