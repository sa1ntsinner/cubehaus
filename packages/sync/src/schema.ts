import { type Edit, maxClockLead } from "./model";

export const tables = {
  folder: {
    keys: ["id"],
    fields: ["name", "order_key", "collapsed", "created_at"],
    tombstone: "deleted_at",
  },
  session: {
    keys: ["id"],
    fields: [
      "name",
      "event",
      "order_key",
      "archived",
      "created_at",
      "folder_id",
    ],
    tombstone: "deleted_at",
  },
  solve: {
    keys: ["id"],
    fields: [
      "session_id",
      "event",
      "time_ms",
      "plus2",
      "dnf",
      "scramble",
      "started_at",
      "inspection_ms",
      "comment",
      "input",
      "import_source",
      "import_hash",
      "moves",
      "solution",
      "cubes_solved",
      "cubes_attempted",
      "import_extra",
      "cross_colour",
      "splits",
    ],
    tombstone: "deleted_at",
  },
  solve_repeat: {
    keys: ["id"],
    fields: [
      "solve_id",
      "time_ms",
      "plus2",
      "dnf",
      "started_at",
      "inspection_ms",
      "comment",
      "input",
      "splits",
    ],
    tombstone: "deleted_at",
  },
  setting: { keys: ["key"], fields: ["value"], tombstone: null },
  trainer_case: {
    keys: ["set_id", "case_id"],
    fields: ["card", "due_at", "added_at"],
    tombstone: "removed_at",
  },
  trainer_attempt: {
    keys: ["id"],
    fields: [
      "set_id",
      "case_id",
      "mode",
      "auf",
      "scramble",
      "recog_ms",
      "exec_ms",
      "missed",
      "grade",
      "at",
      "split",
    ],
    tombstone: null,
  },
  activity: {
    keys: ["id"],
    fields: [
      "device",
      "section",
      "event",
      "day",
      "started_at",
      "ended_at",
      "active_ms",
      "counts",
    ],
    tombstone: null,
  },
  import_session: {
    keys: ["source", "source_scope", "source_key"],
    fields: ["session_id", "source_meta"],
    tombstone: null,
  },
} as const;

/** Column types as the device stores them: t text, i integer, ? nullable. */
type Kind = "t" | "t?" | "i" | "i?";
export const columnTypes: { [T in keyof typeof tables]: Record<string, Kind> } =
  {
    folder: { name: "t", order_key: "t", collapsed: "i", created_at: "i" },
    session: {
      name: "t",
      event: "t",
      order_key: "t",
      archived: "i",
      created_at: "i",
      folder_id: "t?",
    },
    solve: {
      session_id: "t",
      event: "t",
      time_ms: "i",
      plus2: "i",
      dnf: "i",
      scramble: "t",
      started_at: "i",
      inspection_ms: "i?",
      comment: "t?",
      input: "t",
      import_source: "t?",
      import_hash: "t?",
      moves: "i?",
      solution: "t?",
      cubes_solved: "i?",
      cubes_attempted: "i?",
      import_extra: "t?",
      cross_colour: "t?",
      splits: "t?",
    },
    solve_repeat: {
      solve_id: "t",
      time_ms: "i",
      plus2: "i",
      dnf: "i",
      started_at: "i",
      inspection_ms: "i?",
      comment: "t?",
      input: "t",
      splits: "t?",
    },
    setting: { value: "t" },
    trainer_case: { card: "t", due_at: "i", added_at: "i" },
    trainer_attempt: {
      set_id: "t",
      case_id: "t",
      mode: "t",
      auf: "i",
      scramble: "t?",
      recog_ms: "i?",
      exec_ms: "i",
      missed: "i",
      grade: "t",
      at: "i",
      split: "i",
    },
    activity: {
      device: "t?",
      section: "t",
      event: "t?",
      day: "t",
      started_at: "i",
      ended_at: "i",
      active_ms: "i",
      counts: "t",
    },
    import_session: { session_id: "t", source_meta: "t" },
  };
/** No single text value is larger than this; a row stays far below the request limit. */
export const maxText = 65536;

function validValue(kind: Kind | undefined, data: unknown) {
  if (kind === undefined) return false;
  if (data === null) return kind.endsWith("?");
  if (kind.startsWith("t"))
    return typeof data === "string" && data.length <= maxText;
  return typeof data === "number" && Number.isSafeInteger(data);
}

// Match the SQLite CHECK constraints for both complete rows and partial edits.
// Otherwise the server can acknowledge a change no device can apply.
function withinLimits(field: string, value: unknown) {
  switch (field) {
    case "time_ms":
    case "plus2":
    case "exec_ms":
    case "recog_ms":
      return value === null || (typeof value === "number" && value >= 0);
    case "dnf":
    case "missed":
    case "split":
      return value === 0 || value === 1;
    case "auf":
      return typeof value === "number" && value >= 0 && value <= 3;
    case "mode":
      return value === "picture" || value === "scramble";
    case "grade":
      return (
        value === "again" ||
        value === "hard" ||
        value === "good" ||
        value === "easy"
      );
    case "cross_colour":
      return (
        value === null ||
        value === "white" ||
        value === "yellow" ||
        value === "green" ||
        value === "blue" ||
        value === "red" ||
        value === "orange"
      );
    default:
      return true;
  }
}

