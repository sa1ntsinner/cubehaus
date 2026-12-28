import type { Solve } from "@cubehaus/core";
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
import { inDesktopApp, type NativeBackups } from "./native";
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
  /** The way out, should the history turn out to be damaged once it is read. */
  recovery?: DbRecovery;
  sync?: SyncDb;
  previewImport?: (file: ImportInput) => Promise<ImportPreviewResult>;
  importFile?: (file: ImportInput) => Promise<ImportFileResult>;
  /** `waiting`: solves the history has no room for yet, put into the copy too. */
  exportBackup?: (waiting?: readonly Solve[]) => Promise<string>;
  exportFile?: (
    format: "cstimer" | "csv",
    sessionId?: string,
    precision?: 2 | 3,
    waiting?: readonly Solve[],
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

/** `older`: the tab that holds the history runs an older build (db/tabs.ts). */
export type DbState = SettledDbState | { kind: "busy"; older?: true };

export const LOCK_GRACE_MS = 1500;
/**
 * How long this tab stays as while opening, without a word, when an older build's tab
 * holds the history. Out of sight, that tab usually takes the update and lets go by then.
 */
export const OLDER_GRACE_MS = 10_000;

type DatabaseOpening = {
  initial: Promise<DbState>;
  ready: Promise<SettledDbState>;
  /**
   * While another tab holds the history: each time this tab reaches it again (after the
   * holder went quiet), the state that works through it. And when the history goes to a
   * newer build's tab, from this one or from the holder: the state that says so, whose
   * promise ends once nothing here uses the history any more. Returns a stop.
   */
  follow(listener: (state: DbState) => void | Promise<void>): () => void;
  /** What this tab works with while another one holds the history, if it reached it. */
  reached(): DbState | null;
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
    opening = {
      initial: ready,
      ready,
      follow: () => () => {},
      reached: () => null,
    };
    return opening;
  }
  let busy: Promise<DbState> | undefined;
  // Another tab may hold the history: asked at once, so a tab that waits for the lock
  // can show it at the end of the grace period instead of the busy line.
  let lockHeld = false;
  const followers = new Set<(state: DbState) => void | Promise<void>>();
  let reached: DbState | null = null;
  let report: ((state: DbState) => void) | undefined;
  let olderTimer: ReturnType<typeof setTimeout> | undefined;
  async function tell(state: DbState) {
    reached = state;
    const heard = [...followers].map((listener) => listener(state));
    report?.(state);
    await Promise.all(heard);
  }
  function forgetOlder() {
    clearTimeout(olderTimer);
    olderTimer = undefined;
  }
  /** The history is a newer build's now: this page must not touch it again. */
  function outdated() {
    forgetOlder();
    return tell({
      kind: "failed",
      reason: "A newer cubehaus has the history open in another tab",
      newer: true,
    });
  }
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
      onNewer: () => void outdated(),
    });
    void port.reach(1000).then((holder) => {
      if (lockHeld || holder !== "same") port.close();
      if (lockHeld || holder === "newer") return;
      if (holder === "same") {
        forgetOlder();
        void tell(remoteState(port));
        return;
      }
      // An older build's file has not the columns this one reads, and only the tab that
      // holds it can let it go: nothing is read or written through that tab.
      if (holder === "older")
        olderTimer ??= setTimeout(
          () => void tell({ kind: "busy", older: true }),
          OLDER_GRACE_MS,
        );
      waitForHolder();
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
        forgetOlder();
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
        // With no room left it cannot write its part: the history still opens and reads,
        // and the account waits for the next start.
        const synced = await sync?.init().then(
          () => true,
          () => false,
        );
        const store = createStore(client);
        // The other tabs work on this history through this one from now on, until one
        // with a newer schema asks for the files: what is being written here is finished,
        // the page stops using the history, and the files and the lock are let go.
        if (locked && result.kind === "persistent" && worker) {
          const opened = client;
          let leaving = false;
          const stopServing = serveTabs(worker, () => {
            if (leaving) return;
            leaving = true;
            void outdated().then(async () => {
              stopServing();
              await opened.close().catch(() => {});
              cleanup();
            });
          });
        }
        resolve({
          ...result,
          store,
          ...(sync && synced && { sync }),
          ...(result.kind === "persistent" && { recovery: recoveryFor(true) }),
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
    busy = new Promise((resolve) => {
      grace = setTimeout(() => {
        report = resolve;
        if (reached || !olderTimer) report(reached ?? { kind: "busy" });
      }, LOCK_GRACE_MS);
    });
    try {
      void navigator.locks
        .request("cubehaus-db", { signal: waiting.signal }, async () => {
          clearTimeout(grace);
          lockHeld = true;
          stopWatching();
          forgetOlder();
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
    reached: () => reached,
  };
  return opening;
}
