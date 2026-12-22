import { type Page, validChange } from "@cubehaus/sync";
import {
  applyPage,
  type Database,
  localInfo,
  outbox,
  repairOrphans,
  startClean,
} from "@cubehaus/sync/local";
import { expect, it } from "vitest";
import type { Db } from "./db";
import { migrate } from "./migrations";
import { createNodeDb } from "./node-db";
import { createStore } from "./store";
import { installSyncJournal } from "./sync-journal";

/** As the browser's database worker runs a page: one transaction, foreign keys at COMMIT. */
async function apply(db: Db, account: string, page: Page) {
  const raw: Database = {
    all: (sql, params) => db.all(sql, params),
    async batch(statements) {
      for (const { sql, params } of statements) await db.all(sql, params);
    },
  };
  await db.all("BEGIN IMMEDIATE");
  await db.all("PRAGMA defer_foreign_keys = ON");
  try {
    const visible = await applyPage(raw, account, page);
    try {
      await db.all("COMMIT");
    } catch (error) {
      if (!String(error).includes("FOREIGN KEY")) throw error;
      await repairOrphans(raw);
      await db.all("COMMIT");
    }
    return visible;
  } catch (error) {
    await db.all("ROLLBACK");
    throw error;
  }
}

async function attached(db: Db) {
  await migrate(db);
  await installSyncJournal(db);
  await db.batch([{ sql: "UPDATE sync_meta SET account = 'account'" }]);
  return localInfo(db);
}

const other = "901113d2-d866-4523-992c-dfd866effb9a";
const session = {
  table: "session" as const,
  key: ["s"],
  fields: {
    name: "3×3",
    event: "333",
    order_key: "a",
    archived: 0,
    created_at: 1,
    folder_id: null,
  },
  create: true as const,
};
const solveFields = {
  session_id: "s",
  event: "333",
  time_ms: 3456,
  plus2: 0,
  dnf: 0,
  scramble: "R U",
  started_at: 3000,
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
};

it("snapshots old rows and captures changed fields atomically while keeping device settings local", async () => {
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    await db.batch([
      {
        sql: "INSERT INTO session (id, name, event, order_key, created_at, updated_at) VALUES ('session', '3×3', '333', 'a', 1, 1)",
      },
    ]);
    await installSyncJournal(db);
    expect(await outbox(db)).toMatchObject([
      { table: "session", create: true, key: ["session"] },
    ]);
    await expect(
      db.batch([
        { sql: "UPDATE session SET name = 'rolled back' WHERE id = 'session'" },
        { sql: "UPDATE session SET name = NULL WHERE id = 'session'" },
      ]),
    ).rejects.toThrow();
    expect(await outbox(db)).toHaveLength(1);
    await db.batch([
      {
        sql: "UPDATE session SET name = 'Cube', updated_at = 2 WHERE id = 'session'",
      },
      {
        sql: "INSERT INTO setting VALUES ('view.sizes.v1', '{\"file\":3}', 2)",
      },
      {
        sql: 'INSERT INTO setting VALUES (\'settings.global\', \'{"theme":"dark","language":"ru"}\', 2)',
      },
      {
        sql: 'UPDATE setting SET value = \'{"theme":"light","language":"ru"}\' WHERE key = \'settings.global\'',
      },
    ]);
    const changes = await outbox(db);
    expect(changes).toHaveLength(3);
    expect(changes[1]?.fields).toEqual({ name: "Cube" });
    expect(changes[2]?.fields).toEqual({ value: '{"language":"ru"}' });
    const meta = await localInfo(db);
    // Another device's clock runs 30 minutes ahead: this device's clock follows it.
    const ahead = Date.now() + 30 * 60_000;
    await db.batch([{ sql: "UPDATE sync_meta SET account = 'account'" }]);
    await apply(db, "account", { cursor: 1, more: false, changes });
    expect(await outbox(db)).toEqual([]);
    await apply(db, "account", {
      cursor: 2,
      more: false,
      changes: [
        {
          table: "setting",
          key: ["settings.global"],
          stamp: `${ahead}:24:${other}`,
          fields: { value: '{"language":"en"}' },
        },
      ],
    });
    expect(
      await db.all("SELECT value FROM setting WHERE key = 'settings.global'"),
    ).toEqual([{ value: '{"language":"en","theme":"light"}' }]);
    await apply(db, "account", {
      cursor: 3,
      more: false,
      changes: [
        {
          table: "setting",
          key: ["settings.global"],
          stamp: `${ahead}:25:${other}`,
          fields: {},
          deleted: 100,
        },
      ],
    });
    expect(
      await db.all("SELECT value FROM setting WHERE key = 'settings.global'"),
    ).toEqual([{ value: '{"theme":"light"}' }]);
    await db.batch([{ sql: "UPDATE session SET name = 'After skew'" }]);
    expect(await outbox(db)).toMatchObject([
      { stamp: `${ahead}:26:${meta.device}` },
    ]);
  } finally {
    await db.close();
  }
});

