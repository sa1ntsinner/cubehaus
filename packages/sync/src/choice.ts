/**
 * Choosing which devices' solves to keep. A first sign-in on a device with
 * solves of its own pulls the account's pages into `sync_stage` without applying them; the
 * person then ticks the devices to keep, and `commitStage` applies the pages, the merge's
 * dedupe and the choice in the caller's one transaction. Later, `devicePlan` and
 * `applyChoice` do the same for an attached device. Nothing here deletes a solve: what is
 * not kept goes to the 30-day trash, and the triggers carry that to the account.
 */
import {
  applyPage,
  type Database,
  localInfo,
  mergeCreated,
  originOf,
  type Statement,
  writeRow,
} from "./local";
import { type Change, type Page, tables } from "./schema";

/** The 30-day trash (packages/storage `trashMs`). */
const trashMs = 30 * 86_400_000;

/**
 * One source of solves. `device` is the sync device id; "" stands for solves whose first
 * device is unknown. `shared`: of `solves`, how many matched a solve of this device in a
 * first sign-in (the same solve, counted once). `trashed`: solves of this source in the
 * trash and not yet due, which ticking the source again brings back (later only).
 */
export type SourceCount = {
  device: string;
  solves: number;
  shared: number;
  trashed: number;
  first: number | null;
  last: number | null;
};

export type SourcePlan = {
  mode: "first" | "later";
  /** This device's sync id; in a first sign-in its source holds its own solves. */
  device: string;
  /** Both sides hold solves: the person chooses before anything is merged. */
  ask: boolean;
  sources: SourceCount[];
};

/** Devices whose solves go to the trash, and (later) devices whose trashed solves come back. */
export type SourceDecision = {
  keepSimilar?: boolean;
  drop: string[];
  restore?: string[];
};

export class SourceQuestion extends Error {
  constructor(readonly plan: SourcePlan) {
    super("sources");
  }
}

type Meta = { account: string; cursor: number };

async function stageMeta(db: Database): Promise<Meta | undefined> {
  const [meta] = await db.all<Meta>(
    "SELECT account, cursor FROM sync_stage_meta WHERE id = 1",
  );
  return meta;
}

/** Starts holding pages for `account`, or goes on where an interrupted pull stopped. */
export async function beginStage(db: Database, account: string) {
  const meta = await stageMeta(db);
  if (meta?.account === account) return meta.cursor;
  await db.batch([
    { sql: "DELETE FROM sync_stage" },
    {
      sql: `INSERT INTO sync_stage_meta (id, account, cursor) VALUES (1, ?, 0)
        ON CONFLICT (id) DO UPDATE SET account = excluded.account, cursor = 0`,
      params: [account],
    },
  ]);
  return 0;
}

export async function stagePage(db: Database, account: string, page: Page) {
  const meta = await stageMeta(db);
  if (meta?.account !== account || page.cursor <= meta.cursor) return false;
  await db.batch([
    ...(page.changes.length
      ? [
          {
            sql: "INSERT INTO sync_stage (cursor, changes) VALUES (?, ?)",
            params: [page.cursor, JSON.stringify(page.changes)],
          },
        ]
      : []),
    {
      sql: "UPDATE sync_stage_meta SET cursor = ? WHERE id = 1",
      params: [page.cursor],
    },
  ]);
  return true;
}

/** Cancel: the held pages go; this device's own history was never touched. */
export async function dropStage(db: Database) {
  await db.batch([
    { sql: "DELETE FROM sync_stage" },
    { sql: "DELETE FROM sync_stage_meta" },
  ]);
}

/** A live solve: neither it nor its session is in the trash. */
const rows = (me: string) => `
  SELECT s.id, s.started_at,
    (s.deleted_at IS NULL AND v.deleted_at IS NULL) AS live,
    coalesce(s.deleted_at, v.deleted_at) AS gone,
    CASE WHEN h.row_key IS NULL THEN ${quote(me)} ELSE coalesce(o.device, '') END AS device,
    EXISTS (SELECT 1 FROM sync_merge_dupe d WHERE d.account_id = s.id) AS shared,
    h.row_key IS NOT NULL AS synced
  FROM solve s JOIN session v ON v.id = s.session_id
  LEFT JOIN sync_shadow h ON h.table_name = 'solve' AND h.row_key = json_array(s.id)
  LEFT JOIN sync_origin o ON o.table_name = 'solve' AND o.row_key = json_array(s.id)`;

