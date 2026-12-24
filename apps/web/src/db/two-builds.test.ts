import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Solve } from "@cubehaus/core";
import { migrate, SCHEMA_VERSION } from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createAppState } from "../app-state";
import { type DbState, OLDER_GRACE_MS } from "./open";
import { createPendingJournal, memoryStorage } from "./pending";

/**
 * Two builds of cubehaus open at once, on one real SQLite file: the tab under test runs
 * the real open module, the other tab is what its build says and does on the channel.
 */

type Request = { id: unknown; method: string; args: unknown[] };
const OLD_SCHEMA = SCHEMA_VERSION - 1;

let file: string;
let page: EventTarget;
let line: BroadcastChannel;
let heard: Record<string, unknown>[];
let methods: string[];
let locks: { grant(): void }[];
let lockHeld: boolean;
let closing: (() => Promise<void> | void)[];

async function answer(db: ReturnType<typeof createNodeDb>, request: Request) {
  const [sql, params] = request.args as [string, never[]];
  if (request.method === "all") return db.all(sql, params);
  if (request.method === "columns") return db.columns(sql, params);
  if (request.method === "batch") return db.batch(request.args[0] as never);
  return undefined;
}

/** The database worker, on the file instead of the browser's own storage. */
class FileWorker extends EventTarget {
  db: ReturnType<typeof createNodeDb> | undefined;
  queue = Promise.resolve();
  postMessage(request: Request) {
    methods.push(request.method);
    this.queue = this.queue.then(async () => {
      let data: Record<string, unknown>;
      try {
        if (request.method === "open") {
          this.db = createNodeDb(file);
          data = { result: { kind: "persistent" } };
        } else if (request.method === "close") {
          await this.close();
          data = {};
        } else {
          if (!this.db) throw new Error("Database is not open");
          data = { result: await answer(this.db, request) };
        }
      } catch (error) {
        data = { error: String(error) };
      }
      this.dispatchEvent(
        new MessageEvent("message", { data: { id: request.id, ...data } }),
      );
    });
  }
  async close() {
    const db = this.db;
    this.db = undefined;
    await db?.close();
  }
  terminate() {
    void this.close();
  }
}

/** Lets the next tab in the queue have the lock. */
function nextLock() {
  if (!lockHeld) locks.shift()?.grant();
}

/** The previous build's tab: holds the history at its own schema and never gives way. */
async function previousBuild() {
  const db = createNodeDb(file);
  await migrate(db, OLD_SCHEMA);
  lockHeld = true;
  const tab = new BroadcastChannel("cubehaus-db");
  tab.onmessage = async ({ data }) => {
    if (data.type === "hello") tab.postMessage({ type: "owner", from: "old" });
    if (data.type !== "request") return;
    let reply: Record<string, unknown>;
    try {
      reply = { result: await answer(db, data) };
    } catch (error) {
      reply = { error: String(error) };
    }
    tab.postMessage({ type: "reply", to: data.from, id: data.id, ...reply });
  };
  let open = true;
  const leave = async () => {
    if (!open) return;
    open = false;
    tab.postMessage({ type: "bye", from: "old" });
    tab.close();
    await db.close();
    lockHeld = false;
    nextLock();
  };
  closing.push(leave);
  return { db, leave };
}

/** The tab under test, wired as App.tsx wires it. */
async function thisBuild() {
  const { openDatabase } = await import("./open");
  const journal = createPendingJournal(memoryStorage());
  const app = createAppState(journal, () => {});
  const seen: DbState[] = [];
  const show = (state: DbState) => {
    seen.push(state);
    return app.open(state);
  };
  const { initial, ready, follow } = openDatabase();
  follow(show);
  void initial.then(async (state) => {
    await show(state);
    if (state.kind === "busy" || ("remote" in state && state.remote))
      await show(await ready);
  });
  return { app, journal, seen, openDatabase };
}

const solve = (sessionId: string): Solve => ({
  id: "waiting-solve",
  sessionId,
  event: "333",
  timeMs: 9870,
  plus2: 0,
  dnf: false,
  scramble: "R U R' U'",
  startedAt: 1_800_000_000_000,
  inspectionMs: null,
  comment: null,
  input: "keyboard",
});

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

beforeEach(() => {
  vi.resetModules();
  file = join(tmpdir(), `cubehaus-two-builds-${crypto.randomUUID()}.sqlite3`);
  page = new EventTarget();
  heard = [];
  methods = [];
  locks = [];
  lockHeld = false;
  closing = [];
  line = new BroadcastChannel("cubehaus-db");
  line.onmessage = ({ data }) => heard.push(data);
  vi.stubGlobal("Worker", FileWorker);
  vi.stubGlobal("window", page);
  vi.stubGlobal("location", { search: "", reload: vi.fn() });
  vi.stubGlobal("navigator", {
    storage: { getDirectory: vi.fn() },
    locks: {
      async request(
        _name: string,
        _options: unknown,
        held: () => Promise<void>,
      ) {
        await new Promise<void>((grant) => {
          locks.push({ grant });
          nextLock();
        });
        lockHeld = true;
        await held();
        lockHeld = false;
        nextLock();
      },
    },
  });
});

