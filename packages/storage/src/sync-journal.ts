import {
  deviceGlobalFields,
  deviceKeys,
  maxClockLead,
  type Table,
  tableNames,
  tables,
} from "@cubehaus/sync";
import type { Db, Statement } from "./db";

const clock = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";
// A stamp beyond the accepted horizon can survive a correction to the device clock.
const useWall = `${clock} > ms OR ms > ${clock} + ${maxClockLead}`;
const advance = `UPDATE sync_meta
  SET counter = CASE WHEN ${useWall} THEN 0 ELSE counter + 1 END,
    ms = CASE WHEN ${useWall} THEN ${clock} ELSE ms END
  WHERE id = 1`;
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

function eligible(table: Table, prefix: string) {
  if (table !== "setting") return "1";
  return `${prefix}key NOT IN (${deviceKeys.map(quote)}) AND ${prefix}key NOT LIKE 'merged.%' AND ${prefix}key NOT LIKE 'test.%'`;
}

function field(table: Table, column: string, prefix: string) {
  if (table !== "setting" || column !== "value") return `${prefix}${column}`;
  const paths = deviceGlobalFields.map((name) => quote(`$.${name}`));
  return `CASE WHEN ${prefix}key = 'settings.global' AND json_valid(${prefix}value)
    THEN json_remove(${prefix}value, ${paths}) || '' ELSE ${prefix}value END`;
}

function shape(
  table: Table,
  prefix: string,
  mode: "insert" | "update" | "delete",
) {
  const { keys, fields, tombstone } = tables[table];
  const key = `json_array(${keys.map((name) => `${prefix}${name}`)})`;
  const row = `json_object(${fields.flatMap((name) => [quote(name), field(table, name, prefix)])})`;
  const patch =
    mode === "insert"
      ? row
      : mode === "delete"
        ? "'{}'"
        : table === "activity"
          ? row
          : `(SELECT json_group_object(key, value) FROM json_each(${row})
       WHERE CASE key ${fields.map((name) => `WHEN ${quote(name)} THEN ${field(table, name, "OLD.")} IS NOT value`).join(" ")} END)`;
  const deleted =
    mode === "delete" ? clock : tombstone ? `${prefix}${tombstone}` : "NULL";
  // A row deleted outright leaves for good on every device; the trash only sets the tombstone.
  const flag =
    mode === "insert"
      ? ", 'create', json('true')"
      : mode === "delete" && tombstone
        ? ", 'purge', json('true')"
        : "";
  const change = (
    stamp: string,
  ) => `json_object('table', '${table}', 'key', json(${key}),
    'stamp', ${stamp}, 'fields', json(${patch}), 'deleted', ${deleted}${flag})`;
  return { key, patch, change };
}

function trigger(
  table: Table,
  mode: "insert" | "update" | "delete",
): Statement {
  const prefix = mode === "delete" ? "OLD." : "NEW.";
  const { key, patch, change } = shape(table, prefix, mode);
  const tombstone = tables[table].tombstone;
  const modified =
    mode === "update" && table === "activity"
      ? ` AND (${tables.activity.fields.map((name) => `OLD.${name} IS NOT NEW.${name}`).join(" OR ")})`
      : mode === "update"
        ? ` AND (${patch} <> '{}'${tombstone ? ` OR OLD.${tombstone} IS NOT NEW.${tombstone}` : ""})`
        : "";
  return {
    sql: `CREATE TRIGGER sync_${table}_${mode} AFTER ${mode} ON ${table}
    WHEN (SELECT applying = 0 FROM sync_meta WHERE id = 1) AND ${eligible(table, prefix)}${modified}
    BEGIN
      ${advance};
      INSERT INTO sync_outbox (table_name, row_key, payload)
      SELECT '${table}', ${key}, ${change("ms || ':' || counter || ':' || device")} FROM sync_meta WHERE id = 1;
    END`,
  };
}

/** Snapshot pre-sync databases, or prepare the local history for a different account. */
export function seedSyncJournal(): Statement[] {
  return tableNames.flatMap((table): Statement[] => {
    const { key, change } = shape(table, "row.", "insert");
    const order = tables[table].keys.map((name) => `row.${name}`).join(", ");
    // The dependency tables are scanned in order. Every seed row receives a unique HLC, and
    // the outbox order (seq) follows the stamps, as a push requires.
    return [
      { sql: advance },
      {
        sql: `INSERT INTO sync_outbox (table_name, row_key, payload)
        SELECT '${table}', ${key}, ${change(`ms || ':' || (counter + row_number() OVER (ORDER BY ${order})) || ':' || sync_meta.device`)}
        FROM ${table} row CROSS JOIN sync_meta WHERE sync_meta.id = 1 AND ${eligible(table, "row.")}
        ORDER BY ${order}`,
      },
      {
        sql: "UPDATE sync_meta SET counter = counter + changes() WHERE id = 1",
      },
    ];
  });
}

/** Installed on the browser's connection. Triggers cover every store transaction, including imports. */
const triggers = () =>
  tableNames.flatMap((table) =>
    (["insert", "update", "delete"] as const).flatMap((mode) => [
      { sql: `DROP TRIGGER IF EXISTS sync_${table}_${mode}` },
      trigger(table, mode),
    ]),
  );

// Changes this device or the server refused, kept so nothing is lost without a trace.
const deadLetters = `CREATE TABLE IF NOT EXISTS sync_dead (seq INTEGER PRIMARY KEY AUTOINCREMENT,
  table_name TEXT NOT NULL, row_key TEXT NOT NULL, payload TEXT NOT NULL, reason TEXT NOT NULL,
  at INTEGER NOT NULL) STRICT`;

