import { createStore, migrate } from "@cubehaus/storage";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import fixture from "../../../../packages/importers/src/fixtures/cstimer-small.json";
import { createDbClient } from "./client";

// Exercise the worker SQL against the real wasm engine in Node, without a
// browser. Only worker transport and OPFS installation are replaced.
const sqlite = await sqlite3InitModule();
Object.assign(sqlite, {
  installOpfsSAHPoolVfs: async () => {
    throw new Error("OPFS denied");
  },
});
vi.doMock("@sqlite.org/sqlite-wasm", () => ({ default: async () => sqlite }));
let receive: (event: MessageEvent) => void;
const port = new EventTarget() as EventTarget & {
  postMessage(message: unknown): void;
};
port.postMessage = (data) => receive(new MessageEvent("message", { data }));
vi.stubGlobal("self", {
  addEventListener: (_type: string, callback: typeof receive) => {
    receive = callback;
  },
  postMessage: (data: unknown) =>
    port.dispatchEvent(new MessageEvent("message", { data })),
});
await import("./worker");
let client: ReturnType<typeof createDbClient>;
beforeEach(() => {
  client = createDbClient(port);
});
afterEach(() => client.close());
afterAll(() => {
  vi.unstubAllGlobals();
});

test("worker imports a file into the open store and reports format errors", async () => {
  await client.open({ opfs: false, delay: 0 });
  await migrate(client);
  const file = new File([JSON.stringify(fixture)], "synthetic.json");
  expect(await client.previewImport(file)).toEqual({
    source: "cstimer",
    sessions: [
      {
        key: "session1",
        name: "Practice",
        event: "333",
        solves: 6,
      },
      {
        key: "session2",
        name: "OH practice",
        event: "333oh",
        solves: 1,
      },
      { key: "session10", name: "Two", event: "222", solves: 0 },
    ],
    solves: 7,
    added: 7,
    penalized: 0,
    created: 3,
    issues: [],
    localDates: 0,
  });
  expect(await createStore(client).sessions.list()).toEqual([]);
  expect(await client.importFile(file)).toMatchObject({
    sessions: 3,
    created: 3,
    added: 7,
    skipped: 0,
    issues: [],
  });
  const store = createStore(client);
  const sessions = await store.sessions.list();
  const practice = sessions.find(({ name }) => name === "Practice");
  if (!practice) throw new Error("Missing imported session");
  expect(await store.solves.count(practice.id)).toBe(6);
  expect(await client.importFile(new File(["{broken"], "bad.json"))).toEqual({
    formatError: "json",
  });
  expect(await client.previewImport(new File(["[]"], "bad.json"))).toEqual({
    formatError: "unsupported-shape",
  });
  expect(await store.sessions.list()).toEqual(sessions);
  expect(await store.solves.count(practice.id)).toBe(6);
  // The same file again names the session each of its sessions went into.
  await store.sessions.rename(practice.id, "Main");
  expect(await client.previewImport(file)).toMatchObject({
    sessions: [
      { key: "session1", into: { name: "Main", added: 0 } },
      { key: "session2", into: { name: "OH practice", added: 0 } },
      { key: "session10", into: { name: "Two", added: 0 } },
    ],
  });
});

test("pool failure opens one memory connection with foreign keys and transactional batches", async () => {
  expect(await client.open({ opfs: true, delay: 0 })).toEqual({
    kind: "memory",
    reason: "Error: OPFS denied",
  });
  expect(await client.all("PRAGMA foreign_keys")).toEqual([
    { foreign_keys: 1 },
  ]);
  await migrate(client);
  await expect(
    client.batch([
      { sql: "INSERT INTO setting VALUES ('rolled-back', 'value', 0)" },
      {
        sql: "INSERT INTO solve (id, session_id, event, time_ms, scramble, started_at, input, updated_at) VALUES ('orphan', 'missing', '333', 1, '', 0, 'keyboard', 0)",
      },
    ]),
  ).rejects.toThrow();
  expect(await client.all("SELECT * FROM setting")).toEqual([]);
  const store = createStore(client);
  const session = await store.sessions.create({ name: "Test", event: "333" });
  const solve = {
    id: "test",
    sessionId: session.id,
    event: "333" as const,
    timeMs: 1000,
    plus2: 2,
    dnf: true,
    scramble: "R",
    startedAt: 123,
    inspectionMs: null,
    comment: null,
    input: "keyboard" as const,
  };
  expect(
    await store.solves.addImported([
      { ...solve, importSource: "synthetic", importHash: "hash" },
    ]),
  ).toEqual({ added: 1, skipped: 0 });
  expect(await store.solves.series(session.id)).toEqual({
    values: new Float64Array([Infinity]),
    startedAt: new Float64Array([123]),
  });
  expect(await client.columns("SELECT 1, 2 UNION ALL SELECT 3, 4")).toEqual([
    new Float64Array([1, 3]),
    new Float64Array([2, 4]),
  ]);
  expect(await client.columns("SELECT 1, 2 WHERE 0")).toEqual([
    new Float64Array(),
    new Float64Array(),
  ]);
  await expect(client.columns("SELECT NULL")).rejects.toThrow("numeric");
  await expect(client.columns("SELECT 'text'")).rejects.toThrow("numeric");
  expect(await store.solves.count(session.id)).toBe(1);
});

