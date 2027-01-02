import { countedSeries } from "@cubehaus/core";
import { shownAverage, statOf } from "@cubehaus/stats";
import { createStore, migrate } from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { expect, test, vi } from "vitest";
import { personalBests, resultSizes } from "./event-solves";
import {
  formatProgressDifference,
  progressDetails,
  progressEvents,
} from "./progress-data";
import { createProgressReader, solvesOfPoint } from "./progress-worker";

test("loads and computes progress for 100,000 stored solves", async () => {
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    const store = createStore(db, () => 0);
    const session = await store.sessions.create({
      name: "Practice",
      event: "333",
    });
    const count = 100_000;
    const first = new Date(2024, 0, 1, 12).getTime();
    let seed = 42;
    for (let offset = 0; offset < count; offset += 5000) {
      await store.solves.addImported(
        Array.from({ length: 5000 }, (_, i) => {
          const index = offset + i;
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return {
            id: String(index),
            sessionId: session.id,
            event: session.event,
            timeMs: 5000 + (seed % 25000),
            plus2: Number(index % 97 === 0),
            dnf: index % 31 === 0,
            scramble: "R U",
            startedAt: first + index * 600_000,
            inspectionMs: null,
            comment: null,
            input: "imported",
            importSource: "test",
            importHash: String(index),
          };
        }),
      );
    }

    const loaded = await store.solves.scopedSeries({
      kind: "session",
      id: session.id,
      event: session.event,
    });
    const details = progressDetails(loaded, first + count * 600_000);

    expect(loaded.values.length).toBe(count);
    expect(details.current?.name).toBe("ao100");
    expect(details.current?.comparisons.map(({ key }) => key)).toEqual([
      30,
      365,
      "best",
    ]);
    expect(
      [...details.days.values()].reduce((sum, count) => sum + count, 0),
    ).toBe(count);
    expect(details.practice.activeDays).toBe(details.days.size);
    const reader = createProgressReader(store);
    const chart = await reader.readProgress(
      { kind: "session", id: session.id, event: session.event },
      {
        revision: 1,
        now: first + count * 600_000,
        width: 20,
        stat: "ao100",
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    );
    expect(chart.series.length).toBeLessThanOrEqual(40);
    const index = count - 2;
    const point = await reader.point(chart.key, index);
    expect(point?.index).toBe(index);
    expect(point?.value).toBeCloseTo(
      shownAverage(
        statOf(countedSeries(loaded.values).subarray(index - 99, index + 1), {
          kind: "ao",
          n: 100,
        }),
      ),
    );
    // Each best opens on its own solves, read from the store without the whole series.
    expect(chart.records.map(({ name }) => name)).toEqual([
      "single",
      "ao5",
      "ao12",
      "ao100",
    ]);
    for (const best of chart.records) {
      const n = resultSizes[best.name];
      expect(best.rows).toHaveLength(n);
      const solves = await store.solves.atRows(best.rows);
      expect(solves.at(-1)?.startedAt).toBe(best.at);
      const values = countedSeries(
        Float64Array.from(solves, (solve) =>
          solve.dnf ? Infinity : solve.timeMs + 2000 * solve.plus2,
        ),
      );
      expect(
        n === 1 ? values[0] : shownAverage(statOf(values, { kind: "ao", n })),
      ).toBeCloseTo(best.value);
    }
  } finally {
    await db.close();
  }
});

test("a best says the solves it is of: its session's, a drill's between them left out", () => {
  const read = {
    values: Float64Array.from([9000, 7000, 8000, 2000, 7500, 8000, 9000]),
    startedAt: Float64Array.from([1, 2, 2, 2, 2, 3, 3]),
    session: Float64Array.from([1, 1, 2, 1, 1, 1, 1]),
    sessionIds: { 1: "a", 2: "b" },
    row: Float64Array.from([11, 12, 13, 14, 15, 16, 17]),
    drill: Uint8Array.from([0, 0, 0, 1, 0, 0, 0]),
  };
  expect(personalBests(read, "333")).toEqual([
    {
      name: "single",
      value: 7000,
      at: 2,
      sessionId: "a",
      rows: [12],
      unbroken: true,
    },
    {
      name: "ao5",
      value: 8170,
      at: 3,
      sessionId: "a",
      rows: [11, 12, 15, 16, 17],
      // The drill's solve stands among them: they are not numbered in a row.
      unbroken: false,
    },
  ]);
});

