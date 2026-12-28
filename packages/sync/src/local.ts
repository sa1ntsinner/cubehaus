import {
  compare,
  type Fields,
  maxClockLead,
  merge,
  parts,
  type State,
  type Value,
} from "./model";
import {
  activityClearedSql,
  type Change,
  deviceGlobalFields,
  deviceSetting,
  type Page,
  type Table,
  tables,
  validChange,
} from "./schema";

export interface Statement {
  sql: string;
  params?: readonly Value[];
}
export interface Database {
  all<T extends Record<string, Value>>(
    sql: string,
    params?: readonly Value[],
  ): Promise<T[]>;
  batch(statements: readonly Statement[]): Promise<void>;
}

export async function localInfo(db: Database) {
  const [meta] = await db.all<{
    account: string | null;
    cursor: number;
    device: string;
    attached: number;
  }>("SELECT account, cursor, device, attached FROM sync_meta WHERE id = 1");
  if (!meta) throw new Error("Sync journal is unavailable");
  return meta;
}

function deadLetter(change: Change, reason: string): Statement {
  return {
    sql: `INSERT INTO sync_dead (table_name, row_key, payload, reason, at)
      VALUES (?, ?, ?, ?, ?)`,
    params: [
      String(change.table),
      JSON.stringify(change.key),
      JSON.stringify(change),
      reason.slice(0, 200),
      Date.now(),
    ],
  };
}

/** The next push, oldest first. A change the server would refuse goes to sync_dead instead. */
export async function outbox(
  db: Database,
  now = Date.now(),
): Promise<Change[]> {
  const { device } = await localInfo(db);
  const rows = await db.all<{ seq: number; payload: string; known: number }>(
    `SELECT seq, payload, EXISTS (SELECT 1 FROM sync_shadow h
      WHERE h.table_name = o.table_name AND h.row_key = o.row_key) AS known
    FROM sync_outbox o ORDER BY seq LIMIT 500`,
  );
  const changes: Change[] = [];
  const refused: number[] = [];
  let length = 0;
  for (const { seq, payload, known } of rows) {
    length += new TextEncoder().encode(payload).length;
    if (length > 1_500_000 && changes.length) break;
    let change: unknown;
    try {
      change = JSON.parse(payload);
    } catch {
      change = undefined;
    }
    if (!validChange(change, device, now)) {
      refused.push(seq);
      continue;
    }
    // The account already has this row (another device, or an earlier sign-in made it),
    // so it is not new to the account and does not count against its solves.
    if (known && change.create) {
      const { create: _create, ...edit } = change;
      changes.push(edit);
    } else changes.push(change);
  }
  if (refused.length) {
    const marks = refused.map(() => "?").join(",");
    await db.batch([
      {
        sql: `INSERT INTO sync_dead (table_name, row_key, payload, reason, at)
          SELECT table_name, row_key, payload, 'invalid', ? FROM sync_outbox WHERE seq IN (${marks})`,
        params: [now, ...refused],
      },
      {
        sql: `DELETE FROM sync_outbox WHERE seq IN (${marks})`,
        params: refused,
      },
    ]);
    // The client takes an empty array as the end of the queue.
    if (!changes.length) return outbox(db, now);
  }
  return changes;
}

/** Changes the server refused leave the outbox for sync_dead, so the rest can go. */
export async function refuse(db: Database, stamps: readonly string[]) {
  for (const stamp of stamps)
    await db.batch([
      {
        sql: `INSERT INTO sync_dead (table_name, row_key, payload, reason, at)
          SELECT table_name, row_key, payload, 'refused', ? FROM sync_outbox
          WHERE payload->>'stamp' = ?`,
        params: [Date.now(), stamp],
      },
      {
        sql: "DELETE FROM sync_outbox WHERE payload->>'stamp' = ?",
        params: [stamp],
      },
    ]);
}

