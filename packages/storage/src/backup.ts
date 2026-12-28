import {
  type EventId,
  eventInfo,
  packComment,
  type Solve,
} from "@cubehaus/core";
import { activityClearedKey, validActivityFields } from "@cubehaus/sync";
import { generateKeyBetween } from "fractional-indexing";
import { activityRows } from "./activity";
import { badColumn } from "./backup-rules";
import { backupTables, manifest, type Table } from "./backup-tables";
import type { Db, SqlValue, Statement } from "./db";
import { SCHEMA_VERSION } from "./migrations";

/**
 * The native backup: every authoritative row of every table, tombstones included, as
 * plain JSON. The format version changes only when this envelope changes; the schema
 * number says which columns the rows carry.
 */
export interface BackupV1 {
  format: "cubehaus";
  version: 1;
  schema: number;
  exportedAt: number;
  tables: Record<string, Record<string, SqlValue>[]>;
}

export interface RestoreResult {
  /** Rows the target did not have. */
  inserted: number;
  /** Rows the backup had a newer edit of. */
  updated: number;
  /** Rows already identical, or newer in the target, or a solve already imported. */
  unchanged: number;
  /**
   * What a person counts: the backup's live solves (not in the trash) that were added,
   * that took a newer edit, and that were here already (`updated` among them).
   */
  solves: { added: number; updated: number; here: number };
  /** The backup's live sessions that were added. */
  sessions: { added: number };
}

/** The file is not a cubehaus backup, or its rows are malformed. */
export class BackupFormatError extends Error {}
/** The backup was written by a newer version of the app. */
export class NewerBackupError extends Error {}
/** A row points to a session or folder that exists in neither the backup nor here. */
export class BackupReferenceError extends Error {}

/** All rows in one statement, so every table comes from the same read snapshot. */
export async function snapshot(
  db: Db,
  now: () => number = Date.now,
): Promise<BackupV1> {
  const tables = backupTables();
  const sql = tables
    .map(
      ([name, { columns }]) =>
        `SELECT '${name}' AS t, json_object(${columns
          .map((column) => `'${column}', ${column}`)
          .join(
            ", ",
          )}) AS r FROM ${name === "activity" ? `(${activityRows})` : name}`,
    )
    .join(" UNION ALL ");
  const rows = await db.all<{ t: string; r: string }>(sql);
  const out: BackupV1["tables"] = Object.fromEntries(
    tables.map(([name]) => [name, []]),
  );
  for (const { t, r } of rows)
    out[t]?.push(JSON.parse(r) as Record<string, SqlValue>);
  for (const [name, { key }] of tables)
    out[name]?.sort((a, b) => compareKeys(keyOf(a, key), keyOf(b, key)));
  return {
    format: "cubehaus",
    version: 1,
    schema: SCHEMA_VERSION,
    exportedAt: now(),
    tables: out,
  };
}

/**
 * The backup with solves the history had no room for yet (they wait in the browser): a
 * person saves a copy before making room, and it has to hold what stands in the list. One
 * the history would refuse is left out, so that the file as a whole can be restored.
 */
