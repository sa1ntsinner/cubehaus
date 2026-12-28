import type { Solve } from "@cubehaus/core";
import type { Db } from "@cubehaus/storage";
import type { Change, Page } from "@cubehaus/sync";
import type { SourceDecision, SourcePlan } from "@cubehaus/sync/choice";
import type { localInfo } from "@cubehaus/sync/local";
import type { ExportFileResult, RestoreFileResult } from "../backup-file";
import type {
  ImportFileResult,
  ImportInput,
  ImportPreviewResult,
} from "../import";
import type { ProgressReader } from "../progress-worker";
import type { SocialReader } from "../social/reader";
import type { SolveWriteFault } from "./hooks";

import type { ReadableData, RecoveryResult } from "./recovery";

export interface WorkerPort extends EventTarget {
  postMessage(message: unknown): void;
}
export type OpenResult =
  | { kind: "persistent" }
  | { kind: "failed"; reason: string; readable: boolean }
  | { kind: "memory"; reason: string };
/** The webview's own database, read into memory: none there, a copy open, or failed. */
export type LegacyOpenResult =
  | { kind: "absent" }
  | { kind: "copy" }
  | { kind: "failed"; reason: string };
type Info = Awaited<ReturnType<typeof localInfo>>;
export interface SyncDb {
  init(): Promise<Info>;
  info(): Promise<Info>;
  attach(
    account: string,
    choice: "ask" | "merge" | "clean",
  ): Promise<{
    info: Info;
    count: number;
    ask?: true;
    cleaned?: true;
    /** A first sign-in with history here: pages wait in the stage from this cursor. */
    stage?: number;
  }>;
  /** Holds one pulled page of a first sign-in; false when it was already held. */
  stage(account: string, page: Page): Promise<boolean>;
  /**
   * Applies the held pages and the choice in one transaction. Without a choice, when
   * both sides hold solves, nothing changes and the plan comes back to ask about.
   */
  commit(
    account: string,
    decision: SourceDecision | null,
  ): Promise<
    { count: number; total: number; plan: SourcePlan } | { plan: SourcePlan }
  >;
  /** Folds the starters two devices made before either synced; true when it did. */
  fold(): Promise<boolean>;
  /** Cancel a first sign-in: the held pages go, nothing else changes. */
  cancel(): Promise<void>;
  plan(): Promise<SourcePlan>;
  choose(decision: SourceDecision): Promise<void>;
  originsWanted(): Promise<number>;
  origins(page: Page): Promise<void>;
  pending(): Promise<Change[]>;
  refuse(stamps: string[]): Promise<void>;
  apply(account: string, page: Page): Promise<boolean>;
  prune(): Promise<void>;
  finish(): Promise<void>;
  subscribe(listener: () => void): () => void;
}

export type DbClient = Db & {
  sync: SyncDb;
  open(options: { opfs: boolean; delay: number }): Promise<OpenResult>;
  /** Desktop only: opens a copy of the webview's database, never the database itself. */
  openLegacy(): Promise<LegacyOpenResult>;
  previewImport(file: ImportInput): Promise<ImportPreviewResult>;
  importFile(file: ImportInput): Promise<ImportFileResult>;
  exportBackup(waiting?: readonly Solve[]): Promise<string>;
  exportFile(
    format: "cstimer" | "csv",
    sessionId?: string,
    precision?: 2 | 3,
    waiting?: readonly Solve[],
  ): Promise<ExportFileResult>;
  restoreBackup(file: File): Promise<RestoreFileResult>;
  restoreDamaged(file: File): Promise<RecoveryResult>;
  saveReadable(whole?: boolean): Promise<ReadableData | null>;
  progress: ProgressReader;
  social: SocialReader;
  dispose(): void;
};

export class DroppedWriteError extends Error {}

