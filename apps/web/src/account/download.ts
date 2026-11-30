import {
  type BackupV1,
  backupTables,
  SCHEMA_VERSION,
  type SqlValue,
} from "@cubehaus/storage";
import type { Row, Table } from "@cubehaus/sync";

/**
 * What the account server holds, as the app's own backup file: the account's synced rows
 * in the tables a backup has, so "Restore from backup" reads it, and the account itself
 * (email, devices) beside them, which a restore leaves alone.
 */
export function accountBackup(
  rows: Record<Table, Row[]>,
  account: unknown,
  now = Date.now(),
): BackupV1 & { account: unknown } {
  const tables: BackupV1["tables"] = {};
  for (const [name, { columns }] of backupTables(SCHEMA_VERSION)) {
    const synced = (rows as Record<string, Row[] | undefined>)[name] ?? [];
    tables[name] = synced.map((row) =>
      Object.fromEntries(
        columns.map((column): [string, SqlValue] => [
          column,
          row[column] ?? null,
        ]),
      ),
    );
  }
  return {
    format: "cubehaus",
    version: 1,
    schema: SCHEMA_VERSION,
    exportedAt: now,
    tables,
    account,
  };
}
