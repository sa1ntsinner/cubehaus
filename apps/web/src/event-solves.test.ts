import { eventBests } from "@cubehaus/stats";
import {
  createStore,
  migrate,
  type Store,
  sessionRecordsKey,
} from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { expect, test } from "vitest";
import { readEvent, resultSizes, solvesOfKind } from "./event-solves";
import { createProgressReader } from "./progress-worker";
import { createSocialReader } from "./social/reader";
import {
  bestsOfHistory,
  bestsOfSessions,
  seedBests,
} from "./testing/bests-history";

const now = Date.UTC(2026, 10, 4, 12);
const options = {
  revision: 1,
  now,
  width: 300,
  stat: null,
  timeZone: "UTC",
} as const;

async function withHistory(
  run: (store: Store, open: { id: string }) => Promise<void>,
) {
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    const store = createStore(db, () => now);
    const open = await store.sessions.create({ name: "3×3", event: "333" });
    await seedBests(store, open);
    await run(store, open);
  } finally {
    await db.close();
  }
}

/** The profile's 3×3 row, by Progress's names. */
async function profileBests(store: Store) {
  const { summary } = await createSocialReader(store).read(now);
  const row = summary.bests.find(({ e }) => e === "333");
  return { single: row?.s, ao5: row?.a5, ao12: row?.a12, ao100: row?.a100 };
}

test("Progress states the bests of the session on show, the profile the person's", async () => {
  await withHistory(async (store, open) => {
    // Every solve of the puzzle as one row, the rule the profile had: a better ao5 and
    // ao12 than any session holds, and the same ao100.
    const all = solvesOfKind(
      await readEvent(store, await store.sessions.list(), "333"),
      "333",
    );
    const merged = Object.fromEntries(
      eventBests(
        { values: all.values, session: all.values.map(() => 0) },
        "time",
      ).map(({ name, series, records }) => [
        name,
        Math.round(series[records.at(-1) as number] as number),
      ]),
    );
    expect(merged).toEqual({
      single: 6_160,
      ao5: 7_500,
      ao12: 8_715,
      ao100: 10_860,
    });

    expect(await profileBests(store)).toEqual(bestsOfHistory);
    const reader = createProgressReader(store);
    const names = new Map(
      (await store.sessions.list()).map(({ id, name }) => [id, name]),
    );
    for (const id of names.keys()) {
      const { records, beaten, trend } = await reader.readProgress(
        { kind: "session", id, event: "333" },
        options,
      );
      const name = id === open.id ? "open" : names.get(id);
      expect(
        Object.fromEntries(
          records.map(({ name, value }) => [name, Math.round(value)]),
        ),
      ).toEqual(bestsOfSessions[name as keyof typeof bestsOfSessions]);
      expect(new Set(records.map(({ sessionId }) => sessionId))).toEqual(
        new Set([id]),
      );
      // One session has no best to tell from another's.
      expect(beaten).toEqual([]);
      // The chart keeps the lowest point of its own line.
      if (id === open.id) expect(trend?.record?.value).toBeCloseTo(10_860);
      // Each opens over its own solves.
      for (const { name, rows, sessionId, unbroken } of records) {
        const solves = await store.solves.atRows(rows);
        expect(solves).toHaveLength(resultSizes[name]);
        expect(new Set(solves.map((solve) => solve.sessionId))).toEqual(
          new Set([sessionId]),
        );
        expect(unbroken).toBe(true);
      }
    }
  });
});

test("a session in the trash holds no bests; one merged into another is that session", async () => {
  await withHistory(async (store, open) => {
    const idOf = async (name: string) =>
      (await store.sessions.list()).find((each) => each.name === name)?.id ??
      "";
    await store.sessions.remove(await idOf("Older"));
    expect((await profileBests(store)).ao12).toBeGreaterThan(
      bestsOfHistory.ao12,
    );
    // The person says the two are one: their solves are consecutive now.
    await store.sessions.merge([await idOf("Short")], open.id);
    expect((await profileBests(store)).ao5).toBe(7_500);
  });
});

const standard = "D2 B2 U' F2 L2 U R2 D' B2 U2 L' F D2 R B' U L2 D F' R2";
const pll = "R U R' U' R' F R2 U' R' U' R U R' F'";