function quote(value: string) {
  return `'${value.replaceAll("'", "''")}'`;
}

async function counts(db: Database, me: string, now: number, synced: boolean) {
  return db.all<SourceCount>(
    `SELECT device, sum(live) AS solves, sum(live AND shared) AS shared,
      sum(NOT live AND gone > ?) AS trashed,
      min(CASE WHEN live THEN started_at END) AS first,
      max(CASE WHEN live THEN started_at END) AS last
    FROM (${rows(me)}) WHERE ${synced ? "synced" : "1"} GROUP BY device
    HAVING sum(live) > 0 OR sum(NOT live AND gone > ?) > 0
    ORDER BY device = ${quote(me)} DESC, max(started_at) DESC`,
    [now - trashMs, now - trashMs],
  );
}

/** An attached device: every source in the account, this device first. */
export async function devicePlan(
  db: Database,
  now = Date.now(),
): Promise<SourcePlan> {
  const { device } = await localInfo(db);
  return {
    mode: "later",
    device,
    ask: false,
    sources: await counts(db, device, now, false),
  };
}

/**
 * Applies the held pages, as a first sign-in did before (identical solves are one), then
 * the choice. With no decision it stops with `SourceQuestion` when both sides hold
 * solves, and the caller rolls the transaction back. Returns how many solves this device
 * brought, for the one line that says so.
 */
export async function commitStage(
  db: Database,
  account: string,
  decision: SourceDecision | null,
  /** The journal's snapshot statements, for history signed in under another account. */
  seed: readonly Statement[],
  now = Date.now(),
) {
  const stage = await stageMeta(db);
  if (stage?.account !== account) throw new Error("Nothing is staged");
  const meta = await localInfo(db);
  if (meta.account !== account) {
    // History signed in under another account is added to this one: snapshot it afresh.
    await db.batch([
      ...(meta.account === null
        ? []
        : [
            { sql: "DELETE FROM sync_outbox" },
            { sql: "DELETE FROM sync_shadow" },
            { sql: "DELETE FROM sync_origin" },
            { sql: "DELETE FROM sync_origin_meta" },
            ...seed,
          ]),
      {
        sql: "UPDATE sync_meta SET account = ?, cursor = 0, attached = 0 WHERE id = 1",
        params: [account],
      },
    ]);
  }
  await db.batch([{ sql: "DELETE FROM sync_merge_dupe" }]);
  const [local] = await db.all<{
    solves: number;
    first: number | null;
    last: number | null;
  }>(
    `SELECT count(*) AS solves, min(started_at) AS first, max(started_at) AS last
    FROM (${rows(meta.device)}) WHERE live AND NOT synced`,
  );
  const pages = await db.all<{ cursor: number; changes: string }>(
    "SELECT cursor, changes FROM sync_stage ORDER BY cursor",
  );
  const created = new Set<string>();
  for (const page of pages)
    await applyPage(
      db,
      account,
      {
        cursor: page.cursor,
        more: false,
        changes: JSON.parse(page.changes) as Change[],
      },
      !local?.solves || decision?.keepSimilar,
      created,
    );
  await mergeCreated(db, created);
  await db.batch([
    {
      sql: "UPDATE sync_meta SET cursor = max(cursor, ?) WHERE id = 1",
      params: [stage.cursor],
    },
  ]);
  await foldStarter(db);
  const remote = await counts(db, meta.device, now, true);
  const mine = local?.solves ?? 0;

  const plan: SourcePlan = {
    mode: "first",
    device: meta.device,
    ask: mine > 0 && remote.some((source) => source.solves > 0),
    sources: [
      {
        device: meta.device,
        solves: mine,
        shared: 0,
        trashed: 0,
        first: local?.first ?? null,
        last: local?.last ?? null,
      },
      ...remote
        .filter((source) => source.solves > 0)
        .map((source) => ({ ...source, trashed: 0 })),
    ],
  };
  if (!decision && plan.ask) throw new SourceQuestion(plan);
  if (decision) {
    const kept = plan.sources
      .map((source) => source.device)
      .filter((device) => !decision.drop.includes(device));
    // The account's settings win unless only this device is kept.
    const accountWins = !(kept.length === 1 && kept[0] === meta.device);
    await applyChoice(db, { drop: decision.drop }, now, accountWins);
  }
  await db.batch([
    { sql: "DELETE FROM sync_stage" },
    { sql: "DELETE FROM sync_stage_meta" },
    { sql: "DELETE FROM sync_merge_dupe" },
  ]);
  const [all] = await db.all<{ n: number }>(
    `SELECT count(*) AS n FROM solve s JOIN session v ON v.id = s.session_id
    WHERE s.deleted_at IS NULL AND v.deleted_at IS NULL`,
  );
  return { count: mine, total: all?.n ?? 0, plan };
}

