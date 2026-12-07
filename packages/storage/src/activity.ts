import type {
  ActivityCounts,
  ActivitySection,
  ActivityStretch,
} from "@cubehaus/core";
import { activityClearedKey, activityClearedSql } from "@cubehaus/sync";
import type { Db, Statement } from "./db";

/**
 * The activity record (packages/core activity.ts). Finished stretches live in `activity`,
 * which is backed up and synced. The stretch in progress is checkpointed every few seconds
 * to `activity_draft`, which is neither, so a tab that closes or crashes loses at most a
 * checkpoint and sync does not see a change every ten seconds; the next start moves a dead
 * tab's draft into `activity` (recover). A draft newer than its `activity` row wins on read.
 */
export const activityColumns = [
  "id",
  "device",
  "section",
  "event",
  "day",
  "started_at",
  "ended_at",
  "active_ms",
  "counts",
  "updated_at",
] as const;
const columns = activityColumns.join(", ");
// Drafts and finished rows are two versions of the same stretch. A checkpoint
// must sort after the previous version even when the wall clock goes backwards.
const marks = `${activityColumns
  .slice(0, -1)
  .map(() => "?")
  .join(", ")},
  max(?, coalesce((SELECT updated_at FROM activity WHERE id = ?), -1) + 1,
    coalesce((SELECT updated_at FROM activity_draft WHERE id = ?), -1) + 1)`;
const update = activityColumns
  .slice(1)
  .map((field) => `${field} = excluded.${field}`)
  .join(", ");

/** Every stretch, the one in progress included, as one row each. */
export const activityRows = `SELECT ${columns} FROM activity
  WHERE NOT EXISTS (SELECT 1 FROM activity_draft d WHERE d.id = activity.id AND d.updated_at > activity.updated_at)
  UNION ALL SELECT ${columns} FROM activity_draft d
  WHERE NOT EXISTS (SELECT 1 FROM activity a WHERE a.id = d.id AND a.updated_at >= d.updated_at)`;

type ActivityRow = {
  id: string;
  device: string | null;
  section: ActivitySection;
  event: string | null;
  day: string;
  started_at: number;
  ended_at: number;
  active_ms: number;
  counts: string;
};

export type StoredStretch = ActivityStretch & { device: string | null };

