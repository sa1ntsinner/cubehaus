import type { Summary } from "@cubehaus/social";
import type { SocialStats } from "@cubehaus/social/compute";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createLocalStats } from "./stats";

const now = Date.UTC(2026, 11, 22, 12);
const kept = new Map<string, string>();
const seen = () => JSON.parse(kept.get("cubehaus.achievements.seen") ?? "null");

function counted(ids: string[], ao5 = 8_450): SocialStats {
  return {
    streak: { days: 31, today: true },
    longest: 31,
    earned: ids.map((id) => ({ id, at: 1 })),
    summary: {
      solves: 500,
      off: 0,
      streak: 31,
      last: "2026-12-22",
      bests: [{ e: "333", s: 6_160, a5: ao5, a12: null, a100: null }],
    } as unknown as Summary,
  };
}

beforeEach(() => {
  kept.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

test("what an earlier version counted is counted anew: nothing is said, the streak stays", () => {
  kept.set("cubehaus.social.v1", JSON.stringify(counted([], 7_090).summary));
  kept.set(
    "cubehaus.achievements.seen",
    JSON.stringify(["a5:333:10", "a5:333:8"]),
  );
  const stats = createLocalStats(() => now);
  expect(stats.snapshot()).toMatchObject({
    summary: null,
    streak: { days: 31, today: true },
  });

  // The sub-8 is gone and an old ao12 is found: neither is news.
  stats.set(counted(["a5:333:10", "a12:333:10"]));
  expect(stats.takeFresh("en")).toBeNull();
  expect(stats.snapshot().summary?.bests[0]?.a5).toBe(8_450);
  expect(kept.has("cubehaus.social.v1")).toBe(false);
  expect(seen()).toEqual(["a5:333:10", "a12:333:10"]);

  // The day it truly falls, it is said, after a new start too.
  const next = createLocalStats(() => now);
  next.set(counted(["a5:333:10", "a12:333:10", "a5:333:8"], 7_900));
  expect(next.takeFresh("en")).toBe("3×3 ao5 sub-8");
});

test("what was said is taken back with its solve, and said again when it returns", () => {
  const stats = createLocalStats(() => now);
  stats.set(counted(["a5:333:10"]));
  expect(stats.takeFresh("en")).toBeNull();

  stats.set(counted(["a5:333:10", "s:333:6"]));
  const said = stats.takeFresh("en");
  expect(said).toContain("sub-6");
  expect(stats.saying()).toBe(true);
  expect(stats.takenBack("en")).toBeNull();

  // The solve is a DNF now: what it earned is not so.
  stats.set(counted(["a5:333:10"]));
  expect(stats.takeFresh("en")).toBeNull();
  expect(stats.takenBack("en")).toBe(said);

  // Undone, it is so again; read, it is not said a third time.
  stats.set(counted(["a5:333:10", "s:333:6"]));
  expect(stats.takeFresh("en")).toBe(said);
  expect(stats.takenBack("en")).toBeNull();
  stats.read();
  stats.set(counted(["a5:333:10"]));
  expect(stats.takenBack("en")).toBeNull();
  stats.set(counted(["a5:333:10", "s:333:6"]));
  expect(stats.takeFresh("en")).toBeNull();
});