/**
 * Drops and restores by source. A solve goes to the trash when every source it came from
 * is dropped (a solve both this device and a kept device had stays). A session whose live
 * solves all go, and which itself came from a dropped source, goes to the trash whole
 * (its solves hidden with it, restorable in one step); other solves go one by one.
 * Restoring brings back a source's trashed solves and the sessions and folders they need.
 */
export async function applyChoice(
  db: Database,
  decision: SourceDecision,
  now = Date.now(),
  accountWins = false,
) {
  const { device } = await localInfo(db);
  const drop = JSON.stringify(decision.drop);
  const restore = JSON.stringify(decision.restore ?? []);
  const keepMine = !decision.drop.includes(device);
  const cutoff = now - trashMs;
  const sessionDevice = `CASE WHEN h.row_key IS NULL THEN ${quote(device)} ELSE coalesce(o.device, '') END`;
  await db.batch([
    {
      sql: "CREATE TEMP TABLE IF NOT EXISTS choice_solve (id TEXT PRIMARY KEY, synced INTEGER NOT NULL)",
    },
    {
      sql: "CREATE TEMP TABLE IF NOT EXISTS choice_session (id TEXT PRIMARY KEY, synced INTEGER NOT NULL)",
    },
    { sql: "DELETE FROM choice_solve" },
    { sql: "DELETE FROM choice_session" },
    {
      sql: `INSERT INTO choice_solve (id, synced) SELECT id, synced FROM (${rows(device)})
        WHERE live AND device IN (SELECT value FROM json_each(?))
        AND NOT (shared AND ?)`,
      params: [drop, keepMine ? 1 : 0],
    },
    {
      sql: `INSERT INTO choice_session (id, synced)
        SELECT v.id, h.row_key IS NOT NULL FROM session v
        LEFT JOIN sync_shadow h ON h.table_name = 'session' AND h.row_key = json_array(v.id)
        LEFT JOIN sync_origin o ON o.table_name = 'session' AND o.row_key = json_array(v.id)
        WHERE v.deleted_at IS NULL
        AND ${sessionDevice} IN (SELECT value FROM json_each(?))
        AND EXISTS (SELECT 1 FROM solve s JOIN choice_solve c ON c.id = s.id WHERE s.session_id = v.id)
        AND NOT EXISTS (SELECT 1 FROM solve s WHERE s.session_id = v.id AND s.deleted_at IS NULL
          AND s.id NOT IN (SELECT id FROM choice_solve))`,
      params: [drop],
    },
    {
      sql: "DELETE FROM choice_solve WHERE id IN (SELECT s.id FROM solve s JOIN choice_session c ON c.id = s.session_id)",
    },
    // Through the triggers, so every device sees the same trash.
    { sql: "UPDATE sync_meta SET applying = 0 WHERE id = 1" },
    {
      sql: "UPDATE session SET deleted_at = ?, updated_at = ? WHERE id IN (SELECT id FROM choice_session)",
      params: [now, now],
    },
    {
      sql: "UPDATE solve SET deleted_at = ?, updated_at = ? WHERE id IN (SELECT id FROM choice_solve)",
      params: [now, now],
    },
    // A row the account never had goes up already in the trash, never as a live row.
    ...(["solve", "session"] as const).map((table) => ({
      sql: `UPDATE sync_outbox SET payload = json_set(payload, '$.deleted', ?)
        WHERE table_name = '${table}' AND payload->>'create' = 1
        AND row_key IN (SELECT json_array(id) FROM choice_${table} WHERE NOT synced)`,
      params: [now],
    })),
    // Restore: the source's solves in the trash and not yet due, with what holds them.
    { sql: "DELETE FROM choice_solve" },
    {
      sql: `INSERT INTO choice_solve (id, synced) SELECT id, synced FROM (${rows(device)})
        WHERE NOT live AND gone > ? AND device IN (SELECT value FROM json_each(?))`,
      params: [cutoff, restore],
    },
    {
      sql: `UPDATE folder SET deleted_at = NULL, updated_at = ? WHERE deleted_at > ? AND id IN (
        SELECT v.folder_id FROM session v JOIN solve s ON s.session_id = v.id
        JOIN choice_solve c ON c.id = s.id WHERE v.deleted_at IS NOT NULL)`,
      params: [now, cutoff],
    },
    {
      sql: `UPDATE session SET deleted_at = NULL, updated_at = ? WHERE deleted_at > ?
        AND id IN (SELECT s.session_id FROM solve s JOIN choice_solve c ON c.id = s.id)
        AND NOT EXISTS (SELECT 1 FROM setting WHERE key = 'merged.' || session.id)`,
      params: [now, cutoff],
    },
    {
      sql: `UPDATE solve SET deleted_at = NULL, updated_at = ? WHERE deleted_at > ?
        AND id IN (SELECT id FROM choice_solve)`,
      params: [now, cutoff],
    },
    { sql: "DELETE FROM choice_solve" },
    { sql: "DELETE FROM choice_session" },
  ]);
  if (accountWins) await accountSettings(db);
}