it("keeps one solve and moves repeats to the account ID during first sign-in", async () => {
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    await installSyncJournal(db);
    await db.batch([
      { sql: "UPDATE sync_meta SET account = 'account'" },
      {
        sql: "INSERT INTO session (id, name, event, order_key, created_at, updated_at) VALUES ('s', '3×3', '333', 'a', 1, 1)",
      },
      {
        sql: "INSERT INTO solve (id, session_id, event, time_ms, scramble, started_at, input, comment, updated_at) VALUES ('local','s','333',3456,'R U',3000,'timer','local note',1)",
      },
      {
        sql: "INSERT INTO solve_repeat (id, solve_id, time_ms, started_at, input, updated_at) VALUES ('repeat','local',3456,3100,'timer',1)",
      },
    ]);
    const changes = await outbox(db);
    const solve = changes.find((change) => change.table === "solve");
    if (!solve) throw new Error("Expected the original solve");
    await apply(db, "account", {
      cursor: 1,
      more: false,
      changes: [
        {
          ...solve,
          key: ["remote"],
          stamp: `${Date.now()}:0:${other}`,
          fields: { ...solve.fields, started_at: 3900, comment: null },
        },
      ],
    });
    expect(await db.all("SELECT id, comment FROM solve")).toEqual([
      { id: "remote", comment: "local note" },
    ]);
    expect(await db.all("SELECT solve_id FROM solve_repeat")).toEqual([
      { solve_id: "remote" },
    ]);
    expect(
      (await outbox(db)).find((change) => change.table === "solve_repeat")
        ?.fields.solve_id,
    ).toBe("remote");
  } finally {
    await db.close();
  }
});

it("purges for good: the trash's end removes the row on other devices, and an older edit does not bring it back", async () => {
  const db = createNodeDb(":memory:");
  try {
    const meta = await attached(db);
    await db.batch([
      {
        sql: "INSERT INTO session (id, name, event, order_key, created_at, updated_at) VALUES ('s', '3×3', '333', 'a', 1, 1)",
      },
      {
        sql: "INSERT INTO solve (id, session_id, event, time_ms, scramble, started_at, input, updated_at, deleted_at) VALUES ('x', 's', '333', 3456, 'R U', 3000, 'timer', 1, 5)",
      },
      { sql: "DELETE FROM sync_outbox" },
      { sql: "DELETE FROM solve WHERE id = 'x'" },
    ]);
    const [purge] = await outbox(db);
    expect(purge).toMatchObject({ table: "solve", key: ["x"], purge: true });

    const peer = createNodeDb(":memory:");
    try {
      await attached(peer);
      const now = Date.now();
      await apply(peer, "account", {
        cursor: 1,
        more: false,
        changes: [
          { ...session, stamp: `${now}:0:${other}` },
          {
            table: "solve",
            key: ["x"],
            stamp: `${now}:1:${other}`,
            fields: solveFields,
            deleted: 5,
            create: true,
          },
        ],
      });
      expect(await peer.all("SELECT id, deleted_at FROM solve")).toEqual([
        { id: "x", deleted_at: 5 },
      ]);
      // The purge arrives with a stamp newer than every edit the peer knows.
      await apply(peer, "account", {
        cursor: 2,
        more: false,
        changes: [{ ...purge, stamp: `${now}:5:${meta.device}` } as never],
      });
      expect(await peer.all("SELECT id FROM solve")).toEqual([]);
      expect(await outbox(peer)).toEqual([]);
      await apply(peer, "account", {
        cursor: 3,
        more: false,
        changes: [
          {
            table: "solve",
            key: ["x"],
            stamp: `${now}:2:${other}`,
            fields: { comment: "late" },
          },
        ],
      });
      expect(await peer.all("SELECT id FROM solve")).toEqual([]);
    } finally {
      await peer.close();
    }
  } finally {
    await db.close();
  }
});

