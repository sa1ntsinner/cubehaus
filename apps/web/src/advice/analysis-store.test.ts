import type { AnalysisRecord } from "@cubehaus/coach";
import { expect, it, vi } from "vitest";
import {
  discardRecords,
  localAnalysis,
  STORAGE_WAIT_MS,
} from "./analysis-store";

it("allows live advice and deletion when the browser denies storage access", async () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    get() {
      throw new DOMException("Access denied", "SecurityError");
    },
  });
  try {
    const record = { version: 1 } as AnalysisRecord;
    await expect(localAnalysis("s", "k", async () => record)).resolves.toBe(
      record,
    );
    await discardRecords(["s"]);
  } finally {
    if (old) Object.defineProperty(globalThis, "indexedDB", old);
    else Reflect.deleteProperty(globalThis, "indexedDB");
  }
});

/** Storage that says nothing: an open, or a write after a read, that never ends. */
function mute(what: "open" | "write") {
  let transactions = 0;
  const request = () => {
    const made = { result: undefined, onsuccess: () => {} };
    queueMicrotask(() => made.onsuccess());
    return made;
  };
  const store = { get: request, put() {}, delete() {}, clear() {} };
  const db = {
    close() {},
    transaction() {
      const tx = { objectStore: () => store, oncomplete: () => {} };
      // The first tidies up, the second looks for the record, the third stores it.
      if (++transactions !== 3) setTimeout(() => tx.oncomplete(), 1);
      return tx;
    },
  };
  vi.stubGlobal("IDBKeyRange", { bound: () => ({}) });
  vi.stubGlobal("indexedDB", {
    open() {
      const open = { result: db, onsuccess: () => {} };
      if (what === "write") setTimeout(() => open.onsuccess(), 1);
      return open;
    },
  });
}

it.each(["open", "write"] as const)(
  "gives the advice when storage never finishes its %s",
  async (what) => {
    vi.resetModules();
    const store = await import("./analysis-store");
    mute(what);
    try {
      const record = { version: 1 } as AnalysisRecord;
      const build = vi.fn(async () => record);
      const start = performance.now();
      await expect(store.localAnalysis("s", "k", build)).resolves.toBe(record);
      expect(performance.now() - start).toBeLessThan(STORAGE_WAIT_MS + 2000);
      expect(build).toHaveBeenCalledOnce();
      // Only the first answer pays for finding that out.
      const again = performance.now();
      await store.localAnalysis("t", "k", build);
      expect(performance.now() - again).toBeLessThan(STORAGE_WAIT_MS);
    } finally {
      vi.unstubAllGlobals();
    }
  },
);
