import type { Change, Page } from "@cubehaus/sync";
import { accountRows, validChange } from "@cubehaus/sync";
import {
  applyPage,
  type Database,
  localInfo,
  outbox,
  replayParked,
} from "@cubehaus/sync/local";
import { expect, it } from "vitest";
import { createActivityStore } from "./activity";
import type { Db } from "./db";
import { migrate } from "./migrations";
import { createNodeDb } from "./node-db";
import { installSyncJournal } from "./sync-journal";

const raw = (db: Db): Database => ({
  all: (sql, params) => db.all(sql, params),
  async batch(statements) {
    for (const { sql, params } of statements) await db.all(sql, params);
  },
});

async function apply(db: Db, page: Page) {
  await db.all("BEGIN IMMEDIATE");
  try {
    await applyPage(raw(db), "account", page);
    await db.all("COMMIT");
  } catch (error) {
    await db.all("ROLLBACK");
    throw error;
  }
}

async function attached() {
  const db = createNodeDb(":memory:");
  await migrate(db);
  await installSyncJournal(db);
  await db.batch([{ sql: "UPDATE sync_meta SET account = 'account'" }]);
  return { db, info: await localInfo(db) };
}

const other = "901113d2-d866-4523-992c-dfd866effb9a";
const fields = {
  device: other,
  section: "pll",
  event: "333",
  day: "2026-12-07",
  started_at: 1_000,
  ended_at: 61_000,
  active_ms: 40_000,
  counts: '{"right":12,"wrong":2}',
};
const remote: Change = {
  table: "activity",
  key: ["far"],
  fields,
  stamp: `5000:0:${other}`,
  create: true,
};
const stretch = {
  id: "near",
  section: "timer" as const,
  event: "333",
  day: "2026-12-07",
  startedAt: 2_000,
  endedAt: 9_000,
  activeMs: 7_000,
  counts: { solves: 1 },
};

it("sends a finished stretch whole, not the stretch in progress, and its later growth whole", async () => {
  const { db, info } = await attached();
  const store = createActivityStore(db);
  await store.write("tab", 0, info.device, [], stretch);
  expect(await outbox(raw(db))).toEqual([]);
  await store.write("tab", 0, info.device, [stretch], null);
  await store.write(
    "tab",
    0,
    info.device,
    [{ ...stretch, activeMs: 8_000, endedAt: 10_000 }],
    null,
    {
      seen: new Set(["near"]),
    },
  );
  const changes = await outbox(raw(db));
  expect(
    changes.map((change) => [
      change.create ?? false,
      change.fields.active_ms,
      change.fields.section,
    ]),
  ).toEqual([
    [true, 7_000, "timer"],
    [false, 8_000, "timer"],
  ]);
  expect(changes.every((change) => validChange(change, info.device))).toBe(
    true,
  );
  await db.close();
});

it("stretches from another device arrive as their own rows and a delete removes them", async () => {
  const { db, info } = await attached();
  const store = createActivityStore(db);
  await store.write("tab", 0, info.device, [stretch], null);
  await apply(db, { cursor: 1, more: false, changes: [remote] });
  expect(
    (await store.read()).map((row) => [row.id, row.device, row.activeMs]),
  ).toEqual([
    ["far", other, 40_000],
    ["near", info.device, 7_000],
  ]);
  // Activity deleted on the other device: our own row and the stretch in progress go too.
  await store.write("tab", 0, info.device, [], { ...stretch, id: "open" });
  const deletes: Change[] = ["far", "near", "open"].map((id, i) => ({
    table: "activity",
    key: [id],
    fields: {},
    stamp: `${9000 + i}:0:${other}`,
    deleted: 9000,
  }));
  await apply(db, { cursor: 2, more: false, changes: deletes });
  expect(await store.read()).toEqual([]);
  expect((await outbox(raw(db))).map((change) => change.key[0])).toEqual([]);
  expect(accountRows([remote, ...deletes]).activity).toEqual([]);
  await db.close();
});

it("the account's rows give the activity table in Download my data", () => {
  expect(accountRows([remote]).activity).toEqual([
    { id: "far", ...fields, updated_at: 5000 },
  ]);
});

