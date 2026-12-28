/**
 * Whether a session's solves count for records: a choice about the session (its menu,
 * "Counts for records"), on until it is turned off. It is a setting row of its own, so it
 * syncs and is backed up as every setting is, a reset of the settings leaves it, and an
 * app version that knows nothing of it cannot drop it while writing the session's others.
 *
 * Off, the session keeps its own series and bests; every read over several sessions, and
 * every read of the puzzle's bests, leaves its solves out.
 */
export const sessionRecordsPrefix = "session.records.";
export const sessionRecordsKey = (sessionId: string) =>
  `${sessionRecordsPrefix}${sessionId}`;
/** The value of a session kept out; any other counts. */
export const KEPT_OUT = "off";

/** The rows of `session` that count, for a WHERE. */
export const countsForRecords = `NOT EXISTS (SELECT 1 FROM setting
  WHERE setting.key = '${sessionRecordsPrefix}' || session.id AND setting.value = '${KEPT_OUT}')`;