/**
 * Which device first sent each solve and session to the account (its create's stamp), a
 * first sign-in's pulled pages held until the person chooses which solves to keep, and the
 * account solves that absorbed an identical solve of this device during that merge.
 */
const choiceTables = [
  `CREATE TABLE IF NOT EXISTS sync_origin (table_name TEXT NOT NULL, row_key TEXT NOT NULL,
    device TEXT NOT NULL, ms INTEGER NOT NULL, PRIMARY KEY (table_name, row_key)) STRICT, WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS sync_origin_meta (id INTEGER PRIMARY KEY CHECK (id = 1),
    until INTEGER NOT NULL) STRICT`,
  `CREATE TABLE IF NOT EXISTS sync_stage (cursor INTEGER PRIMARY KEY, changes TEXT NOT NULL) STRICT`,
  `CREATE TABLE IF NOT EXISTS sync_stage_meta (id INTEGER PRIMARY KEY CHECK (id = 1),
    account TEXT NOT NULL, cursor INTEGER NOT NULL DEFAULT 0) STRICT`,
  `CREATE TABLE IF NOT EXISTS sync_merge_dupe (account_id TEXT PRIMARY KEY, local_id TEXT NOT NULL) STRICT`,
  // Which history this is: another name once it was removed for another account's.
  `CREATE TABLE IF NOT EXISTS sync_history (id INTEGER PRIMARY KEY CHECK (id = 1), name TEXT NOT NULL) STRICT`,
  "INSERT OR IGNORE INTO sync_history (id, name) VALUES (1, lower(hex(randomblob(8))))",
].map((sql) => ({ sql }));

/** The history of a database: whose it is, and its name while it is the same one. */
export interface HistoryOwner {
  account: string | null;
  /** Empty where it has none yet: the device had no room to write it. */
  name: string;
  /** 0 until the first sync with the account is through: its own solves may not be here. */
  attached: number;
}

/** Whose history this is; none where nothing here syncs. */
export async function historyOwner(db: Db): Promise<HistoryOwner | undefined> {
  const tables = await db.all<{ name: string }>(
    "SELECT name FROM sqlite_schema WHERE name IN ('sync_meta', 'sync_history')",
  );
  if (!tables.some(({ name }) => name === "sync_meta")) return;
  const [owner] = await db.all<{
    account: string | null;
    name: string;
    attached: number;
  }>(
    tables.length === 2
      ? `SELECT account, attached, coalesce((SELECT name FROM sync_history WHERE id = 1), '') AS name
          FROM sync_meta WHERE id = 1`
      : "SELECT account, attached, '' AS name FROM sync_meta WHERE id = 1",
  );
  return owner;
}

/** Lets a transaction through only while the history is still this one. */
export function onlyInto({
  account,
  name,
}: Pick<HistoryOwner, "account" | "name">): Statement[] {
  return [
    {
      sql: "CREATE TEMP TABLE IF NOT EXISTS history_guard (same INTEGER NOT NULL CHECK (same = 1))",
    },
    {
      sql: `INSERT INTO history_guard VALUES ((SELECT count(*) FROM sync_meta WHERE id = 1
        AND account IS ?${name ? " AND (SELECT name FROM sync_history WHERE id = 1) = ?" : ""}))`,
      params: name ? [account, name] : [account],
    },
    { sql: "DELETE FROM history_guard" },
  ];
}

export async function installSyncJournal(db: Db) {
  if (
    (await db.all("SELECT name FROM sqlite_schema WHERE name = 'sync_meta'"))
      .length
  ) {
    const known = (
      await db.all("SELECT name FROM sqlite_schema WHERE name = 'sync_origin'")
    ).length;
    // An installed journal takes the current triggers; its rows stay as they are. Pages
    // pulled before origins were kept are read again for them once (sync_origin_meta).
    await db.batch([
      { sql: deadLetters },
      ...choiceTables,
      ...(known
        ? []
        : [
            {
              sql: `INSERT OR IGNORE INTO sync_origin_meta (id, until)
                SELECT 1, cursor FROM sync_meta WHERE id = 1 AND account IS NOT NULL AND cursor > 0`,
            },
          ]),
      ...triggers(),
    ]);
    return;
  }
  await db.batch([
    {
      sql: `CREATE TABLE sync_meta (id INTEGER PRIMARY KEY CHECK (id = 1), device TEXT NOT NULL,
      ms INTEGER NOT NULL DEFAULT 0, counter INTEGER NOT NULL DEFAULT 0, applying INTEGER NOT NULL DEFAULT 0,
      account TEXT, cursor INTEGER NOT NULL DEFAULT 0, attached INTEGER NOT NULL DEFAULT 0) STRICT`,
    },
    {
      sql: "INSERT INTO sync_meta (id, device) VALUES (1, ?)",
      params: [crypto.randomUUID()],
    },
    {
      sql: `CREATE TABLE sync_outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT,
      table_name TEXT NOT NULL, row_key TEXT NOT NULL, payload TEXT NOT NULL) STRICT`,
    },
    {
      sql: "CREATE INDEX sync_outbox_row ON sync_outbox (table_name, row_key, seq)",
    },
    {
      sql: `CREATE TABLE sync_shadow (table_name TEXT NOT NULL, row_key TEXT NOT NULL,
      state TEXT NOT NULL, PRIMARY KEY (table_name, row_key)) STRICT, WITHOUT ROWID`,
    },
    { sql: deadLetters },
    ...choiceTables,
    {
      sql: "CREATE INDEX sync_solve_match ON solve (event, time_ms, started_at)",
    },
    ...triggers(),
    ...seedSyncJournal(),
  ]);
}