afterEach(async () => {
  for (const close of closing) await close();
  page.dispatchEvent(new Event("pagehide"));
  await pause(20);
  line.close();
  vi.unstubAllGlobals();
  await rm(file, { force: true });
});

test("a new tab waits calmly for the previous build's tab, then writes what waited", async () => {
  const old = await previousBuild();
  const { app, journal, seen } = await thisBuild();
  // Past the moment a tab with no answer would say it is waiting.
  await pause(2500);
  expect(app.view.dbState).toBeNull();
  await app.add(solve("starter"));
  expect(journal.all()).toHaveLength(1);
  expect(app.view.rows).toHaveLength(1);
  // The old tab's file is as it was: nothing went through it from here.
  expect(await old.db.all("PRAGMA user_version")).toEqual([
    { user_version: OLD_SCHEMA },
  ]);

  await old.leave();
  await vi.waitFor(() => expect(app.view.dbState?.kind).toBe("persistent"));
  expect(seen.map((state) => state.kind)).not.toContain("failed");
  expect(journal.all()).toHaveLength(0);
  expect(app.view.rows.map((row) => row.solve.id)).toEqual(["waiting-solve"]);
});

test("a wait that lasts says an older version is open, and nothing else", async () => {
  const old = await previousBuild();
  // Only the ten seconds are shortened: every other wait is as long as in the app.
  const wait = globalThis.setTimeout;
  vi.stubGlobal("setTimeout", (run: () => void, ms?: number) =>
    wait(run, ms === OLDER_GRACE_MS ? 1800 : ms),
  );
  const { app, seen } = await thisBuild();
  await vi.waitFor(
    () => expect(app.view.dbState).toEqual({ kind: "busy", older: true }),
    { timeout: 5000 },
  );
  expect(seen.map((state) => state.kind)).toEqual(["busy", "busy"]);
  await old.leave();
  await vi.waitFor(() => expect(app.view.dbState?.kind).toBe("persistent"));
});

test("this build lets a newer build's tab have the files, its own writes finished first", async () => {
  const { app, journal } = await thisBuild();
  await vi.waitFor(() => expect(app.view.dbState?.kind).toBe("persistent"));
  const session = app.view.current?.id as string;
  const written = app.add(solve(session));
  // The newer tab waits for the lock and says which schema it needs.
  let upgraded: Promise<unknown[]> | undefined;
  locks.push({
    async grant() {
      const db = createNodeDb(file);
      upgraded = db
        .batch([{ sql: `PRAGMA user_version = ${SCHEMA_VERSION + 1}` }])
        .then(() => db.all("SELECT id FROM solve"))
        .finally(() => db.close());
    },
  });
  line.postMessage({
    type: "hello",
    from: "new",
    schema: SCHEMA_VERSION + 1,
  });
  await vi.waitFor(() => expect(upgraded).toBeDefined());
  await written;
  expect(await upgraded).toEqual([{ id: "waiting-solve" }]);
  expect(journal.all()).toHaveLength(0);
  expect(app.view.dbState).toMatchObject({ kind: "failed", newer: true });
  // A channel hands its messages over in its own time.
  await vi.waitFor(() =>
    expect(heard).toContainEqual(expect.objectContaining({ type: "bye" })),
  );

  // A solve timed here after that waits in the browser for the newer version.
  const asked = methods.length;
  await app.add({ ...solve(session), id: "after" });
  expect(journal.all().map((kept) => kept.id)).toEqual(["after"]);
  expect(methods).toHaveLength(asked);
});

test("a tab waiting beside a newer build's tab says so and asks it for nothing", async () => {
  lockHeld = true;
  const tab = new BroadcastChannel("cubehaus-db");
  closing.push(() => tab.close());
  const asked: string[] = [];
  tab.onmessage = ({ data }) => {
    asked.push(data.type);
    if (data.type === "hello")
      tab.postMessage({
        type: "owner",
        from: "new",
        schema: SCHEMA_VERSION + 1,
      });
  };
  const { app } = await thisBuild();
  await vi.waitFor(() =>
    expect(app.view.dbState).toMatchObject({ kind: "failed", newer: true }),
  );
  expect(asked).toEqual(["hello"]);
});

test("a history of a newer schema is left byte for byte as it was", async () => {
  const db = createNodeDb(file);
  await migrate(db);
  await db.batch([
    { sql: "ALTER TABLE solve ADD COLUMN later TEXT" },
    { sql: `PRAGMA user_version = ${SCHEMA_VERSION + 1}` },
  ]);
  await db.close();
  const before = await readFile(file);
  const { app, journal } = await thisBuild();
  await vi.waitFor(() =>
    expect(app.view.dbState).toMatchObject({ kind: "failed", newer: true }),
  );
  expect(app.view.dbState).not.toHaveProperty("recovery");
  await app.add(solve("starter"));
  await app.setSetting("theme", "dark");
  await app.otherTabChanged();
  expect(journal.all()).toHaveLength(1);
  // Opened, its version read, and let go: no statement that writes was sent.
  expect(methods).toEqual(["open", "all"]);
  expect(lockHeld).toBe(false);
  expect((await readFile(file)).equals(before)).toBe(true);
});