test("drill solves are in no best and no barrier; the full solves around them follow each other", async () => {
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    const store = createStore(db, () => now);
    const mixed = await store.sessions.create({ name: "Mixed", event: "333" });
    const cases = await store.sessions.create({ name: "Cases", event: "333" });
    let n = 0;
    const add = (sessionId: string, timeMs: number, more: object) =>
      store.solves.add({
        id: `s${String(n).padStart(3, "0")}`,
        sessionId,
        event: "333",
        timeMs,
        plus2: 0,
        dnf: false,
        scramble: standard,
        startedAt: now - 86_400_000 + n++ * 60_000,
        inspectionMs: null,
        comment: null,
        input: "keyboard",
        ...more,
      });
    // Five full solves, a case from before the field after the third, and one that says
    // which drill it was, on a scramble that says nothing.
    for (const ms of [11_000, 11_200, 11_400]) await add(mixed.id, ms, {});
    await add(mixed.id, 2_100, { scramble: pll });
    await add(mixed.id, 6_900, { drill: "easy-cross" });
    for (const ms of [11_600, 11_800]) await add(mixed.id, ms, {});
    // A session of cases, with one full solve among them.
    for (let i = 0; i < 12; i++)
      await add(cases.id, 2_000 + i * 10, { scramble: pll });
    await add(cases.id, 12_000, {});

    const bests = [
      ["single", 11_000],
      ["ao5", 11_400],
    ];
    const stats = await createSocialReader(store).read(now);
    expect(stats.summary.bests).toEqual([
      { e: "333", s: 11_000, a5: 11_400, a12: null, a100: null },
    ]);
    const ids = stats.earned.map(({ id }) => id);
    expect(ids).toContain("s:333:12");
    expect(ids).not.toContain("s:333:10");
    // Practice all the same.
    expect(stats.summary.solves).toBe(20);

    const reader = createProgressReader(store);
    const read = (scope: Parameters<typeof reader.readProgress>[0]) =>
      reader.readProgress(scope, { ...options, stat: "ao5" });
    const full = await read({ kind: "session", id: mixed.id, event: "333" });
    expect(full.records.map(({ name, value }) => [name, value])).toEqual(bests);
    expect(full).toMatchObject({ count: 5, drills: false });
    expect(full.trend).toMatchObject({ value: 11_400, best: true });
    // The day counts all seven, its best among the full ones.
    expect(full.totals).toMatchObject([{ count: 7, best: 11_000 }]);
    // The last of the five on the line is the session's seventh, as the list numbers it.
    expect(full.trend?.end).toMatchObject({ index: 4, no: 7 });
    const window = await reader.solves(full.key, 4);
    expect(window?.unbroken).toBe(false);
    expect(
      (await store.solves.atRows(window?.rows ?? [])).map(({ id }) => id),
    ).toEqual(["s000", "s001", "s002", "s005", "s006"]);

    // Mostly cases: their own line, with nothing on it called a best.
    const drilled = await read({ kind: "session", id: cases.id, event: "333" });
    expect(drilled).toMatchObject({ count: 12, drills: true });
    // Its bests are of its one full solve.
    expect(drilled.records.map(({ name, value }) => [name, value])).toEqual([
      ["single", 12_000],
    ]);
    expect(drilled.trend?.best).toBe(false);
    expect(drilled.trend?.comparisons.map(({ key }) => key)).not.toContain(
      "best",
    );
    expect(await reader.coach(drilled.key)).toBeNull();
  } finally {
    await db.close();
  }
});

test("the line of several sessions never goes under the bests beside it", async () => {
  await withHistory(async (store) => {
    const reader = createProgressReader(store);
    const ids = (await store.sessions.list()).map(({ id }) => id);
    for (const stat of ["single", "ao5", "ao12", "ao100"] as const) {
      const { trend, records } = await reader.readProgress(
        { kind: "selection", ids, event: "333" },
        { ...options, stat },
      );
      expect(trend?.record?.value).toBeCloseTo(bestsOfHistory[stat]);
      expect(records.find(({ name }) => name === stat)?.value).toBeCloseTo(
        bestsOfHistory[stat],
      );
    }
  });
});