test("G5: events keep view order; an empty session can be chosen, an archived empty one only when on show", () => {
  const event = (id: string, values: number[], archived = false) => ({
    session: { id, archived },
    count: values.length,
  });
  const empty = event("empty", []);
  const dnf = event("dnf", [Infinity]);
  const shelved = event("shelved", [], true);
  const practice = event("practice", [1000]);
  const sessions = [empty, dnf, shelved, practice];
  expect(progressEvents(sessions, practice.session.id)).toEqual([
    empty,
    dnf,
    practice,
  ]);
  expect(progressEvents(sessions, shelved.session.id)).toEqual(sessions);
});

test("DNF-only solves still count as practice without bests or comparisons", () => {
  const day = new Date(2026, 2, 2, 12).getTime();
  const details = progressDetails(
    {
      values: Float64Array.from({ length: 5 }, () => Infinity),
      startedAt: Float64Array.from({ length: 5 }, (_, index) => day + index),
    },
    day,
  );
  expect(details.current).toMatchObject({
    name: "ao5",
    value: Infinity,
    comparisons: [],
    record: undefined,
  });
  expect([...details.days]).toEqual([["2026-03-02", 5]]);
  expect(details.practice.longestRun?.days).toBe(1);
});

test.each([
  {
    daysAgo: 40,
    expected: [
      { key: 365, delta: 500 },
      { key: "best", delta: 500 },
    ],
  },
  { daysAgo: 400, expected: [{ key: "best", delta: 500 }] },
  {
    // The solves before are 500 days old: a year ago, not 30 days ago.
    daysAgo: 0,
    expected: [
      { key: 365, delta: 500 },
      { key: "best", delta: 500 },
    ],
  },
])(
  "compares only cutoffs followed by a solve ($daysAgo days since last solve)",
  ({ daysAgo, expected }) => {
    const now = new Date(2026, 2, 2, 12).getTime();
    const before = (days: number) => new Date(2026, 2, 2 - days, 12).getTime();
    const details = progressDetails(
      {
        values: Float64Array.from({ length: 10 }, (_, i) =>
          i < 5 ? 10_000 : 10_500,
        ),
        startedAt: Float64Array.from(
          { length: 10 },
          (_, i) => (i < 5 ? before(500) : before(daysAgo)) + i,
        ),
      },
      now,
    );
    expect(details.current?.comparisons).toEqual(expected);
  },
);

test.each([
  [13_094, 12_366, 720, "+0.72"],
  [13_096, 12_364, 740, "+0.74"],
  [600_500, 599_500, 1500, "+1.50"],
])(
  "compares the displayed averages for %s ms and %s ms",
  (current, previous, delta, label) => {
    const past = new Date(2025, 0, 1, 12).getTime();
    const now = new Date(2026, 2, 2, 12).getTime();
    const details = progressDetails(
      {
        values: Float64Array.from({ length: 200 }, (_, i) =>
          i < 100 ? previous : current,
        ),
        startedAt: Float64Array.from({ length: 200 }, (_, i) =>
          i < 100 ? past + i : now + i,
        ),
      },
      now,
    );
    expect(details.current?.name).toBe("ao100");
    expect(details.current?.comparisons).toEqual([
      { key: 365, delta },
      { key: "best", delta },
    ]);
    expect(
      details.current?.comparisons.map(
        ({ delta }) => formatProgressDifference(delta).label,
      ),
    ).toEqual([label, label]);
  },
);