async function duplicateOf(db: Database, target: string) {
  const [match] = await db.all<{
    id: string;
    comment: string | null;
    restore_hash: string | null;
  }>(
    `SELECT s.id, s.comment,
      CASE WHEN r.import_hash IS NULL AND s.import_source = r.import_source
        AND s.import_hash = h.state->'import_hash'->>'value' THEN s.import_hash END AS restore_hash
    FROM solve r JOIN session remote ON remote.id = r.session_id
    JOIN sync_shadow h ON h.table_name = 'solve' AND h.row_key = json_array(r.id)
    JOIN solve s ON s.event = r.event AND s.time_ms = r.time_ms
      AND s.started_at BETWEEN r.started_at - 1000 AND r.started_at + 1000
      AND s.scramble = r.scramble AND s.plus2 = r.plus2 AND s.dnf = r.dnf AND s.splits IS r.splits
      AND s.moves IS r.moves AND s.solution IS r.solution
      AND s.cubes_solved IS r.cubes_solved AND s.cubes_attempted IS r.cubes_attempted
    JOIN session local ON local.id = s.session_id
    WHERE r.id = ? AND r.deleted_at IS NULL AND remote.deleted_at IS NULL
      AND s.deleted_at IS NULL AND local.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM sync_merge_dupe d WHERE d.account_id = r.id)
      AND NOT EXISTS (SELECT 1 FROM sync_shadow other WHERE other.table_name = 'solve' AND other.row_key = json_array(s.id))
    ORDER BY abs(s.started_at - r.started_at), s.started_at, s.id LIMIT 1`,
    [target],
  );
  return match;
}