export function createActivityStore(db: Db, now = Date.now) {
  function values(row: ActivityStretch, device: string | null) {
    return [
      row.id,
      device,
      row.section,
      row.event,
      row.day,
      row.startedAt,
      row.endedAt,
      row.activeMs,
      JSON.stringify(row.counts),
      now(),
      row.id,
      row.id,
    ];
  }
  // Recording is on and the person did not clear the record since this write was made;
  // a row written before is still there (it was not deleted on another device meanwhile);
  // the stretch did not start before the record was deleted on any device.
  const allowed = `EXISTS (SELECT 1 FROM activity_control WHERE enabled = 1 AND generation = ?)
    AND (? = 0 OR EXISTS (SELECT 1 FROM activity WHERE id = ?)
      OR EXISTS (SELECT 1 FROM activity_draft WHERE id = ?))
    AND ? >= ${activityClearedSql}`;
  const guard = (row: ActivityStretch, generation: number, seen: boolean) => [
    generation,
    Number(seen),
    row.id,
    row.id,
    row.startedAt,
  ];
  const final = (
    row: ActivityStretch,
    device: string | null,
    generation: number,
    seen: boolean,
    writer: string,
  ): Statement[] => [
    {
      sql: `INSERT INTO activity (${columns}) SELECT ${marks} WHERE ${allowed}
        ON CONFLICT(id) DO UPDATE SET ${update} WHERE excluded.updated_at >= activity.updated_at`,
      params: [...values(row, device), ...guard(row, generation, seen)],
    },
    {
      sql: `DELETE FROM activity_draft WHERE id = ? AND writer = ?
        AND EXISTS (SELECT 1 FROM activity_control WHERE generation = ?)`,
      params: [row.id, writer, generation],
    },
  ];
  return {
    async state() {
      const [row] = await db.all<{ enabled: number; generation: number }>(
        "SELECT enabled, generation FROM activity_control WHERE id = 1",
      );
      return { enabled: row?.enabled === 1, generation: row?.generation ?? 0 };
    },
    /** The device id sync already gives this database, or null without sync. */
    async device() {
      const [sync] = await db.all(
        "SELECT 1 AS present FROM sqlite_schema WHERE name = 'sync_meta'",
      );
      if (!sync) return null;
      const [row] = await db.all<{ device: string }>(
        "SELECT device FROM sync_meta WHERE id = 1",
      );
      return row?.device ?? null;
    },
    /** Tabs that left a stretch in progress behind. */
    writers: () =>
      db.all<{ writer: string }>("SELECT DISTINCT writer FROM activity_draft"),
    /** A dead tab's stretch in progress becomes a finished one, at its last checkpoint. */
    recover: (writer: string) =>
      db.batch([
        {
          sql: `INSERT INTO activity (${columns}) SELECT ${columns} FROM activity_draft
          WHERE writer = ? AND started_at >= ${activityClearedSql}
          ON CONFLICT(id) DO UPDATE SET ${update} WHERE excluded.updated_at > activity.updated_at`,
          params: [writer],
        },
        {
          sql: "DELETE FROM activity_draft WHERE writer = ?",
          params: [writer],
        },
      ]),
    /**
     * Writes finished stretches and the one in progress. `seen` holds the ids written
     * before: such a row that is gone was deleted since, and is not brought back. `final`
     * writes the open stretch as finished too (the page is being hidden), so sync gets it
     * now; it may still grow after and is written again then.
     */
    write(
      writer: string,
      generation: number,
      device: string | null,
      closed: readonly ActivityStretch[],
      open: ActivityStretch | null,
      { seen = new Set<string>(), final: hidden = false } = {},
    ) {
      const statements: Statement[] = closed.flatMap((row) =>
        final(row, device, generation, seen.has(row.id), writer),
      );
      if (open && hidden)
        statements.push(
          ...final(open, device, generation, seen.has(open.id), writer),
        );
      else if (open)
        statements.push({
          sql: `INSERT INTO activity_draft (${columns}, writer) SELECT ${marks}, ? WHERE ${allowed}
          ON CONFLICT(id) DO UPDATE SET ${update} WHERE writer = excluded.writer`,
          params: [
            ...values(open, device),
            writer,
            ...guard(open, generation, seen.has(open.id)),
          ],
        });
      return statements.length ? db.batch(statements) : Promise.resolve();
    },
    /** Whether a stretch is still kept (as finished or in progress). */
    async exists(id: string) {
      const rows = await db.all(
        `SELECT 1 AS present FROM activity WHERE id = ?1
          UNION ALL SELECT 1 FROM activity_draft WHERE id = ?1`,
        [id],
      );
      return rows.length > 0;
    },
    enable: (enabled: boolean) =>
      db.batch([
        {
          // A tab can miss the whole off interval between two checkpoints.
          sql: `UPDATE activity_control
            SET enabled = ?1, generation = generation + (enabled = 1 AND ?1 = 0)
            WHERE id = 1`,
          params: [Number(enabled)],
        },
      ]),
    /**
     * Deletes the whole record; a write still on its way from before is dropped. The
     * moment is kept as a synced mark, so no device keeps or takes back a stretch that
     * started before it (schema.ts, activityClearedKey).
     */
    clear: (at = now()) =>
      db.batch([
        {
          sql: "UPDATE activity_control SET generation = generation + 1 WHERE id = 1",
        },
        {
          sql: `INSERT INTO setting (key, value, updated_at) VALUES (?1, ?2, ?3)
            ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          params: [activityClearedKey, String(at), at],
        },
        { sql: "DELETE FROM activity_draft" },
        { sql: "DELETE FROM activity" },
      ]),
    async read(): Promise<StoredStretch[]> {
      return (await db.all<ActivityRow>(activityRows)).map((row) => ({
        id: row.id,
        device: row.device,
        section: row.section,
        event: row.event,
        day: row.day,
        startedAt: row.started_at,
        endedAt: row.ended_at,
        activeMs: row.active_ms,
        counts: JSON.parse(row.counts) as ActivityCounts,
      }));
    },
  };
}

export type ActivityStore = ReturnType<typeof createActivityStore>;