export type Table = keyof typeof tables;
export const tableNames = Object.keys(tables) as Table[];
export type Change = Edit & { table: Table; key: string[]; create?: true };
export type Page = { cursor: number; more: boolean; changes: Change[] };

export const deviceKeys = [
  "keymap.v1",
  "view.sizes.v1",
  "theme.custom.v1",
  "session.current",
  "session.previous",
  "session.generatedStarter",
  "cubehaus.welcome",
  "cubehaus.gestures",
  "cubehaus.hardwareKeys",
  "cubehaus.settings.section",
  "cubehaus.theme",
  "cubehaus.theme.custom",
] as const;

/**
 * When the person deleted the whole activity record on every device: epoch milliseconds
 * as text, in a synced setting. No stretch that started before it is kept or taken in,
 * whatever order the changes arrive in, so a stretch another device was still growing
 * cannot come back through the field merge. Stretches started after it are kept. A
 * restored backup that holds older stretches moves the mark back to the oldest of them.
 */
export const activityClearedKey = "activity.clearedBefore";
/** The mark as SQL on a device's database: 0 when the record was never deleted. */
export const activityClearedSql = `coalesce((SELECT CAST(value AS INTEGER) FROM setting
  WHERE key = '${activityClearedKey}'), 0)`;

export const deviceGlobalFields = [
  "theme",
  "layout",
  "sizes",
  "startMode",
] as const;
export function deviceSetting(key: string) {
  return (
    (deviceKeys as readonly string[]).includes(key) ||
    key.startsWith("merged.") ||
    key.startsWith("test.")
  );
}

/**
 * An activity stretch (packages/core activity.ts) always travels whole, and its parts
 * agree: active time inside its span, a calendar day, small whole counts. Sections and
 * count names are checked by shape, not against today's list, so a later app version can
 * add one without older servers or devices refusing its rows.
 */
export function validActivityFields(fields: Record<string, unknown>) {
  if (
    !tables.activity.fields.every((name) =>
      validValue(columnTypes.activity[name], fields[name]),
    )
  )
    return false;
  const {
    section,
    started_at: start,
    ended_at: end,
    active_ms: duration,
    counts,
    day,
  } = fields;
  if (
    typeof section !== "string" ||
    !/^[a-z]{1,32}$/.test(section) ||
    typeof start !== "number" ||
    typeof end !== "number" ||
    typeof duration !== "number" ||
    start < 0 ||
    end < start ||
    duration < 0 ||
    duration > end - start ||
    typeof day !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    new Date(day).toJSON()?.slice(0, 10) !== day ||
    typeof counts !== "string" ||
    counts.length > 512
  )
    return false;
  try {
    const value: unknown = JSON.parse(counts);
    return (
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.entries(value).every(
        ([name, n]) =>
          /^[a-zA-Z]{1,32}$/.test(name) && Number.isSafeInteger(n) && n > 0,
      )
    );
  } catch {
    return false;
  }
}

function validSetting(key: string, fields: Change["fields"]) {
  if (deviceSetting(key)) return false;
  if (!Object.hasOwn(fields, "value")) return true;
  if (typeof fields.value !== "string") return false;
  if (key !== "settings.global") return true;
  try {
    const settings: unknown = JSON.parse(fields.value);
    return (
      settings !== null &&
      typeof settings === "object" &&
      !Array.isArray(settings) &&
      deviceGlobalFields.every((name) => !Object.hasOwn(settings, name))
    );
  } catch {
    return false;
  }
}

const changeKeys = [
  "table",
  "key",
  "stamp",
  "fields",
  "deleted",
  "create",
  "purge",
];

/** One change as a device may send it; `now` is the receiver's clock. */
export function validChange(
  value: unknown,
  device: string,
  now = Date.now(),
): value is Change {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const change = value as Change;
  if (typeof change.table !== "string" || !Object.hasOwn(tables, change.table))
    return false;
  const { keys, fields } = tables[change.table];
  const types: Record<string, Kind> = columnTypes[change.table];
  const deleted = change.deleted;
  return (
    Object.keys(change).every((name) => changeKeys.includes(name)) &&
    typeof change.stamp === "string" &&
    /^\d{1,15}:\d{1,12}:[a-f0-9-]{36}$/.test(change.stamp) &&
    change.stamp.endsWith(`:${device}`) &&
    Number(change.stamp.split(":")[0]) <= now + maxClockLead &&
    Array.isArray(change.key) &&
    change.key.length === keys.length &&
    change.key.every((key) => typeof key === "string" && key.length <= 2048) &&
    change.fields !== null &&
    typeof change.fields === "object" &&
    !Array.isArray(change.fields) &&
    Object.entries(change.fields).every(
      ([field, data]) =>
        Object.hasOwn(types, field) &&
        validValue(types[field], data) &&
        withinLimits(field, data),
    ) &&
    (change.table !== "activity" ||
      (deleted != null
        ? Object.keys(change.fields).length === 0
        : validActivityFields(change.fields))) &&
    (change.table !== "setting" ||
      validSetting(change.key[0] ?? "", change.fields)) &&
    (deleted === undefined ||
      deleted === null ||
      (Number.isSafeInteger(deleted) && deleted >= 0)) &&
    (change.purge === undefined ||
      (change.purge === true && typeof deleted === "number")) &&
    (change.create === undefined ||
      (change.create === true &&
        fields.every((field) => Object.hasOwn(change.fields, field))))
  );
}
