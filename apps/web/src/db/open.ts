import {
  createStore,
  migrate,
  NewerSchemaError,
  type Store,
} from "@cubehaus/storage";
import type { ExportFileResult, RestoreFileResult } from "../backup-file";
import type {
  ImportFileResult,
  ImportInput,
  ImportPreviewResult,
} from "../import";
import type { ProgressReader } from "../progress-worker";
import type { SocialReader } from "../social/reader";
import { createDbClient, type SyncDb } from "./client";
import type { HandoffResult } from "./desktop-handoff";
import { readTestHooks } from "./hooks";
import { inDesktopApp, type NativeBackups, type NativeUpdates } from "./native";
import type { PendingJournal } from "./pending";
import { checkIntegrity, type DbRecovery, readSchema } from "./recovery";
import {
  announceChange,
  type RemotePort,
  remotePort,
  serveTabs,
  tabsAvailable,
  watchOwner,
} from "./tabs";

type WritableDb = {
  store: Store;
  sync?: SyncDb;
  previewImport?: (file: ImportInput) => Promise<ImportPreviewResult>;
  importFile?: (file: ImportInput) => Promise<ImportFileResult>;
  exportBackup?: () => Promise<string>;
  exportFile?: (
    format: "cstimer" | "csv",
    sessionId?: string,
    precision?: 2 | 3,
  ) => Promise<ExportFileResult>;
  restoreBackup?: (file: File) => Promise<RestoreFileResult>;
  progress?: ProgressReader;
  social?: SocialReader;
  /** Desktop: how the webview's earlier history went into the file on this start. */
  handoff?: HandoffResult;
  /** Desktop, when the file had history of its own: merges the earlier history in. */
  mergeEarlier?: () => Promise<boolean>;
  /** Desktop: the automatic copies of the file. */
  backups?: NativeBackups;
  /** Desktop: signed updates, installed only when the timer is safe. */
  updates?: NativeUpdates;
  /**
   * The history another tab holds, read and written through it (tabs.ts). Closed once
   * this tab holds the history itself.
   */
  remote?: { close(): void };
};

export type SettledDbState =
  | ({ kind: "persistent" } & WritableDb)
  | ({ kind: "memory"; reason: string } & WritableDb)
  | { kind: "failed"; reason: string; newer?: boolean; recovery?: DbRecovery };

export type DbState = SettledDbState | { kind: "busy" };

export const LOCK_GRACE_MS = 1500;

type DatabaseOpening = {
  initial: Promise<DbState>;
  ready: Promise<SettledDbState>;
  /**
   * While another tab holds the history: each time this tab reaches it again (after the
   * holder went quiet), the state that works through it. Returns a stop.
   */
  follow(listener: (state: SettledDbState) => void): () => void;
};

/** The history held by another tab, worked on through it. */
function remoteState(port: RemotePort): SettledDbState {
  const client = createDbClient(port);
  return {
    kind: "persistent",
    store: createStore(client),
    previewImport: client.previewImport,
    importFile: client.importFile,
    exportBackup: client.exportBackup,
    exportFile: client.exportFile,
    restoreBackup: client.restoreBackup,
    progress: client.progress,
    social: client.social,
    remote: {
      close() {
        port.close();
        client.dispose();
      },
    },
  };
}

let opening: DatabaseOpening | undefined;

/** The desktop app keeps its history in the native file; the plain web never does. */
export function nativeDatabase(): boolean {
  return inDesktopApp();
}

function reasonOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function openDatabase({
  memory = false,
  journal,
}: {
  memory?: boolean;
  journal?: PendingJournal;
} = {}): DatabaseOpening {
  if (opening) return opening;
  if (!memory && nativeDatabase()) {
    const ready = import("./open-native").then(({ openNative }) =>
      openNative(journal),
    );
    opening = { initial: ready, ready, follow: () => () => {} };
    return opening;
  }
  let busy: Promise<DbState> | undefined;
  // Another tab may hold the history: asked at once, so a tab that waits for the lock
  // can show it at the end of the grace period instead of the busy line.
  let lockHeld = false;
  const followers = new Set<(state: SettledDbState) => void>();
  let reached: SettledDbState | null = null;
  let stopWatching = () => {};
  /**
   * Until a holder answers: a new one announces itself, and one that went quiet (a tab
   * the browser froze in the background) is asked again now and then.
   */
  function waitForHolder() {
    stopWatching();
    const again = () => {
      stopWatching();
      stopWatching = () => {};
      reach();
    };
    const unwatch = watchOwner(again);
    const timer = setTimeout(again, 10_000);
    stopWatching = () => {
      unwatch();
      clearTimeout(timer);
    };
  }
  function reach() {
    if (lockHeld || !tabsAvailable() || memory || !navigator.locks) return;
    const port = remotePort({
      onSilent() {
        // The holder went quiet: the app shows the journal until it answers again.
        reached = null;
        waitForHolder();
      },
    });
    void port.reach(1000).then((answered) => {
      if (lockHeld) {
        port.close();
        return;
      }
      if (!answered) {
        port.close();
        waitForHolder();
        return;
      }
      const state = remoteState(port);
      reached = state;
      for (const listener of followers) listener(state);
    });
  }
  reach();
  const ready = new Promise<SettledDbState>((resolve) => {
    const waiting = new AbortController();
    let grace: ReturnType<typeof setTimeout> | undefined;
    let release = () => {};
    let worker: Worker | undefined;
    let client: ReturnType<typeof createDbClient> | undefined;
    const cleanup = () => {
      worker?.terminate();
      client?.dispose();
      release();
    };
    // A document in the back/forward cache must neither hold the SAH pool
    // nor acquire it while hidden. A restored document reopens by reload.
    window.addEventListener(
      "pagehide",
      () => {
        clearTimeout(grace);
        waiting.abort();
        cleanup();
      },
      { once: true },
    );
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) location.reload();
    });
    const fail = (error: unknown) => {
      if (waiting.signal.aborted) return;
      clearTimeout(grace);
      cleanup();
      resolve({
        kind: "failed",
        reason: reasonOf(error),
        ...(error instanceof NewerSchemaError && { newer: true }),
      });
    };
    async function open(locked: boolean) {
      try {
        worker = new Worker(new URL("./worker.ts", import.meta.url), {
          type: "module",
        });
        client = createDbClient(worker, {
          dropSolveOnce: readTestHooks(location.search).drop,
          solveWriteFault: readTestHooks(location.search).write,
          // The other tabs read the history again after this one changes it.
          ...(locked && { onWrite: announceChange }),
        });
        const result = await client.open({
          opfs: locked && typeof navigator.storage?.getDirectory === "function",
          delay: readTestHooks(location.search).delay,
        });
        const { restoreDamaged, saveReadable } = client;
        const recoveryFor = (readable: boolean): DbRecovery => ({
          restoreFile: restoreDamaged,
          ...(readable && { saveReadable }),
        });
        if (result.kind === "failed") {
          resolve({
            kind: "failed",
            reason: result.reason,
            recovery: recoveryFor(result.readable),
          });
          return;
        }
        if (result.kind === "persistent") {
          try {
            await readSchema(client);
            await checkIntegrity(client);
            await migrate(client);
          } catch (error) {
            if (error instanceof NewerSchemaError) throw error;
            resolve({
              kind: "failed",
              reason: reasonOf(error),
              recovery: recoveryFor(true),
            });
            return;
          }
        } else {
          await migrate(client);
        }
        // The phone app keeps its history here too; the desktop app's is its own file.
        const sync =
          result.kind === "persistent" && !inDesktopApp()
            ? client.sync
            : undefined;
        if (sync) await sync.init();
        const store = createStore(client);
        // The other tabs work on this history through this one from now on.
        if (locked && result.kind === "persistent" && worker) serveTabs(worker);
        resolve({
          ...result,
          store,
          ...(sync && { sync }),
          previewImport: client.previewImport,
          importFile: client.importFile,
          exportBackup: client.exportBackup,
          exportFile: client.exportFile,
          restoreBackup: client.restoreBackup,
          progress: client.progress,
          social: client.social,
        });
        // Persistence is asked for once there are solves to keep (db/safety.ts).
      } catch (error) {
        fail(error);
      }
    }
    if (memory || !navigator.locks) {
      void open(false);
      return;
    }
    // The grace period only measures lock acquisition. Opening and migrating
    // the database can take longer once the document has the lock.
    busy = new Promise((report) => {
      grace = setTimeout(
        () => report(reached ?? { kind: "busy" }),
        LOCK_GRACE_MS,
      );
    });
    try {
      void navigator.locks
        .request("cubehaus-db", { signal: waiting.signal }, async () => {
          clearTimeout(grace);
          lockHeld = true;
          stopWatching();
          if (waiting.signal.aborted) return;
          const held = new Promise<void>((done) => {
            release = done;
          });
          await open(true);
          await held;
        })
        .catch(fail);
    } catch (error) {
      fail(error);
    }
  });
  opening = {
    initial: busy ? Promise.race([ready, busy]) : ready,
    ready,
    follow(listener) {
      followers.add(listener);
      return () => followers.delete(listener);
    },
  };
  return opening;
}
