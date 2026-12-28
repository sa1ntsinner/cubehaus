import {
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Solve } from "@cubehaus/core";
import {
  addWaiting,
  createStore,
  type Db,
  migrate,
  restore,
  type Statement,
  snapshot,
} from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createAppState } from "../app-state";
import type { DbState } from "./open";
import { createPendingJournal, memoryStorage } from "./pending";
import { saveReadable } from "./save-readable";
import { createDbServices } from "./services";
import { OWNER_SILENT } from "./tabs";

// What a device does to the history (a bad page, no room left, storage that is not there)
// played on a real database file: what can still be read is shown, what cannot be written
// waits, and there is always a way out.

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "history-"));
});
afterEach(() => rmSync(folder, { recursive: true }));

const solve = (n: number, sessionId = ""): Solve => ({
  id: `solve-${String(n).padStart(6, "0")}`,
  sessionId,
  event: "333",
  timeMs: 10_000 + n,
  plus2: 0,
  dnf: false,
  scramble: "R U R' U' F2 D L2 B' R2 U2 F L' D2 B U2 R' F2 L D' B2",
  startedAt: 1_000_000 + n * 1000,
  inspectionMs: null,
  comment: null,
  input: "keyboard",
});

/** A history of `count` solves in a file; `damage` overwrites one page in its middle. */
async function history(count: number) {
  const path = join(folder, "history.sqlite3");
  let db = createNodeDb(path);
  await migrate(db);
  const store = createStore(db);
  const session = await store.sessions.create({ name: "3×3", event: "333" });
  await store.settings.set("session.current", session.id);
  await db.batch(
    Array.from({ length: count }, (_, n): Statement => {
      const one = solve(n, session.id);
      return {
        sql: `INSERT INTO solve (id, session_id, event, time_ms, plus2, dnf, scramble, started_at, input, updated_at)
              VALUES (?, ?, '333', ?, 0, 0, ?, ?, 'keyboard', 1)`,
        params: [one.id, session.id, one.timeMs, one.scramble, one.startedAt],
      };
    }),
  );
  return {
    session,
    db: () => db,
    async damage(table = "solve") {
      const [page] = await db.all<{ pageno: number }>(
        `SELECT pageno FROM dbstat WHERE name = '${table}' AND pagetype = 'leaf'
         ORDER BY path LIMIT 1 OFFSET (SELECT count(*) / 2 FROM dbstat WHERE name = '${table}' AND pagetype = 'leaf')`,
      );
      const [size] = await db.all<{ page_size: number }>("PRAGMA page_size");
      await db.close();
      if (!page || !size) throw new Error("no page");
      const file = openSync(path, "r+");
      writeSync(
        file,
        new Uint8Array(size.page_size).fill(0xff),
        0,
        size.page_size,
        (page.pageno - 1) * size.page_size,
      );
      db = createNodeDb(path);
      expect(readFileSync(path).length).toBeGreaterThan(0);
    },
  };
}
/** The database with every write refused while `full` says so. */
function crowded(db: Db, full: () => boolean): Db {
  return {
    ...db,
    async batch(statements) {
      if (full()) throw new Error("SQLITE_FULL: database or disk is full");
      return db.batch(statements);
    },
  };
}
/** As SQLite refuses it: only a new row needs room, a change of rows not there passes. */
function noNewRows(db: Db, full: () => boolean): Db {
  return {
    ...db,
    async batch(statements) {
      if (full() && statements.some(({ sql }) => /^\s*INSERT/i.test(sql)))
        throw new Error("SQLITE_FULL: database or disk is full");
      return db.batch(statements);
    },
  };
}
const app = (disk = memoryStorage()) => {
  const journal = createPendingJournal(disk);
  return { disk, journal, state: createAppState(journal, () => {}) };
};
const recovery = { saveReadable: async () => null, restoreFile: never };
function never(): Promise<never> {
  return new Promise(() => {});
}

test("a long history with a bad page still offers a way out", async () => {
  const file = await history(5000);
  await file.damage();
  const db = file.db();
  try {
    const { state } = app();
    await state.open({
      kind: "persistent",
      store: createStore(db),
      recovery,
    } as DbState);
    expect(state.view.dbState).toMatchObject({
      kind: "failed",
      recovery: {
        saveReadable: expect.any(Function),
        restoreFile: expect.any(Function),
      },
    });
  } finally {
    await db.close();
  }
});

