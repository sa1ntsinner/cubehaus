import { expect, test } from "vitest";
import type { Try } from "./know";
import { gainOf, slowOf } from "./slow";

/** `ms` for each try of a case; a negative one went wrong. */
const tries = (of: Record<string, readonly number[]>): Try[] =>
  Object.entries(of).flatMap(([caseId, all]) =>
    all.map((ms, at) => ({
      caseId,
      at,
      execMs: Math.abs(ms),
      missed: ms < 0,
    })),
  );
const times = (n: number, ms: number) => Array<number>(n).fill(ms);
/** Every algorithm ten turns long, unless said. */
const turns =
  (of: Record<string, number> = {}) =>
  (id: string) => {
    const n = of[id] ?? 10;
    return { turns: n, most: n };
  };
const even = {
  a: times(10, 2000),
  b: times(10, 2000),
  c: times(10, 2000),
  d: times(10, 2000),
};

test("six cases tried once each name nothing", () => {
  const once = Object.fromEntries(
    [2000, 2100, 9000, 1900, 2000, -4000].map((ms, i) => [`c${i}`, [ms]]),
  );
  const found = slowOf(tries(once), turns());
  expect([...found.slow.keys(), ...found.missed.keys()]).toEqual([]);
});

test("cases that are about equal name none of them", () => {
  const found = slowOf(tries({ ...even, x: times(50, 2060) }), turns());
  expect(found.slow.size).toBe(0);
});

test("a case is slow from ten clean tries, by its median, with every number behind it", () => {
  expect(slowOf(tries({ ...even, x: times(9, 2900) }), turns()).slow.size).toBe(
    0,
  );
  const found = slowOf(tries({ ...even, x: times(10, 2900) }), turns());
  expect([...found.slow]).toEqual([["x", { ms: 2900, pace: 2000, of: 10 }]]);
  // The time is the middle of the last twelve, and says so.
  expect(
    slowOf(tries({ ...even, x: times(30, 2900) }), turns()).slow.get("x")?.of,
  ).toBe(12);
  // One terrible try changes nothing.
  expect(
    slowOf(tries({ ...even, x: [...times(9, 2000), 9000] }), turns()).slow.size,
  ).toBe(0);
});

test("a case is slow only while four of its last five tries are over the pace", () => {
  const last = (...of: number[]) =>
    slowOf(tries({ ...even, x: [...times(7, 2900), ...of] }), turns()).slow.has(
      "x",
    );
  expect(last(2900, 1900, 2900, 2900, 2900)).toBe(true);
  expect(last(2900, 1900, 2900, 1900, 2900)).toBe(false);
});

/** A die that falls the same way every time. */
function dice(seed: number) {
  let at = seed;
  return () => {
    at = (at + 0x6d2b79f5) | 0;
    let t = Math.imul(at ^ (at >>> 15), 1 | at);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
/**
 * People equally good at every PLL: how many of them have a case named slow. Their times
 * have a long slow tail, as real ones do.
 */
function namedSlow(people: number, clean: number, scatter: number): number {
  const lengths = [
    7, 7, 8, 9, 9, 10, 10, 11, 12, 12, 13, 13, 14, 14, 14, 15, 15, 16, 16, 17,
    18,
  ];
  const chance = dice(1);
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - chance())) * Math.cos(2 * Math.PI * chance());
  const of = Object.fromEntries(lengths.map((n, i) => [`c${i}`, n]));
  let named = 0;
  for (let one = 0; one < people; one++) {
    const all = Object.fromEntries(
      lengths.map((n, i) => [
        `c${i}`,
        Array.from(
          { length: clean },
          () => (700 + 110 * n) * Math.exp(scatter * normal()),
        ),
      ]),
    );
    if (slowOf(tries(all), turns(of)).slow.size > 0) named++;
  }
  return named;
}

test("of people who are even at every case about one in ten at most has any named slow", () => {
  // A try differs from the next by 15 or by 25 parts of a hundred.
  expect(namedSlow(1000, 10, 0.15)).toBeLessThanOrEqual(10);
  expect(namedSlow(1000, 10, 0.25)).toBeLessThanOrEqual(130);
});

test("a set of slow ones ends with the time before it and the time in it", () => {
  const before = tries({ x: times(12, 2900) });
  const done = tries({ x: [2500, 2300, -9000, 2400], y: times(3, 1000) });
  expect(gainOf(before, done, "x")).toEqual({ before: 2900, now: 2400 });
  // Not tried in it, or never timed before it: there is nothing to set side by side.
  expect(gainOf(before, [], "x")).toBeNull();
  expect(gainOf(before, done, "y")).toBeNull();
});

test("a long algorithm is not slow for being long", () => {
  const of = tries({ ...even, v: times(10, 3200), t: times(10, 3200) });
  const found = slowOf(of, turns({ v: 16 }));
  expect([...found.slow.keys()]).toEqual(["t"]);
});

test("less than three tenths of a second is nothing to name", () => {
  const quick = Object.fromEntries(
    ["a", "b", "c", "d"].map((id) => [id, times(10, 800)]),
  );
  expect(
    slowOf(tries({ ...quick, x: times(10, 1050) }), turns()).slow.size,
  ).toBe(0);
});