test("a newer backup is refused without changing the web database", async () => {
  await client.open({ opfs: false, delay: 0 });
  await migrate(client);
  const store = createStore(client);
  await store.sessions.create({ name: "Synthetic", event: "333" });
  const before = JSON.parse(await client.exportBackup());
  const file = new File(
    [JSON.stringify({ ...before, schema: before.schema + 1, tables: {} })],
    "newer.json",
  );
  expect(await client.restoreBackup(file)).toEqual({ problem: "newer" });
  expect(JSON.parse(await client.exportBackup()).tables).toEqual(before.tables);
});

test("recovery refuses a newer backup before staging a replacement", async () => {
  const file = new File(
    ['{"format":"cubehaus","version":1,"schema":999,"tables":{}}'],
    "newer.json",
  );
  await client.open({ opfs: false, delay: 0 });
  expect(await client.restoreDamaged(file)).toEqual({ problem: "newer" });
});

test("a stopped coach lets the requests behind it run without working it out", async () => {
  await client.open({ opfs: false, delay: 0 });
  await migrate(client);
  const store = createStore(client);
  const session = await store.sessions.create({ name: "Big", event: "333" });
  await store.solves.addImported(
    Array.from({ length: 12_000 }, (_, index) => ({
      id: `s${index}`,
      sessionId: session.id,
      event: "333" as const,
      timeMs: 9000 + (index % 7) * 300,
      plus2: 0,
      dnf: false,
      scramble: "R U F",
      startedAt: index * 60_000,
      inspectionMs: null,
      comment: null,
      input: "imported" as const,
      importSource: "synthetic",
      importHash: String(index),
    })),
  );
  const model = await client.progress.readProgress(
    { kind: "session", id: session.id, event: "333" },
    {
      revision: 1,
      now: 12_000 * 60_000,
      width: 300,
      stat: null,
      timeZone: "UTC",
    },
  );
  // Stopped while it waits in the queue: never started.
  const waiting = client.progress.coach(model.key);
  await client.progress.stopCoach(model.key);
  await expect(waiting).rejects.toThrow("before it started");
  // Stopped while it reads the scrambles: it ends at its next break.
  const running = client.progress.coach(model.key);
  const after = client.all("SELECT 1 AS one");
  await new Promise((resolve) => setTimeout(resolve, 0));
  await client.progress.stopCoach(model.key);
  await expect(running).rejects.toThrow(/abort/i);
  expect(await after).toEqual([{ one: 1 }]);
  // Asked again, it is worked out in full.
  expect(await client.progress.coach(model.key)).toMatchObject({
    solves: 12_000,
  });
});

test("large numeric reads preserve column order, timestamps, fractions and DNF", async () => {
  await client.open({ opfs: false, delay: 0 });
  const [values, dates, penalties, inspection] = await client.columns(
    `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i<?)
    SELECT CASE WHEN i=99999 THEN 1e999 ELSE i+0.5 END, 1700000000000+i, i%2, -1 FROM n`,
    [99999],
  );
  expect(values?.length).toBe(100000);
  expect(values?.[65536]).toBe(65536.5);
  expect(values?.at(-1)).toBe(Infinity);
  expect(dates?.at(-1)).toBe(1700000099999);
  expect(penalties?.at(-1)).toBe(1);
  expect(inspection?.at(-1)).toBe(-1);
  await expect(
    client.columns("SELECT 1 UNION ALL SELECT X'11'"),
  ).rejects.toThrow("numeric");
  expect(await client.columns("SELECT 42")).toEqual([new Float64Array([42])]);
});

test("a write that fails after the transaction is gone tells its own reason", async () => {
  await client.open({ opfs: false, delay: 0 });
  // As after a full disk: SQLite has rolled back by itself before the failure is known.
  await expect(
    client.batch([
      { sql: "ROLLBACK" },
      { sql: "INSERT INTO no_room VALUES (1)" },
    ]),
  ).rejects.toThrow("no such table: no_room");
});