test("one bad page costs its own solves, not all of them, and it is said", async () => {
  const file = await history(5000);
  await file.damage();
  const db = file.db();
  try {
    const saved = await saveReadable(db);
    const { tables } = JSON.parse(saved?.data as string);
    expect(tables.session).toHaveLength(1);
    expect(tables.solve.length).toBeGreaterThan(4900);
    expect(tables.solve.length).toBeLessThan(5000);
    expect(saved?.lost).toBe(true);
  } finally {
    await db.close();
  }
});

test.each([
  ["its place", "order_key = 'nonsense'"],
  ["its puzzle", "event = 'no such puzzle'"],
  ["its dates", "created_at = 9000000000000000"],
])("a session that lost %s is saved with its solves", async (_, bad) => {
  const file = await history(20);
  const db = file.db();
  await createStore(db).sessions.create({ name: "Next", event: "222" });
  await db.batch([
    {
      sql: `UPDATE session SET ${bad} WHERE id = ?`,
      params: [file.session.id],
    },
  ]);
  const saved = await saveReadable(db);
  expect(saved?.lost).toBe(true);
  const fresh = createNodeDb(":memory:");
  await migrate(fresh);
  await restore(fresh, JSON.parse(saved?.data as string));
  const there = createStore(fresh);
  const sessions = await there.sessions.list();
  expect(sessions.map(({ name }) => name).sort()).toEqual(["3×3", "Next"]);
  expect(sessions.find(({ id }) => id === file.session.id)?.event).toBe("333");
  expect(await there.solves.count(file.session.id)).toBe(20);
  await fresh.close();
  await db.close();
});

test("solves whose sessions are on a bad page are saved in one of their puzzle", async () => {
  const file = await history(300);
  await file.damage("session");
  const db = file.db();
  const saved = await saveReadable(db);
  expect(saved?.lost).toBe(true);
  const fresh = createNodeDb(":memory:");
  await migrate(fresh);
  await restore(fresh, JSON.parse(saved?.data as string));
  const there = createStore(fresh);
  expect(await there.sessions.list()).toMatchObject([
    { id: file.session.id, event: "333" },
  ]);
  expect(await there.solves.count(file.session.id)).toBe(300);
  await fresh.close();
  await db.close();
});

test("a history that reads whole is saved whole", async () => {
  const file = await history(200);
  const saved = await saveReadable(file.db());
  expect(JSON.parse(saved?.data as string).tables.solve).toHaveLength(200);
  expect(saved?.lost).toBe(false);
  await file.db().close();
});

test("a copy that cannot be made leaves the history open", async () => {
  const file = await history(5);
  const { state } = app();
  const refuse = async () => {
    throw new Error("out of memory");
  };
  await state.open({
    kind: "persistent",
    store: createStore(file.db()),
    exportBackup: refuse,
    exportFile: refuse,
    restoreBackup: refuse,
  });
  await expect(state.exportBackup()).rejects.toThrow();
  await expect(state.exportFile("csv")).rejects.toThrow();
  await expect(state.restoreBackup(new File([], "a.json"))).rejects.toThrow();
  expect(state.view.dbState?.kind).toBe("persistent");
  expect(state.view.rows).toHaveLength(5);
  await file.db().close();
});

test("with no room left the history opens and reads, and new solves wait on show", async () => {
  const file = await history(30);
  let full = true;
  const store = createStore(crowded(file.db(), () => full));
  const { state, journal } = app();
  journal.add(solve(900, file.session.id));
  await state.open({ kind: "persistent", store });
  expect(state.view.dbState?.kind).toBe("persistent");
  expect(state.view.rows.length).toBeGreaterThanOrEqual(30);
  for (const n of [1000, 1001]) await state.add(solve(n, file.session.id));
  const { rows, dbState, full: said } = state.view;
  expect(dbState?.kind).toBe("persistent");
  expect(said).toBe(true);
  expect(rows.slice(0, 2).map((row) => row.solve.id)).toEqual([
    solve(1001).id,
    solve(1000).id,
  ]);
  expect(rows).toHaveLength(33);
  expect(journal.all()).toHaveLength(3);
  // Room again: all of it is written with the next one, each once.
  full = false;
  await state.add(solve(1002, file.session.id));
  expect(journal.all()).toEqual([]);
  expect(state.view.full).toBe(false);
  expect(state.view.rows).toHaveLength(34);
  expect(await store.solves.count(file.session.id)).toBe(34);
  await file.db().close();
});

test("once there is room again a look at the page writes what waited, and nothing is said any more", async () => {
  const file = await history(1);
  let full = true;
  const store = createStore(crowded(file.db(), () => full));
  const { state, journal } = app();
  await state.open({ kind: "persistent", store });
  await state.add(solve(1000, file.session.id));
  await state.lookedAt();
  expect(state.view.full).toBe(true);
  full = false;
  await state.lookedAt();
  expect(state.view.full).toBe(false);
  expect(journal.all()).toEqual([]);
  expect(await store.solves.count(file.session.id)).toBe(2);
  await file.db().close();
});

