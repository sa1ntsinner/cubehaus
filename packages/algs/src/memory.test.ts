import { describe, expect, it } from "vitest";
import {
  DAY,
  gradeAgainst,
  levelOf,
  type Memory,
  pickNext,
  recallAt,
  remember,
  type Trace,
} from "./memory";

/** A small seeded generator, so a run is the same every time. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const trace = (
  item: string,
  at: number,
  ms: number | null = 1000,
  wrong = false,
): Trace => ({ item, at, ms, wrong });

describe("grading an attempt", () => {
  it("is again when wrong, hard when slow, easy when clearly fast, good otherwise", () => {
    expect(gradeAgainst(900, true, 1000)).toBe("again");
    expect(gradeAgainst(1600, false, 1000)).toBe("hard");
    expect(gradeAgainst(1400, false, 1000)).toBe("good");
    expect(gradeAgainst(1000, false, 1000)).toBe("good");
    expect(gradeAgainst(700, false, 1000)).toBe("easy");
    // No typical time yet, or no time at all: good.
    expect(gradeAgainst(9000, false, null)).toBe("good");
    expect(gradeAgainst(null, false, 1000)).toBe("good");
  });
});

describe("the memory of an item", () => {
  it("is derived from the attempts alone, the same every time", () => {
    const traces = [
      trace("a", 0),
      trace("b", 1000, 2000),
      trace("a", DAY, 900),
      trace("a", 3 * DAY, 3000, true),
    ];
    expect(remember(traces)).toEqual(remember(traces));
    const { items } = remember(traces);
    expect(items.get("a")?.seen).toBe(3);
    expect(items.get("a")?.lapses).toBe(1);
    expect(items.get("a")?.lastWrong).toBe(true);
    expect(items.get("b")?.seen).toBe(1);
  });

  it("forgets with time: recall is 0.9 after one stability and keeps falling", () => {
    const { items } = remember([trace("a", 0)]);
    const a = items.get("a") as Memory;
    expect(recallAt(a, 0)).toBeCloseTo(1, 5);
    expect(recallAt(a, a.stability * DAY)).toBeCloseTo(0.9, 5);
    expect(recallAt(a, 10 * a.stability * DAY)).toBeLessThan(0.5);
  });

  it("grows stability when remembered after a gap, little when crammed, and cuts it on a miss", () => {
    const spaced = remember([
      trace("a", 0),
      trace("a", DAY),
      trace("a", 3 * DAY),
    ]).items.get("a") as Memory;
    const crammed = remember([
      trace("a", 0),
      trace("a", 60_000),
      trace("a", 120_000),
    ]).items.get("a") as Memory;
    expect(spaced.stability).toBeGreaterThan(3 * crammed.stability);
    const missed = remember([
      trace("a", 0),
      trace("a", DAY),
      trace("a", 3 * DAY, 1000, true),
    ]).items.get("a") as Memory;
    expect(missed.stability).toBeLessThan(spaced.stability / 3);
    expect(missed.difficulty).toBeGreaterThan(spaced.difficulty);
  });

  it("counts a slow answer as hard: harder, and less stable, than a quick one", () => {
    // Twenty answers at one second make the person's typical time.
    const base = Array.from({ length: 20 }, (_, i) => trace(`x${i}`, i));
    const slow = remember([
      ...base,
      trace("a", 100, 2500),
      trace("a", DAY, 2500),
    ]).items.get("a") as Memory;
    const quick = remember([
      ...base,
      trace("a", 100, 1000),
      trace("a", DAY, 1000),
    ]).items.get("a") as Memory;
    expect(slow.difficulty).toBeGreaterThan(quick.difficulty);
    expect(slow.stability).toBeLessThan(quick.stability);
  });

  it("names a level a person can act on", () => {
    expect(levelOf(undefined, 1000, 0)).toBe("new");
    const once = remember([trace("a", 0)]).items.get("a") as Memory;
    expect(levelOf(once, 1000, 0)).toBe("learning");
    // Remembered over a week of spaced answers at the usual speed: known.
    const days = [0, 1, 3, 7, 14].map((d) => trace("a", d * DAY));
    const known = remember(days).items.get("a") as Memory;
    expect(levelOf(known, 1000, 14 * DAY)).toBe("known");
    // The same, clearly quicker than the person's usual: automatic.
    const quick = remember([
      ...Array.from({ length: 20 }, (_, i) => trace(`x${i}`, i, 1500)),
      ...[0, 1, 3, 7, 14, 30].map((d) => trace("a", 100 + d * DAY, 900)),
    ]);
    expect(levelOf(quick.items.get("a"), quick.typical, 30 * DAY + 100)).toBe(
      "automatic",
    );
    // A miss on the last answer always means learning again.
    const lapsed = remember([...days, trace("a", 15 * DAY, 1000, true)]);
    expect(levelOf(lapsed.items.get("a"), 1000, 15 * DAY)).toBe("learning");
  });
});

/** Runs the picker against a person who answers as `answer` says. */
function simulate(
  items: readonly string[],
  draws: number,
  answer: (item: string, n: number) => { ms: number; wrong: boolean },
  seed = 1,
  start: readonly Trace[] = [],
) {
  const rng = seeded(seed);
  const traces: Trace[] = [...start];
  const shown: string[] = [];
  let now = (start.at(-1)?.at ?? 0) + 5000;
  for (let n = 0; n < draws; n++) {
    const { items: memory } = remember(traces);
    const next = pickNext({
      items,
      memory,
      history: traces.map((t) => t.item),
      now,
      rng,
    });
    if (next === null) throw new Error("nothing drawn");
    shown.push(next);
    const { ms, wrong } = answer(next, n);
    traces.push(trace(next, now, ms, wrong));
    now += 3000 + ms;
  }
  return shown;
}