/** Where both sides set a setting, the account's value stays and this device's waits no more. */
async function accountSettings(db: Database) {
  const shared = await db.all<{ row_key: string; state: string }>(
    `SELECT h.row_key, h.state FROM sync_shadow h WHERE h.table_name = 'setting'
    AND EXISTS (SELECT 1 FROM sync_outbox o WHERE o.table_name = 'setting' AND o.row_key = h.row_key)`,
  );
  if (shared.length === 0) return;
  await db.batch([{ sql: "UPDATE sync_meta SET applying = 1 WHERE id = 1" }]);
  for (const { row_key, state } of shared) {
    await db.batch([
      {
        sql: "DELETE FROM sync_outbox WHERE table_name = 'setting' AND row_key = ?",
        params: [row_key],
      },
    ]);
    const key = JSON.parse(row_key) as string[];
    await writeRow(
      db,
      { table: "setting", key, stamp: "0:0:", fields: {} },
      JSON.parse(state),
    );
  }
  await db.batch([{ sql: "UPDATE sync_meta SET applying = 0 WHERE id = 1" }]);
}

/** Origins of pages pulled before this device kept them, read once from the account. */
export async function originsWanted(db: Database) {
  const [row] = await db.all<{ until: number }>(
    "SELECT until FROM sync_origin_meta WHERE id = 1",
  );
  return row?.until ?? 0;
}

export async function recordOrigins(db: Database, page: Page) {
  const until = await originsWanted(db);
  const statements = page.changes.flatMap((change) =>
    Object.hasOwn(tables, change.table)
      ? originOf(change, JSON.stringify(change.key))
      : [],
  );
  if (statements.length) await db.batch(statements);
  if (!page.more || page.cursor >= until)
    await db.batch([{ sql: "DELETE FROM sync_origin_meta" }]);
}

/** The key an empty list gives its first session: every device's starter stands there. */
const starterOrder = "a0";
const starterKey = "session.generatedStarter";
/**
 * Whether a session was kept out of the records (storage's records.ts writes the row).
 * Two sessions that differ in it are never folded into one: solves would begin to count,
 * or stop, with nobody told.
 */
const keptOut = (session: string) =>
  `EXISTS (SELECT 1 FROM setting r WHERE r.key = 'session.records.' || ${session} AND r.value = 'off')`;

/**
 * A first sign-in: the session the app made on this device by itself (still under the
 * name it was given) joins the account's live session of the same name and puzzle, the
 * first by order then id. Its solves move there and it never reaches the account, so a
 * person who timed on two devices has one `3×3`, not two.
 */