test.each([
  ["every write", crowded],
  ["every new row", noNewRows],
])("with %s refused another session still opens", async (_, refusing) => {
  const file = await history(3);
  const other = await createStore(file.db()).sessions.create({
    name: "Slow",
    event: "333",
  });
  const { state } = app();
  await state.open({
    kind: "persistent",
    store: createStore(refusing(file.db(), () => true)),
  });
  await state.selectSession(other.id);
  // Which session opens next time is written behind the solves, and refused after them.
  await new Promise((done) => setTimeout(done));
  expect(state.session()?.id).toBe(other.id);
  expect(state.view.dbState?.kind).toBe("persistent");
  expect(state.view.full).toBe(true);
  await file.db().close();
});

test("a session picked while the device was full stays picked once there is room", async () => {
  const file = await history(3);
  const other = await createStore(file.db()).sessions.create({
    name: "Slow",
    event: "333",
  });
  let full = true;
  const { state } = app();
  await state.open({
    kind: "persistent",
    store: createStore(crowded(file.db(), () => full)),
  });
  await state.selectSession(other.id);
  await new Promise((done) => setTimeout(done));
  full = false;
  await state.syncChanged();
  expect(state.session()?.id).toBe(other.id);
  await new Promise((done) => setTimeout(done));
  expect(await createStore(file.db()).settings.get("session.current")).toBe(
    other.id,
  );
  await file.db().close();
});

test("a solve just made is the one edits are for, though one dated ahead stands over it", async () => {
  const file = await history(1);
  const { solves } = createStore(file.db());
  await solves.add({
    ...solve(1, file.session.id),
    startedAt: Date.UTC(2099, 0, 2),
  });
  const { state } = app();
  await state.open({ kind: "persistent", store: createStore(file.db()) });
  const mine = { ...solve(2, file.session.id), startedAt: Date.now() };
  await state.add(mine);
  expect(state.view.newest?.solve.id).toBe(mine.id);
  expect(state.view.today).toBe(1);
  expect(state.view.shown).toBeNull();
  // One step up from it is the solve before it, and back again is the timer.
  await state.browse(-1);
  expect(state.view.shown?.solve.id).toBe(solve(0).id);
  await state.browse(1);
  expect(state.view.shown).toBeNull();
  await file.db().close();
});

test("a mended session gives way to the good one it stands for", async () => {
  const file = await history(5);
  const db = file.db();
  await createStore(db).sessions.rename(file.session.id, "Mine");
  const good = await snapshot(db);
  await file.damage("session");
  const saved = await saveReadable(file.db());
  const fresh = createNodeDb(":memory:");
  await migrate(fresh);
  await restore(fresh, good);
  await restore(fresh, JSON.parse(saved?.data as string));
  expect(await createStore(fresh).sessions.list()).toMatchObject([
    { id: file.session.id, name: "Mine" },
  ]);
  await fresh.close();
  await file.db().close();
});

test("a history is not taken for written while a solve still waits for it", async () => {
  const { file, state, journal, room } = await crowdedApp(2);
  // Another account's history would be next to take them (account/client.ts).
  await expect(state.flushPending()).rejects.toThrow();
  expect(state.view.dbState?.kind).toBe("persistent");
  expect(journal.all()).toHaveLength(2);
  await room();
  await expect(state.flushPending()).resolves.toBeUndefined();
  // Nor with one the database will not take, room or not.
  const refused = { ...solve(10, file.session.id), inspectionMs: 12.5 };
  journal.add(refused);
  await expect(state.flushPending()).rejects.toThrow();
  // Deleted by the person, it holds nothing up any longer.
  await state.deleteSolve(refused);
  await expect(state.flushPending()).resolves.toBeUndefined();
  expect(journal.all()).toEqual([]);
  await file.db().close();
});

test("solves waiting for the stored history outlive a visit with none", async () => {
  const { state, disk } = app();
  const memory = createNodeDb(":memory:");
  await migrate(memory);
  createPendingJournal(disk).add(solve(101));
  await state.open({
    kind: "memory",
    reason: "held",
    store: createStore(memory),
  });
  await state.add(solve(102, state.session()?.id));
  expect(state.view.rows).toHaveLength(2);
  await memory.close();
  // The next visit, with the stored history there again.
  const file = await history(3);
  const next = app(disk);
  expect(next.journal.all()).toHaveLength(2);
  await next.state.open({
    kind: "persistent",
    store: createStore(file.db()),
  });
  expect(next.journal.all()).toEqual([]);
  expect(await createStore(file.db()).solves.count(file.session.id)).toBe(5);
  await file.db().close();
});

