import type { Change, Page } from "@cubehaus/sync";
import {
  applyChoice,
  beginStage,
  commitStage,
  devicePlan,
  dropStage,
  foldTwins,
  originsWanted,
  recordOrigins,
  type SourceDecision,
  SourceQuestion,
  stagePage,
} from "@cubehaus/sync/choice";
import {
  applyPage,
  type Database,
  localInfo,
  outbox,
} from "@cubehaus/sync/local";
import { afterEach, describe, expect, it } from "vitest";
import type { Db } from "./db";
import { migrate } from "./migrations";
import { createNodeDb } from "./node-db";
import { installSyncJournal, seedSyncJournal } from "./sync-journal";

const phone = "11111111-1111-4111-8111-111111111111";
const tablet = "22222222-2222-4222-8222-222222222222";
const account = "account";
const now = Date.now();

const open: Db[] = [];
afterEach(async () => {
  for (const db of open.splice(0)) await db.close();
});

function raw(db: Db): Database {
  return {
    all: (sql, params) => db.all(sql, params),
    async batch(statements) {
      for (const { sql, params } of statements) await db.all(sql, params);
    },
  };
}

/** As the database worker runs a call: one transaction, rolled back on any error. */
async function tx<T>(db: Db, work: () => Promise<T>) {
  await db.all("BEGIN IMMEDIATE");
  await db.all("PRAGMA defer_foreign_keys = ON");
  try {
    const result = await work();
    await db.all("COMMIT");
    return result;
  } catch (error) {
    await db.all("ROLLBACK");
    throw error;
  }
}

async function device(local: { solves?: number; settings?: string } = {}) {
  const db = createNodeDb(":memory:");
  open.push(db);
  await migrate(db);
  await installSyncJournal(db);
  if (local.solves) {
    await db.batch([
      {
        sql: "INSERT INTO session (id, name, event, order_key, created_at, updated_at) VALUES ('mine', 'Mine', '333', 'a', 1, 1)",
      },
    ]);
    for (let i = 0; i < local.solves; i++)
      await db.batch([
        {
          sql: "INSERT INTO solve (id, session_id, event, time_ms, scramble, started_at, input, updated_at) VALUES (?, 'mine', '333', ?, 'R U', ?, 'timer', 1)",
          params: [`local-${i}`, 10_000 + i, 1_000_000 + i * 60_000],
        },
      ]);
  }
  if (local.settings)
    await db.batch([
      {
        sql: "INSERT INTO setting (key, value, updated_at) VALUES ('settings.global', ?, 1)",
        params: [local.settings],
      },
    ]);
  return db;
}

let counter = 0;
const stamp = (from: string) => `${now - 1000}:${++counter}:${from}`;

function session(id: string, from: string, name = id, order = id): Change {
  return {
    table: "session",
    key: [id],
    stamp: stamp(from),
    fields: {
      name,
      event: "333",
      order_key: order,
      archived: 0,
      created_at: 1,
      folder_id: null,
    },
    create: true,
  };
}

function solve(
  id: string,
  sessionId: string,
  from: string,
  time: number,
  started: number,
): Change {
  return {
    table: "solve",
    key: [id],
    stamp: stamp(from),
    fields: {
      session_id: sessionId,
      event: "333",
      time_ms: time,
      plus2: 0,
      dnf: 0,
      scramble: "R U",
      started_at: started,
      inspection_ms: null,
      comment: null,
      input: "timer",
      import_source: null,
      import_hash: null,
      moves: null,
      solution: null,
      cubes_solved: null,
      cubes_attempted: null,
      import_extra: null,
      cross_colour: null,
      splits: null,
    },
    create: true,
  };
}

/** The account: three solves from the phone, two from the tablet in a session of its own. */
function accountPages(): Page[] {
  return [
    {
      cursor: 1,
      more: true,
      changes: [
        session("phone-session", phone),
        solve("p1", "phone-session", phone, 20_000, 5_000_000),
        solve("p2", "phone-session", phone, 21_000, 5_060_000),
        solve("p3", "phone-session", phone, 22_000, 5_120_000),
      ],
    },
    {
      cursor: 2,
      more: false,
      changes: [
        session("tablet-session", tablet),
        solve("t1", "tablet-session", tablet, 30_000, 6_000_000),
        solve("t2", "tablet-session", tablet, 31_000, 6_060_000),
      ],
    },
  ];
}