test("folder scope interleaves ties and ignores deleted sessions", async () => {
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    const store = createStore(db, () => 10000);
    const a = await store.sessions.create({ name: "A", event: "333" });
    const b = await store.sessions.create({ name: "B", event: "333" });
    const c = await store.sessions.create({ name: "C", event: "333fm" });
    const folder = await store.folders.create("F", [a.id, b.id, c.id]);
    const entries = [
      // A's ids sort after B's, so a tie must be broken by id, not by the
      // order the rows were written.
      [a, "x1", 1000, 10000],
      [b, "b1", 1000, 11000],
      [a, "x2", 2000, 12000],
      [b, "b2", 2000, 13000],
      [a, "x3", 3000, 14000],
      [a, "x4", 4000, 16000],
      [a, "x5", 5000, 18000],
      [c, "c1", 2000, 31],
    ] as const;
    for (const [session, id, startedAt, timeMs] of entries) {
      await store.solves.add({
        id,
        sessionId: session.id,
        event: session.event,
        timeMs,
        startedAt,
        ...(session.event === "333fm" ? { moves: timeMs } : {}),
        plus2: 0,
        dnf: false,
        scramble: "R",
        inspectionMs: null,
        comment: null,
        input: "keyboard",
      });
    }
    await store.sessions.setArchived(b.id, true);
    for (let i = 3; i < 50; i++) {
      await store.sessions.create({ name: `Practice ${i}`, event: "333" });
    }
    const read = vi.spyOn(store.solves, "scopedSeries");
    const reader = createProgressReader(store);
    const scope = { kind: "folder", id: folder.id, event: "333" } as const;
    const options = {
      now: 10000,
      width: 360,
      stat: "ao5",
      timeZone: "UTC",
    } as const;
    const first = await reader.readProgress(scope, { ...options, revision: 1 });
    expect(first.count).toBe(7);
    // A's own five: B's between them are of another session.
    expect(first.current.ao5).toBe(14000);
    expect(read).toHaveBeenCalledExactlyOnceWith(scope);
    const raw = await store.solves.scopedSeries(scope);
    expect([...raw.values]).toEqual([
      11000, 10000, 13000, 12000, 14000, 16000, 18000,
    ]);
    expect([...raw.startedAt]).toEqual([
      1000, 1000, 2000, 2000, 3000, 4000, 5000,
    ]);
    expect(await reader.counts(1)).toEqual({ [a.id]: 5, [b.id]: 2, [c.id]: 1 });
    const point = await reader.point(first.key, 6);
    expect(point).toEqual({
      index: 6,
      // The fifth of its own session, as its list says; B's two are not counted.
      no: 5,
      startedAt: 5000,
      value: 14000,
    });

    await store.sessions.remove(b.id);
    expect(
      (await reader.readProgress(scope, { ...options, revision: 2 })).count,
    ).toBe(5);
    await store.sessions.restore(b.id);
    expect(
      (await reader.readProgress(scope, { ...options, revision: 3 })).count,
    ).toBe(7);
    await store.solves.setPenalty("x2", { plus2: 0, dnf: true });
    const edited = await reader.readProgress(scope, {
      ...options,
      revision: 4,
    });
    expect(edited.current.ao5).toBe(16000);
  } finally {
    await db.close();
  }
});