test("one waiting solve that is refused closes nothing", async () => {
  const file = await history(3);
  const { state, journal } = app();
  journal.add({ ...solve(10, file.session.id), inspectionMs: 12.5 });
  journal.add(solve(11, file.session.id));
  await state.open({ kind: "persistent", store: createStore(file.db()) });
  expect(state.view.dbState?.kind).toBe("persistent");
  // On show all the same, and it is no word about room.
  expect(state.view.rows).toHaveLength(5);
  expect(state.view.full).toBe(false);
  expect(journal.all().map(({ id }) => id)).toEqual([solve(10).id]);
  // Nor does it stand in the way of the next one.
  await state.add(solve(12, file.session.id));
  expect(state.view.dbState?.kind).toBe("persistent");
  expect(state.view.rows).toHaveLength(6);
  expect(journal.all().map(({ id }) => id)).toEqual([solve(10).id]);
  await file.db().close();
});

test("a table without row numbers is read from both its ends", async () => {
  const file = await history(5);
  const store = createStore(file.db());
  for (let n = 0; n < 40; n++)
    await store.settings.setAll(
      Object.fromEntries(
        Array.from({ length: 25 }, (_, i) => [
          `test.${String(n * 25 + i).padStart(5, "0")}`,
          "x".repeat(100),
        ]),
      ),
    );
  await file.damage("setting");
  const saved = await saveReadable(file.db());
  const { tables } = JSON.parse(saved?.data as string);
  expect(saved?.lost).toBe(true);
  expect(tables.solve).toHaveLength(5);
  expect(tables.setting.length).toBeGreaterThan(900);
  expect(tables.setting.length).toBeLessThan(1002);
  await file.db().close();
});

test("what is done to a solve that waits for room is done when it is written", async () => {
  const file = await history(3);
  const other = await createStore(file.db()).sessions.create({
    name: "Slow",
    event: "333",
  });
  let full = true;
  const store = createStore(noNewRows(file.db(), () => full));
  const { state, journal } = app();
  await state.open({ kind: "persistent", store });
  for (let n = 100; n < 105; n++) await state.add(solve(n, file.session.id));
  const on = (n: number) => {
    const row = state.view.rows.find((row) => row.solve.id === solve(n).id);
    if (!row) throw new Error(`no ${n}`);
    return row.solve;
  };
  await state.pressPenalty(on(100), "dnf");
  expect(on(100).dnf).toBe(true);
  expect(await state.setComment(on(100), "slipped")).toBe(true);
  await state.setMark(on(100), "cross");
  await state.setReconstruction(on(101), "R U R'");
  await state.deleteSolve(on(102));
  await state.deleteSolve(on(104));
  await state.undo();
  expect(on(104).id).toBe(solve(104).id);
  await state.showSolve(on(103).id);
  expect(state.view.shown?.solve.id).toBe(solve(103).id);
  expect(await state.moveSolves(other.id)).toMatchObject({ moved: 1 });
  expect(state.view.rows).toHaveLength(6);
  expect(state.view.stats.count).toBe(6);
  // Another session and back: the same solves, changed as they were.
  await state.selectSession(other.id);
  expect(state.view.rows.map((row) => row.solve.id)).toEqual([solve(103).id]);
  await state.selectSession(file.session.id);
  expect(on(100)).toMatchObject({ dnf: true, comment: "slipped" });
  expect(state.view.rows).toHaveLength(6);

  full = false;
  await state.add(solve(110, file.session.id));
  expect(journal.all()).toEqual([]);
  expect(state.view.full).toBe(false);
  const stored = createStore(file.db()).solves;
  expect(await stored.get(solve(100).id)).toMatchObject({
    dnf: true,
    comment: "slipped",
    mark: "cross",
  });
  expect((await stored.get(solve(101).id))?.solution).toBe("R U R'");
  expect((await stored.get(solve(103).id))?.sessionId).toBe(other.id);
  expect(await stored.get(solve(102).id)).toBeUndefined();
  expect(await stored.count(file.session.id)).toBe(7);
  expect(state.view.rows).toHaveLength(7);
  // The one deleted lies in the trash, as any other.
  expect(await state.trash()).toMatchObject([{ id: solve(102).id }]);
  await file.db().close();
});

