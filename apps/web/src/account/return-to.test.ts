import { expect, test, vi } from "vitest";
import { signInFrom, takeReturn } from "./return-to";

test("returns only to the same activity, once, within 30 minutes", () => {
  const map = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    setItem: (k: string, v: string) => map.set(k, v),
    getItem: (k: string) => map.get(k),
    removeItem: (k: string) => map.delete(k),
  });
  const now = vi.spyOn(Date, "now").mockReturnValue(100);
  try {
    for (const route of [
      `#/rooms/${"a".repeat(32)}`,
      "#/profile/edit",
      "#/u/test",
      "#/train/oll/12",
    ]) {
      signInFrom(route);
      expect(takeReturn()).toBe(route);
      expect(takeReturn()).toBeNull();
    }
    signInFrom("#/profile");
    signInFrom("https://example.invalid");
    expect(takeReturn()).toBeNull();
    signInFrom("#/rooms");
    now.mockReturnValue(1800100);
    expect(takeReturn()).toBeNull();
  } finally {
    now.mockRestore();
    vi.unstubAllGlobals();
  }
});
