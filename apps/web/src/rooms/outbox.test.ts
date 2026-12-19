import { expect, it, vi } from "vitest";
import { outbox } from "./outbox";

it("reconciles an unacknowledged solve after reload without crossing seats or rounds", () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, v: string) => data.set(key, v),
    removeItem: (key: string) => data.delete(key),
  };
  const open = () => outbox("abc", () => storage);
  const solve = { round: 1, ms: 12345, moves: ["U"] };
  open().save(0, solve);
  expect(open().check(1, 1, [200])).toBeUndefined();
  expect(open().check(0, 1, [200])).toEqual(solve);
  expect(open().check(0, 1, [200, 12345])).toBeUndefined();
  expect(data.size).toBe(0);
  open().save(0, solve);
  const conflict = vi.fn();
  expect(open().check(0, 2, [200, 0], conflict)).toBeUndefined();
  expect(conflict).toHaveBeenCalledWith(solve, 0);
  expect(data.size).toBe(0);
});
it("retains a DNF in memory if storage is blocked", () => {
  const box = outbox("abc", () => {
    throw new Error();
  });
  box.save(1, { round: 0, ms: 0 });
  expect(box.check(1, 0, [])).toEqual({ round: 0, ms: 0 });
  box.clear(1);
  expect(box.check(1, 0, [])).toBeUndefined();
});
it("expires abandoned room data and does not transmit a stale cached entry", () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, v: string) => data.set(key, v),
    removeItem: (key: string) => data.delete(key),
  };
  const now = vi.spyOn(Date, "now");
  try {
    now.mockReturnValue(100);
    outbox("abc", () => storage).save(0, { round: 1, ms: 1234 });
    now.mockReturnValue(86400200);
    expect(outbox("abc", () => storage).check(0, 1, [200])).toBeUndefined();
    expect(data.size).toBe(0);
  } finally {
    now.mockRestore();
  }
});
it("bounds both caches by room expiry and compares submission receipts", () => {
  const box = outbox("abc", () => {
    throw Error();
  });
  const item = { ms: 12345, round: 0, receipt: "a".repeat(32) };
  const conflict = vi.fn();
  box.save(1, item, Date.now() - 1);
  expect(box.check(1, 0, [])).toBeUndefined();
  box.save(1, item);
  box.check(1, 1, [12345], conflict, ["b".repeat(32)]);
  expect(conflict).toHaveBeenCalledWith(item, 12345);
});
it("never restores request credentials or actions from stored results", () => {
  const box = outbox("abc", () => ({
    setItem() {},
    removeItem() {},
    getItem() {
      return JSON.stringify({
        ms: 1,
        round: 0,
        action: "advance",
        profile: true,
        key: "fake",
        expires: Date.now() + 10000,
      });
    },
  }));
  expect(box.check(0, 0, [])).toEqual({ ms: 1, round: 0 });
});
it("a late poll or solve reply cannot erase another tab's pending round", () => {
  const data = new Map<string, string>();
  const open = () =>
    outbox("abc", () => ({
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    }));
  const first = { round: 0, ms: 12345, receipt: "a".repeat(32) };
  const second = { round: 1, ms: 12345, receipt: "b".repeat(32) };
  open().save(0, first);
  const retry = open();
  expect(retry.check(0, 0, [])).toEqual(first);
  open().save(0, second);
  retry.clear(0);
  expect(open().check(0, 1, [12345])).toEqual(second);
  expect(open().check(0, 0, [])).toBeUndefined();
  expect(open().check(0, 1, [12345])).toEqual(second);
});
