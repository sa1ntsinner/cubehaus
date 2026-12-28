import type { Solve } from "@cubehaus/core";
import {
  type Db,
  migrate,
  type SqlValue,
  type Statement,
} from "@cubehaus/storage";
import type { Page } from "@cubehaus/sync";
import type { SourceDecision } from "@cubehaus/sync/choice";
import { repairOrphans } from "@cubehaus/sync/local";
import sqlite3InitModule, {
  type Database,
  type PreparedStatement,
  type SAHPoolUtil,
} from "@sqlite.org/sqlite-wasm";
import wasmUrl from "@sqlite.org/sqlite-wasm/sqlite3.wasm?url";
import type { ImportInput } from "../import";
import type { LegacyOpenResult, OpenResult } from "./client";
import { installWhileHeld, keepRoom, loadAgain } from "./install-pool";
import { localSync } from "./local-sync";
import type { ReadableData, RecoveryResult } from "./recovery";
import { saveReadable } from "./save-readable";
// Not loaded when first needed: a chunk of this worker's own would share code with this
// file and import it back, and WebKit then runs this file a second time in the same
// worker, a second copy with no database open that answers every request beside the
// first. Whichever answered first won, so whatever reads a file before it touches the
// database (import, restore) failed with "Database is not open" once the services had
// loaded (2026-11-27, in the iPhone app; scripts/check-worker.mjs keeps it so).
import { createDbServices, type DbServices, restoreFromFile } from "./services";

let database: Database | undefined;
let syncInstalled = false;
let syncTransaction = false;
let lastChange = 0;
let wrote = false;

/** After a full disk SQLite has rolled back by itself, and refuses to do it again. */
function rollBack(open: Database) {
  try {
    open.exec("ROLLBACK");
  } catch {
    // What failed first is the reason to tell.
  }
}

async function transaction<T>(operation: () => Promise<T>) {
  const open = connection();
  open.exec("BEGIN IMMEDIATE; PRAGMA defer_foreign_keys = ON");
  syncTransaction = true;
  try {
    const result = await operation();
    try {
      open.exec("COMMIT");
    } catch (error) {
      // A deferred foreign key keeps the transaction open: drop the orphans, then commit.
      if (!String(error).includes("FOREIGN KEY")) throw error;
      await repairOrphans(db);
      open.exec("COMMIT");
    }
    return result;
  } catch (error) {
    rollBack(open);
    throw error;
  } finally {
    syncTransaction = false;
  }
}

function notifySync() {
  if (!syncInstalled || !database) return;
  const current = Number(
    database.selectValue(
      "SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name = 'sync_outbox'), 0)",
    ),
  );
  if (current !== lastChange) {
    lastChange = current;
    self.postMessage({ syncDirty: true });
  }
}

function connection(): Database {
  if (!database) throw new Error("Database is not open");
  return database;
}

const db: Db = {
  async all<T extends Record<string, SqlValue>>(
    sql: string,
    params: readonly SqlValue[] = [],
  ) {
    return connection().selectObjects(sql, [...params]) as T[];
  },
  async columns(sql, params = []) {
    // Progress reads several numeric columns for every solve. Fill them in
    // one pass instead of allocating a row object and revisiting it per column.
    const { capi } = await initialize();
    const statement = connection().prepare(sql);
    try {
      if (params.length) statement.bind([...params]);
      const columns = Array.from(
        { length: statement.columnCount },
        () => [] as number[],
      );
      const pointer = statement.pointer ?? statement;
      while (statement.step()) {
        for (let index = 0; index < columns.length; index++) {
          const type = capi.sqlite3_column_type(pointer, index);
          if (type !== capi.SQLITE_INTEGER && type !== capi.SQLITE_FLOAT)
            throw new TypeError("columns requires numeric SQL values");
          columns[index]?.push(capi.sqlite3_column_double(pointer, index));
        }
      }
      return columns.map((column) => new Float64Array(column));
    } finally {
      statement.finalize();
    }
  },
  async batch(statements) {
    const open = connection();
    // An import repeats one INSERT many thousand times: prepare each text once.
    const prepared = new Map<string, PreparedStatement>();
    if (!syncTransaction) open.exec("BEGIN IMMEDIATE");
    try {
      for (const { sql, params = [] } of statements) {
        if (params.length === 0) {
          open.exec(sql);
          continue;
        }
        let statement = prepared.get(sql);
        if (!statement) {
          statement = open.prepare(sql);
          prepared.set(sql, statement);
        }
        statement.bind([...params]).stepReset();
      }
      if (!syncTransaction) open.exec("COMMIT");
      wrote = true;
    } catch (error) {
      if (!syncTransaction) rollBack(open);
      throw error;
    } finally {
      for (const statement of prepared.values()) statement.finalize();
    }
  },
  async close() {
    connection().close();
    database = undefined;
  },
};
let services: DbServices | undefined;