export function addWaiting(
  backup: BackupV1,
  waiting: readonly (Solve & { deletedAt?: number })[],
): BackupV1 {
  if (!waiting.length) return backup;
  const { solve = [], solve_repeat = [], session = [] } = backup.tables;
  const ids = new Set(solve.map(({ id }) => id));
  const repeats = new Set(solve_repeat.map(({ id }) => id));
  const live = session.filter((row) => row.deleted_at === null);
  const sessionFor = (id: string, event: EventId) =>
    (
      session.find((row) => row.id === id) ??
      live.find((row) => row.event === event)
    )?.id;
  const add = (
    name: string,
    rows: Record<string, SqlValue>[],
    values: Record<string, SqlValue>,
  ) => {
    const columns =
      backupTables(backup.schema).find(([table]) => table === name)?.[1]
        .columns ?? [];
    const row = Object.fromEntries(
      columns.map((column) => [column, values[column] ?? null]),
    );
    const whole = Object.values(row).every(
      (value) => typeof value !== "number" || Number.isSafeInteger(value),
    );
    if (!whole || badColumn(name, row)) return;
    rows.push(row);
    if (name === "solve") ids.add(row.id ?? "");
  };
  /** No session of that puzzle here: the file gets one, as the app makes one. */
  const sessionOf = (event: EventId) => {
    const last = [...session, ...(backup.tables.folder ?? [])]
      .map((row) => String(row.order_key))
      .sort()
      .at(-1);
    const row: Record<string, SqlValue> = {
      id: `waiting-${event}`,
      name: eventInfo(event).name,
      event,
      order_key: generateKeyBetween(last ?? null, null),
      folder_id: null,
      archived: 0,
      created_at: backup.exportedAt,
      updated_at: backup.exportedAt,
      deleted_at: null,
    };
    session.push(row);
    live.push(row);
    return row.id as string;
  };
  // A repeat comes after the solve it repeats, which may be waiting too.
  for (const one of [...waiting].sort(
    (a, b) => Number(!!a.repeatOf) - Number(!!b.repeatOf),
  )) {
    const values: Record<string, SqlValue> = {
      id: one.id,
      time_ms: one.timeMs,
      plus2: one.plus2,
      dnf: Number(one.dnf),
      started_at: one.startedAt,
      inspection_ms: one.inspectionMs,
      comment: packComment(one.comment, one.mark ?? null),
      input: one.input,
      splits: one.splits ? JSON.stringify(one.splits) : null,
      turn_stream: one.turnStream ?? null,
      updated_at: backup.exportedAt,
      deleted_at: one.deletedAt ?? null,
    };
    if (one.repeatOf !== undefined && ids.has(one.repeatOf)) {
      if (!repeats.has(one.id))
        add("solve_repeat", solve_repeat, {
          ...values,
          solve_id: one.repeatOf,
        });
      continue;
    }
    const place = sessionFor(one.sessionId, one.event) ?? sessionOf(one.event);
    if (ids.has(one.id)) continue;
    add("solve", solve, {
      ...values,
      session_id: place,
      event: one.event,
      scramble: one.scramble,
      import_extra: one.drill
        ? JSON.stringify({ v: 1, drill: one.drill })
        : null,
      moves: one.moves ?? null,
      solution: one.solution ?? null,
      cubes_solved: one.cubesSolved ?? null,
      cubes_attempted: one.cubesAttempted ?? null,
      cross_colour: one.crossColour ?? null,
    });
  }
  return {
    ...backup,
    tables: { ...backup.tables, session, solve, solve_repeat },
  };
}

/** One string per row for its primary key, however many columns the key has. */
function keyOf(row: Record<string, SqlValue>, key: readonly string[]) {
  return JSON.stringify(key.map((column) => row[column] ?? null));
}

function compareKeys(x: string, y: string) {
  return x < y ? -1 : x > y ? 1 : 0;
}

function validate(doc: unknown): BackupV1 {
  if (!doc || typeof doc !== "object")
    throw new BackupFormatError("Not a cubehaus backup");
  const d = doc as Record<string, unknown>;
  if (d.format !== "cubehaus" || typeof d.version !== "number")
    throw new BackupFormatError("Not a cubehaus backup");
  if (
    d.version > 1 ||
    (typeof d.schema === "number" && d.schema > SCHEMA_VERSION)
  )
    throw new NewerBackupError("The backup is from a newer version");
  if (d.version !== 1 || typeof d.schema !== "number" || !manifest[d.schema])
    throw new BackupFormatError("Unsupported backup");
  if (!d.tables || typeof d.tables !== "object")
    throw new BackupFormatError("The backup has no tables");
  const tables = d.tables as Record<string, unknown>;
  for (const [name, { key, columns }] of backupTables(d.schema)) {
    const rows = tables[name] ?? [];
    const seen = new Set<string>();
    if (!Array.isArray(rows))
      throw new BackupFormatError(`Table ${name} is not a list`);
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row))
        throw new BackupFormatError(`A row of ${name} is not an object`);
      const keys = Object.keys(row);
      if (
        keys.length !== columns.length ||
        !columns.every((column) => column in row)
      )
        throw new BackupFormatError(`A row of ${name} has other columns`);
      for (const value of Object.values(row))
        if (
          !(
            value === null ||
            typeof value === "string" ||
            (typeof value === "number" && Number.isSafeInteger(value))
          )
        )
          throw new BackupFormatError(`A row of ${name} has a bad value`);
      if (name === "activity" && !validActivityFields(row))
        throw new BackupFormatError("A row of activity has a bad value");
      const bad = badColumn(name, row);
      // A puzzle by a name this version does not know: a later one has it.
      if (
        bad === "event" &&
        typeof (row as { event?: unknown }).event === "string"
      )
        throw new NewerBackupError(
          "The backup has a puzzle of a newer version",
        );
      if (bad) throw new BackupFormatError(`A row of ${name} has a bad ${bad}`);
      const id = keyOf(row, key);
      if (seen.has(id))
        throw new BackupFormatError(`A row of ${name} is there twice`);
      seen.add(id);
    }
  }
  for (const name of Object.keys(tables))
    if (!backupTables(d.schema).some(([known]) => known === name))
      throw new BackupFormatError(`Unknown table ${name}`);
  return d as unknown as BackupV1;
}

