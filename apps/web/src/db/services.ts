import type { Solve } from "@cubehaus/core";
import {
  encodeCsTimer,
  encodeCsv,
  ImportFormatError,
} from "@cubehaus/importers";
import {
  addWaiting,
  BackupFormatError,
  BackupReferenceError,
  createStore,
  type Db,
  NewerBackupError,
  restore,
  snapshot,
} from "@cubehaus/storage";
import type { ExportFileResult, RestoreFileResult } from "../backup-file";
import {
  backupSessions,
  detectImport,
  type FileProblem,
  type ImportFileResult,
  type ImportInput,
  type ImportPreviewResult,
  parseImport,
  reviewFile,
  runImport,
} from "../import";
import { createProgressReader } from "../progress-worker";
import { createSocialReader } from "../social/reader";

/**
 * Import, export, restore and progress over one database connection. The web runs them
 * in its database worker over SQLite in OPFS; the desktop app over the native file.
 */
export function createDbServices(db: Db, afterRestore?: () => Promise<void>) {
  const store = createStore(db);
  const progress = createProgressReader(store);
  const social = createSocialReader(store);

  /**
   * What any file holds and what it would add, nothing written: another timer's file or
   * a table of times read against the database, or a backup restored in a dry run.
   */
  async function previewFile(file: ImportInput): Promise<ImportPreviewResult> {
    try {
      const result =
        file instanceof File
          ? await detectImport(file)
          : await parseImport(file);
      if (result.source !== "cubehaus") return await reviewFile(store, result);
      const restored = await restoreDocument(db, result.document, true);
      if ("problem" in restored)
        return { formatError: backupProblem(restored) };
      const sessions = backupSessions(result.document);
      return {
        source: "cubehaus",
        backup: true,
        sessions,
        solves: restored.solves.added + restored.solves.here,
        added: restored.solves.added,
        updated: restored.solves.updated,
        penalized: 0,
        created: restored.sessions.added,
        issues: [],
        localDates: 0,
      };
    } catch (error) {
      if (error instanceof ImportFormatError)
        return { formatError: error.problem };
      throw error;
    }
  }

  /** Writes what `previewFile` showed: solves imported, or a backup restored. */
  async function importFile(file: ImportInput): Promise<ImportFileResult> {
    try {
      const result =
        file instanceof File
          ? await detectImport(file)
          : await parseImport(file);
      if (result.source !== "cubehaus") return await runImport(store, result);
      const restored = await restoreDocument(db, result.document);
      if ("problem" in restored)
        return { formatError: backupProblem(restored) };
      await afterRestore?.();
      return {
        backup: true,
        added: restored.solves.added,
        skipped: restored.solves.here,
        updated: restored.solves.updated,
        created: restored.sessions.added,
      };
    } catch (error) {
      if (error instanceof ImportFormatError)
        return { formatError: error.problem };
      throw error;
    }
  }

  // Parsing and serialising whole histories stays off the page's thread.
  async function exportBackup(waiting: readonly Solve[] = []): Promise<string> {
    return JSON.stringify(addWaiting(await snapshot(db), waiting));
  }

  /** Another timer's file, with what it could not hold counted rather than listed. */
  async function exportFile(
    format: "cstimer" | "csv",
    sessionId?: string,
    precision: 2 | 3 = 2,
    waiting: readonly Solve[] = [],
  ): Promise<ExportFileResult> {
    const backup = addWaiting(await snapshot(db), waiting);
    const options =
      sessionId === undefined ? { precision } : { sessionId, precision };
    const { text, issues } =
      format === "csv"
        ? encodeCsv(backup, options)
        : encodeCsTimer(backup, options);
    return {
      text,
      solves: new Set(issues.map(({ id }) => id)).size,
      fields: [...new Set(issues.map(({ field }) => field))],
    };
  }

  return {
    store,
    progress,
    social,
    previewImport: previewFile,
    importFile,
    exportBackup,
    exportFile,
    restoreBackup: async (file: File) => {
      const result = await restoreFromFile(db, file);
      if (!("problem" in result)) await afterRestore?.();
      return result;
    },
  };
}

export async function restoreFromFile(
  db: Db,
  file: File,
): Promise<RestoreFileResult> {
  let doc: unknown;
  try {
    doc = JSON.parse(await file.text());
  } catch {
    return { problem: "format" };
  }
  return restoreDocument(db, doc);
}

/** A backup that says it is one but does not read is damaged, not another format. */
function backupProblem({
  problem,
}: {
  problem: "format" | "newer" | "reference";
}): FileProblem {
  return problem === "format" ? "damaged" : problem;
}

async function restoreDocument(
  db: Db,
  doc: unknown,
  dryRun = false,
): Promise<RestoreFileResult> {
  try {
    return await restore(db, doc, { dryRun });
  } catch (error) {
    if (error instanceof NewerBackupError) return { problem: "newer" };
    if (error instanceof BackupFormatError) return { problem: "format" };
    if (error instanceof BackupReferenceError) return { problem: "reference" };
    throw error;
  }
}

export type DbServices = ReturnType<typeof createDbServices>;
