import { createStore, installSyncJournal, migrate } from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { applyPage, outbox, startClean } from "@cubehaus/sync/local";
import { afterEach, expect, it, vi } from "vitest";
import { memoryStorage } from "./pending";
import {
  ownEntries,
  readPersonal,
  removePersonal,
  savePersonal,
  savePersonalBatch,
  writeWaitingOwn,
} from "./personal-algs";
import { clearWaiting } from "./waiting";

afterEach(() => vi.unstubAllGlobals());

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

const addition = { set: "f2l", caseId: "f2l-0120", moves: "R U R'" } as const;
const other = { ...addition, moves: "U R U R'" };
const text = (of: typeof addition | typeof other, addedAt = 1) =>
  JSON.stringify({ ...of, addedAt });
const waits = "cubehaus.pending-own.trainer.personal.";

/** A device's settings with the journal that sync sends, and its local storage. */
async function device() {
  const db = createNodeDb(":memory:");
  await migrate(db);
  await installSyncJournal(db);
  await db.batch([{ sql: "UPDATE sync_meta SET account = 'account'" }]);
  const store = createStore(db).settings;
  const storage = memoryStorage();
  vi.stubGlobal("localStorage", storage);
  return {
    db,
    store,
    storage,
    refusing: { ...store, add: () => Promise.reject(new Error("full")) },
    /** What another device sent, as a pull brings it. */
    async pull(changes: Awaited<ReturnType<typeof outbox>>) {
      await db.all("BEGIN IMMEDIATE");
      await applyPage(
        {
          all: (sql, params) => db.all(sql, params),
          async batch(statements) {
            for (const { sql, params } of statements) await db.all(sql, params);
          },
        },
        "account",
        { changes, cursor: 1, more: false },
      );
      await db.all("COMMIT");
    },
  };
}

it("counts an addition as kept from the press on, and writes it at the next start", async () => {
  const { db, store, storage, refusing } = await device();
  try {
    const saving = savePersonalBatch(refusing, [addition], 1);
    expect(storage.map.size).toBe(1);
    expect(await ownEntries(refusing)).toEqual([addition]);
    await expect(saving).rejects.toThrow();
    // A list shows it and writes nothing.
    expect(await ownEntries(store)).toEqual([addition]);
    expect(await store.entries("trainer.personal.")).toEqual([]);
    await writeWaitingOwn(store);
    expect(storage.map.size).toBe(0);
    expect(await readPersonal(store)).toEqual([{ ...addition, addedAt: 1 }]);
  } finally {
    await db.close();
  }
});

it("does not bring back an addition taken away while it was being saved", async () => {
  const { db, store } = await device();
  try {
    const saving = savePersonalBatch(store, [addition], 1);
    const was = await removePersonal(store, addition);
    expect(Object.keys(was)).toHaveLength(1);
    await saving;
    expect(await ownEntries(store)).toEqual([]);
  } finally {
    await db.close();
  }
});

it("leaves a removal made on another device as it is, whatever is left over here", async () => {
  const { db, store, storage } = await device();
  try {
    await store.set("trainer.personal.one", "null");
    const before = await outbox(db);
    for (const read of [ownEntries, writeWaitingOwn]) {
      storage.setItem(`${waits}one`, text(addition));
      await read(store);
      expect(storage.map.size).toBe(0);
      expect(await ownEntries(store)).toEqual([]);
      expect(await store.get("trainer.personal.one")).toBe("null");
      expect(await outbox(db)).toEqual(before);
    }
  } finally {
    await db.close();
  }
});

it("beats no later change of another device that is still to be pulled", async () => {
  // Written and sent here, but the answer never came, so the entry is left over.
  const here = await device();
  const there = await device();
  vi.stubGlobal("localStorage", here.storage);
  try {
    await here.store.set("trainer.personal.one", text(addition));
    await there.pull(await outbox(here.db));
    await here.db.batch([{ sql: "DELETE FROM sync_outbox" }]);
    here.storage.setItem(`${waits}one`, text(addition));
    // There it is taken away and another one of the same case is kept instead.
    vi.stubGlobal("localStorage", there.storage);
    await removePersonal(there.store, addition);
    await savePersonalBatch(there.store, [other], 2);
    // The start here comes before the pull: it sends nothing, and the pull is right.
    vi.stubGlobal("localStorage", here.storage);
    await writeWaitingOwn(here.store);
    expect(await outbox(here.db)).toEqual([]);
    await here.pull(await outbox(there.db));
    expect(await ownEntries(here.store)).toEqual([other]);
  } finally {
    await here.db.close();
    await there.db.close();
  }
});

it("tries each entry on its own: a broken one goes, a refused one waits, the rest are written", async () => {
  const { db, store, storage } = await device();
  try {
    for (const [i, broken] of ["{", "null", "7", "[]", '{"set":1}'].entries())
      storage.setItem(`${waits}a${i}`, broken);
    storage.setItem(`${waits}b`, text(addition));
    storage.setItem(`${waits}c`, text(other));
    await writeWaitingOwn({
      ...store,
      add: (key, value) =>
        key.endsWith(".b")
          ? Promise.reject(new Error("full"))
          : store.add(key, value),
    });
    expect([...storage.map.keys()]).toEqual([`${waits}b`]);
    expect(
      (await store.entries("trainer.personal.")).map((r) => r.key),
    ).toEqual(["trainer.personal.c"]);
  } finally {
    await db.close();
  }
});

it("adds no copy for each press while the database refuses", async () => {
  const { db, store, storage, refusing } = await device();
  try {
    for (let press = 1; press <= 3; press++)
      await expect(
        savePersonalBatch(refusing, [addition], press),
      ).rejects.toThrow();
    expect(storage.map.size).toBe(1);
    await savePersonalBatch(store, [addition], 4);
    expect(storage.map.size).toBe(0);
    expect(await store.entries("trainer.personal.")).toHaveLength(1);
  } finally {
    await db.close();
  }
});

it("keeps an algorithm pressed again after its waiting one was taken away elsewhere", async () => {
  const { db, store, storage } = await device();
  try {
    await store.set("trainer.personal.one", "null");
    storage.setItem(`${waits}one`, text(addition));
    await savePersonalBatch(store, [addition], 2);
    expect(await ownEntries(store)).toEqual([addition]);
    expect(await store.get("trainer.personal.one")).toBe("null");
    expect(storage.map.size).toBe(0);
  } finally {
    await db.close();
  }
});

it("leaves nothing of a history for the account that has it removed", async () => {
  const { db, store, storage } = await device();
  try {
    storage.setItem(`${waits}one`, text(addition));
    storage.setItem("cubehaus.pending.solve", "a solve");
    clearWaiting();
    await startClean(db, "second");
    await writeWaitingOwn(store);
    expect(await ownEntries(store)).toEqual([]);
    expect(await outbox(db)).toEqual([]);
    expect([...storage.map.keys()]).toEqual(["cubehaus.pending.solve"]);
  } finally {
    await db.close();
  }
});