const views = Array.from({ length: 21 }, (_, c) =>
  [0, 1, 2, 3].map((a) => `c${c}@${a}`),
).flat();

describe("what comes next", () => {
  it("brings every one of 84 views within a fair number of draws, from nothing", () => {
    const shown = simulate(views, 2 * views.length + 20, () => ({
      ms: 1000,
      wrong: false,
    }));
    expect(new Set(shown).size).toBe(84);
  });

  it("introduces new views steadily, not all at once", () => {
    const shown = simulate(views, 40, () => ({ ms: 1000, wrong: false }));
    const firsts = shown.map((item, i) => shown.indexOf(item) === i);
    // About one new view in two draws while new ones remain.
    const fresh = firsts.filter(Boolean).length;
    expect(fresh).toBeGreaterThanOrEqual(18);
    expect(fresh).toBeLessThanOrEqual(24);
  });

  it("never shows one view twice within three draws", () => {
    const shown = simulate(views, 400, (_, n) => ({
      ms: 1000,
      wrong: n % 7 === 0,
    }));
    for (let i = 0; i < shown.length; i++)
      expect(shown.slice(i + 1, i + 4)).not.toContain(shown[i]);
  });

  it("keeps every view coming back: none waits longer than the sweep", () => {
    const shown = simulate(views, 1200, () => ({ ms: 1000, wrong: false }));
    const lastAt = new Map<string, number>();
    let longest = 0;
    shown.forEach((item, i) => {
      const was = lastAt.get(item);
      if (was !== undefined) longest = Math.max(longest, i - was);
      lastAt.set(item, i);
    });
    expect(longest).toBeLessThanOrEqual(3 * views.length + 4);
  });

  it("brings a missed view back soon and a slow one more often than a quick one", () => {
    // A person who misses c0@0 and is slow on c1@2.
    const start = views.flatMap((item, i) => [
      trace(item, i * 4000, 1000),
      trace(item, DAY + i * 4000, 1000),
    ]);
    const shown = simulate(
      views,
      600,
      (item) =>
        item === "c0@0"
          ? { ms: 1000, wrong: true }
          : item === "c1@2"
            ? { ms: 2600, wrong: false }
            : { ms: 1000, wrong: false },
      7,
      start,
    );
    const count = (item: string) => shown.filter((s) => s === item).length;
    const usual = (600 / views.length) | 0;
    expect(count("c0@0")).toBeGreaterThan(3 * usual);
    expect(count("c1@2")).toBeGreaterThan(1.5 * usual);
    // After a miss it is back within a dozen draws.
    const at = shown.indexOf("c0@0");
    const again = shown.indexOf("c0@0", at + 1);
    expect(again - at).toBeLessThanOrEqual(12);
  });

  it("cases that never go right do not shut the others out", () => {
    const cases = Array.from({ length: 57 }, (_, i) => `oll-${i}`);
    const stuck = new Set(cases.slice(0, 4));
    const shown = simulate(cases, 600, (item) => ({
      ms: 1000,
      wrong: stuck.has(item),
    }));
    expect(new Set(shown).size).toBe(57);
    // They still come more often than any other.
    const hard = shown.filter((item) => stuck.has(item)).length;
    expect(hard).toBeGreaterThan(200);
    expect(hard).toBeLessThanOrEqual(310);
  });

  it("is the same draw for the same history and seed", () => {
    const a = simulate(views, 60, () => ({ ms: 1000, wrong: false }), 3);
    const b = simulate(views, 60, () => ({ ms: 1000, wrong: false }), 3);
    expect(a).toEqual(b);
  });

  it("handles a pool of one and two", () => {
    expect(simulate(["a"], 3, () => ({ ms: 1, wrong: false }))).toEqual([
      "a",
      "a",
      "a",
    ]);
    const two = simulate(["a", "b"], 6, () => ({ ms: 1, wrong: false }));
    for (let i = 1; i < two.length; i++) expect(two[i]).not.toBe(two[i - 1]);
  });
});