it("reaches a waiting edit behind a full page of unsendable changes", async () => {
  const db = createNodeDb(":memory:");
  try {
    await attached(db);
    await db.batch([
      { sql: "INSERT INTO setting VALUES ('settings.global', '[1]', 1)" },
      {
        sql: `WITH RECURSIVE copies(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM copies WHERE n < 499)
          INSERT INTO sync_outbox(table_name, row_key, payload)
          SELECT table_name, row_key, payload FROM sync_outbox CROSS JOIN copies`,
      },
      { sql: "INSERT INTO setting VALUES ('progress.target.333', '9000', 2)" },
    ]);
    expect((await outbox(db)).map((change) => change.key)).toEqual([
      ["progress.target.333"],
    ]);
    expect(await db.all("SELECT count(*) AS n FROM sync_dead")).toEqual([
      { n: 500 },
    ]);
  } finally {
    await db.close();
  }
});

it("sets aside changes that cannot be sent or stored, and the rest still syncs", async () => {
  const db = createNodeDb(":memory:");
  try {
    const meta = await attached(db);
    await db.batch([
      {
        sql: "INSERT INTO setting VALUES ('progress.target.333', '9000', 1)",
      },
      { sql: "INSERT INTO setting VALUES ('settings.global', '[1]', 1)" },
      {
        sql: "INSERT INTO setting VALUES ('progress.target.222', '3000', 1)",
      },
    ]);
    // A global setting that is not an object would stop every push at the server.
    expect((await outbox(db)).map((change) => change.key[0])).toEqual([
      "progress.target.333",
      "progress.target.222",
    ]);
    expect(await db.all("SELECT table_name, reason FROM sync_dead")).toEqual([
      { table_name: "setting", reason: "invalid" },
    ]);

    const now = Date.now();
    const visible = await apply(db, "account", {
      cursor: 1,
      more: false,
      changes: [
        { ...session, stamp: `${now}:0:${other}` },
        {
          table: "solve",
          key: ["bad"],
          stamp: `${now}:1:${other}`,
          fields: { ...solveFields, time_ms: -1 },
          create: true,
        },
        {
          table: "solve",
          key: ["lost"],
          stamp: `${now}:2:${other}`,
          fields: { ...solveFields, session_id: "never-arrives" },
          create: true,
        },
        {
          table: "solve",
          key: ["good"],
          stamp: `${now}:3:${other}`,
          fields: solveFields,
          create: true,
        },
      ],
    });
    expect(visible).toBe(true);
    expect(await db.all("SELECT id FROM solve")).toEqual([{ id: "good" }]);
    expect(
      await db.all(
        "SELECT row_key, reason FROM sync_dead WHERE table_name = 'solve' ORDER BY seq",
      ),
    ).toEqual([
      { row_key: '["bad"]', reason: expect.stringContaining("CHECK") },
      { row_key: '["lost"]', reason: "orphan" },
    ]);
    expect((await localInfo(db)).cursor).toBe(1);
    expect(meta.cursor).toBe(0);
  } finally {
    await db.close();
  }
});

it("syncs a reconstruction as the solve's solution, one field among the others", async () => {
  const db = createNodeDb(":memory:");
  try {
    await attached(db);
    const now = Date.now();
    const steps = "z2 // inspection\nR' F D2 // cross\n\nU R U' R' // 1st pair";
    await apply(db, "account", {
      cursor: 1,
      more: false,
      changes: [
        { ...session, stamp: `${now}:0:${other}` },
        {
          table: "solve",
          key: ["a"],
          stamp: `${now}:1:${other}`,
          fields: { ...solveFields, comment: "z2 R' F D2" },
          create: true,
        },
      ],
    });
    // Written here: the moves go to `solution` and the comment that held them is freed,
    // as one change that carries only those two fields.
    await db.batch([
      {
        sql: "UPDATE solve SET solution = ?, comment = NULL, updated_at = ? WHERE id = 'a'",
        params: [steps, now + 1],
      },
    ]);
    const sent = await outbox(db);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ table: "solve", key: ["a"] });
    expect(sent[0]?.fields).toEqual({ solution: steps, comment: null });
    await apply(db, "account", { cursor: 2, more: false, changes: sent });
    // A client from before the editor changes what it knows (a penalty, a comment): it
    // sends those fields only, and the reconstruction stays, line breaks and all.
    await apply(db, "account", {
      cursor: 3,
      more: false,
      changes: [
        {
          table: "solve",
          key: ["a"],
          stamp: `${now + 60_000}:2:${other}`,
          fields: { plus2: 1, comment: "late" },
        },
      ],
    });
    expect(
      await db.all("SELECT solution, comment, plus2 FROM solve WHERE id = 'a'"),
    ).toEqual([{ solution: steps, comment: "late", plus2: 1 }]);
    // And one written on another device arrives whole.
    await apply(db, "account", {
      cursor: 4,
      more: false,
      changes: [
        {
          table: "solve",
          key: ["a"],
          stamp: `${now + 120_000}:3:${other}`,
          fields: { solution: `${steps}\nU2 // AUF` },
        },
      ],
    });
    expect(await db.all("SELECT solution FROM solve WHERE id = 'a'")).toEqual([
      { solution: `${steps}\nU2 // AUF` },
    ]);
    expect(await outbox(db)).toEqual([]);
  } finally {
    await db.close();
  }
});