it("changes an older app parked as an unknown table apply once the table is known", async () => {
  const { db } = await attached();
  await db.batch([
    {
      sql: `INSERT INTO sync_dead (table_name, row_key, payload, reason, at)
        VALUES ('activity', '["far"]', ?, 'Unknown table', 1)`,
      params: [JSON.stringify(remote)],
    },
    {
      sql: `INSERT INTO sync_dead (table_name, row_key, payload, reason, at)
        VALUES ('solve', '["x"]', '{}', 'FOREIGN KEY constraint failed', 1)`,
    },
  ]);
  expect(await replayParked(raw(db))).toBe(1);
  expect(await replayParked(raw(db))).toBe(0);
  expect((await createActivityStore(db).read()).map((row) => row.id)).toEqual([
    "far",
  ]);
  expect(await db.all("SELECT table_name FROM sync_dead")).toEqual([
    { table_name: "solve" },
  ]);
  expect(await outbox(raw(db))).toEqual([]);
  await db.close();
});

it("refuses an activity row whose parts disagree", () => {
  const valid = (patch: Record<string, unknown>) =>
    validChange({ ...remote, fields: { ...fields, ...patch } }, other, 10_000);
  expect(valid({})).toBe(true);
  expect(valid({ active_ms: 60_001 })).toBe(false);
  expect(valid({ ended_at: 500 })).toBe(false);
  expect(valid({ day: "7.12.2026" })).toBe(false);
  expect(valid({ counts: '{"right":-1}' })).toBe(false);
  expect(valid({ counts: "[1]" })).toBe(false);
  expect(valid({ section: "a later section" })).toBe(false);
  expect(valid({ section: "newtrainer" })).toBe(true);
  expect(
    validChange({ ...remote, fields: { section: "pll" } }, other, 10_000),
  ).toBe(false);
});

it("a stretch deleted on every device stays deleted when its growth reaches the server after the deletion", async () => {
  const log: Change[] = [];
  const pause = () => new Promise((done) => setTimeout(done, 5));
  async function push(db: Db) {
    log.push(...(await outbox(raw(db))));
  }
  async function pull(db: Db) {
    const { cursor } = await localInfo(db);
    if (log.length > cursor)
      await apply(db, {
        cursor: log.length,
        more: false,
        changes: log.slice(cursor),
      });
  }
  const a = await attached();
  const b = await attached();
  const first = createActivityStore(a.db);
  const second = createActivityStore(b.db);
  const started = Date.now() - 60_000;
  const open = {
    ...stretch,
    id: "open",
    startedAt: started,
    endedAt: started + 7_000,
  };
  // B has a stretch open and sends it (the page was hidden for a moment).
  await second.write("tab", 0, b.info.device, [], open, { final: true });
  await push(b.db);
  await pull(a.db);
  expect((await first.read()).map((row) => row.id)).toEqual(["open"]);
  await pause();
  // A deletes all activity on every device.
  await first.clear();
  await push(a.db);
  await pause();
  // B has not heard yet: the stretch grew and its growth goes up after the deletion.
  const seen = new Set(["open"]);
  await second.write(
    "tab",
    0,
    b.info.device,
    [],
    { ...open, endedAt: open.endedAt + 5_000, activeMs: open.activeMs + 5_000 },
    { final: true, seen },
  );
  await push(b.db);
  await pull(a.db);
  await pull(b.db);
  expect(await first.read()).toEqual([]);
  expect(await second.read()).toEqual([]);
  expect(accountRows(log).activity).toEqual([]);
  // B keeps writing the old stretch: it is not taken back in.
  await second.write("tab", 0, b.info.device, [], open, { final: true, seen });
  expect(await second.read()).toEqual([]);
  // What is recorded after the deletion is kept and reaches the other device.
  await pause();
  const later = Date.now() + 1_000;
  const fresh = {
    ...stretch,
    id: "fresh",
    startedAt: later,
    endedAt: later + 7_000,
  };
  await second.write("tab", 0, b.info.device, [fresh], null);
  await push(b.db);
  await pull(a.db);
  expect((await first.read()).map((row) => row.id)).toEqual(["fresh"]);
  expect(accountRows(log).activity.map((row) => row.id)).toEqual(["fresh"]);
  await a.db.close();
  await b.db.close();
});
