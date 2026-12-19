import { afterEach, expect, test, vi } from "vitest";
import { chooseUsage, count, counting, usageChosen } from "./count";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
test("a failed opt-out write is still binding when reads recover", () => {
  vi.useFakeTimers();
  const beacon = vi.fn();
  const deny = () => {
    throw Error("denied");
  };
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), { cubehausUsageTest: true }),
  );
  vi.stubGlobal("navigator", { sendBeacon: beacon });
  vi.stubGlobal(
    "document",
    Object.assign(new EventTarget(), { documentElement: { lang: "en" } }),
  );
  vi.stubGlobal("localStorage", {
    setItem: deny,
    getItem: () => null,
    removeItem: vi.fn(),
  });
  count("open");
  chooseUsage(false);
  expect(usageChosen()).toBe(false);
  expect(counting()).toBe(false);
  count("open");
  vi.advanceTimersByTime(60000);
  expect(beacon).not.toHaveBeenCalled();
  chooseUsage(true);
  expect(counting()).toBe(true);
});
test("unreadable preferences never imply consent", () => {
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw Error("denied");
    },
  });
  expect(usageChosen()).toBe(false);
  vi.stubGlobal("localStorage", undefined);
  expect(usageChosen()).toBe(false);
});
test("a failed preference write survives a reload in the same tab", async () => {
  const map = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
    removeItem: (k: string) => map.delete(k),
  });
  vi.stubGlobal("localStorage", {
    setItem: () => {
      throw Error("full");
    },
    removeItem: vi.fn(),
    getItem: () => null,
  });
  chooseUsage(false);
  vi.resetModules();
  const reloaded = await import("./count");
  expect(reloaded.usageChosen()).toBe(false);
  reloaded.chooseUsage(true);
  expect(reloaded.usageChosen()).toBe(true);
});
test("a rejection applies before storage and signals when it cannot persist", async () => {
  const current = await import("./count");
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {
      expect(current.usageChosen()).toBe(false);
    },
    removeItem: vi.fn(),
  });
  current.chooseUsage(false);
  expect(current.temporaryRefusal()).toBe(true);
  current.chooseUsage(true);
  expect(current.temporaryRefusal()).toBe(false);
});