async function stage(db: Db, pages = accountPages()) {
  await tx(db, () => beginStage(raw(db), account));
  for (const page of pages)
    await tx(db, () => stagePage(raw(db), account, page));
}

async function ask(db: Db) {
  try {
    await tx(db, () =>
      commitStage(raw(db), account, null, seedSyncJournal(), now),
    );
  } catch (error) {
    if (error instanceof SourceQuestion) return error.plan;
    throw error;
  }
  return null;
}

const commit = (db: Db, decision: SourceDecision | null) =>
  tx(db, () => commitStage(raw(db), account, decision, seedSyncJournal(), now));

async function live(db: Db) {
  return (
    await db.all<{ id: string }>(
      `SELECT s.id FROM solve s JOIN session v ON v.id = s.session_id
      WHERE s.deleted_at IS NULL AND v.deleted_at IS NULL ORDER BY s.id`,
    )
  ).map((row) => row.id);
}

describe("choosing which devices' solves to keep", () => {
  it("asks when both sides hold solves and changes nothing until the answer", async () => {
    const db = await device({ solves: 2 });
    const before = await outbox(db);
    await stage(db);
    const plan = await ask(db);
    const me = (await localInfo(db)).device;
    expect(plan).toMatchObject({
      mode: "first",
      ask: true,
      device: me,
      sources: [
        { device: me, solves: 2, shared: 0 },
        { device: tablet, solves: 2, shared: 0, first: 6_000_000 },
        { device: phone, solves: 3, shared: 0, last: 5_120_000 },
      ],
    });
    // Rolled back: this device is as it was, not even signed in yet.
    expect(await live(db)).toEqual(["local-0", "local-1"]);
    expect(await outbox(db)).toEqual(before);
    expect((await localInfo(db)).account).toBeNull();
  });

  it("merges everything with every device ticked, as the silent merge did", async () => {
    const db = await device({ solves: 2 });
    await stage(db);
    const { count } = await commit(db, { drop: [] });
    expect(count).toBe(2);
    expect(await live(db)).toEqual([
      "local-0",
      "local-1",
      "p1",
      "p2",
      "p3",
      "t1",
      "t2",
    ]);
    expect(await localInfo(db)).toMatchObject({
      account,
      cursor: 2,
      attached: 0,
    });
    const pushed = await outbox(db);
    expect(pushed.filter((change) => change.table === "solve")).toHaveLength(2);
    expect(pushed.every((change) => change.deleted == null)).toBe(true);
    expect(await db.all("SELECT count(*) AS n FROM sync_stage")).toEqual([
      { n: 0 },
    ]);
  });

  it("applies at once without asking when only the account holds solves", async () => {
    const db = await device();
    await stage(db);
    expect(await ask(db)).toBeNull();
    expect(await live(db)).toEqual(["p1", "p2", "p3", "t1", "t2"]);
  });

  it("applies at once without asking when only this device holds solves", async () => {
    const db = await device({ solves: 2 });
    await stage(db, [{ cursor: 3, more: false, changes: [] }]);
    expect(await ask(db)).toBeNull();
    expect(await live(db)).toEqual(["local-0", "local-1"]);
    expect(await localInfo(db)).toMatchObject({ account, cursor: 3 });
  });

  it("sends an unticked device's solves, and its emptied session, to the trash on every device", async () => {
    const db = await device({ solves: 2 });
    await stage(db);
    await commit(db, { drop: [tablet] });
    expect(await live(db)).toEqual(["local-0", "local-1", "p1", "p2", "p3"]);
    // The tablet's session went whole, its solves hidden with it, restorable in one step.
    expect(
      await db.all(
        "SELECT id, deleted_at FROM session WHERE id = 'tablet-session'",
      ),
    ).toEqual([{ id: "tablet-session", deleted_at: now }]);
    expect(
      await db.all(
        "SELECT count(*) AS n FROM solve WHERE id IN ('t1', 't2') AND deleted_at IS NULL",
      ),
    ).toEqual([{ n: 2 }]);
    const trash = (await outbox(db)).filter(
      (change) => change.table === "session",
    );
    expect(trash).toMatchObject([
      { key: ["mine"], create: true },
      { key: ["tablet-session"], deleted: now },
    ]);
    // Nothing removed for good.
    expect((await outbox(db)).some((change) => change.purge)).toBe(false);
  });

  it("trashes solves one by one where their session keeps other solves", async () => {
    const db = await device({ solves: 1 });
    const pages = accountPages();
    pages[1]?.changes.push(
      solve("t3", "phone-session", tablet, 33_000, 7_000_000),
    );
    await stage(db, pages);
    await commit(db, { drop: [tablet] });
    expect(
      await db.all("SELECT id, deleted_at FROM solve WHERE id = 't3'"),
    ).toEqual([{ id: "t3", deleted_at: now }]);
    expect(
      await db.all("SELECT deleted_at FROM session WHERE id = 'phone-session'"),
    ).toEqual([{ deleted_at: null }]);
  });

  it("keeps this device's solves out of the account's live rows when it is unticked", async () => {
    const db = await device({ solves: 2 });
    await stage(db);
    await commit(db, { drop: [(await localInfo(db)).device] });
    expect(await live(db)).toEqual(["p1", "p2", "p3", "t1", "t2"]);
    const mine = (await outbox(db)).filter((change) => change.create);
    // They go up already in the trash, so another device never shows them live.
    expect(mine.map((change) => [change.key[0], change.deleted])).toEqual([
      ["mine", now],
      ["local-0", null],
      ["local-1", null],
    ]);
    expect(
      await db.all(
        "SELECT count(*) AS n FROM solve WHERE id LIKE 'local-%' AND deleted_at IS NULL",
      ),
    ).toEqual([{ n: 2 }]);
    expect(
      await db.all("SELECT deleted_at FROM session WHERE id = 'mine'"),
    ).toEqual([{ deleted_at: now }]);
  });

  it("matches the final account result across pages, never an old clean time", async () => {
    const db = await device({ solves: 3 });
    const pages = accountPages();
    pages[0]?.changes.push(
      solve("penalty", "phone-session", phone, 10_000, 1_000_000),
      solve("deleted", "phone-session", phone, 10_001, 1_060_000),
      solve("purged", "phone-session", phone, 10_002, 1_120_000),
    );
    pages[1]?.changes.push(
      {
        table: "solve",
        key: ["penalty"],
        stamp: stamp(phone),
        fields: { plus2: 1 },
      },
      {
        table: "solve",
        key: ["deleted"],
        stamp: stamp(phone),
        fields: {},
        deleted: now,
      },
      {
        table: "solve",
        key: ["purged"],
        stamp: stamp(phone),
        fields: {},
        deleted: now,
        purge: true,
      },
    );
    await stage(db, pages);
    await commit(db, { drop: [] });
    expect(await live(db)).toEqual([
      "local-0",
      "local-1",
      "local-2",
      "p1",
      "p2",
      "p3",
      "penalty",
      "t1",
      "t2",
    ]);
  });

  it("a trashed account session does not absorb a live local solve", async () => {
    const db = await device({ solves: 1 });
    const pages = accountPages();
    pages[0]?.changes.push(
      session("old", phone),
      solve("hidden", "old", phone, 10_000, 1_000_000),
    );
    pages[1]?.changes.push({
      table: "session",
      key: ["old"],
      stamp: stamp(phone),
      fields: {},
      deleted: now,
    });
    await stage(db, pages);
    await commit(db, { drop: [] });
    expect(await live(db)).toContain("local-0");
  });

  it("keeps local trash when a live account solve looks the same", async () => {
    const db = await device({ solves: 1 });
    await db.batch([
      {
        sql: "UPDATE session SET deleted_at = ? WHERE id = 'mine'",
        params: [now],
      },
    ]);
    const pages = accountPages();
    pages[0]?.changes.push(
      solve("active", "phone-session", phone, 10_000, 1_000_000),
    );
    await stage(db, pages);
    await commit(db, { drop: [] });
    expect(
      await db.all("SELECT id FROM solve WHERE session_id='mine'"),
    ).toEqual([{ id: "local-0" }]);
  });

  it("merges a matching final result and retains its import identity and local note", async () => {
    const db = await device({ solves: 1 });
    await db.batch([
      {
        sql: "UPDATE solve SET import_source='csv', import_hash='same', comment='keep'",
      },
    ]);
    const pages = accountPages();
    const accountSolve = solve(
      "shared",
      "phone-session",
      phone,
      10_000,
      1_000_000,
    );
    Object.assign(accountSolve.fields, {
      plus2: 1,
      import_source: "csv",
      import_hash: "same",
    });
    pages[0]?.changes.push(accountSolve);
    pages[1]?.changes.push({
      table: "solve",
      key: ["shared"],
      stamp: stamp(phone),
      fields: { plus2: 0 },
    });
    await stage(db, pages);
    await commit(db, { drop: [] });
    expect(
      await db.all(
        "SELECT id, import_hash, comment FROM solve WHERE time_ms=10000",
      ),
    ).toEqual([{ id: "shared", import_hash: "same", comment: "keep" }]);
  });

  it("an exact ID match stays with a kept local source and cannot absorb a second equal solve", async () => {
    const db = await device({ solves: 2 });
    await db.batch([
      {
        sql: "UPDATE solve SET time_ms=10000, started_at=1000000 WHERE id='local-1'",
      },
    ]);
    const pages = accountPages();
    pages[0]?.changes.push(
      solve("local-0", "phone-session", phone, 10_000, 1_000_000),
    );
    await stage(db, pages);
    await commit(db, { drop: [phone] });
    expect(await live(db)).toEqual(["local-0", "local-1", "t1", "t2"]);
  });

  it("counts a shared ID even when similar solves are kept separately", async () => {
    const db = await device({ solves: 1 });
    const pages = accountPages();
    pages[0]?.changes.push(
      solve("local-0", "phone-session", phone, 10_000, 1_000_000),
    );
    await stage(db, pages);
    await commit(db, { drop: [phone], keepSimilar: true });
    expect(await live(db)).toContain("local-0");
  });

  it("counts a solve both sides had once and keeps it while either side is kept", async () => {
    const twin = () => {
      const pages = accountPages();
      // The same solve as local-1 (same time, start within a second, same scramble).
      pages[1]?.changes.push(
        solve("t-twin", "tablet-session", tablet, 10_001, 1_060_400),
      );
      return pages;
    };
    const db = await device({ solves: 2 });
    await stage(db, twin());
    const plan = await ask(db);
    expect(
      plan?.sources.find((source) => source.device === tablet),
    ).toMatchObject({
      solves: 3,
      shared: 1,
    });
    // This device kept, the tablet dropped: the shared solve stays (as the account's row).
    await commit(db, { drop: [tablet] });
    expect(await live(db)).toEqual(["local-0", "p1", "p2", "p3", "t-twin"]);
    expect(
      await db.all("SELECT session_id FROM solve WHERE id = 't-twin'"),
    ).toEqual([{ session_id: "tablet-session" }]);

    const other = await device({ solves: 2 });
    await stage(other, twin());
    const me = (await localInfo(other)).device;
    await commit(other, { drop: [me, tablet] });
    expect(await live(other)).toEqual(["p1", "p2", "p3"]);
  });

  it("lets the account's settings win unless only this device is kept", async () => {
    const withSettings = () => {
      const pages = accountPages();
      pages[0]?.changes.push({
        table: "setting",
        key: ["settings.global"],
        stamp: stamp(phone),
        fields: { value: '{"language":"en"}' },
        create: true,
      });
      return pages;
    };
    const value = async (db: Db) =>
      (
        await db.all<{ value: string }>(
          "SELECT value FROM setting WHERE key = 'settings.global'",
        )
      )[0]?.value;
    const both = await device({
      solves: 1,
      settings: '{"language":"ru","theme":"dark"}',
    });
    await stage(both, withSettings());
    await commit(both, { drop: [] });
    expect(JSON.parse((await value(both)) ?? "")).toEqual({
      language: "en",
      theme: "dark",
    });
    expect(
      (await outbox(both)).some((change) => change.table === "setting"),
    ).toBe(false);

    const only = await device({
      solves: 1,
      settings: '{"language":"ru","theme":"dark"}',
    });
    await stage(only, withSettings());
    await commit(only, { drop: [phone, tablet] });
    expect(JSON.parse((await value(only)) ?? "")).toEqual({
      language: "ru",
      theme: "dark",
    });
    expect(
      (await outbox(only)).some((change) => change.table === "setting"),
    ).toBe(true);
  });

  it("leaves nothing half done when the apply is interrupted", async () => {
    const db = await device({ solves: 2 });
    await stage(db, accountPages().slice(0, 1));
    // The page fetch stopped here (closed tab); the next run goes on from the held cursor.
    expect(await tx(db, () => beginStage(raw(db), account))).toBe(1);
    await tx(db, () => stagePage(raw(db), account, accountPages()[1] as Page));
    const before = await outbox(db);
    // The apply fails half way: the transaction takes everything back with it.
    await expect(
      tx(db, async () => {
        await commitStage(
          raw(db),
          account,
          { drop: [tablet] },
          seedSyncJournal(),
          now,
        );
        throw new Error("Tab closed");
      }),
    ).rejects.toThrow("Tab closed");
    expect(await live(db)).toEqual(["local-0", "local-1"]);
    expect(await outbox(db)).toEqual(before);
    expect((await localInfo(db)).account).toBeNull();
    expect(await db.all("SELECT cursor FROM sync_stage_meta")).toEqual([
      { cursor: 2 },
    ]);
    await commit(db, { drop: [tablet] });
    expect(await live(db)).toEqual(["local-0", "local-1", "p1", "p2", "p3"]);
  });

  it("applies a choice made offline locally and leaves the rest to the outbox", async () => {
    const db = await device({ solves: 1 });
    await stage(db);
    // No network in this call: the held pages and the outbox are all it needs.
    await commit(db, { drop: [phone] });
    expect(await live(db)).toEqual(["local-0", "t1", "t2"]);
    const waiting = await outbox(db);
    expect(
      waiting.find((change) => change.key[0] === "phone-session"),
    ).toMatchObject({
      deleted: now,
    });
    expect(await localInfo(db)).toMatchObject({ account, attached: 0 });
  });

  it("cancels without a trace", async () => {
    const db = await device({ solves: 2 });
    const before = await outbox(db);
    await stage(db);
    await tx(db, () => dropStage(raw(db)));
    expect(await live(db)).toEqual(["local-0", "local-1"]);
    expect(await outbox(db)).toEqual(before);
    expect(await db.all("SELECT count(*) AS n FROM sync_stage")).toEqual([
      { n: 0 },
    ]);
    expect((await localInfo(db)).account).toBeNull();
  });

  it("brings a dropped device's solves back from the trash later", async () => {
    const db = await device({ solves: 1 });
    await stage(db);
    await commit(db, { drop: [tablet] });
    const plan = await devicePlan(raw(db), now + 1000);
    const me = (await localInfo(db)).device;
    expect(plan).toMatchObject({ mode: "later", ask: false });
    expect(plan.sources).toEqual([
      expect.objectContaining({ device: me, solves: 1, trashed: 0 }),
      expect.objectContaining({ device: tablet, solves: 0, trashed: 2 }),
      expect.objectContaining({ device: phone, solves: 3, trashed: 0 }),
    ]);
    await tx(db, () =>
      applyChoice(raw(db), { drop: [phone], restore: [tablet] }, now + 2000),
    );
    expect(await live(db)).toEqual(["local-0", "t1", "t2"]);
    const after = await devicePlan(raw(db), now + 3000);
    expect(
      after.sources.find((source) => source.device === phone),
    ).toMatchObject({
      solves: 0,
      trashed: 3,
    });
    // Past the trash's 30 days there is nothing to bring back.
    const late = await devicePlan(raw(db), now + 31 * 86_400_000);
    expect(
      late.sources.find((source) => source.device === phone),
    ).toBeUndefined();
  });

  it("reads the origins of pages pulled before they were kept, once", async () => {
    const db = await device();
    await db.batch([
      { sql: "UPDATE sync_meta SET account = ?", params: [account] },
    ]);
    for (const page of accountPages())
      await tx(db, () => applyPage(raw(db), account, page));
    // As a journal installed before origins were kept: forget them, ask for a re-read.
    await db.batch([
      { sql: "DELETE FROM sync_origin" },
      { sql: "INSERT INTO sync_origin_meta (id, until) VALUES (1, 2)" },
    ]);
    expect((await devicePlan(raw(db), now)).sources).toEqual([
      expect.objectContaining({ device: "", solves: 5 }),
    ]);
    expect(await originsWanted(raw(db))).toBe(2);
    for (const page of accountPages())
      await tx(db, () => recordOrigins(raw(db), page));
    expect(await originsWanted(raw(db))).toBe(0);
    expect((await devicePlan(raw(db), now)).sources).toEqual([
      expect.objectContaining({ device: tablet, solves: 2 }),
      expect.objectContaining({ device: phone, solves: 3 }),
    ]);
  });

  it("re-reads origins on a journal installed before they existed", async () => {
    const db = createNodeDb(":memory:");
    open.push(db);
    await migrate(db);
    await installSyncJournal(db);
    await db.batch([
      { sql: "UPDATE sync_meta SET account = 'a', cursor = 7" },
      { sql: "DROP TABLE sync_origin" },
      { sql: "DROP TABLE sync_origin_meta" },
    ]);
    await installSyncJournal(db);
    expect(await originsWanted(raw(db))).toBe(7);
  });

  it("folds this device's untouched starter into the account's session of the same name", async () => {
    const db = await device({ solves: 2 });
    await db.batch([
      {
        sql: "UPDATE session SET name = '3×3', order_key = 'a0' WHERE id = 'mine'",
      },
      {
        sql: "INSERT INTO setting (key, value, updated_at) VALUES ('session.generatedStarter', 'mine', 1), ('session.current', 'mine', 1)",
      },
    ]);
    const pages = accountPages();
    pages[0]?.changes.splice(
      0,
      1,
      session("phone-session", phone, "3×3", "a0"),
    );
    await stage(db, pages);
    const { count, total } = await commit(db, { drop: [] });
    expect([count, total]).toEqual([2, 7]);
    expect(await db.all("SELECT id FROM session ORDER BY id")).toEqual([
      { id: "phone-session" },
      { id: "tablet-session" },
    ]);
    expect(
      await db.all(
        "SELECT session_id, count(*) AS n FROM solve GROUP BY session_id ORDER BY session_id",
      ),
    ).toEqual([
      { session_id: "phone-session", n: 5 },
      { session_id: "tablet-session", n: 2 },
    ]);
    // The starter never goes up; this device's solves go up into the account's session.
    const waiting = await outbox(db);
    expect(waiting.some((change) => change.table === "session")).toBe(false);
    expect(
      waiting
        .filter((change) => change.table === "solve")
        .map((change) => change.fields.session_id),
    ).toEqual(["phone-session", "phone-session"]);
    expect(
      await db.all(
        "SELECT key, value FROM setting WHERE key LIKE 'session.%' ORDER BY key",
      ),
    ).toEqual([{ key: "session.current", value: "phone-session" }]);
  });

  it("keeps a starter the person named, and a session of another name, apart", async () => {
    const db = await device({ solves: 1 });
    await db.batch([
      {
        sql: "UPDATE session SET name = '3×3', order_key = 'a0' WHERE id = 'mine'",
      },
    ]);
    const pages = accountPages();
    pages[0]?.changes.splice(
      0,
      1,
      session("phone-session", phone, "3×3", "a0"),
    );
    await stage(db, pages);
    // No starter mark: the person chose this session (renamed, picked, set a setting).
    await commit(db, { drop: [] });
    expect(
      (await db.all("SELECT id FROM session WHERE name = '3×3'")).length,
    ).toBe(2);
  });

  it("keeps a starter apart from the account's when only one of them counts for records", async () => {
    for (const [key, folded] of [
      ["session.records.mine", false],
      ["session.records.phone-session", false],
      [null, true],
    ] as const) {
      const db = await device({ solves: 2 });
      await db.batch([
        {
          sql: "UPDATE session SET name = '3×3', order_key = 'a0' WHERE id = 'mine'",
        },
        {
          sql: "INSERT INTO setting (key, value, updated_at) VALUES ('session.generatedStarter', 'mine', 1)",
        },
        ...(key
          ? [
              {
                sql: "INSERT INTO setting (key, value, updated_at) VALUES (?, 'off', 1)",
                params: [key],
              },
            ]
          : []),
      ]);
      const pages = accountPages();
      pages[0]?.changes.splice(
        0,
        1,
        session("phone-session", phone, "3×3", "a0"),
      );
      await stage(db, pages);
      await commit(db, { drop: [] });
      const apart = await db.all("SELECT id FROM session WHERE id = 'mine'");
      expect(apart).toEqual(folded ? [] : [{ id: "mine" }]);
      await db.batch([
        { sql: "UPDATE sync_meta SET account = ?", params: [account] },
      ]);
      await tx(db, () => foldTwins(raw(db), now));
      expect(
        await db.all(
          "SELECT id FROM session WHERE name = '3×3' AND deleted_at IS NULL ORDER BY id",
        ),
      ).toEqual(
        folded
          ? [{ id: "phone-session" }]
          : [{ id: "mine" }, { id: "phone-session" }],
      );
    }
  });

  it("folds the starters two devices sent before either synced, the same way on each", async () => {
    const twins = (): Page => ({
      cursor: 1,
      more: false,
      changes: [
        session("b-starter", tablet, "3×3", "a0"),
        session("a-starter", phone, "3×3", "a0"),
        solve("p1", "a-starter", phone, 20_000, 5_000_000),
        solve("t1", "b-starter", tablet, 30_000, 6_000_000),
        solve("t2", "b-starter", tablet, 31_000, 6_060_000),
      ],
    });
    const edits: unknown[][] = [];
    for (const name of ["first", "second"]) {
      const db = await device();
      await db.batch([
        { sql: "UPDATE sync_meta SET account = ?", params: [account] },
      ]);
      await tx(db, () => applyPage(raw(db), account, twins()));
      await db.batch([
        {
          sql: "INSERT INTO setting (key, value, updated_at) VALUES ('session.current', 'b-starter', 1)",
        },
      ]);
      expect(await tx(db, () => foldTwins(raw(db), now))).toBe(true);
      expect(await live(db)).toEqual(["p1", "t1", "t2"]);
      expect(
        await db.all("SELECT id, deleted_at FROM session ORDER BY id"),
      ).toEqual([
        { id: "a-starter", deleted_at: null },
        { id: "b-starter", deleted_at: now },
      ]);
      expect(await db.all("SELECT DISTINCT session_id FROM solve")).toEqual([
        { session_id: "a-starter" },
      ]);
      // Kept out of this device's trash; the current session follows.
      expect(
        await db.all(
          "SELECT key, value FROM setting WHERE key IN ('merged.b-starter', 'session.current') ORDER BY key",
        ),
      ).toEqual([
        { key: "merged.b-starter", value: "a-starter" },
        { key: "session.current", value: "a-starter" },
      ]);
      // Once is enough.
      expect(await tx(db, () => foldTwins(raw(db), now))).toBe(false);
      edits.push(
        (await outbox(db)).map((change) => [
          change.table,
          change.key,
          change.fields,
          change.deleted,
        ]),
      );
      void name;
    }
    // Both devices send the same edits, so the account agrees whichever arrives first.
    expect(edits[0]).toEqual(edits[1]);
    expect(edits[0]).toEqual([
      ["solve", ["t1"], { session_id: "a-starter" }, null],
      ["solve", ["t2"], { session_id: "a-starter" }, null],
      ["session", ["b-starter"], {}, now],
    ]);
  });
});
it("asks even if every local attempt has a close match and keeps both when requested", async () => {
  const db = await device({ solves: 1 });
  const pages = accountPages();
  pages[1]?.changes.push(
    solve("near", "tablet-session", tablet, 10_000, 1_000_400),
  );
  await stage(db, pages);
  expect((await ask(db))?.ask).toBe(true);
  await commit(db, { drop: [], keepSimilar: true });
  expect(await live(db)).toEqual([
    "local-0",
    "near",
    "p1",
    "p2",
    "p3",
    "t1",
    "t2",
  ]);
});