it("does not take a far-future stamp into this device's clock or dates", async () => {
  const db = createNodeDb(":memory:");
  try {
    const meta = await attached(db);
    const far = Date.now() + 2 * 86_400_000;
    await apply(db, "account", {
      cursor: 1,
      more: false,
      changes: [{ ...session, stamp: `${far}:0:${other}` }],
    });
    const [row] = await db.all<{ updated_at: number }>(
      "SELECT updated_at FROM session",
    );
    expect(row?.updated_at).toBeLessThan(far);
    await db.batch([{ sql: "UPDATE session SET name = 'Cube'" }]);
    const [edit] = await outbox(db);
    expect(Number(edit?.stamp.split(":")[0])).toBeLessThan(far);
    expect(edit?.stamp.endsWith(meta.device)).toBe(true);
  } finally {
    await db.close();
  }
});

it("reconciles independent edits and later deletions made offline on two devices", async () => {
  const pc = createNodeDb(":memory:");
  const mac = createNodeDb(":memory:");
  try {
    await attached(pc);
    await attached(mac);
    const now = Date.now();
    const created = {
      cursor: 1,
      more: false,
      changes: [
        { ...session, stamp: `${now - 1_000}:0:${other}` },
        {
          table: "solve" as const,
          key: ["a"],
          fields: solveFields,
          stamp: `${now - 1_000}:1:${other}`,
          create: true as const,
        },
      ],
    };
    for (const db of [pc, mac]) await apply(db, "account", created);
    await pc.batch([
      { sql: "UPDATE sync_meta SET ms = ?", params: [now + 10_000] },
      { sql: "UPDATE solve SET comment = 'PC comment' WHERE id = 'a'" },
      { sql: "UPDATE session SET name = 'PC' WHERE id = 's'" },
    ]);
    await mac.batch([
      { sql: "UPDATE sync_meta SET ms = ?", params: [now + 20_000] },
      { sql: "UPDATE solve SET plus2 = 1 WHERE id = 'a'" },
      { sql: "UPDATE session SET name = 'Mac' WHERE id = 's'" },
    ]);
    const first = {
      cursor: 2,
      more: false,
      changes: [...(await outbox(mac)), ...(await outbox(pc))],
    };
    for (const db of [pc, mac]) {
      await apply(db, "account", first);
      expect(
        await db.all("SELECT comment, plus2 FROM solve WHERE id = 'a'"),
      ).toEqual([{ comment: "PC comment", plus2: 1 }]);
      expect(await db.all("SELECT name FROM session WHERE id = 's'")).toEqual([
        { name: "Mac" },
      ]);
    }

    await pc.batch([
      { sql: "UPDATE solve SET comment = 'Another comment' WHERE id = 'a'" },
      { sql: "UPDATE session SET name = 'Practice' WHERE id = 's'" },
    ]);
    await mac.batch([
      { sql: "UPDATE sync_meta SET ms = ?", params: [now + 30_000] },
      { sql: "UPDATE solve SET deleted_at = ? WHERE id = 'a'", params: [now] },
      {
        sql: "UPDATE session SET deleted_at = ? WHERE id = 's'",
        params: [now],
      },
    ]);
    const second = {
      cursor: 3,
      more: false,
      changes: [...(await outbox(mac)), ...(await outbox(pc))],
    };
    for (const db of [pc, mac]) {
      await apply(db, "account", second);
      expect(
        await db.all("SELECT deleted_at FROM solve WHERE id = 'a'"),
      ).toEqual([{ deleted_at: now }]);
      expect(
        await db.all("SELECT deleted_at FROM session WHERE id = 's'"),
      ).toEqual([{ deleted_at: now }]);
    }
  } finally {
    await pc.close();
    await mac.close();
  }
});