// The published initializer type omits Emscripten's documented options.
let initialized: ReturnType<typeof sqlite3InitModule> | undefined;
function initialize() {
  const init = sqlite3InitModule as (options: {
    locateFile: (path: string) => string;
  }) => ReturnType<typeof sqlite3InitModule>;
  // Each try is a new engine: one whose load was cut off stays aborted.
  initialized ??= loadAgain(() => init({ locateFile: () => wasmUrl }));
  return initialized;
}

/** Where the SAH pool keeps its files (its default directory) and the app's name in it. */
const POOL_DIRECTORY = ".opfs-sahpool";
const FILE = "/cubehaus.sqlite3";
const RECOVERY_DIR = "cubehaus-recovery";
let pool: SAHPoolUtil | undefined;
let filename: string | undefined;

function recoveryFile(generation: number) {
  return `/cubehaus-recovered-${generation}.sqlite3`;
}

async function recoveryDirectory(create = false) {
  const root = await navigator.storage.getDirectory();
  try {
    return await root.getDirectoryHandle(RECOVERY_DIR, { create });
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError")
      return undefined;
    throw error;
  }
}

async function latestGeneration(
  dir: FileSystemDirectoryHandle | undefined,
): Promise<number> {
  if (!dir) return 0;
  let latest = 0;
  for await (const entry of dir.values()) {
    const generation = Number(entry.name);
    if (entry.kind === "file" && Number.isSafeInteger(generation)) {
      latest = Math.max(latest, generation);
    }
  }
  return latest;
}

async function activeFile(pool: SAHPoolUtil) {
  const latest = await latestGeneration(await recoveryDirectory());
  if (!latest) return FILE;
  const current = recoveryFile(latest);
  if (!pool.getFileNames().includes(current))
    throw new Error("The recovered database file is missing");
  return current;
}

async function saveWebReadable(whole: boolean): Promise<ReadableData | null> {
  if (database && !whole) {
    const logical = await saveReadable(db).catch(() => null);
    if (logical) return logical;
  }
  if (!pool || !filename || !pool.getFileNames().includes(filename))
    return null;
  const bytes = pool.exportFile(filename);
  const data = new Blob([Uint8Array.from(bytes)], {
    type: "application/vnd.sqlite3",
  });
  return { data, lost: false };
}

/** Validate and build away from the damaged file. Publish the new name last. */
async function restoreDamaged(file: File): Promise<RecoveryResult> {
  const sqlite = await initialize();
  const source = database;
  const replacement = new sqlite.oo1.DB(":memory:");
  database = replacement;
  try {
    replacement.exec("PRAGMA foreign_keys = ON");
    let migrated: Promise<number> | undefined;
    function ready() {
      migrated ??= migrate(db);
      return migrated;
    }
    const result = await restoreFromFile(
      {
        ...db,
        async all<T extends Record<string, SqlValue>>(
          sql: string,
          params?: readonly SqlValue[],
        ) {
          await ready();
          return db.all<T>(sql, params);
        },
        async batch(statements) {
          await ready();
          return db.batch(statements);
        },
      },
      file,
    );
    if ("problem" in result) return result;
    if (!pool) throw new Error("Persistent storage is unavailable");
    const dir = await recoveryDirectory(true);
    if (!dir) throw new Error("Recovery storage is unavailable");
    const generation = (await latestGeneration(dir)) + 1;
    const filename = recoveryFile(generation);
    const bytes = sqlite.capi.sqlite3_js_db_export(replacement);
    // The old file and its journal keep their own names, even if a write fails.
    await pool.reserveMinimumCapacity(pool.getFileCount() + 2);
    await pool.importDb(filename, bytes);
    await dir.getFileHandle(String(generation), { create: true });
    return { restored: true };
  } finally {
    database = source;
    replacement.close();
  }
}

