import { backupTables } from "./backup-tables";
import type { Db, Statement } from "./db";

// The receipt belongs to this connection only. Never copy it to a backup or another device.
// A failed write rolls back the replacement of the previous receipt as well.
const tables = [
  "ticket",
  "added",
  "patched",
  "sessions",
  "starter",
  "marker",
  "before",
  "after",
] as const;
const drop = tables.map((name) => ({
  sql: `DROP TABLE IF EXISTS temp.file_${name}`,
}));
const bindings = "source,source_scope,source_key";
const capture = [
  ["added", "INSERT", "solve", "NEW"],
  ["patched", "UPDATE", "solve", "NEW"],
  ["sessions", "INSERT", "session", "NEW"],
  ["starter", "DELETE", "session", "OLD"],
  ["marker", "DELETE", "setting", "OLD"],
  ["before", "UPDATE", "import_session", "OLD"],
  ["new_binding", "INSERT", "import_session", "NEW"],
  ["changed_binding", "UPDATE", "import_session", "NEW"],
] as const;

export function recordImport(
  statements: Statement[],
  token: string,
): Statement[] {
  const before: Statement[] = [
    ...drop,
    {
      sql: "CREATE TEMP TABLE file_ticket(token TEXT PRIMARY KEY, valid INTEGER NOT NULL CHECK(valid=1))",
    },
    { sql: "INSERT INTO file_ticket VALUES (?,1)", params: [token] },
    { sql: "CREATE TEMP TABLE file_starter AS SELECT * FROM session WHERE 0" },
    { sql: "CREATE TEMP TABLE file_marker AS SELECT * FROM setting WHERE 0" },
    ...["added", "patched", "sessions", "before", "after"].map((name) => ({
      sql: `CREATE TEMP TABLE file_${name} AS SELECT * FROM ${name === "sessions" ? "session" : name === "added" || name === "patched" ? "solve" : "import_session"} WHERE 0`,
    })),
  ];
  for (const [name, action, table, prefix] of capture) {
    const key =
      table === "import_session"
        ? `(${bindings})=(${prefix}.source,${prefix}.source_scope,${prefix}.source_key)`
        : table === "setting"
          ? `key=${prefix}.key`
          : `id=${prefix}.id`;
    before.push({
      sql: `CREATE TEMP TRIGGER capture_${name} ${prefix === "OLD" ? "BEFORE" : "AFTER"} ${action} ON main.${table}
BEGIN INSERT INTO file_${name.endsWith("_binding") ? "after" : name} SELECT * FROM ${table} WHERE ${key}; END`,
    });
  }
  return before.concat(
    statements,
    capture.map(([name]) => ({ sql: `DROP TRIGGER temp.capture_${name}` })),
  );
}

// Compare every authoritative column, nulls included, even when timestamps match.
// Join by primary key instead of sorting two full copies of a large import.
function match(saved: string, table: string) {
  const definition = backupTables().find(([name]) => name === table)?.[1];
  if (!definition) throw new Error("Missing file table");
  const equal = definition.columns
    .map((column) => `v.${column} IS n.${column}`)
    .join(" AND ");
  return `(SELECT n.* FROM file_${saved} n JOIN ${table} v USING (${definition.key.join(",")}) WHERE ${equal})`;
}

// Keep source bindings that still serve an edited solve.
export async function undoImport(db: Db, token: string, now: number) {
  await db.batch([
    {
      sql: "INSERT INTO file_ticket VALUES ('guard',EXISTS(SELECT 1 FROM file_ticket WHERE token=?))",
      params: [token],
    },
    {
      sql: `DELETE FROM solve WHERE id IN (
  SELECT a.id FROM ${match("added", "solve")} a
  WHERE NOT EXISTS (SELECT 1 FROM solve_repeat r WHERE r.solve_id=a.id))`,
    },
    {
      sql: `UPDATE solve SET plus2=0,dnf=0,updated_at=? WHERE id IN (
  SELECT id FROM ${match("patched", "solve")})`,
      params: [now],
    },
    { sql: "CREATE INDEX temp.file_added_session ON file_added(session_id)" },
    {
      sql: `CREATE TEMP TABLE file_revert AS
 SELECT a.* FROM ${match("after", "import_session")} a
 WHERE NOT EXISTS (SELECT 1 FROM file_added n JOIN solve v ON n.id=v.id WHERE n.session_id=a.session_id)
 AND NOT EXISTS (SELECT 1 FROM file_before b WHERE (b.source,b.source_scope,b.source_key)=(a.source,a.source_scope,a.source_key)
 AND NOT EXISTS (SELECT 1 FROM session WHERE id=b.session_id))`,
    },
    {
      sql: `DELETE FROM import_session WHERE (${bindings}) IN (SELECT ${bindings} FROM file_revert)`,
    },
    {
      sql: `INSERT INTO import_session SELECT * FROM file_before WHERE (${bindings}) IN (SELECT ${bindings} FROM file_revert)`,
    },
    { sql: "DROP TABLE file_revert" },
    {
      sql: `DELETE FROM session WHERE id IN (
 SELECT a.id FROM ${match("sessions", "session")} a
 WHERE NOT EXISTS (SELECT 1 FROM solve WHERE session_id=a.id)
 AND NOT EXISTS (SELECT 1 FROM import_session WHERE session_id=a.id)
 AND NOT EXISTS (SELECT 1 FROM setting WHERE key='settings.session.'||a.id))`,
    },
    // Only the generated starter and its marker can be removed by a file.
    // Respect a newer starter or an ID that sync already brought back.
    {
      sql: `INSERT INTO session SELECT s.* FROM file_starter s
        JOIN file_marker m ON m.value=s.id
        WHERE NOT EXISTS (SELECT 1 FROM setting WHERE key=m.key)
        AND NOT EXISTS (SELECT 1 FROM session WHERE id=s.id)`,
    },
    { sql: "INSERT INTO setting SELECT * FROM file_marker WHERE changes()=1" },
    ...drop,
  ]);
}