it("sends a session rename after the device clock is corrected", async () => {
  const pc = createNodeDb(":memory:");
  const mac = createNodeDb(":memory:");
  try {
    await attached(pc);
    await attached(mac);
    const created = {
      cursor: 1,
      more: false,
      changes: [{ ...session, stamp: `${Date.now() - 1_000}:0:${other}` }],
    };
    await apply(pc, "account", created);
    await apply(mac, "account", created);
    // The local journal remembers the previous clock after the wall clock is corrected.
    await pc.batch([
      {
        sql: "UPDATE sync_meta SET ms = ?, counter = 2",
        params: [Date.now() + 2 * 86_400_000],
      },
    ]);
    await pc.batch([{ sql: "UPDATE session SET name = 'PC' WHERE id = 's'" }]);
    const changes = await outbox(pc);
    expect(changes).toMatchObject([
      { table: "session", fields: { name: "PC" } },
    ]);
    await apply(mac, "account", { cursor: 2, more: false, changes });
    expect(await mac.all("SELECT name FROM session WHERE id = 's'")).toEqual([
      { name: "PC" },
    ]);
  } finally {
    await pc.close();
    await mac.close();
  }
});

it.each([
  { event: "333fm", local: { moves: 30 }, remote: { moves: 31 } },
  {
    event: "333fm",
    local: { moves: 2, solution: "R U" },
    remote: { moves: 2, solution: "F L" },
  },
  {
    event: "333mbf",
    local: { cubes_solved: 3, cubes_attempted: 4 },
    remote: { cubes_solved: 3, cubes_attempted: 5 },
  },
])(
  "keeps distinct $event results with equal times on sign-in",
  async ({ event, local, remote }) => {
    const db = createNodeDb(":memory:");
    try {
      await attached(db);
      await db.batch([
        {
          sql: "INSERT INTO session (id, name, event, order_key, created_at, updated_at) VALUES ('s','Practice',?,'a',1,1)",
          params: [event],
        },
        {
          sql: "INSERT INTO solve (id, session_id, event, time_ms, scramble, started_at, input, updated_at, moves, solution, cubes_solved, cubes_attempted) VALUES ('local','s',?,3456,'R U',3000,'manual',1,?,?,?,?)",
          params: [
            event,
            local.moves ?? null,
            local.solution ?? null,
            local.cubes_solved ?? null,
            local.cubes_attempted ?? null,
          ],
        },
      ]);
      await apply(db, "account", {
        cursor: 1,
        more: false,
        changes: [
          {
            table: "solve",
            key: ["remote"],
            stamp: `100:0:${other}`,
            fields: { ...solveFields, event, ...remote },
            create: true,
          },
        ],
      });
      expect(await db.all("SELECT id FROM solve ORDER BY id")).toEqual([
        { id: "local" },
        { id: "remote" },
      ]);
    } finally {
      await db.close();
    }
  },
);

it("keeps both solves on first sign-in when their penalties differ", async () => {
  const db = createNodeDb(":memory:");
  try {
    await attached(db);
    await db.batch([
      {
        sql: "INSERT INTO session (id, name, event, order_key, created_at, updated_at) VALUES ('s', '3×3', '333', 'a', 1, 1)",
      },
      {
        sql: "INSERT INTO solve (id, session_id, event, time_ms, plus2, scramble, started_at, input, updated_at) VALUES ('local', 's', '333', 3456, 1, 'R U', 3000, 'timer', 1)",
      },
    ]);
    await apply(db, "account", {
      cursor: 1,
      more: false,
      changes: [
        {
          table: "solve",
          key: ["remote"],
          stamp: `${Date.now()}:0:${other}`,
          fields: solveFields,
          create: true,
        },
      ],
    });
    expect(await db.all("SELECT id, plus2 FROM solve ORDER BY id")).toEqual([
      { id: "local", plus2: 1 },
      { id: "remote", plus2: 0 },
    ]);
  } finally {
    await db.close();
  }
});