test("picked solves that wait for room go and come back together", async () => {
  const file = await history(3);
  let full = true;
  const { state } = app();
  const store = createStore(noNewRows(file.db(), () => full));
  await state.open({ kind: "persistent", store });
  await state.add(solve(100, file.session.id));
  await state.add(solve(101, file.session.id));
  await state.toggleSelected(solve(100).id);
  await state.selectRange(solve(2).id);
  await state.deleteSelected();
  expect(state.view.rows.map((row) => row.solve.id)).toEqual(
    [101, 1, 0].map((n) => solve(n).id),
  );
  await state.undo();
  expect(state.view.rows).toHaveLength(5);
  full = false;
  await state.add(solve(102, file.session.id));
  expect(await store.solves.count(file.session.id)).toBe(6);
  await file.db().close();
});

test("a file that cannot be read is no full device, and offers its way out", async () => {
  const file = await history(50);
  const bad: Db = {
    ...file.db(),
    columns: async () => {
      throw new Error("SQLITE_IOERR_READ: disk I/O error");
    },
  };
  const { state } = app();
  await state.open({
    kind: "persistent",
    store: createStore(bad),
    recovery,
  } as DbState);
  expect(state.view.full).toBe(false);
  expect(state.view.dbState).toMatchObject({
    kind: "failed",
    recovery: { saveReadable: expect.any(Function) },
  });
  await file.db().close();
});

test("a copy made without room holds what waits for it", async () => {
  const file = await history(3);
  const db = noNewRows(file.db(), () => true);
  const services = createDbServices(db);
  const { state, journal } = app();
  await state.open({ kind: "persistent", ...services });
  await state.add({ ...solve(90, file.session.id), mark: "cross" });
  await state.add({ ...solve(91, file.session.id), repeatOf: solve(90).id });
  await state.add(solve(92, file.session.id));
  await state.deleteSolve(solve(92, file.session.id));
  // One the history would refuse must not spoil the file.
  journal.add({ ...solve(93, file.session.id), inspectionMs: 12.5 });
  const copy = JSON.parse(await state.exportBackup());
  expect(copy.tables.solve).toHaveLength(5);
  const fresh = createNodeDb(":memory:");
  await migrate(fresh);
  await restore(fresh, copy);
  const there = createStore(fresh);
  expect(await there.solves.count(file.session.id)).toBe(4);
  expect((await there.solves.get(solve(90).id))?.mark).toBe("cross");
  expect(await there.repeats.list(solve(90).id)).toHaveLength(1);
  expect((await state.exportFile("csv")).text.trim().split("\n")).toHaveLength(
    5,
  );
  // With nothing waiting it is the history as it is.
  expect(addWaiting(await snapshot(fresh), []).tables.solve).toHaveLength(5);
  await fresh.close();
  await file.db().close();
});

test("a visit without the stored history changes a waiting solve as asked and leaves it in its session", async () => {
  const file = await history(3);
  const slow = await createStore(file.db()).sessions.create({
    name: "Slow",
    event: "333",
  });
  const { state, disk, journal } = app();
  for (const n of [70, 71, 72]) journal.add(solve(n, slow.id));
  const memory = createNodeDb(":memory:");
  await migrate(memory);
  await state.open({
    kind: "memory",
    reason: "held",
    store: createStore(memory),
  });
  const own = state.session()?.id;
  await state.pressPenalty(solve(70, own), "dnf");
  await state.deleteSolve(solve(71, own));
  expect(state.view.rows).toHaveLength(2);
  const next = app(disk);
  await next.state.open({
    kind: "persistent",
    store: createStore(file.db()),
  });
  const { solves } = createStore(file.db());
  expect(await solves.get(solve(70).id)).toMatchObject({
    dnf: true,
    sessionId: slow.id,
  });
  expect(await solves.get(solve(71).id)).toBeUndefined();
  expect(await solves.count(slow.id)).toBe(2);
  expect(await solves.count(file.session.id)).toBe(3);
  await memory.close();
  await file.db().close();
});

test("a repeat that waits is no solve of the list, and a refused one closes nothing", async () => {
  const file = await history(3);
  let full = true;
  const { state, journal } = app();
  journal.add({ ...solve(50, file.session.id), repeatOf: solve(0).id });
  const store = createStore(noNewRows(file.db(), () => full));
  await state.open({ kind: "persistent", store });
  expect(state.view.rows).toHaveLength(3);
  // Changed while it waits, as a solve is.
  await state.showSolve(solve(0).id);
  await state.repeat();
  const [repeat] = await store.repeats.list(solve(0).id);
  expect(repeat).toBeUndefined();
  const waiting = state.view.repeat?.attempts.at(-1);
  if (!waiting) throw new Error("the attempt is not there");
  expect(waiting.id).toBe(solve(50).id);
  await state.pressPenalty(waiting, "dnf");
  full = false;
  await state.add(solve(60, file.session.id));
  expect(journal.all()).toEqual([]);
  expect(state.view.full).toBe(false);
  expect(state.view.rows).toHaveLength(4);
  expect(await store.repeats.list(solve(0).id)).toMatchObject([{ dnf: true }]);
  journal.add({
    ...solve(51, file.session.id),
    repeatOf: solve(0).id,
    inspectionMs: 12.5,
  });
  await state.add(solve(61, file.session.id));
  expect(state.view.dbState?.kind).toBe("persistent");
  expect(state.view.rows).toHaveLength(5);
  await file.db().close();
});