async function foldStarter(db: Database) {
  const [starter] = await db.all<{ id: string; name: string; event: string }>(
    `SELECT v.id, v.name, v.event FROM setting t JOIN session v ON v.id = t.value
    WHERE t.key = ? AND v.deleted_at IS NULL AND v.archived = 0
    AND NOT EXISTS (SELECT 1 FROM sync_shadow h WHERE h.table_name = 'session'
      AND h.row_key = json_array(v.id))`,
    [starterKey],
  );
  if (!starter) return;
  const [target] = await db.all<{ id: string }>(
    `SELECT v.id FROM session v JOIN sync_shadow h ON h.table_name = 'session'
      AND h.row_key = json_array(v.id)
    WHERE v.deleted_at IS NULL AND v.archived = 0 AND v.event = ? AND v.name = ? AND v.id <> ?
      AND ${keptOut("v.id")} = ${keptOut("?")}
    ORDER BY v.order_key, v.id LIMIT 1`,
    [starter.event, starter.name, starter.id, starter.id],
  );
  if (!target) return;
  const from = starter.id;
  const to = target.id;
  // Its rows never left this device: rewrite them where they wait, add no new changes.
  await db.batch([
    { sql: "UPDATE sync_meta SET applying = 1 WHERE id = 1" },
    ...(["solve", "import_session"] as const).flatMap((table) => [
      {
        sql: `UPDATE sync_outbox SET payload = json_set(payload, '$.fields.session_id', ?)
          WHERE table_name = '${table}' AND payload->'fields'->>'session_id' = ?`,
        params: [to, from],
      },
      {
        sql: `UPDATE ${table} SET session_id = ? WHERE session_id = ?`,
        params: [to, from],
      },
    ]),
    {
      sql: "DELETE FROM sync_outbox WHERE table_name = 'session' AND row_key = json_array(?)",
      params: [from],
    },
    { sql: "DELETE FROM session WHERE id = ?", params: [from] },
    {
      sql: "UPDATE setting SET value = ? WHERE key IN ('session.current', 'session.previous') AND value = ?",
      params: [to, from],
    },
    { sql: "DELETE FROM setting WHERE key = ?", params: [starterKey] },
    { sql: "UPDATE sync_meta SET applying = 0 WHERE id = 1" },
  ]);
}

/**
 * Two devices that each made their starter before either synced leave two live sessions
 * of the same name and puzzle at the first place (`a0`). Every device folds them the same
 * way: into the one with the smallest id, solves moved, the others to the trash (kept out
 * of its list here). The edits go up like any other; two devices doing it agree.
 */
export async function foldTwins(db: Database, now = Date.now()) {
  const { account } = await localInfo(db);
  if (account === null) return false;
  const groups = await db.all<{ ids: string }>(
    `SELECT json_group_array(id) AS ids FROM (SELECT id, event, name, ${keptOut("session.id")} AS kept FROM session
      WHERE deleted_at IS NULL AND archived = 0 AND order_key = ? ORDER BY id)
    GROUP BY event, name, kept HAVING count(*) > 1`,
    [starterOrder],
  );
  for (const group of groups) {
    const [to, ...from] = JSON.parse(group.ids) as string[];
    if (!to) continue;
    const marks = from.map(() => "?").join(",");
    await db.batch([
      { sql: "UPDATE sync_meta SET applying = 0 WHERE id = 1" },
      {
        sql: `UPDATE solve SET session_id = ?, updated_at = ? WHERE session_id IN (${marks})`,
        params: [to, now, ...from],
      },
      {
        sql: `UPDATE import_session SET session_id = ? WHERE session_id IN (${marks})`,
        params: [to, ...from],
      },
      {
        sql: `UPDATE session SET deleted_at = ?, updated_at = ? WHERE id IN (${marks})`,
        params: [now, now, ...from],
      },
      ...from.map((id) => ({
        sql: `INSERT INTO setting (key, value, updated_at) VALUES (?, ?, ?)
          ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        params: [`merged.${id}`, to, now],
      })),
      {
        sql: `UPDATE setting SET value = ? WHERE key IN ('session.current', 'session.previous')
          AND value IN (${marks})`,
        params: [to, ...from],
      },
      {
        sql: `DELETE FROM setting WHERE key = ? AND value IN (${marks})`,
        params: [starterKey, ...from],
      },
    ]);
  }
  return groups.length > 0;
}