test("the chart is read without the scrambles; the coach reads them after, once", async () => {
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    const store = createStore(db);
    const session = await store.sessions.create({ name: "A", event: "333" });
    // Each of R, L, F and B moves one edge of the cross: a cross 1 to 4 moves long,
    // and a solve 0.6 s slower for each of its moves.
    const crosses = ["R", "R L", "R L F", "R L F B"];
    const day = Date.UTC(2026, 10, 3, 9);
    await store.solves.addImported(
      Array.from({ length: 400 }, (_, index) => ({
        id: `s${index}`,
        sessionId: session.id,
        event: "333" as const,
        timeMs: 9000 + (index % 4) * 600 + ((index * 37) % 11) * 20,
        plus2: 0,
        dnf: false,
        scramble: crosses[index % 4] as string,
        // Five sittings of 80 solves, an hour apart.
        startedAt: day + index * 60_000 + Math.floor(index / 80) * 3_600_000,
        inspectionMs: null,
        comment: null,
        input: "imported" as const,
        importSource: "test",
        importHash: String(index),
      })),
    );
    const scrambles = vi.spyOn(store.solves, "scopedScrambles");
    const reader = createProgressReader(store);
    const scope = { kind: "session", id: session.id, event: "333" } as const;
    const model = await reader.readProgress(scope, {
      revision: 1,
      now: day + 10 * 3_600_000,
      width: 300,
      stat: null,
      timeZone: "UTC",
      crossColour: "white",
    });
    expect(model.count).toBe(400);
    expect(model.coach).toBeNull();
    expect(scrambles).not.toHaveBeenCalled();

    const found = await reader.coach(model.key);
    expect(found?.state).toBe("ready");
    expect(found?.insights.map(({ kind }) => kind)).toContain("cross");
    expect(scrambles).toHaveBeenCalledExactlyOnceWith(
      scope,
      expect.any(AbortSignal),
    );
    expect(await reader.coach(model.key)).toBe(found);
    expect(scrambles).toHaveBeenCalledOnce();
    expect(await reader.coach("unknown")).toBeNull();

    // A page that closes stops the coach being worked out; the next ask starts again.
    const again = await reader.readProgress(scope, {
      revision: 2,
      now: day + 10 * 3_600_000,
      width: 300,
      stat: null,
      timeZone: "UTC",
      crossColour: "white",
    });
    const interrupted = reader.coach(again.key);
    await reader.stopCoach(again.key);
    await expect(interrupted).rejects.toThrow();
    expect((await reader.coach(again.key))?.state).toBe("ready");
  } finally {
    await db.close();
  }
});

test("daily totals and the spread follow the scope", async () => {
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    const store = createStore(db);
    const a = await store.sessions.create({ name: "A", event: "333" });
    const b = await store.sessions.create({ name: "B", event: "333" });
    const folder = await store.folders.create("F", [a.id, b.id]);
    const day = Date.UTC(2026, 10, 3, 9);
    const rows = [
      [a, 10000, day],
      [b, 10999, day + 60_000],
      [a, 12000, day + 86_400_000],
      [b, Infinity, day + 86_400_000 + 60_000],
    ] as const;
    for (const [index, [session, ms, at]] of rows.entries())
      await store.solves.add({
        id: `s${index}`,
        sessionId: session.id,
        event: "333",
        timeMs: Number.isFinite(ms) ? ms : 9000,
        startedAt: at,
        plus2: 0,
        dnf: !Number.isFinite(ms),
        scramble: "R",
        inspectionMs: null,
        comment: null,
        input: "keyboard",
      });
    const reader = createProgressReader(store);
    const model = await reader.readProgress(
      { kind: "folder", id: folder.id, event: "333" },
      { revision: 1, now: day, width: 300, stat: null, timeZone: "UTC" },
    );
    expect(model.totals).toEqual([
      { day: "2026-11-03", count: 2, dnf: 0, mean: 10495, best: 10000 },
      { day: "2026-11-04", count: 2, dnf: 1, mean: 12000, best: 12000 },
    ]);
    // Three finite results are too few for a spread.
    expect(model.views.spread).toBeNull();
    expect(model.views.period).toBe("all");
    expect(model.views.weekdays?.map(({ count }) => count)).toEqual([
      0, 2, 2, 0, 0, 0, 0,
    ]);
  } finally {
    await db.close();
  }
});

test("a difference of nothing is still signed, so it never reads as a time", () => {
  expect(formatProgressDifference(0)).toEqual({ sign: "same", label: "±0.00" });
  expect(formatProgressDifference(-120).label).toBe("−0.12");
});