test("a waiting solve that another tab has written waits no more", async () => {
  const file = await history(3);
  const disk = memoryStorage();
  const one = app(disk);
  const two = app(disk);
  let full = true;
  await one.state.open({
    kind: "persistent",
    store: createStore(noNewRows(file.db(), () => full)),
  });
  await two.state.open({ kind: "persistent", store: createStore(file.db()) });
  await one.state.add(solve(80, file.session.id));
  expect(one.state.view.full).toBe(true);
  full = false;
  await two.state.add(solve(81, file.session.id));
  await one.state.otherTabChanged();
  expect(one.state.view.full).toBe(false);
  await one.state.deleteSolve(solve(80, file.session.id));
  await one.state.otherTabChanged();
  expect(one.state.view.rows).toHaveLength(4);
  await file.db().close();
});

/** A full device with `waiting` solves in the open session, and room when asked for. */
async function crowdedApp(waiting: number, stored = 3) {
  const file = await history(stored);
  const other = await createStore(file.db()).sessions.create({
    name: "Slow",
    event: "333",
  });
  let full = true;
  let writes = 0;
  const db = file.db();
  // The small writes still fit, a solve does not.
  const counted: Db = {
    ...db,
    async batch(statements) {
      if (statements.some(({ sql }) => /INTO solve/.test(sql))) {
        writes++;
        if (full) throw new Error("SQLITE_FULL: database or disk is full");
      }
      return db.batch(statements);
    },
  };
  const { state, journal, disk } = app();
  for (let n = 0; n < waiting; n++)
    journal.add(solve(stored + n, file.session.id));
  await state.open({ kind: "persistent", store: createStore(counted) });
  return {
    file,
    other,
    state,
    journal,
    disk,
    stored: createStore(file.db()),
    writes: () => writes,
    room: async (n = 9000) => {
      full = false;
      await state.add(solve(n, state.session()?.id));
    },
  };
}

test("a waiting solve goes where its session goes: merged, back, or into the trash", async () => {
  const { file, other, state, journal, disk, stored, room } =
    await crowdedApp(1);
  await state.mergeSessions([file.session.id], other.id);
  expect(state.session()?.id).toBe(other.id);
  expect(state.view.rows).toHaveLength(4);
  await state.undo();
  expect(state.session()?.id).toBe(file.session.id);
  expect(state.view.rows).toHaveLength(4);
  await state.mergeSessions([file.session.id], other.id);
  await state.deleteSessions([other.id]);
  // The next start, still without room: the solve does not turn up somewhere else.
  const next = app(disk);
  await next.state.open({
    kind: "persistent",
    store: createStore(noNewRows(file.db(), () => true)),
  });
  expect(next.state.view.rows).toEqual([]);
  expect(journal.all()).toMatchObject([{ sessionId: other.id }]);
  await room();
  expect(journal.all()).toEqual([]);
  const [entry] = await stored.trash.list(Date.now());
  if (!entry) throw new Error("the trash is empty");
  await stored.trash.restore(entry.kind, entry.id);
  expect(await stored.solves.count(other.id)).toBe(4);
  await file.db().close();
});

test("what one tab does to a solve while another writes it is kept", async () => {
  const file = await history(3);
  const disk = memoryStorage();
  const mine = createPendingJournal(disk);
  for (const n of [10, 11, 12, 13]) mine.add(solve(n, file.session.id));
  const db = file.db();
  let first = true;
  const slow: Db = {
    ...db,
    async batch(statements) {
      const [insert] = statements;
      if (first && /INTO solve/.test(insert?.sql ?? "")) {
        first = false;
        // The other tab, meanwhile: the one being written and others behind it.
        const change = (n: number, more: object) => {
          const now = mine.get(solve(n).id);
          if (now) mine.add({ ...now, ...more });
        };
        change(10, { dnf: true, comment: "slipped" });
        change(11, { deletedAt: 5 });
        change(12, { plus2: 1 });
        mine.confirm(solve(13).id);
      }
      return db.batch(statements);
    },
  };
  const { state, journal } = app(disk);
  await state.open({ kind: "persistent", store: createStore(slow) });
  expect(journal.all()).toEqual([]);
  const { solves } = createStore(db);
  expect(await solves.get(solve(10).id)).toMatchObject({
    dnf: true,
    comment: "slipped",
  });
  expect(await solves.get(solve(11).id)).toBeUndefined();
  expect((await solves.get(solve(12).id))?.plus2).toBe(1);
  // Written by the other tab, and perhaps deleted there since: not written once more.
  expect(await solves.get(solve(13).id)).toBeUndefined();
  await db.close();
});