it("writes this device's own earlier changes when they no longer wait in the outbox", async () => {
  const db = createNodeDb(":memory:");
  try {
    const meta = await attached(db);
    await apply(db, "account", {
      cursor: 1,
      more: false,
      changes: [{ ...session, stamp: `${Date.now()}:0:${meta.device}` }],
    });
    expect(await db.all("SELECT id FROM session")).toEqual([{ id: "s" }]);
  } finally {
    await db.close();
  }
});

it("a purged import from the previous account does not block a clean account", async () => {
  const db = createNodeDb(":memory:");
  try {
    await attached(db);
    await db.batch([{ sql: "INSERT INTO import_seen VALUES ('csv', 'old')" }]);
    await startClean(db, "other-account");
    const result = await createStore(db).importBatch({
      source: "csv",
      sessions: [
        {
          sourceKey: "1",
          name: "Practice",
          event: "333",
          meta: "{}",
          solves: [
            {
              timeMs: 12000,
              plus2: 0,
              dnf: false,
              scramble: "R U",
              startedAt: 3000,
              inspectionMs: null,
              comment: null,
              importHash: "old",
              importExtra: null,
            },
          ],
        },
      ],
    });
    expect(result).toMatchObject({ added: 1, skipped: 0 });
  } finally {
    await db.close();
  }
});

it("an import receipt cannot undo changes in a clean account", async () => {
  const db = createNodeDb(":memory:");
  try {
    await attached(db);
    const store = createStore(db);
    await store.sessions.create(
      { name: "3×3", event: "333" },
      { starter: true },
    );
    const file = await store.importBatch({
      source: "csv",
      retireStarter: true,
      sessions: [
        {
          sourceKey: "1",
          name: "Practice",
          event: "333",
          meta: "{}",
          solves: [],
        },
      ],
    });
    await startClean(db, "other-account");
    await expect(store.undoImport(file.undoToken as string)).rejects.toThrow();
    expect(await store.sessions.list()).toEqual([]);
    expect(await outbox(db)).toEqual([]);
  } finally {
    await db.close();
  }
});

it("starts clean for another account but keeps this device's own settings", async () => {
  const db = createNodeDb(":memory:");
  try {
    await attached(db);
    await db.batch([
      {
        sql: "INSERT INTO session (id, name, event, order_key, created_at, updated_at) VALUES ('s', '3×3', '333', 'a', 1, 1)",
      },
      {
        sql: "INSERT INTO solve (id, session_id, event, time_ms, scramble, started_at, input, updated_at) VALUES ('x', 's', '333', 3456, 'R U', 3000, 'timer', 1)",
      },
      { sql: "INSERT INTO setting VALUES ('keymap.v1', '{}', 1)" },
      { sql: "INSERT INTO setting VALUES ('progress.target.333', '9000', 1)" },
      {
        sql: 'INSERT INTO setting VALUES (\'settings.global\', \'{"theme":"dark","language":"ru"}\', 1)',
      },
    ]);
    await db.batch([
      { sql: "INSERT INTO sync_stage VALUES (1,'[]')" },
      {
        sql: "INSERT INTO sync_dead(table_name,row_key,payload,reason,at) VALUES ('future','[]','{}','Unknown table',1)",
      },
    ]);
    await startClean(db, "other-account");
    expect(await db.all("SELECT * FROM sync_stage")).toEqual([]);
    expect(await db.all("SELECT * FROM sync_dead")).toEqual([]);
    expect(await db.all("SELECT id FROM solve")).toEqual([]);
    expect(await db.all("SELECT id FROM session")).toEqual([]);
    expect(await db.all("SELECT key, value FROM setting ORDER BY key")).toEqual(
      [
        { key: "keymap.v1", value: "{}" },
        { key: "settings.global", value: '{"theme":"dark"}' },
      ],
    );
    expect(await outbox(db)).toEqual([]);
    expect(await localInfo(db)).toMatchObject({
      account: "other-account",
      cursor: 0,
    });
  } finally {
    await db.close();
  }
});

