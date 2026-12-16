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

it("validates the entire selection before one settings batch", async () => {
  const { savePersonalBatch } = await import("./personal-algs");
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    const store = createStore(db).settings;
    const a = { set: "f2l", caseId: "f2l-0120", moves: "R U R'" } as const;
    await expect(
      savePersonalBatch(store, [a, { ...a, moves: "R" }], 1),
    ).rejects.toThrow();
    expect(await readPersonal(store)).toEqual([]);
    await savePersonalBatch(store, [a, { ...a, moves: "U R U R'" }], 2);
    expect(await readPersonal(store)).toHaveLength(2);
  } finally {
    await db.close();
  }
});

it("lists each addition once and takes one away for good", async () => {
  const { ownEntries, removePersonal, savePersonalBatch } = await import(
    "./personal-algs"
  );
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    const store = createStore(db).settings;
    const a = { set: "f2l", caseId: "f2l-0120", moves: "R U R'" } as const;
    const b = { ...a, moves: "U R U R'" };
    await savePersonalBatch(store, [a], 1);
    await savePersonalBatch(store, [b], 2);
    await savePersonalBatch(store, [a], 3);
    expect(await ownEntries(store)).toEqual([a, b]);
    const was = await removePersonal(store, a);
    expect(await ownEntries(store)).toEqual([b]);
    expect(await readPersonal(store)).toHaveLength(1);
    const { restorePersonal } = await import("./personal-algs");
    await restorePersonal(store, was);
    expect(await ownEntries(store)).toEqual([a, b]);
  } finally {
    await db.close();
  }
});