test("a further attempt waits for its solve, and one deleted with it stays deleted", async () => {
  const { file, state, journal, stored } = await crowdedApp(0);
  const root = { ...solve(50, file.session.id), turnStream: "long" };
  // Room for a small row, none for the big one.
  const db = file.db();
  let full = true;
  const small: Db = {
    ...db,
    async batch(statements) {
      if (full && statements.some(({ params }) => params?.includes("long")))
        throw new Error("SQLITE_FULL: database or disk is full");
      return db.batch(statements);
    },
  };
  await state.open({ kind: "persistent", store: createStore(small) });
  await state.add(root);
  await state.add({ ...solve(51, file.session.id), repeatOf: root.id });
  expect(state.view.rows).toHaveLength(4);
  expect(journal.all()).toHaveLength(2);
  full = false;
  await state.add(solve(52, file.session.id));
  expect(journal.all()).toEqual([]);
  expect(await stored.solves.count(file.session.id)).toBe(5);
  expect(await stored.repeats.list(root.id)).toHaveLength(1);
  // Deleted, and its solve gone for good.
  journal.add({
    ...solve(53, file.session.id),
    repeatOf: "gone",
    deletedAt: 5,
  });
  await state.add(solve(54, file.session.id));
  expect(journal.all()).toEqual([]);
  expect(await stored.solves.count(file.session.id)).toBe(6);
  await db.close();
});

test("a waiting solve with no session of its own hides none behind it and is in the copy", async () => {
  const file = await history(3);
  const { state, journal } = app();
  journal.add({ ...solve(5, "unknown"), event: "222" });
  const db = noNewRows(file.db(), () => true);
  await state.open({ kind: "persistent", ...createDbServices(db) });
  await state.add(solve(100, file.session.id));
  expect(state.view.rows).toHaveLength(4);
  const fresh = createNodeDb(":memory:");
  await migrate(fresh);
  await restore(fresh, JSON.parse(await state.exportBackup()));
  const there = createStore(fresh);
  const two = (await there.sessions.list()).find(
    ({ event }) => event === "222",
  );
  expect(two && (await there.solves.count(two.id))).toBe(1);
  await fresh.close();
  await file.db().close();
});

test("a solve taken out of the trash in a visit without the stored history is out of it there too", async () => {
  const file = await history(3);
  const { state, disk, journal } = app();
  journal.add(solve(70, file.session.id));
  const memory = createNodeDb(":memory:");
  await migrate(memory);
  await state.open({
    kind: "memory",
    reason: "held",
    store: createStore(memory),
  });
  await state.deleteSolve(solve(70, state.session()?.id));
  const [entry] = await state.trash();
  if (!entry) throw new Error("the trash is empty");
  await state.restoreFromTrash(entry);
  await memory.close();
  await app(disk).state.open({
    kind: "persistent",
    store: createStore(file.db()),
  });
  const { solves } = createStore(file.db());
  expect(await solves.count(file.session.id)).toBe(4);
  await file.db().close();
});

test("Undo works on the history as it is open now", async () => {
  const file = await history(3);
  const { state } = app();
  let gone = false;
  const db = file.db();
  const old: Db = {
    ...db,
    async batch(statements) {
      if (gone) throw new Error(OWNER_SILENT);
      return db.batch(statements);
    },
  };
  await state.open({ kind: "persistent", store: createStore(old) });
  await state.pressPenalty(solve(2, file.session.id), "dnf");
  gone = true;
  await state.open({ kind: "persistent", store: createStore(db) });
  await state.undo();
  expect(state.view.dbState?.kind).toBe("persistent");
  expect(state.view.rows[0]?.solve.dnf).toBe(false);
  await db.close();
});