const chunk = 300;
async function existing(
  db: Db,
  name: string,
  { key, columns }: Table,
  rows: readonly Record<string, SqlValue>[],
): Promise<Map<string, Record<string, SqlValue>>> {
  const found = new Map<string, Record<string, SqlValue>>();
  const tuple = `(${key.map(() => "?").join(", ")})`;
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const matches = await db.all<Record<string, SqlValue>>(
      `SELECT ${columns.join(", ")} FROM ${name} WHERE (${key.join(", ")}) IN (VALUES ${part
        .map(() => tuple)
        .join(", ")})`,
      part.flatMap((row) => key.map((column) => row[column] ?? null)),
    );
    for (const row of matches) found.set(keyOf(row, key), row);
  }
  return found;
}

const same = (
  a: Record<string, SqlValue>,
  b: Record<string, SqlValue>,
  columns: readonly string[],
) => columns.every((column) => a[column] === b[column]);

// Older installations have no starter marker. Even without a solve, an edit,
// personal settings or an import history makes this a merge.
const replaceable = `NOT EXISTS (SELECT 1 FROM solve)
  AND NOT EXISTS (SELECT 1 FROM folder)
  AND NOT EXISTS (SELECT 1 FROM session LIMIT 1 OFFSET 1)
  AND NOT EXISTS (SELECT 1 FROM session WHERE updated_at <> created_at
    OR archived <> 0 OR deleted_at IS NOT NULL OR event <> '333')
  AND NOT EXISTS (SELECT 1 FROM import_session)
  AND NOT EXISTS (SELECT 1 FROM import_seen)
  AND NOT EXISTS (SELECT 1 FROM setting
    WHERE key NOT IN ('session.current', 'session.previous', 'session.generatedStarter'))`;

export async function canReplaceStarter(db: Db): Promise<boolean> {
  const [row] = await db.all<{ ok: number }>(`SELECT ${replaceable} AS ok`);
  return row?.ok === 1;
}

/**
 * Restores a backup in one transaction. Into a database that holds nothing but the
 * session the app generates on first start, the backup replaces that state outright.
 * Otherwise rows merge: a missing row is added, an identical one is left, and where both
 * sides changed a row the newer edit (`updated_at`) wins, so nothing newer is lost. A
 * solve already here under another ID is skipped: imported from the same source with the
 * same hash, or brought by a file this app wrote, with the same values to the second.
 */
