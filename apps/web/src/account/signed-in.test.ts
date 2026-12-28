import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { SyncDb } from "../db/client";
import { createAccountClient } from "./client";
import { markSignedIn, signedIn } from "./signed-in";

const kept = new Map<string, string>();
/** The longest text the browser still takes. */
let room = Number.POSITIVE_INFINITY;
const account = (id: string) => ({
  id,
  email: `${id}@example.invalid`,
  device: "d",
  devices: [{ id: "d", name: "Mine", named: true, current: true }],
});
beforeEach(() => {
  kept.clear();
  room = Number.POSITIVE_INFINITY;
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal(
    "document",
    Object.assign(new EventTarget(), { visibilityState: "visible" }),
  );
  vi.stubGlobal("navigator", { userAgent: "", onLine: true });
  vi.stubGlobal("location", new URL("http://127.0.0.1/"));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (value.length > room) throw new Error("QuotaExceededError");
      kept.set(key, value);
    },
    removeItem: (key: string) => void kept.delete(key),
  });
  vi.stubGlobal("fetch", async (path: string) => {
    if (!path.includes("pull")) return Response.json(account("first"));
    const page = JSON.stringify({ cursor: 0, changes: [], more: false });
    return new Response(
      new Blob([page]).stream().pipeThrough(new CompressionStream("gzip")),
    );
  });
});
afterEach(() => vi.unstubAllGlobals());

test("on a full device the mark of the account signed in stays, and gives way to another's", () => {
  markSignedIn(account("first"));
  room = 80;
  markSignedIn(account("first"));
  expect([...kept.values()]).toHaveLength(1);
  expect(signedIn()).toBe("first");
  markSignedIn(account("second"));
  // Every tab reads who it is, whatever else there was no room for.
  expect([...kept.values()].join()).toContain('"second"');
  expect(signedIn()).toBe("second");
  room = 0;
  markSignedIn(account("third"));
  expect(kept.size).toBe(0);
  expect(signedIn()).toBe("third");
  markSignedIn(null);
  expect(signedIn()).toBeNull();
});

test("the tab that holds the history syncs it once another tab has signed in", async () => {
  let owner: string | null = null;
  const info = () => ({ account: owner, cursor: 0, attached: 1 });
  const holder = createAccountClient(async () => {});
  holder.connect({
    info: async () => info(),
    attach: async (id: string) => {
      owner = id;
      return { info: info(), count: 0 };
    },
    apply: async () => false,
    fold: async () => false,
    pending: async () => [],
    subscribe: () => () => {},
  } as unknown as SyncDb);
  expect(holder.snapshot().account).toBeNull();
  // Back from the provider in the other tab, which has no history of its own to sync.
  await createAccountClient(async () => {}).adopt();
  const [key] = kept.keys();
  window.dispatchEvent(Object.assign(new Event("storage"), { key }));
  await vi.waitFor(() => expect(holder.snapshot().status).toBe("synced"));
  expect(owner).toBe("first");
});