test("lists, averages and numbers are right with many waiting, and the device is not asked for each", async () => {
  const { file, state, stored, writes, room } = await crowdedApp(300, 250);
  expect(state.view.stats.count).toBe(550);
  const begun = writes();
  await state.pressPenalty(solve(400, file.session.id), "dnf");
  expect(writes() - begun).toBeLessThan(5);
  const all = await state.page(state.view, 0, 550);
  expect(all?.map(({ solve }) => solve.id)).toEqual(
    Array.from({ length: 550 }, (_, n) => solve(549 - n).id),
  );
  const middle = await state.page(state.view, 290, 310);
  expect(middle?.map(({ solve }) => solve.id)).toEqual(
    Array.from({ length: 20 }, (_, n) => solve(259 - n).id),
  );
  const length = state.view.rows.length;
  await state.more();
  expect(state.view.rows.length).toBeGreaterThan(length);
  expect(state.view.rows.map((row) => row.solve.id)).toEqual(
    Array.from({ length: state.view.rows.length }, (_, n) => solve(549 - n).id),
  );
  const { solves } = await state.averageWindow(
    solve(252, file.session.id),
    "ao5",
    false,
  );
  expect(solves.map(({ id }) => id)).toEqual(
    [248, 249, 250, 251, 252].map((n) => solve(n).id),
  );
  await room();
  expect(await stored.solves.count(file.session.id)).toBe(551);
  expect(state.view.stats.count).toBe(551);
  await file.db().close();
});

test("a tab with a waiting solve still follows what the other tab does", async () => {
  const { file, state, stored } = await crowdedApp(1);
  await stored.solves.remove(solve(0).id);
  await state.otherTabChanged();
  expect(state.view.rows.map((row) => row.solve.id)).toEqual(
    [3, 2, 1].map((n) => solve(n).id),
  );
  await file.db().close();
});

test("a solve on its way while its session goes elsewhere is not lost with it", async () => {
  const file = await history(3);
  const store = createStore(file.db());
  const other = await store.sessions.create({ name: "Other", event: "333" });
  const last = await store.sessions.create({ name: "Last", event: "333" });
  for (const told of ["syncChanged", "otherTabChanged"] as const) {
    const from = await store.sessions.create({ name: told, event: "333" });
    const { state } = app();
    await state.open({ kind: "persistent", store: createStore(file.db()) });
    await state.selectSession(from.id);
    const before = await store.solves.count(last.id);
    // Another device or tab merges it, twice over, before the solve has ended.
    const between = await store.sessions.create({ name: "B", event: "333" });
    await store.sessions.merge([from.id], between.id);
    await store.sessions.merge([between.id], last.id);
    await state[told]();
    await state.add(solve(told.length * 100, from.id));
    expect(await store.solves.count(last.id)).toBe(before + 1);
  }
  // Deleted, not merged: a solve that ended after that is no part of it.
  const { state } = app();
  await state.open({ kind: "persistent", store: createStore(file.db()) });
  await state.selectSession(other.id);
  await store.sessions.remove(other.id);
  await state.syncChanged();
  const now = { ...solve(5000, other.id), startedAt: Date.now() };
  await state.add(now);
  expect(state.view.rows[0]?.solve.id).toBe(now.id);
  expect(state.session()?.id).not.toBe(other.id);
  await file.db().close();
});

test("two tabs without room show the same waiting solves", async () => {
  const { file, other, state, disk } = await crowdedApp(2);
  const two = app(disk);
  await two.state.open({
    kind: "persistent",
    store: createStore(noNewRows(file.db(), () => true)),
  });
  await state.deleteSolve(solve(3, file.session.id));
  await state.pressPenalty(solve(4, file.session.id), "dnf");
  await state.add(solve(5, other.id));
  await two.state.browse(-1);
  expect(two.state.view.rows.map(({ solve }) => [solve.id, solve.dnf])).toEqual(
    [[solve(4).id, true], ...[2, 1, 0].map((n) => [solve(n).id, false])],
  );
  expect(two.state.view.stats.count).toBe(4);
  await two.state.selectSession(other.id);
  expect(two.state.view.rows.map(({ solve }) => solve.id)).toEqual([
    solve(5).id,
  ]);
  await file.db().close();
});

test("an edit of a solve that turns out to be stored is not dropped", async () => {
  const file = await history(3);
  const { state, disk, journal } = app();
  // Written, and the tab was closed before the journal let go of it.
  journal.add(solve(2, file.session.id));
  const memory = createNodeDb(":memory:");
  await migrate(memory);
  await state.open({
    kind: "memory",
    reason: "held",
    store: createStore(memory),
  });
  await state.pressPenalty(solve(2, state.session()?.id), "dnf");
  await memory.close();
  const next = app(disk);
  await next.state.open({
    kind: "persistent",
    store: createStore(file.db()),
  });
  expect(next.state.view.rows).toHaveLength(3);
  expect(next.state.view.rows[0]?.solve.dnf).toBe(true);
  expect(next.journal.all()).toEqual([]);
  await file.db().close();
});