it("a solve's mark goes out as its comment, passes the server's check, and lands on another device", async () => {
  const phone = createNodeDb(":memory:");
  const laptop = createNodeDb(":memory:");
  try {
    const from = await attached(phone);
    await attached(laptop);
    const store = createStore(phone);
    await apply(phone, "account", { cursor: 1, more: false, changes: [] });
    await phone.batch([
      {
        sql: "INSERT INTO session (id, name, event, order_key, created_at, updated_at) VALUES ('s', '3×3', '333', 'a', 1, 1)",
      },
    ]);
    await store.solves.add({
      id: "marked",
      sessionId: "s",
      event: "333",
      timeMs: 11280,
      plus2: 0,
      dnf: false,
      scramble: "R U",
      startedAt: 3000,
      inspectionMs: null,
      comment: "slow pairs",
      mark: "f2l",
      input: "keyboard",
    });
    await store.solves.setComment("marked", "slow pairs\n#lockup");
    const changes = await outbox(phone);
    for (const change of changes)
      expect(validChange(change, from.device, Date.now())).toBe(true);
    expect(
      changes.filter((change) => change.table === "solve").at(-1)?.fields,
    ).toEqual({ comment: "slow pairs\n#lockup" });
    await apply(laptop, "account", { cursor: 2, more: false, changes });
    expect(await createStore(laptop).solves.get("marked")).toMatchObject({
      comment: "slow pairs",
      mark: "lockup",
    });
  } finally {
    await phone.close();
    await laptop.close();
  }
});

it("keeps local turns through duplicate merging and later remote updates without uploading them", async () => {
  const db = createNodeDb(":memory:");
  try {
    await attached(db);
    const store = createStore(db);
    const own = await store.sessions.create({ name: "Home", event: "333" });
    await store.solves.add({
      id: "local",
      sessionId: own.id,
      event: "333",
      scramble: "R U",
      timeMs: 3456,
      startedAt: 3000,
      inspectionMs: null,
      comment: null,
      dnf: false,
      plus2: 0,
      input: "smart-cube",
      turnStream: "private-turns",
    });
    expect(JSON.stringify(await outbox(db))).not.toContain("private-turns");
    await apply(db, "account", {
      cursor: 1,
      more: false,
      changes: [
        { ...session, stamp: `1:0:${other}` },
        {
          table: "solve",
          key: ["remote"],
          create: true,
          fields: solveFields,
          stamp: `2:0:${other}`,
        },
      ],
    });
    expect(await store.solves.get("local")).toBeUndefined();
    await apply(db, "account", {
      cursor: 2,
      more: false,
      changes: [
        {
          table: "solve",
          key: ["remote"],
          fields: { plus2: 1 },
          stamp: `3:0:${other}`,
        },
      ],
    });
    expect(await store.solves.get("remote")).toMatchObject({
      turnStream: "private-turns",
      plus2: 1,
    });
    expect(JSON.stringify(await outbox(db))).not.toContain("private-turns");
  } finally {
    await db.close();
  }
});

it("a solve's drill goes out in a field every server and app knows, and lands on another device", async () => {
  const phone = createNodeDb(":memory:");
  const laptop = createNodeDb(":memory:");
  try {
    const from = await attached(phone);
    await attached(laptop);
    await apply(phone, "account", { cursor: 1, more: false, changes: [] });
    await phone.batch([
      {
        sql: "INSERT INTO session (id, name, event, order_key, created_at, updated_at) VALUES ('s', '3×3', '333', 'a', 1, 1)",
      },
    ]);
    await createStore(phone).solves.add({
      id: "drilled",
      sessionId: "s",
      event: "333",
      timeMs: 6280,
      plus2: 0,
      dnf: false,
      scramble: "R U",
      startedAt: 3000,
      inspectionMs: null,
      comment: null,
      drill: "easy-cross",
      input: "keyboard",
    });
    const changes = await outbox(phone);
    for (const change of changes)
      expect(validChange(change, from.device, Date.now())).toBe(true);
    const sent = changes.find((change) => change.table === "solve");
    // No field an older one would refuse: the list is the one it has always had.
    expect(Object.keys(sent?.fields ?? {}).sort()).toEqual(
      Object.keys(solveFields).sort(),
    );
    expect(sent?.fields?.import_extra).toBe('{"v":1,"drill":"easy-cross"}');
    await apply(laptop, "account", { cursor: 2, more: false, changes });
    const store = createStore(laptop);
    expect(await store.solves.get("drilled")).toMatchObject({
      drill: "easy-cross",
    });
    expect(
      (
        await store.solves.scopedSeries({
          kind: "session",
          id: "s",
          event: "333",
        })
      ).drill,
    ).toEqual(Uint8Array.from([1]));
  } finally {
    await phone.close();
    await laptop.close();
  }
});