export function createDbClient(
  worker: WorkerPort,
  options: {
    dropSolveOnce?: boolean;
    /** Test hook: the first solve insert fails, never goes, or goes unanswered. */
    solveWriteFault?: SolveWriteFault | undefined;
    /** After an answer to a request of this client's that changed the database. */
    onWrite?: () => void;
  } = {},
): DbClient {
  let dropSolve = options.dropSolveOnce ?? false;
  let fault = options.solveWriteFault;
  let nextId = 0;
  let failure: Error | undefined;
  const pending = new Map<
    number,
    { resolve(value: unknown): void; reject(error: Error): void }
  >();
  function request<T>(method: string, args: unknown[]): Promise<T> {
    if (failure) return Promise.reject(failure);
    return new Promise<T>((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve: (value) => resolve(value as T), reject });
      try {
        worker.postMessage({ id, method, args });
      } catch (error) {
        pending.delete(id);
        reject(error);
      }
    });
  }
  const syncListeners = new Set<() => void>();
  const onMessage = (event: Event) => {
    const message = (event as MessageEvent).data;
    if (message.syncDirty) {
      for (const listener of syncListeners) listener();
      return;
    }
    const call = pending.get(message.id);
    if (!call) return;
    pending.delete(message.id);
    if (message.wrote) options.onWrite?.();
    if (message.error !== undefined) call.reject(new Error(message.error));
    else call.resolve(message.result);
  };
  const onError = () => {
    failure = new Error("Database worker stopped");
    for (const call of pending.values()) call.reject(failure);
    pending.clear();
  };
  worker.addEventListener("message", onMessage);
  worker.addEventListener("error", onError);
  worker.addEventListener("messageerror", onError);
  return {
    open: (options) => request("open", [options]),
    sync: {
      init: () => request("sync.init", []),
      info: () => request("sync.info", []),
      attach: (account, choice) => request("sync.attach", [account, choice]),
      stage: (account, page) => request("sync.stage", [account, page]),
      commit: (account, decision) =>
        request("sync.commit", [account, decision]),
      cancel: () => request("sync.cancel", []),
      fold: () => request("sync.fold", []),
      plan: () => request("sync.plan", []),
      choose: (decision) => request("sync.choose", [decision]),
      originsWanted: () => request("sync.originsWanted", []),
      origins: (page) => request("sync.origins", [page]),
      pending: () => request("sync.pending", []),
      refuse: (stamps) => request("sync.refuse", [stamps]),
      apply: (account, page) => request("sync.apply", [account, page]),
      prune: () => request("sync.prune", []),
      finish: () => request("sync.finish", []),
      subscribe(listener) {
        syncListeners.add(listener);
        return () => syncListeners.delete(listener);
      },
    },
    openLegacy: () => request("openLegacy", []),
    previewImport: (file) => request("previewImport", [file]),
    importFile: (file) => request("importFile", [file]),
    exportBackup: (waiting) =>
      request("exportBackup", waiting ? [waiting] : []),
    exportFile: (format, sessionId, precision, waiting) =>
      request("exportFile", [
        format,
        sessionId ?? null,
        precision ?? 2,
        ...(waiting ? [waiting] : []),
      ]),
    restoreBackup: (file) => request("restoreBackup", [file]),
    restoreDamaged: (file) => request("restoreDamaged", [file]),
    saveReadable: (whole = false) => request("saveReadable", [whole]),
    progress: {
      counts: (revision) => request("progress.counts", [revision]),
      readProgress: (scope, options) =>
        request("progress.read", [scope, options]),
      coach: (key) => request("progress.coach", [key]),
      stopCoach: (key) => request("progress.stopCoach", [key]),
      point: (...args) => request("progress.point", args),
      solves: (...args) => request("progress.solves", args),
    },
    social: { read: (now) => request("social.read", [now]) },
    all: (sql, params = []) => request("all", [sql, params]),
    columns: (sql, params = []) => request("columns", [sql, params]),
    batch: (statements) => {
      if (
        dropSolve &&
        statements.some(({ sql }) =>
          /^INSERT OR IGNORE INTO solve\s*\(/i.test(sql),
        )
      ) {
        dropSolve = false;
        return Promise.reject(
          new DroppedWriteError("Test hook dropped solve insert"),
        );
      }
      if (
        fault &&
        statements.some(({ sql }) =>
          /^INSERT OR IGNORE INTO solve\s*\(/i.test(sql),
        )
      ) {
        const now = fault;
        fault = undefined;
        if (now === "fail")
          return Promise.reject(new Error("Test hook failed solve insert"));
        if (now === "hang") return new Promise<never>(() => {});
        // Sent and written; its answer never comes.
        void request("batch", [statements]);
        return new Promise<never>(() => {});
      }
      return request("batch", [statements]);
    },
    async close() {
      try {
        await request("close", []);
      } finally {
        this.dispose();
      }
    },
    dispose() {
      onError();
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      worker.removeEventListener("messageerror", onError);
    },
  };
}
