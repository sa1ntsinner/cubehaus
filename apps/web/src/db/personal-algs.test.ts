import { createStore, installSyncJournal, migrate } from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { applyPage, outbox } from "@cubehaus/sync/local";
import { expect, it } from "vitest";
import { readPersonal, savePersonal } from "./personal-algs";

it("round trips additions through the settings journal and ignores damaged rows", async () => {
  async function open() {
    const db = createNodeDb(":memory:");
    await migrate(db);
    await installSyncJournal(db);
    await db.batch([{ sql: "UPDATE sync_meta SET account = 'account'" }]);
    return db;
  }
  const a = await open(),
    b = await open();
  try {
    const store = createStore(a).settings;
    const row = await savePersonal(store, "f2l", "f2l-0120", "R U R'", 100);
    const changes = await outbox(a);
    expect(changes.some((c) => c.table === "setting")).toBe(true);
    await b.all("BEGIN IMMEDIATE");
    await applyPage(
      {
        all: (sql, params) => b.all(sql, params),
        async batch(statements) {
          for (const { sql, params } of statements) await b.all(sql, params);
        },
      },
      "account",
      { changes, cursor: 1, more: false },
    );
    await b.all("COMMIT");
    const other = createStore(b).settings;
    await other.set("trainer.personal.bad", "{}");
    expect(await readPersonal(other)).toEqual([row]);
    expect(await other.get("trainer.algs")).toBeNull();
  } finally {
    await a.close();
    await b.close();
  }
});
