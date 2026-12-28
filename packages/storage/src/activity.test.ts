import type { ActivityStretch } from "@cubehaus/core";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createActivityStore } from "./activity";
import { BackupFormatError, restore, snapshot } from "./backup";
import type { Db } from "./db";
import { migrate } from "./migrations";
import { createNodeDb } from "./node-db";

const stretch: ActivityStretch = {
  id: "stretch",
  section: "slow",
  event: "333",
  day: "2026-12-07",
  startedAt: 1_000,
  endedAt: 3_000,
  activeMs: 2_000,
  counts: { slowRuns: 1, slowTicks: 7 },
};

let db: Db;
let clock = 10_000;
const now = () => clock++;
beforeEach(async () => {
  db = createNodeDb(":memory:");
  await migrate(db);
});
afterEach(async () => {
  await db.close();
});

test("schema 10 upgrades with an empty record, recording on, and every row kept", async () => {
  const old = createNodeDb(":memory:");
  try {
    await migrate(old, 10);
    await old.batch([
      { sql: "INSERT INTO setting VALUES ('test', 'kept', 1)" },
      {
        sql: `INSERT INTO session (id, name, event, order_key, created_at, updated_at)
          VALUES ('s', 'Main', '333', 'a0', 1, 1)`,
      },
    ]);
    const before = await old.all("SELECT * FROM session");
    expect(await migrate(old)).toBe(12);
    expect(await old.all("SELECT value FROM setting")).toEqual([
      { value: "kept" },
    ]);
    expect(await old.all("SELECT * FROM session")).toEqual(before);
    const store = createActivityStore(old);
    expect(await store.read()).toEqual([]);
    expect(await store.state()).toEqual({ enabled: true, generation: 0 });
  } finally {
    await old.close();
  }
});

test("a stretch in progress reads as a row and a dead tab's draft is recovered once", async () => {
  const store = createActivityStore(db, now);
  await store.write("tab", 0, "device", [], stretch);
  expect(await store.read()).toEqual([{ ...stretch, device: "device" }]);
  expect(await db.all("SELECT id FROM activity")).toEqual([]);
  expect(await store.writers()).toEqual([{ writer: "tab" }]);
  await store.recover("tab");
  await store.recover("tab");
  expect(await store.writers()).toEqual([]);
  expect(await store.read()).toEqual([{ ...stretch, device: "device" }]);
});

test("a hidden page's stretch goes to the synced table and may grow after", async () => {
  const store = createActivityStore(db, now);
  await store.write("tab", 0, null, [], stretch, { final: true });
  expect(await db.all("SELECT id FROM activity")).toEqual([{ id: "stretch" }]);
  const grown = { ...stretch, endedAt: 9_000, activeMs: 5_000 };
  await store.write("tab", 0, null, [], grown, { seen: new Set(["stretch"]) });
  expect(await store.read()).toMatchObject([{ activeMs: 5_000 }]);
  await store.write("tab", 0, null, [grown], null, {
    seen: new Set(["stretch"]),
  });
  expect(await db.all("SELECT active_ms FROM activity_draft")).toEqual([]);
  expect(await db.all("SELECT active_ms FROM activity")).toEqual([
    { active_ms: 5_000 },
  ]);
});

test("a recorded stretch keeps growing after the wall clock moves backwards", async () => {
  let wall = 10_000;
  const store = createActivityStore(db, () => wall);
  await store.write("tab", 0, null, [], stretch, { final: true });

  wall = 1_000;
  const grown = { ...stretch, endedAt: 4_000, activeMs: 3_000 };
  await store.write("tab", 0, null, [], grown);
  expect(await store.read()).toEqual([{ ...grown, device: null }]);

  await store.recover("tab");
  expect(await store.read()).toEqual([{ ...grown, device: null }]);
});

test("a row deleted since it was written is not brought back", async () => {
  const store = createActivityStore(db, now);
  await store.write("tab", 0, null, [], stretch, { final: true });
  await db.batch([{ sql: "DELETE FROM activity" }]); // a delete pulled from another device
  const seen = new Set(["stretch"]);
  await store.write("tab", 0, null, [], stretch, { seen });
  await store.write("tab", 0, null, [stretch], null, { seen });
  expect(await store.read()).toEqual([]);
  expect(await store.exists("stretch")).toBe(false);
});