export async function restore(
  db: Db,
  doc: unknown,
  options?: {
    /** Read what the restore would do and write nothing. */
    dryRun?: boolean;
  },
): Promise<RestoreResult> {
  const backup = validate(doc);
  const tables = backupTables(backup.schema);
  const rowsOf = (name: string) => backup.tables[name] ?? [];
  const trashedSessions = new Set(
    rowsOf("session")
      .filter((row) => row.deleted_at != null)
      .map((row) => row.id),
  );

  const pristine = await canReplaceStarter(db);

  // References must resolve within the backup or the target before anything is written.
  const known = async (name: string, rows: Record<string, SqlValue>[]) => {
    const ids = new Set(rows.map((row) => row.id));
    if (!pristine)
      for (const { id } of await db.all<{ id: string }>(
        `SELECT id FROM ${name}`,
      ))
        ids.add(id);
    return ids;
  };
  const folders = await known("folder", rowsOf("folder"));
  const sessions = await known("session", rowsOf("session"));
  for (const session of rowsOf("session"))
    if (session.folder_id !== null && !folders.has(session.folder_id))
      throw new BackupReferenceError(
        `Session ${session.id} is in a missing folder`,
      );
  for (const solve of rowsOf("solve"))
    if (!sessions.has(solve.session_id))
      throw new BackupReferenceError(
        `Solve ${solve.id} belongs to a missing session`,
      );
  const solves = await known("solve", rowsOf("solve"));
  for (const repeat of rowsOf("solve_repeat"))
    if (!solves.has(repeat.solve_id))
      throw new BackupReferenceError(
        `Repeat ${repeat.id} belongs to a missing solve`,
      );
  for (const mapping of rowsOf("import_session"))
    if (!sessions.has(mapping.session_id))
      throw new BackupReferenceError(
        `Imported session ${mapping.source_key} points to a missing session`,
      );

  const result: RestoreResult = {
    inserted: 0,
    updated: 0,
    unchanged: 0,
    solves: { added: 0, updated: 0, here: 0 },
    sessions: { added: 0 },
  };
  const statements: Statement[] = [];
  // A pristine target's first-start rows go; tables it may already have used (the
  // trainer's, drilled before the restore) merge like any other target.
  const cleared = pristine
    ? new Set([
        "setting",
        "import_session",
        "import_seen",
        "session",
        "folder",
        "solve",
        "solve_repeat",
      ])
    : new Set<string>();
  if (pristine)
    statements.push(
      // Another tab may have started using the session since the preview.
      { sql: `DELETE FROM session WHERE ${replaceable}` },
      {
        sql: `DELETE FROM setting WHERE key IN ('session.current', 'session.previous', 'session.generatedStarter')
          AND NOT EXISTS (SELECT 1 FROM session)`,
      },
    );

  // Keep the local ID for repeats whose parent is already here under another ID.
  const duplicates = new Map<SqlValue, string>();
  if (!pristine) {
    const reserved = new Set(rowsOf("solve").map((row) => row.id));
    const imported = rowsOf("solve").filter((row) => row.import_hash !== null);
    for (let i = 0; i < imported.length; i += chunk) {
      const part = imported.slice(i, i + chunk);
      const here = await db.all<{
        id: string;
        import_source: string | null;
        import_hash: string;
      }>(
        `SELECT id, import_source, import_hash FROM solve WHERE import_hash IN (${part
          .map(() => "?")
          .join(", ")})`,
        part.map((row) => row.import_hash ?? null),
      );
      const ids = new Map(
        here.map((row) => [
          `${row.import_source}\u0000${row.import_hash}`,
          row.id,
        ]),
      );
      for (const row of part) {
        const id = ids.get(`${row.import_source}\u0000${row.import_hash}`);
        if (id !== undefined && id !== row.id) {
          duplicates.set(row.id ?? null, id);
          reserved.add(id);
        }
      }
    }

    // A solve that came here through a file this app wrote (a table or csTimer's file)
    // has another ID: the same puzzle, time, penalties and scramble in the same second
    // is that solve. Each solve here answers for one row only.
    const solveTable = tables.find(([name]) => name === "solve")?.[1];
    const candidates = rowsOf("solve").filter(
      (row) =>
        (row.deleted_at === null || row.deleted_at === undefined) &&
        !duplicates.has(row.id ?? null),
    );
    if (solveTable && candidates.length) {
      const known = await existing(db, "solve", solveTable, candidates);
      const missing = candidates.filter(
        (row) => !known.has(keyOf(row, solveTable.key)),
      );
      const valuesOf = (
        row: Record<string, SqlValue>,
        inTrash: boolean,
        timeOnly = false,
      ) =>
        JSON.stringify([
          inTrash,
          row.event,
          Number(row.time_ms),
          Number(row.plus2),
          Number(row.dnf),
          row.scramble,
          Math.floor(Number(row.started_at) / 1000),
          ...(timeOnly
            ? []
            : [row.moves, row.solution, row.cubes_solved, row.cubes_attempted]),
        ]);
      if (missing.length) {
        let first = Number.POSITIVE_INFINITY;
        let last = Number.NEGATIVE_INFINITY;
        for (const row of missing) {
          first = Math.min(first, Number(row.started_at));
          last = Math.max(last, Number(row.started_at));
        }
        const here = new Map<string, string[]>();
        for (const row of await db.all<
          Record<string, SqlValue> & { id: string }
        >(
          `SELECT id, event, time_ms, plus2, dnf, scramble, started_at,
              import_source, moves, solution, cubes_solved, cubes_attempted,
              session_id IN (SELECT id FROM session WHERE deleted_at IS NOT NULL) AS in_trash
            FROM solve
            WHERE deleted_at IS NULL AND started_at >= ? AND started_at < ?
            ORDER BY started_at DESC, id DESC`,
          [
            Math.floor(first / 1000) * 1000,
            (Math.floor(last / 1000) + 1) * 1000,
          ],
        ))
          if (!reserved.has(row.id)) {
            // The csTimer export has no score fields. Only allow the fallback
            // for those rows, and consume each local ID from just one list.
            const timeOnly =
              row.import_source === "cstimer" &&
              row.moves == null &&
              row.solution == null &&
              row.cubes_solved == null &&
              row.cubes_attempted == null;
            const value = valuesOf(row, !!row.in_trash, timeOnly);
            const ids = here.get(value);
            if (ids) ids.push(row.id);
            else here.set(value, [row.id]);
          }
        for (const row of missing) {
          const inTrash = trashedSessions.has(row.session_id);
          const id =
            here.get(valuesOf(row, inTrash))?.pop() ??
            here.get(valuesOf(row, inTrash, true))?.pop();
          if (id !== undefined) duplicates.set(row.id ?? null, id);
        }
      }
    }
  }

  // Restoring is the person's own act: activity from before the record was deleted on
  // every device comes back with it, so the mark moves back to the oldest such stretch
  // (and syncs), before the rows are written.
  let oldest = Number.POSITIVE_INFINITY;
  for (const row of rowsOf("activity"))
    oldest = Math.min(oldest, Number(row.started_at));
  if (Number.isFinite(oldest))
    statements.push({
      sql: `UPDATE setting SET value = ?1, updated_at = max(updated_at + 1, ?2)
        WHERE key = ?3 AND CAST(value AS INTEGER) > ?4`,
      params: [String(oldest), Date.now(), activityClearedKey, oldest],
    });

  for (const [name, table] of tables) {
    const rows = rowsOf(name);
    const here = cleared.has(name)
      ? new Map<string, Record<string, SqlValue>>()
      : await existing(db, name, table, rows);
    const { key, columns } = table;
    for (const source of rows) {
      const parent =
        name === "solve_repeat"
          ? duplicates.get(source.solve_id ?? null)
          : undefined;
      const row =
        parent === undefined ? source : { ...source, solve_id: parent };
      const current = here.get(keyOf(row, key));
      const live =
        row.deleted_at == null &&
        (name !== "solve" || !trashedSessions.has(row.session_id));
      if (name === "solve" && live) {
        if (!current && !duplicates.has(row.id ?? null)) result.solves.added++;
        else result.solves.here++;
      }
      if (name === "session" && live && !current) result.sessions.added++;
      if (name === "solve" && duplicates.has(row.id ?? null)) {
        if (row.turn_stream)
          statements.push({
            sql: "UPDATE solve SET turn_stream = ? WHERE id = ? AND turn_stream IS NULL",
            params: [row.turn_stream, duplicates.get(row.id ?? null) ?? null],
          });
        result.unchanged++;
      } else if (!current) {
        statements.push({
          sql: `INSERT INTO ${name} (${columns.join(", ")}) VALUES (${columns
            .map(() => "?")
            .join(", ")})`,
          params: columns.map((column) => row[column] ?? null),
        });
        result.inserted++;
      } else if (same(current, row, columns)) {
        result.unchanged++;
      } else if (Number(row.updated_at) > Number(current.updated_at)) {
        // An account download has no local turns. Preserve the recording
        // independently of which copy has the latest penalty or comment.
        const rest = columns.filter(
          (column) =>
            !key.includes(column) &&
            (column !== "turn_stream" || row.turn_stream != null),
        );
        statements.push({
          sql: `UPDATE ${name} SET ${rest.map((column) => `${column} = ?`).join(", ")} WHERE ${key
            .map((column) => `${column} = ?`)
            .join(" AND ")}`,
          params: [
            ...rest.map((column) => row[column] ?? null),
            ...key.map((column) => row[column] ?? null),
          ],
        });
        result.updated++;
        if (name === "solve" && live) result.solves.updated++;
      } else if (
        row.turn_stream &&
        current.turn_stream == null &&
        (name === "solve" || name === "solve_repeat")
      ) {
        statements.push({
          sql: `UPDATE ${name} SET turn_stream = ? WHERE id = ? AND turn_stream IS NULL`,
          params: [row.turn_stream, row.id ?? null],
        });
        result.updated++;
        if (name === "solve" && live) result.solves.updated++;
      } else {
        result.unchanged++;
      }
    }
  }
  if (statements.length && !options?.dryRun) await db.batch(statements);
  return result;
}