test("a folder and a selection state their own sessions' bests, and which of them others beat", async () => {
  await withHistory(async (store, open) => {
    const reader = createProgressReader(store);
    const falling = (await store.sessions.list()).find(
      ({ name }) => name === "Falling",
    )?.id as string;
    const folder = await store.folders.create("F", [open.id, falling]);
    const figures = ({ records }: { records: { value: number }[] }) =>
      records.map(({ value }) => Math.round(value));
    const { single, ao5, ao12, ao100 } = bestsOfSessions.open;
    for (const scope of [
      { kind: "folder", id: folder.id, event: "333" },
      { kind: "selection", ids: [open.id, falling], event: "333" },
    ] as const) {
      const model = await reader.readProgress(scope, options);
      expect(figures(model)).toEqual([single, ao5, ao12, ao100]);
      // Short has a faster single and Older a better ao12.
      expect(model.beaten).toEqual(["single", "ao12"]);
    }
    // Another scope of the same history is another answer, and so is the next revision.
    const one = { kind: "session", id: falling, event: "333" } as const;
    expect(figures(await reader.readProgress(one, options))).toEqual([
      14_000, 16_000,
    ]);
    await store.solves.setPenalty("bests-Falling-006", {
      plus2: 0,
      dnf: true,
    });
    const next = await reader.readProgress(one, { ...options, revision: 2 });
    expect(figures(next)[0]).toBe(15_000);
  });
});

test("a session kept out of the records holds its own bests and lends them to nothing", async () => {
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    const store = createStore(db, () => now);
    const main = await store.sessions.create({ name: "Main", event: "333" });
    const tests = await store.sessions.create({ name: "Tests", event: "333" });
    let n = 0;
    const add = (sessionId: string, timeMs: number, daysAgo: number) =>
      store.solves.add({
        id: `s${String(n).padStart(3, "0")}`,
        sessionId,
        event: "333",
        timeMs,
        plus2: 0,
        dnf: false,
        scramble: standard,
        startedAt: now - daysAgo * 86_400_000 + n++ * 60_000,
        inspectionMs: null,
        comment: null,
        mark: "cross",
        crossColour: "white",
        input: "keyboard",
      });
    for (const ms of [11_000, 11_200, 11_400, 11_600, 11_800])
      await add(main.id, ms, 1);
    for (const ms of [6_160, 6_300, 6_400, 6_500, 6_600])
      await add(tests.id, ms, 0);
    const { id: folderId } = await store.folders.create("Both", [
      main.id,
      tests.id,
    ]);
    const reader = createProgressReader(store);
    let revision = 1;
    const read = async (scope: Parameters<typeof reader.readProgress>[0]) => {
      const model = await reader.readProgress(scope, {
        ...options,
        revision: ++revision,
      });
      return { model, single: model.records[0]?.value, count: model.count };
    };
    const folder = { kind: "folder", id: folderId, event: "333" } as const;
    const selection = {
      kind: "selection",
      ids: [main.id, tests.id],
      event: "333",
    } as const;
    const own = { kind: "session", id: tests.id, event: "333" } as const;
    const profile = async () => (await profileBests(store)).single;
    const marks = async () =>
      (await store.goals.marks(now - 9 * 86_400_000, now + 86_400_000)).length;

    expect(await profile()).toBe(6_160);
    expect(await read(folder)).toMatchObject({ single: 6_160, count: 10 });

    await store.settings.set(sessionRecordsKey(tests.id), "off");
    expect(await profile()).toBe(11_000);
    for (const scope of [folder, selection])
      expect(await read(scope)).toMatchObject({ single: 11_000, count: 5 });
    expect((await store.solves.colourSeries(selection)).colours).toHaveLength(
      5,
    );
    expect(
      (await store.solves.scopedScrambles(selection)).scrambles,
    ).toHaveLength(5);
    expect(await marks()).toBe(5);
    // Its own page keeps them; the coach says nothing of it.
    const kept = await read(own);
    expect(kept).toMatchObject({ single: 6_160, count: 5 });
    expect(await reader.coach(kept.model.key)).toBeNull();
    // The main session is not told that a faster single stands elsewhere.
    expect((await read(folder)).model.beaten).toEqual([]);
    // The days at the cube and the solves are practice all the same.
    const { summary, streak, earned } =
      await createSocialReader(store).read(now);
    expect(summary.solves).toBe(10);
    expect(streak).toEqual({ days: 2, today: true });
    expect(earned.map(({ id }) => id)).not.toContain("s:333:10");

    await store.settings.set(sessionRecordsKey(tests.id), "on");
    expect(await profile()).toBe(6_160);
    expect(await read(folder)).toMatchObject({ single: 6_160, count: 10 });
    expect(await marks()).toBe(10);
  } finally {
    await db.close();
  }
});
