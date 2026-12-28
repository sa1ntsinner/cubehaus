import type { EventId } from "@cubehaus/core";
import {
  type BackupV1,
  backupTables,
  badColumn,
  type Db,
  mendGroups,
  type SqlValue,
} from "@cubehaus/storage";
import { type ReadableData, readSchema } from "./recovery";

type Row = Record<string, SqlValue>;

/** Asked for at most this often in one table: a file bad all over ends too. */
const TRIES = 20_000;

/** The rows of a table a bad page has cut in pieces: halved down to single rows. */
async function pieces(db: Db, columns: string, name: string): Promise<Row[]> {
  const end = (order: "ASC" | "DESC") =>
    db
      .all<{ id: number }>(
        `SELECT rowid AS id FROM ${name} NOT INDEXED ORDER BY rowid ${order} LIMIT 1`,
      )
      .then(([row]) => row?.id);
  // The bad page may be the last one: an index knows the last row too.
  const last = await end("DESC").catch(() =>
    db
      .all<{ id: number }>(
        `SELECT max(rowid) AS id FROM ${name} INDEXED BY sqlite_autoindex_${name}_1`,
      )
      .then(([row]) => row?.id)
      .catch(() => 2 ** 24),
  );
  const found: Row[] = [];
  let tries = TRIES;
  const read = async (from: number, to: number): Promise<void> => {
    if (from > to || tries-- <= 0) return;
    try {
      for (const row of await db.all<Row>(
        `SELECT ${columns} FROM ${name} NOT INDEXED WHERE rowid BETWEEN ? AND ? ORDER BY rowid`,
        [from, to],
      ))
        found.push(row);
    } catch {
      if (from === to) return;
      const middle = Math.floor((from + to) / 2);
      await read(from, middle);
      await read(middle + 1, to);
    }
  };
  await read((await end("ASC").catch(() => 1)) ?? 1, last ?? 0);
  return found;
}

/** A table without row numbers: from its start up to the bad page, and from its end. */
async function ends(db: Db, columns: string, name: string): Promise<Row[]> {
  const found = new Map<string, Row>();
  const [{ keys } = { keys: "" }] = await db.all<{ keys: string }>(
    "SELECT group_concat(name) AS keys FROM pragma_table_info(?) WHERE pk > 0",
    [name],
  );
  for (const order of ["ASC", "DESC"]) {
    const by = keys
      .split(",")
      .map((key) => `${key} ${order}`)
      .join(", ");
    const read = (limit: number) =>
      db
        .all<Row>(
          `SELECT ${columns} FROM ${name} NOT INDEXED ORDER BY ${by} LIMIT ?`,
          [limit],
        )
        .catch(() => null);
    let good = 0;
    let step = 1;
    let rows: Row[] = [];
    // Twice as many each time, then half as many more, until not one more is read.
    for (let growing = true; step >= 1; ) {
      const more = await read(good + step);
      if (more && more.length < good + step) {
        rows = more;
        break;
      }
      if (more) {
        rows = more;
        good += step;
      } else growing = false;
      step = growing ? step * 2 : Math.floor(step / 2);
    }
    for (const row of rows) found.set(JSON.stringify(row), row);
  }
  return [...found.values()];
}

/** What can still be read as a backup; `lost` when that is not all of it. */
export async function saveReadable(db: Db): Promise<ReadableData | null> {
  const schema = await readSchema(db);
  if (schema < 3) return null;
  const tables: BackupV1["tables"] = {};
  /** Sessions and folders with a bad column: mended below, for the solves in them. */
  const broken: Record<string, Row[]> = { folder: [], session: [] };
  let lost = false;
  for (const [name, { key, columns }] of backupTables(schema)) {
    const list = columns.join(", ");
    try {
      tables[name] = await db.all<Row>(
        `SELECT ${list} FROM ${name} NOT INDEXED`,
      );
    } catch {
      lost = true;
      const numbered = await db
        .all(`SELECT rowid FROM ${name} LIMIT 0`)
        .then(() => true)
        .catch(() => false);
      tables[name] = await (numbered ? pieces : ends)(db, list, name).catch(
        () => [],
      );
    }
    // A bad page can also read as nonsense, or name a row twice: a backup with such a row
    // is refused whole when it is restored.
    const rows = tables[name] ?? [];
    const kept = new Map<string, Row>();
    for (const row of rows)
      if (!badColumn(name, row))
        kept.set(JSON.stringify(key.map((column) => row[column])), row);
      else broken[name]?.push(row);
    if (kept.size < rows.length) lost = true;
    tables[name] = [...kept.values()];
  }

  const ids = (name: string) => new Set(tables[name]?.map((row) => row.id));
  const puzzles = new Map<SqlValue | undefined, EventId>();
  for (const { session_id, event } of tables.solve ?? [])
    if (!puzzles.has(session_id)) puzzles.set(session_id, event as EventId);
  const [, { columns: named }] = backupTables(schema).find(
    ([name]) => name === "session",
  ) ?? ["", { columns: [] }];
  const unread: Row = Object.fromEntries(named.map((name) => [name, null]));
  const places = [...(tables.folder ?? []), ...(tables.session ?? [])]
    .map((row) => String(row.order_key))
    .sort();
  for (const name of ["folder", "session"] as const) {
    const there = ids(name);
    const lame = new Map(broken[name]?.map((row) => [row.id, row]));
    // Not even its row was read: its solves still say which it was.
    if (name === "session")
      for (const id of puzzles.keys())
        if (typeof id === "string" && !there.has(id) && !lame.has(id))
          lame.set(id, { ...unread, id });
    const mended = mendGroups(
      name,
      [...lame.values()].filter(({ id }) => !there.has(id ?? null)),
      places.at(-1) ?? null,
      Date.now(),
      (id) => puzzles.get(id),
    );
    if (!mended.length) continue;
    lost = true;
    tables[name] = [...(tables[name] ?? []), ...mended];
    places.push(...mended.map((row) => String(row.order_key)));
  }

  // Keep only rows whose parents can also be restored. A session can stand alone.
  const folders = ids("folder");
  for (const row of tables.session ?? [])
    if ("folder_id" in row && !folders.has(row.folder_id)) row.folder_id = null;
  const sessions = ids("session");
  tables.solve =
    tables.solve?.filter((row) => sessions.has(row.session_id)) ?? [];
  if (tables.import_session)
    tables.import_session = tables.import_session.filter((row) =>
      sessions.has(row.session_id),
    );
  const solves = ids("solve");
  if (tables.solve_repeat)
    tables.solve_repeat = tables.solve_repeat.filter((row) =>
      solves.has(row.solve_id),
    );

  if (!Object.values(tables).some((rows) => rows.length > 0)) return null;
  const data = JSON.stringify({
    format: "cubehaus",
    version: 1,
    schema,
    exportedAt: Date.now(),
    tables,
  } satisfies BackupV1);
  return { data, lost };
}