test("off stops writes; clearing drops writes made before it", async () => {
  const store = createActivityStore(db, now);
  await store.enable(false);
  await store.write("tab", 0, null, [stretch], null);
  expect(await store.read()).toEqual([]);
  await store.enable(true);
  const { generation } = await store.state();
  await store.write("tab", generation, null, [stretch], null);
  expect(await store.exists(stretch.id)).toBe(true);
  await store.clear();
  expect(await store.state()).toEqual({
    enabled: true,
    generation: generation + 1,
  });
  await store.write(
    "tab",
    generation,
    null,
    [{ ...stretch, id: "late" }],
    null,
  );
  expect(await store.read()).toEqual([]);
  // Started before the clear on any device: not taken back in, even under the new
  // generation; started after it: kept.
  await store.write(
    "tab",
    generation + 1,
    null,
    [{ ...stretch, id: "before" }],
    null,
  );
  expect(await store.read()).toEqual([]);
  await store.write(
    "tab",
    generation + 1,
    null,
    [{ ...stretch, id: "new", startedAt: clock + 10, endedAt: clock + 2_010 }],
    null,
  );
  expect((await store.read()).map((row) => row.id)).toEqual(["new"]);
});

test("a backup from before the clear brings its stretches back and moves the mark", async () => {
  const store = createActivityStore(db, now);
  // A database in use (not a first start, whose settings a restore replaces).
  await db.batch([
    {
      sql: "INSERT INTO folder (id, name, order_key, created_at, updated_at) VALUES ('f', 'F', 'a0', 1, 1)",
    },
  ]);
  await store.write("tab", 0, null, [stretch], null);
  const file = await snapshot(db);
  await store.clear();
  expect(await store.read()).toEqual([]);
  await restore(db, file);
  expect((await store.read()).map((row) => row.id)).toEqual(["stretch"]);
  const [mark] = await db.all<{ value: string }>(
    "SELECT value FROM setting WHERE key = 'activity.clearedBefore'",
  );
  expect(Number(mark?.value)).toBe(stretch.startedAt);
  // The rows that came back are written again as they grow.
  await store.write(
    "tab",
    (await store.state()).generation,
    null,
    [{ ...stretch, endedAt: 4_000, activeMs: 3_000 }],
    null,
    { seen: new Set(["stretch"]) },
  );
  expect((await store.read()).map((row) => row.activeMs)).toEqual([3_000]);
});

test("another tab cannot write activity from before recording was turned off and on", async () => {
  const first = createActivityStore(db, now);
  const second = createActivityStore(db, now);
  const stale = await second.state();
  await second.write("second", stale.generation, null, [], stretch);
  await first.enable(false);
  await first.enable(true);

  await second.write(
    "second",
    stale.generation,
    null,
    [{ ...stretch, endedAt: 4_000, activeMs: 3_000 }],
    { ...stretch, id: "while-off" },
  );
  expect(await first.read()).toEqual([{ ...stretch, device: null }]);

  const current = await second.state();
  await second.write("second", current.generation, null, [], {
    ...stretch,
    id: "after-enable",
  });
  expect((await first.read()).map((row) => row.id).sort()).toEqual([
    "after-enable",
    "stretch",
  ]);
});

test("the backup holds the record, the stretch in progress included, and restores it once", async () => {
  const store = createActivityStore(db, now);
  const finished = {
    ...stretch,
    id: "finished",
    section: "timer" as const,
    counts: { solves: 3 },
  };
  await store.write("tab", 0, "device", [finished], stretch);
  const file = await snapshot(db);
  expect(file.schema).toBe(12);
  expect(file.tables.activity).toEqual([
    expect.objectContaining({
      id: "finished",
      section: "timer",
      counts: '{"solves":3}',
      active_ms: 2_000,
    }),
    expect.objectContaining({
      id: "stretch",
      section: "slow",
      device: "device",
    }),
  ]);
  const target = createNodeDb(":memory:");
  try {
    await migrate(target);
    await restore(target, file);
    await restore(target, file);
    expect(
      (await createActivityStore(target).read()).map((row) => row.id).sort(),
    ).toEqual(["finished", "stretch"]);
  } finally {
    await target.close();
  }
});

test.each([
  { column: "day", value: "2026-02-30" },
  { column: "counts", value: '{"solves":"many"}' },
])(
  "the backup preview refuses malformed activity $column",
  async ({ column, value }) => {
    const store = createActivityStore(db, now);
    await store.write("tab", 0, null, [stretch], null);
    const file = await snapshot(db);
    file.tables.activity = (file.tables.activity ?? []).map((row) => ({
      ...row,
      id: "malformed",
      [column]: value,
    }));
    await expect(restore(db, file, { dryRun: true })).rejects.toThrow(
      BackupFormatError,
    );
    await expect(restore(db, file)).rejects.toThrow(BackupFormatError);
    expect(await store.read()).toEqual([{ ...stretch, device: null }]);
  },
);