function parseObject(value: Value | undefined): Record<string, unknown> {
  if (typeof value !== "string") return {};
  try {
    const object: unknown = JSON.parse(value);
    return object && typeof object === "object" && !Array.isArray(object)
      ? (object as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function writeRow(db: Database, change: Change, state: State) {
  const { keys, fields, tombstone } = tables[change.table];
  const where = keys.map((key) => `${key} = ?`).join(" AND ");
  const deleted = state.deleted?.value ?? null;
  const globalSetting =
    change.table === "setting" && change.key[0] === "settings.global";
  const incomplete = fields.some((field) => state[field] === undefined);
  const purged = state.purge?.value === 1;
  if (
    deleted !== null &&
    !globalSetting &&
    (!tombstone || incomplete || purged)
  ) {
    await db.batch([
      { sql: `DELETE FROM ${change.table} WHERE ${where}`, params: change.key },
    ]);
    return;
  }
  if (incomplete && !globalSetting) return;
  const values: Fields = {};
  for (const field of fields) values[field] = state[field]?.value ?? null;
  if (globalSetting) {
    const [existing] = await db.all<{ value: string }>(
      "SELECT value FROM setting WHERE key = 'settings.global'",
    );
    const settings = deleted === null ? parseObject(values.value) : {};
    const local = parseObject(existing?.value);
    for (const name of deviceGlobalFields) {
      delete settings[name];
      if (Object.hasOwn(local, name)) settings[name] = local[name];
    }
    values.value = JSON.stringify(settings);
  }
  if (
    change.table === "solve" &&
    values.import_source != null &&
    values.import_hash != null
  ) {
    // A matching import identity can already belong to another local row outside the
    // first-sign-in window. Preserve both UUIDs and leave the unique identity with its owner.
    const [conflict] = await db.all(
      "SELECT id FROM solve WHERE import_source = ? AND import_hash = ? AND id <> ?",
      [values.import_source, values.import_hash, change.key[0] ?? null],
    );
    if (conflict) values.import_hash = null;
  }
  const latest = Object.values(state).reduce(
    (newest, cell) =>
      cell && compare(cell.stamp, newest) > 0 ? cell.stamp : newest,
    "0:0:",
  );
  const columns = [...fields, "updated_at", ...(tombstone ? [tombstone] : [])];
  const params = [
    ...change.key,
    ...fields.map((field) => values[field] ?? null),
    Math.min(parts(latest)[0], Date.now() + maxClockLead),
    ...(tombstone ? [deleted] : []),
  ];
  await db.batch([
    {
      sql: `INSERT INTO ${change.table} (${[...keys, ...columns]})
    VALUES (${params.map(() => "?")}) ON CONFLICT (${keys}) DO UPDATE SET
    ${columns.map((column) => `${column} = excluded.${column}`)}`,
      params,
    },
  ]);
}

/**
 * Stretches that started before the activity record was deleted on every device go, with
 * their growth still waiting to go up: once per pulled page, so the order in which the
 * deletion, the mark and a late edit arrive does not matter. Nothing is sent for them;
 * every device reads the same mark.
 */
const purgeCleared: Statement[] = [
  { sql: `DELETE FROM activity WHERE started_at < ${activityClearedSql}` },
  {
    sql: `DELETE FROM activity_draft WHERE started_at < ${activityClearedSql}`,
  },
  {
    sql: `DELETE FROM sync_outbox WHERE table_name = 'activity' AND payload->>'deleted' IS NULL
      AND CAST(payload->'fields'->>'started_at' AS INTEGER) < ${activityClearedSql}`,
  },
];

/** Called inside the database worker's serial queue and one SQLite transaction. */
export async function applyPage(
  db: Database,
  account: string,
  page: Page,
  keepSimilar = false,
  staged?: Set<string>,
) {
  const meta = await localInfo(db);
  if (meta.account !== account || page.cursor <= meta.cursor) return false;
  await db.batch([{ sql: "UPDATE sync_meta SET applying = 1 WHERE id = 1" }]);
  let visible = false;
  let newest = "0:0:";
  const created = staged ?? new Set<string>();
  const horizon = Date.now() + maxClockLead;
  for (const change of page.changes) {
    // A stamp from a clock far ahead is not taken into this device's clock.
    if (compare(change.stamp, newest) > 0 && parts(change.stamp)[0] <= horizon)
      newest = change.stamp;
    // One change that cannot be stored goes to sync_dead; the rest of the page still applies.
    await db.batch([{ sql: "SAVEPOINT sync_change" }]);
    try {
      const written = await applyChange(db, meta, change);
      await db.batch([{ sql: "RELEASE sync_change" }]);
      if (written) {
        visible = true;
        if (
          !keepSimilar &&
          !meta.attached &&
          change.table === "solve" &&
          change.create &&
          change.key[0]
        )
          created.add(change.key[0]);
      }
    } catch (error) {
      await db.batch([
        { sql: "ROLLBACK TO sync_change" },
        { sql: "RELEASE sync_change" },
        deadLetter(change, error instanceof Error ? error.message : "failed"),
      ]);
    }
  }
  const [ms, counter] = parts(newest);
  await db.batch([
    ...purgeCleared,
    {
      sql: `UPDATE sync_meta SET cursor = ?, applying = 0,
      counter = CASE WHEN (?2, ?3) > (ms, counter) THEN ?3 ELSE counter END,
      ms = max(ms, ?2) WHERE id = 1`,
      params: [page.cursor, ms, counter],
    },
  ]);
  if (!staged) await mergeCreated(db, created);
  return visible;
}

/**
 * Changes an older version of the app pulled for a table it did not know yet (the
 * activity record, added after it) waited in sync_dead as "Unknown table"; the cursor went
 * past them. Once the table is known they apply like any pulled change: merging goes by
 * stamp, so applying them after newer changes leaves the newest value in place.
 */
export async function replayParked(db: Database) {
  const known = Object.keys(tables);
  const parked = await db.all<{ seq: number; payload: string }>(
    `SELECT seq, payload FROM sync_dead WHERE reason = 'Unknown table'
      AND table_name IN (${known.map(() => "?").join(", ")}) ORDER BY seq`,
    known,
  );
  if (!parked.length) return 0;
  const meta = await localInfo(db);
  if (meta.account === null) return 0;
  await db.batch([{ sql: "UPDATE sync_meta SET applying = 1 WHERE id = 1" }]);
  let applied = 0;
  for (const { seq, payload } of parked) {
    await db.batch([{ sql: "SAVEPOINT sync_change" }]);
    try {
      const change = JSON.parse(payload) as Change;
      if (!validChange(change, parts(change.stamp ?? "")[2], Infinity))
        throw new Error("Invalid change");
      await applyChange(db, meta, change);
      await db.batch([
        { sql: "DELETE FROM sync_dead WHERE seq = ?", params: [seq] },
        { sql: "RELEASE sync_change" },
      ]);
      applied++;
    } catch {
      await db.batch([
        { sql: "ROLLBACK TO sync_change" },
        { sql: "RELEASE sync_change" },
      ]);
    }
  }
  await db.batch([
    ...purgeCleared,
    { sql: "UPDATE sync_meta SET applying = 0 WHERE id = 1" },
  ]);
  return applied;
}

async function applyChange(
  db: Database,
  meta: Awaited<ReturnType<typeof localInfo>>,
  change: Change,
) {
  if (!Object.hasOwn(tables, change.table)) throw new Error("Unknown table");
  const key = JSON.stringify(change.key);
  const row = [change.table, key];
  const [previous] = await db.all<{ state: string }>(
    "SELECT state FROM sync_shadow WHERE table_name = ? AND row_key = ?",
    row,
  );
  const before: State = previous ? JSON.parse(previous.state) : {};
  const activityDeleted = change.table === "activity" && change.deleted != null;
  const after = merge(activityDeleted ? {} : before, change);
  await db.batch([
    {
      sql: `INSERT INTO sync_shadow (table_name, row_key, state) VALUES (?, ?, ?)
        ON CONFLICT (table_name, row_key) DO UPDATE SET state = excluded.state`,
      params: [...row, JSON.stringify(after)],
    },
    ...originOf(change, key),
    ...(activityDeleted
      ? [
          {
            sql: "DELETE FROM sync_outbox WHERE table_name = 'activity' AND row_key = ? AND payload->>'deleted' IS NULL",
            params: [key],
          },
          {
            sql: "DELETE FROM activity_draft WHERE id = ?",
            params: change.key,
          },
        ]
      : []),
  ]);
  // Our own edit coming back while it still waits in the outbox is already visible,
  // including if it physically removed a row. One that no longer waits there (sent
  // under an earlier sign-in) is written like any other.
  let acknowledged = false;
  if (parts(change.stamp)[2] === meta.device) {
    const [waiting] = await db.all<{ n: number }>(
      `SELECT count(*) AS n FROM sync_outbox WHERE table_name = ? AND row_key = ?
        AND payload->>'stamp' = ?`,
      [...row, change.stamp],
    );
    acknowledged = (waiting?.n ?? 0) > 0;
    if (acknowledged)
      await db.batch([
        {
          sql: `DELETE FROM sync_outbox WHERE table_name = ? AND row_key = ?
            AND payload->>'stamp' = ?`,
          params: [...row, change.stamp],
        },
      ]);
  }
  if (acknowledged) return false;
  const pending = await db.all<{ payload: string }>(
    "SELECT payload FROM sync_outbox WHERE table_name = ? AND row_key = ? ORDER BY seq",
    row,
  );
  const visibleState = pending.reduce(
    (state, { payload }) => merge(state, JSON.parse(payload)),
    after,
  );
  // An exact ID is shared even if similar times are being kept separately.
  // Record it before the account row can move the solve to another session.
  if (
    !meta.attached &&
    change.table === "solve" &&
    change.create &&
    pending.length
  )
    await db.batch([
      {
        sql: `INSERT OR IGNORE INTO sync_merge_dupe (account_id, local_id)
        SELECT s.id, s.id FROM solve s JOIN session v ON v.id = s.session_id
        WHERE s.id = ? AND s.deleted_at IS NULL AND v.deleted_at IS NULL`,
        params: change.key,
      },
    ]);
  await writeRow(db, change, visibleState);
  return true;
}

/** Match once, after edits and deletions from every staged page have landed. */
export async function mergeCreated(db: Database, created: ReadonlySet<string>) {
  if (!created.size) return;
  const comments: Statement[] = [];
  await db.batch([{ sql: "UPDATE sync_meta SET applying = 1 WHERE id = 1" }]);
  for (const target of created) {
    const duplicate = await duplicateOf(db, target);
    if (!duplicate) continue;
    await db.batch([
      {
        sql: "INSERT OR IGNORE INTO sync_merge_dupe (account_id, local_id) VALUES (?, ?)",
        params: [target, duplicate.id],
      },
      {
        sql: `UPDATE sync_outbox SET payload = json_set(payload, '$.fields.solve_id', ?)
        WHERE table_name = 'solve_repeat' AND payload->'fields'->>'solve_id' = ?`,
        params: [target, duplicate.id],
      },
      {
        sql: "UPDATE solve_repeat SET solve_id = ? WHERE solve_id = ?",
        params: [target, duplicate.id],
      },
      {
        sql: "DELETE FROM sync_outbox WHERE table_name = 'solve' AND row_key = json_array(?)",
        params: [duplicate.id],
      },
      {
        sql: "UPDATE solve SET turn_stream = (SELECT turn_stream FROM solve WHERE id = ?) WHERE id = ? AND turn_stream IS NULL",
        params: [duplicate.id, target],
      },
      { sql: "DELETE FROM solve WHERE id = ?", params: [duplicate.id] },

      // writeRow left the unique import hash with its local owner until now.
      ...(duplicate.restore_hash !== null
        ? [
            {
              sql: "UPDATE solve SET import_hash = ? WHERE id = ?",
              params: [duplicate.restore_hash, target],
            },
          ]
        : []),
    ]);
    if (duplicate.comment)
      comments.push({
        sql: "UPDATE solve SET comment = ? WHERE id = ? AND comment IS NULL AND deleted_at IS NULL",
        params: [duplicate.comment, target],
      });
  }
  await db.batch([
    { sql: "UPDATE sync_meta SET applying = 0 WHERE id = 1" },
    ...comments,
  ]);
}

/** The device that first sent a solve or session to the account: the stamp of its create. */
export function originOf(change: Change, key: string): Statement[] {
  if (
    !change.create ||
    (change.table !== "solve" && change.table !== "session")
  )
    return [];
  const [ms, , device] = parts(change.stamp);
  return [
    {
      sql: `INSERT INTO sync_origin (table_name, row_key, device, ms) VALUES (?, ?, ?, ?)
        ON CONFLICT (table_name, row_key) DO UPDATE SET device = excluded.device, ms = excluded.ms
        WHERE excluded.ms < sync_origin.ms`,
      params: [change.table, key, device, ms],
    },
  ];
}

const parents: {
  child: Table;
  column: string;
  parent: Table;
  keep?: true;
}[] = [
  { child: "session", column: "folder_id", parent: "folder", keep: true },
  { child: "solve", column: "session_id", parent: "session" },
  { child: "solve_repeat", column: "solve_id", parent: "solve" },
  { child: "import_session", column: "session_id", parent: "session" },
];

/**
 * A pulled row whose parent never arrived (removed for good on another device) would
 * stop every later page at COMMIT. A session keeps its place out of the folder; any
 * other orphan goes to sync_dead.
 */
export async function repairOrphans(db: Database) {
  await db.batch([{ sql: "UPDATE sync_meta SET applying = 1 WHERE id = 1" }]);
  for (const { child, column, parent, keep } of parents) {
    const orphan = `${column} IS NOT NULL AND ${column} NOT IN (SELECT id FROM ${parent})`;
    if (keep) {
      await db.batch([
        { sql: `UPDATE ${child} SET ${column} = NULL WHERE ${orphan}` },
      ]);
      continue;
    }
    const { keys, fields } = tables[child];
    const row = [...keys, ...fields]
      .flatMap((name) => [`'${name}'`, name])
      .join(", ");
    await db.batch([
      {
        sql: `INSERT INTO sync_dead (table_name, row_key, payload, reason, at)
          SELECT '${child}', json_array(${keys.join(", ")}), json_object(${row}), 'orphan', ?
          FROM ${child} WHERE ${orphan}`,
        params: [Date.now()],
      },
      { sql: `DELETE FROM ${child} WHERE ${orphan}` },
    ]);
  }
  await db.batch([{ sql: "UPDATE sync_meta SET applying = 0 WHERE id = 1" }]);
}

const cleared: Table[] = [
  "solve_repeat",
  "solve",
  "import_session",
  "session",
  "folder",
  "trainer_attempt",
  "trainer_case",
  "activity",
];

/** Signing in to another account without its history: this device's synced rows go. */
export async function startClean(db: Database, account: string) {
  const settings = await db.all<{ key: string; value: string }>(
    "SELECT key, value FROM setting",
  );
  const global = settings.find(({ key }) => key === "settings.global");
  const own = parseObject(global?.value);
  const kept: Record<string, unknown> = {};
  for (const name of deviceGlobalFields)
    if (Object.hasOwn(own, name)) kept[name] = own[name];
  const synced = settings
    .map(({ key }) => key)
    .filter((key) => !deviceSetting(key) && key !== "settings.global");
  await db.batch([
    { sql: "UPDATE sync_meta SET applying = 1 WHERE id = 1" },
    {
      sql: "UPDATE activity_control SET generation = generation + 1 WHERE id = 1",
    },
    { sql: "DELETE FROM activity_draft" },
    { sql: "DELETE FROM import_seen" },
    // A receipt on this connection belongs to the history being cleared.
    { sql: "DROP TABLE IF EXISTS temp.file_ticket" },
    ...cleared.map((table) => ({ sql: `DELETE FROM ${table}` })),
    ...synced.map((key) => ({
      sql: "DELETE FROM setting WHERE key = ?",
      params: [key],
    })),
    ...(global
      ? [
          {
            sql: "UPDATE setting SET value = ? WHERE key = 'settings.global'",
            params: [JSON.stringify(kept)],
          },
        ]
      : []),
    { sql: "DELETE FROM sync_stage" },
    { sql: "DELETE FROM sync_stage_meta" },
    { sql: "DELETE FROM sync_merge_dupe" },
    { sql: "DELETE FROM sync_dead" },
    { sql: "DELETE FROM sync_outbox" },
    { sql: "DELETE FROM sync_shadow" },
    { sql: "DELETE FROM sync_origin" },
    { sql: "DELETE FROM sync_origin_meta" },
    // Another history from here on: what still waits for the one before does not come in.
    {
      sql: "UPDATE sync_history SET name = lower(hex(randomblob(8))) WHERE id = 1",
    },
    {
      sql: "UPDATE sync_meta SET account = ?, cursor = 0, attached = 0, applying = 0 WHERE id = 1",
      params: [account],
    },
  ]);
}

export async function pruneStarter(db: Database) {
  const [starter] = await db.all<{ value: string }>(
    "SELECT value FROM setting WHERE key = 'session.generatedStarter'",
  );
  if (starter) {
    // If this device has never used its starter, open the account's first session.
    await db.batch([
      {
        sql: `DELETE FROM sync_outbox WHERE table_name = 'session' AND row_key = json_array(?)
        AND EXISTS (SELECT 1 FROM session WHERE id <> ? AND archived = 0 AND deleted_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM solve WHERE session_id = ?)
        AND NOT EXISTS (SELECT 1 FROM import_session WHERE session_id = ?)
        AND NOT EXISTS (SELECT 1 FROM setting WHERE key = 'settings.session.' || ?)
        AND NOT EXISTS (SELECT 1 FROM sync_shadow WHERE table_name = 'session' AND row_key = json_array(?))`,
        params: Array<Value>(6).fill(starter.value),
      },
      { sql: "UPDATE sync_meta SET applying = 1 WHERE id = 1" },
      {
        sql: "DELETE FROM session WHERE id = ? AND NOT EXISTS (SELECT 1 FROM sync_outbox WHERE table_name = 'session' AND row_key = json_array(?)) AND NOT EXISTS (SELECT 1 FROM sync_shadow WHERE table_name = 'session' AND row_key = json_array(?)) AND NOT EXISTS (SELECT 1 FROM solve WHERE session_id = ?) AND NOT EXISTS (SELECT 1 FROM import_session WHERE session_id = ?)",
        params: Array<Value>(5).fill(starter.value),
      },
      {
        sql: "DELETE FROM setting WHERE key = 'session.generatedStarter' AND NOT EXISTS (SELECT 1 FROM session WHERE id = ?)",
        params: [starter.value],
      },
    ]);
  }
  await db.batch([{ sql: "UPDATE sync_meta SET applying = 0 WHERE id = 1" }]);
}