test("G4: Automatic picks the longest average that has a value, not one that is only DNF", () => {
  // Twelve solves with two DNFs: ao12 is DNF throughout, ao5 has values.
  const values = Float64Array.from({ length: 12 }, (_, i) =>
    i === 2 || i === 9 ? Infinity : 10_000 + i * 10,
  );
  const startedAt = Float64Array.from({ length: 12 }, (_, i) => i * 60_000);
  const details = progressDetails({ values, startedAt }, 12 * 60_000, {
    timeZone: "UTC",
  });
  // The singles are a line of their own, never the automatic pick.
  expect(details.windows.map(({ name }) => name)).toEqual([
    "single",
    "ao5",
    "ao12",
  ]);
  expect(details.current?.name).toBe("ao5");
  expect(details.current?.record).toBeDefined();
  // Asked for by name, ao12 stays, DNF and with no record.
  const asked = progressDetails({ values, startedAt }, 12 * 60_000, {
    timeZone: "UTC",
    stat: "ao12",
  });
  expect(asked.current?.name).toBe("ao12");
  expect(asked.current?.value).toBe(Infinity);
});

test("a range moves where the trend starts, not the average: the first point counts the solves before it", async () => {
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    const store = createStore(db, () => 0);
    const session = await store.sessions.create({
      name: "Practice",
      event: "333",
    });
    const day = 86_400_000;
    const now = 1000 * day;
    const times = Array.from(
      { length: 400 },
      (_, i) => 10_000 + ((i * 37) % 11) * 300,
    );
    await store.solves.addImported(
      times.map((timeMs, index) => ({
        id: String(index).padStart(4, "0"),
        sessionId: session.id,
        event: session.event,
        timeMs,
        plus2: 0,
        dnf: false,
        scramble: "R U",
        startedAt: now - (399 - index) * day,
        inspectionMs: null,
        comment: null,
        input: "imported" as const,
        importSource: "test",
        importHash: String(index),
      })),
    );
    const reader = createProgressReader(store);
    const scope = { kind: "session", id: session.id, event: "333" } as const;
    const ask = (range: string | null) =>
      reader.readProgress(scope, {
        revision: 1,
        now,
        width: 1000,
        stat: "ao12",
        timeZone: "UTC",
        range,
      });
    const long = await ask(null);
    // 400 solves: the default is the last 100.
    expect(long.trend?.range).toBe("last100");
    expect(long.trend?.from).toBe(300);
    expect(long.series[0]?.index).toBe(300);
    // The first point is the ao12 of solves 289 to 300, not one started at 300.
    expect(long.series[0]?.value).toBeCloseTo(
      statOf(Float64Array.from(times.slice(289, 301)), { kind: "ao", n: 12 }),
    );
    const all = await ask("all");
    expect(all.trend?.from).toBe(11);
    expect(all.trend?.value).toBe(long.trend?.value);
    const month = await ask("days30");
    expect(month.trend?.from).toBe(369);
    expect(month.trend?.ranges).toEqual({ last100: 300, days30: 369, all: 11 });
  } finally {
    await db.close();
  }
});

test("Single draws each solve as counted (a +2 with its two seconds, from countedSeries): a DNF a gap", () => {
  const values = Float64Array.from([12_000, Infinity, 14_000]);
  const startedAt = Float64Array.from([0, 60_000, 120_000]);
  const details = progressDetails({ values, startedAt }, 180_000, {
    timeZone: "UTC",
    stat: "single",
  });
  // Three solves: no average yet, but the singles are there to draw.
  expect(details.current?.name).toBe("single");
  expect([...(details.current?.series ?? [])]).toEqual([
    12_000,
    Infinity,
    14_000,
  ]);
  expect(details.current?.first).toBe(0);
  expect(details.current?.record).toBe(0);
  // Asked for nothing, a history this short has no average to draw: no line, as before.
  expect(
    progressDetails({ values, startedAt }, 180_000, { timeZone: "UTC" })
      .current,
  ).toBeNull();
});

