import { readComment, type SolveMark } from "@cubehaus/core";
import { activityRows } from "./activity";
import type { Db } from "./db";
import { countsForRecords } from "./records";
import { counted } from "./undone";

/**
 * What the day's goals are counted from (apps/web goals/). Nothing here is stored for the
 * goals: each read takes what the solves, the trainers' attempts, the cases being learnt
 * and the activity record already hold, over a span of time, through indexes that exist.
 * Spans are half open, [from, to), in epoch milliseconds; days are local calendar days.
 */
export function createGoalReader(db: Db) {
  return {
    /**
     * Live solves started in the span, oldest first: when, their puzzle, and how long
     * inspection ran (null without inspection).
     */
    async solves(from: number, to: number) {
      // Per session through the chronological index (deleted rows are not in it).
      return db.all<{ at: number; event: string; inspectionMs: number | null }>(
        `SELECT solve.started_at AS at, solve.event AS event,
            solve.inspection_ms AS inspectionMs FROM session
          JOIN solve INDEXED BY solve_by_session ON solve.session_id = session.id
            AND solve.deleted_at IS NULL AND solve.started_at >= ?1 AND solve.started_at < ?2
          ORDER BY solve.started_at, solve.id`,
        [from, to],
      );
    },
    /**
     * Live solves started in the span that carry a mark (what cost them time, kept on the
     * comment's last line), oldest first: for marksOn in @cubehaus/core. Those of a session
     * kept out of the records say nothing of how the person solves.
     */
    async marks(from: number, to: number) {
      const rows = await db.all<{ startedAt: number; comment: string }>(
        `SELECT solve.started_at AS startedAt, solve.comment AS comment FROM session
          JOIN solve INDEXED BY solve_by_session ON solve.session_id = session.id
            AND solve.deleted_at IS NULL AND solve.started_at >= ?1 AND solve.started_at < ?2
          WHERE solve.comment LIKE '%#%' AND ${countsForRecords}
          ORDER BY solve.started_at, solve.id`,
        [from, to],
      );
      return rows.flatMap(({ startedAt, comment }) => {
        const { mark } = readComment(comment);
        return mark ? [{ startedAt, mark: mark as SolveMark }] : [];
      });
    },
    /**
     * Trainer attempts in the span but the answers taken back, oldest first, with what says how each went; a Cross
     * attempt (`tr-cross`) with its `scramble` too, which keeps the lengths of the plan.
     */
    async attempts(from: number, to: number) {
      // The case index holds `at`: it is read whole (it is narrow) to find the rows.
      const rows = await db.all<{
        setId: string;
        caseId: string;
        mode: string;
        missed: number;
        grade: string;
        at: number;
        scramble: string | null;
      }>(
        `SELECT set_id AS setId, case_id AS caseId, mode, missed, grade, at,
            CASE WHEN set_id = 'tr-cross' THEN scramble END AS scramble FROM trainer_attempt
          WHERE rowid IN (SELECT rowid FROM trainer_attempt INDEXED BY trainer_attempt_by_case
            WHERE at >= ?1 AND at < ?2) AND ${counted}
          ORDER BY at, id`,
        [from, to],
      );
      return rows.map((row) => ({ ...row, missed: row.missed !== 0 }));
    },
    /**
     * Cases put into learning in the span and still in it. A 2×2 state learnt both as EG-2
     * and as Anti-CLL (`two-diag`, `two-anti`: the same id but for the set) is one case, the
     * one put in first.
     */
    async cases(from: number, to: number) {
      return db.all<{ setId: string; at: number }>(
        `SELECT set_id AS setId, added_at AS at FROM trainer_case
          WHERE removed_at IS NULL AND added_at >= ?1 AND added_at < ?2
            AND NOT (set_id IN ('two-diag', 'two-anti') AND EXISTS (
              SELECT 1 FROM trainer_case AS twin
              WHERE twin.set_id IN ('two-diag', 'two-anti')
                AND twin.set_id <> trainer_case.set_id
                AND substr(twin.case_id, 10) = substr(trainer_case.case_id, 10)
                AND twin.removed_at IS NULL
                AND (twin.added_at < trainer_case.added_at
                  OR (twin.added_at = trainer_case.added_at AND twin.set_id < trainer_case.set_id))))
          ORDER BY added_at, set_id, case_id`,
        [from, to],
      );
    },
    /** Active time of each day from one to another (both in), the stretch in progress too. */
    async active(fromDay: string, toDay: string) {
      return db.all<{ day: string; ms: number }>(
        `SELECT day, sum(active_ms) AS ms FROM (${activityRows})
          WHERE day >= ?1 AND day <= ?2 GROUP BY day ORDER BY day`,
        [fromDay, toDay],
      );
    },
    /**
     * Active time of each day by screen (section) and puzzle, from one day to another
     * (both in), the stretch in progress too: what a goal in minutes counts.
     */
    async screens(fromDay: string, toDay: string) {
      return db.all<{
        day: string;
        section: string;
        event: string | null;
        ms: number;
      }>(
        `SELECT day, section, event, sum(active_ms) AS ms FROM (${activityRows})
          WHERE day >= ?1 AND day <= ?2 GROUP BY day, section, event
          ORDER BY day, section, event`,
        [fromDay, toDay],
      );
    },
    /** Every setting whose key starts with `prefix`, by key. */
    async settings(prefix: string) {
      const end =
        prefix.slice(0, -1) +
        String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1);
      const rows = await db.all<{ key: string; value: string }>(
        "SELECT key, value FROM setting WHERE key >= ?1 AND key < ?2 ORDER BY key",
        [prefix, end],
      );
      return Object.fromEntries(rows.map((row) => [row.key, row.value]));
    },
  };
}

export type GoalReader = ReturnType<typeof createGoalReader>;