/**
 * The desktop app's earlier history in the webview's OPFS, read without changing it: the
 * pool's directory is looked for before the pool is installed (so none is created), the
 * file is opened read-only and serialised, and that copy is what this worker then serves.
 */
async function openLegacy(): Promise<LegacyOpenResult> {
  if (database) throw new Error("Database is already open");
  if (typeof navigator.storage?.getDirectory !== "function")
    return { kind: "absent" };
  try {
    const root = await navigator.storage.getDirectory();
    try {
      await root.getDirectoryHandle(POOL_DIRECTORY);
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotFoundError")
        return { kind: "absent" };
      throw error;
    }
    const sqlite = await initialize();
    const pool = await sqlite.installOpfsSAHPoolVfs({
      preserveOnInitFailure: true,
    });
    let bytes: Uint8Array;
    try {
      const filename = await activeFile(pool);
      if (!pool.getFileNames().includes(filename)) return { kind: "absent" };
      const source = new sqlite.oo1.DB({
        filename,
        flags: "r",
        vfs: pool.vfsName,
      });
      try {
        bytes = sqlite.capi.sqlite3_js_db_export(source);
      } finally {
        source.close();
      }
    } finally {
      pool.pauseVfs();
    }
    const copy = new sqlite.oo1.DB(":memory:");
    const pointer = sqlite.wasm.allocFromTypedArray(bytes);
    copy.checkRc(
      sqlite.capi.sqlite3_deserialize(
        copy,
        "main",
        pointer,
        bytes.byteLength,
        bytes.byteLength,
        sqlite.capi.SQLITE_DESERIALIZE_FREEONCLOSE |
          sqlite.capi.SQLITE_DESERIALIZE_RESIZEABLE,
      ),
    );
    database = copy;
    database.exec("PRAGMA foreign_keys = ON");
    return { kind: "copy" };
  } catch (error) {
    return {
      kind: "failed",
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

async function execute(method: string, args: unknown[]): Promise<unknown> {
  if (method === "openLegacy") return openLegacy();
  if (method === "restoreDamaged") return restoreDamaged(args[0] as File);
  if (method === "saveReadable") return saveWebReadable(args[0] === true);
  if (method === "open") {
    if (database) throw new Error("Database is already open");
    const options = args[0] as { opfs: boolean; delay: number };
    if (options.delay > 0)
      await new Promise((resolve) => setTimeout(resolve, options.delay));
    const sqlite = await initialize();
    if (options.opfs) {
      try {
        const installed = await installWhileHeld((again) => {
          // forceReinitIfPreviouslyFailed is in the library, not yet in its types.
          const options: Parameters<typeof sqlite.installOpfsSAHPoolVfs>[0] & {
            forceReinitIfPreviouslyFailed: boolean;
          } = {
            preserveOnInitFailure: true,
            forceReinitIfPreviouslyFailed: again,
          };
          return sqlite.installOpfsSAHPoolVfs(options);
        });
        pool = await keepRoom(installed);
      } catch (error) {
        database = new sqlite.oo1.DB(":memory:");
        database.exec("PRAGMA foreign_keys = ON");
        return { kind: "memory", reason: String(error) } satisfies OpenResult;
      }
      try {
        filename = await activeFile(pool);
        database = new pool.OpfsSAHPoolDb(filename);
        database.exec("PRAGMA foreign_keys = ON");
        return { kind: "persistent" } satisfies OpenResult;
      } catch (error) {
        return {
          kind: "failed",
          reason: String(error),
          readable: !!filename && pool.getFileNames().includes(filename),
        } satisfies OpenResult;
      }
    }
    database = new sqlite.oo1.DB(":memory:");
    database.exec("PRAGMA foreign_keys = ON");
    return {
      kind: "memory",
      reason: "OPFS or Web Locks is unavailable",
    } satisfies OpenResult;
  }
  connection();
  if (method === "all") {
    return db.all(args[0] as string, args[1] as SqlValue[]);
  }
  if (method === "columns") {
    return db.columns(args[0] as string, args[1] as SqlValue[]);
  }
  if (method === "batch") {
    return db.batch(args[0] as Statement[]);
  }
  if (method === "close") return db.close();
  const sync = localSync(db, transaction);
  if (method === "sync.init") {
    const info = await sync.init();
    syncInstalled = true;
    return info;
  }
  if (method === "sync.info") return sync.info();
  if (method === "sync.attach")
    return sync.attach(args[0] as string, args[1] as "ask" | "merge" | "clean");
  if (method === "sync.stage")
    return sync.stage(args[0] as string, args[1] as Page);
  if (method === "sync.commit")
    return sync.commit(args[0] as string, args[1] as SourceDecision | null);
  if (method === "sync.fold") return sync.fold();
  if (method === "sync.cancel") return sync.cancel();
  if (method === "sync.plan") return sync.plan();
  if (method === "sync.choose") return sync.choose(args[0] as SourceDecision);
  if (method === "sync.originsWanted") return sync.originsWanted();
  if (method === "sync.origins") return sync.origins(args[0] as Page);
  if (method === "sync.pending") return sync.pending();
  if (method === "sync.refuse") return sync.refuse(args[0] as string[]);
  if (method === "sync.apply")
    return sync.apply(args[0] as string, args[1] as Page);
  if (method === "sync.prune") return sync.prune();
  if (method === "sync.finish") return sync.finish();

  // The worker's queue serializes requests. Keep one reader for Progress's cache.
  services ??= createDbServices(db);
  const {
    previewImport,
    importFile,
    exportBackup,
    exportFile,
    restoreBackup,
    progress,
    social,
  } = services;
  if (method === "previewImport") return previewImport(args[0] as ImportInput);
  if (method === "importFile") return importFile(args[0] as ImportInput);
  if (method === "exportBackup")
    return exportBackup(args[0] as readonly Solve[] | undefined);
  if (method === "exportFile")
    return exportFile(
      args[0] === "csv" ? "csv" : "cstimer",
      typeof args[1] === "string" ? args[1] : undefined,
      args[2] === 3 ? 3 : 2,
      args[3] as readonly Solve[] | undefined,
    );
  if (method === "restoreBackup") return restoreBackup(args[0] as File);
  if (method === "progress.counts") return progress.counts(args[0] as number);
  if (method === "progress.read")
    return progress.readProgress(
      ...(args as Parameters<typeof progress.readProgress>),
    );
  if (method === "progress.coach") return progress.coach(args[0] as string);
  if (method === "progress.point")
    return progress.point(...(args as Parameters<typeof progress.point>));
  if (method === "progress.solves")
    return progress.solves(...(args as Parameters<typeof progress.solves>));
  if (method === "social.read") return social.read(args[0] as number);
  throw new Error(`Unknown database method: ${method}`);
}

// Serialize even open/close: no second request can enter an unfinished operation.
let queue = Promise.resolve();
let arrivals = 0;
/** The arrival of the last stop of each chart's coach. */
const coachStops = new Map<string, number>();
self.addEventListener("message", (event: MessageEvent) => {
  const { id, method, args } = event.data;
  const arrival = ++arrivals;
  // Not queued: it touches no file, and the coach it stops is what holds the queue. The
  // coach stops at its next break (progress-worker.ts), and the requests behind it run;
  // one asked before the stop and still waiting in the queue is not started.
  if (method === "progress.stopCoach") {
    if (coachStops.size > 100) coachStops.clear();
    coachStops.set(args[0] as string, arrival);
    void services?.progress.stopCoach(args[0] as string);
    self.postMessage({ id, result: undefined });
    return;
  }
  queue = queue.then(async () => {
    try {
      if (
        method === "progress.coach" &&
        (coachStops.get(args[0] as string) ?? 0) > arrival
      )
        throw new Error("The coach was stopped before it started");
      const result = await execute(method, args);
      // Said with the answer, so the tabs that show the history read it again (tabs.ts).
      const changed = wrote;
      if (wrote) notifySync();
      wrote = false;
      const transfer =
        method === "columns"
          ? (result as Float64Array[]).map((column) => column.buffer)
          : [];
      self.postMessage(
        { id, result, ...(changed && { wrote: true }) },
        { transfer },
      );
    } catch (error) {
      self.postMessage({
        id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
});