test("four cases say nothing of the person's pace", () => {
  const { a, b, c } = even;
  expect(
    slowOf(tries({ a, b, c, x: times(10, 4000) }), turns()).slow.size,
  ).toBe(0);
});

test("misses are a fact of their own, never added to the time", () => {
  const found = slowOf(
    tries({
      ...even,
      // Three of eight; one of five; two of twelve; never once right.
      w: [2000, -1, 2000, -1, 2000, 2000, -1, 2000],
      y: [2000, 2000, 2000, 2000, -1],
      z: [-1, -1, ...times(10, 2000)],
      n: times(12, -1),
    }),
    turns(),
  );
  expect(found.slow.size).toBe(0);
  expect([...found.missed]).toEqual([
    ["n", { missed: 12, of: 12 }],
    ["w", { missed: 3, of: 8 }],
  ]);
});

test("a case whose algorithm is not known is not judged by its length", () => {
  const found = slowOf(tries({ ...even, x: times(10, 9000) }), (id) =>
    id === "x" ? null : { turns: 10, most: 10 },
  );
  expect(found.slow.size).toBe(0);
});

test("a person who goes evenly has no slow case, short or long, however long the start takes", () => {
  // The turns of the twenty-one PLL algorithms and longer ones.
  const lengths = [7, 7, 8, 9, 9, 10, 11, 12, 13, 14, 14, 15, 16, 17, 18, 20];
  for (const start of [0, 300, 800, 1000, 1500])
    for (const turn of [60, 125, 250, 400]) {
      const of = Object.fromEntries(lengths.map((n, i) => [`c${i}`, n]));
      const all = Object.fromEntries(
        lengths.map((n, i) => [`c${i}`, times(10, start + turn * n)]),
      );
      expect(slowOf(tries(all), turns(of)).slow.size).toBe(0);
      // One that does take longer stands out whatever its length.
      for (const id of ["c0", "c7", "c15"]) {
        const more = {
          ...all,
          [id]: times(10, (all[id]?.[0] ?? 0) * 1.5 + 300),
        };
        expect([...slowOf(tries(more), turns(of)).slow.keys()]).toEqual([id]);
      }
    }
});

test("a time that holds the look is not set against the turning alone", () => {
  const split = (all: Try[]) => all.map((each) => ({ ...each, split: true }));
  const of = [
    ...split(tries({ a: times(10, 1600), b: times(10, 1600) })),
    ...split(tries({ c: times(10, 1600), d: times(10, 1600) })),
    ...split(tries({ e: times(10, 1600) })),
  ];
  expect(
    slowOf([...of, ...tries({ x: times(10, 2400) })], turns()).slow.size,
  ).toBe(0);
  expect(
    slowOf([...of, ...split(tries({ x: times(10, 2400) }))], turns()).slow.get(
      "x",
    ),
  ).toEqual({ ms: 2400, pace: 1600, of: 10 });
});

test("a shorter algorithm chosen since does not make the old times slow", () => {
  const paced = {
    a: times(10, 1600),
    b: times(10, 2000),
    c: times(10, 2400),
    d: times(10, 2800),
    x: times(10, 3200),
  };
  const long: Record<string, number> = { a: 8, b: 10, c: 12, d: 14, x: 10 };
  const by = (most: number) =>
    slowOf(tries(paced), (id) => {
      const n = long[id] ?? 10;
      return { turns: n, most: id === "x" ? most : n };
    }).slow.has("x");
  expect([by(10), by(16)]).toEqual([true, false]);
});

test("a changed algorithm is judged by the tries made with it alone", () => {
  const x = [...times(12, 3400), ...times(12, 2600)];
  const after = (from: number) => (at: number) => at > from;
  const from = (at?: number, ms = x) =>
    slowOf(tries({ ...even, x: ms }), (id) => ({
      turns: 10,
      most: 10,
      ...(id === "x" && at !== undefined && { used: after(at) }),
    })).slow.get("x");
  expect(from(11)).toEqual({ ms: 2600, pace: 2000, of: 12 });
  // The old one was slow, and the new one has nine tries, or goes as the rest do.
  expect(from()?.of).toBe(12);
  expect(from(14)).toBeUndefined();
  expect(from(11, [...times(12, 3400), ...times(12, 2000)])).toBeUndefined();
  // The time before a set of slow ones is by the same tries.
  const done = tries({ x: [2500, 2300, 2400] });
  const all = tries({ x: [...times(12, 3400), ...times(10, 2600)] });
  expect(gainOf(all, done, "x")?.before).toBe(2600);
  expect(gainOf(all.slice(0, 15), done, "x", after(11))?.before).toBe(2600);
  expect(gainOf(all.slice(0, 12), done, "x", after(11))).toBeNull();
});

test("a miss from before a word was said of the case is history", () => {
  const w = [2000, -1, 2000, -1, 2000, 2000, -1, 2000];
  const at = (n: number) => new Map([["w", { at: n }]]);
  expect(slowOf(tries({ w }), turns(), at(-1)).missed.size).toBe(1);
  expect(slowOf(tries({ w }), turns(), at(1)).missed.size).toBe(1);
  expect(slowOf(tries({ w }), turns(), at(6)).missed.size).toBe(0);
});