test("after a long break no difference is said twice, nor against an average far older than it names", () => {
  const now = Date.UTC(2026, 11, 26, 12);
  const day = 86_400_000;
  const made = (blocks: readonly [daysAgo: number, time: number][]) => {
    const startedAt = blocks.flatMap(([ago]) =>
      Array.from({ length: 200 }, (_, i) => now - ago * day + i * 1000),
    );
    const values = blocks.flatMap(([, time]) => Array(200).fill(time));
    return progressDetails(
      {
        startedAt: Float64Array.from(startedAt),
        values: Float64Array.from(values),
      },
      now,
      { stat: "ao12", timeZone: "UTC" },
    )
      .current?.comparisons.filter(({ key }) => key !== "best")
      .map(({ key, delta }) => [key, delta]);
  };
  // Practice 500 days ago and again this week: that is a year's difference alone.
  expect(
    made([
      [500, 15_000],
      [3, 10_000],
    ]),
  ).toEqual([[365, -5000]]);
  // Three years ago is neither.
  expect(
    made([
      [1100, 15_000],
      [3, 10_000],
    ]),
  ).toEqual([]);
  // A pause of some weeks keeps the month's difference.
  expect(
    made([
      [400, 15_000],
      [55, 12_000],
      [3, 10_000],
    ]),
  ).toEqual([
    [30, -2000],
    [365, -5000],
  ]);
});

test("a point pressed while the chart is read again has its solves", async () => {
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    const store = createStore(db, () => 0);
    const session = await store.sessions.create({
      name: "Practice",
      event: "333",
    });
    const solve = (index: number) => ({
      id: String(index),
      sessionId: session.id,
      event: session.event,
      timeMs: 9000 + ((index * 613) % 4000),
      plus2: 0,
      dnf: false,
      scramble: "R U",
      startedAt: Date.UTC(2026, 0, 1) + index * 60_000,
      inspectionMs: null,
      comment: null,
      input: "imported" as const,
      importSource: "test",
      importHash: String(index),
    });
    await store.solves.addImported(
      Array.from({ length: 30 }, (_, index) => solve(index)),
    );
    const reader = createProgressReader(store);
    const read = (revision: number) =>
      reader.readProgress(
        { kind: "session", id: session.id, event: session.event },
        {
          revision,
          now: Date.UTC(2026, 0, 2),
          timeZone: "UTC",
          width: 300,
          stat: "ao5",
        },
      );
    const { key, trend } = await read(1);
    const point = trend?.record;
    if (!point) throw new Error("no point");
    const seen = await solvesOfPoint(reader, key, point, undefined);
    expect(seen?.rows).toHaveLength(5);

    // Anything in the history moved: that chart's model has gone, the next is on its way.
    void reader.counts(2);
    expect(await reader.solves(key, point.index)).toBeNull();
    expect(await solvesOfPoint(reader, key, point, read(2))).toEqual(seen);

    // The solves themselves changed: another average stands there, and it is not opened.
    await store.solves.addImported([
      { ...solve(-1), id: "older", importHash: "older" },
    ]);
    void reader.counts(3);
    expect(await solvesOfPoint(reader, key, point, read(3))).toBeNull();
  } finally {
    await db.close();
  }
});

test("a recent DNF and one time cannot replace a line with a single dot", async () => {
  const day = 86_400_000;
  const now = 100 * day;
  const reader = createProgressReader({
    solves: {
      scopedSeries: async () => ({
        startedAt: Float64Array.of(day, 2 * day, now - day, now),
        values: Float64Array.of(14_000, 13_000, Infinity, 12_000),
      }),
    },
  } as unknown as Parameters<typeof createProgressReader>[0]);
  const model = await reader.readProgress(
    { kind: "session", id: "main", event: "333" },
    {
      revision: 1,
      now,
      width: 300,
      stat: "single",
      timeZone: "UTC",
      range: "days30",
    },
  );
  expect(model.trend?.range).toBe("all");
  expect(model.series.map((point) => point?.value)).toEqual([
    14_000,
    13_000,
    undefined,
    12_000,
  ]);
});
