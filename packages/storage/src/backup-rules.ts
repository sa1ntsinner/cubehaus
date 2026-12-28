import { type EventId, eventInfo, isEventId } from "@cubehaus/core";
import { generateKeyBetween } from "fractional-indexing";
import type { SqlValue } from "./db";

/**
 * What a row of a backup may hold: the database's own checks, so a file that breaks one is
 * refused before it is offered and not half way through the write, and what the app cannot
 * open a history without (a puzzle it knows, a place in the list, a date).
 */
type Rule = (value: SqlValue) => boolean;

const text: Rule = (value) => typeof value === "string";
const whole: Rule = (value) => typeof value === "number";
const count: Rule = (value) => typeof value === "number" && value >= 0;
const flag: Rule = (value) => value === 0 || value === 1;
/** The span a date can name; past it every date the app writes throws. */
const date: Rule = (value) =>
  typeof value === "number" && Math.abs(value) <= 8.64e15;
const event: Rule = (value) => typeof value === "string" && isEventId(value);
const place: Rule = (value) => {
  try {
    return typeof value === "string" && generateKeyBetween(value, null) !== "";
  } catch {
    return false;
  }
};
const oneOf =
  (...values: string[]): Rule =>
  (value) =>
    typeof value === "string" && values.includes(value);
const maybe =
  (rule: Rule): Rule =>
  (value) =>
    value === null || rule(value);

const attempt: Record<string, Rule> = {
  id: text,
  time_ms: count,
  plus2: count,
  dnf: flag,
  started_at: date,
  inspection_ms: maybe(whole),
  comment: maybe(text),
  input: text,
  splits: maybe(text),
  turn_stream: maybe(text),
  updated_at: date,
  deleted_at: maybe(date),
};
const group: Record<string, Rule> = {
  id: text,
  name: text,
  order_key: place,
  created_at: date,
  updated_at: date,
  deleted_at: maybe(date),
};
const rules: Record<string, Record<string, Rule>> = {
  folder: { ...group, collapsed: whole },
  session: { ...group, event, archived: whole, folder_id: maybe(text) },
  solve: {
    ...attempt,
    session_id: text,
    event,
    scramble: text,
    import_source: maybe(text),
    import_hash: maybe(text),
    import_extra: maybe(text),
    moves: maybe(whole),
    solution: maybe(text),
    cubes_solved: maybe(whole),
    cubes_attempted: maybe(whole),
    cross_colour: maybe(
      oneOf("white", "yellow", "green", "blue", "red", "orange"),
    ),
  },
  solve_repeat: { ...attempt, solve_id: text },
  setting: { key: text, value: text, updated_at: date },
  import_session: {
    source: text,
    source_scope: text,
    source_key: text,
    session_id: text,
    source_meta: text,
    updated_at: date,
  },
  import_seen: { source: text, hash: text },
  trainer_case: {
    set_id: text,
    case_id: text,
    card: text,
    due_at: date,
    added_at: date,
    updated_at: date,
    removed_at: maybe(date),
  },
  trainer_attempt: {
    id: text,
    set_id: text,
    case_id: text,
    mode: oneOf("picture", "scramble"),
    auf: (value) => [0, 1, 2, 3].includes(value as number),
    scramble: maybe(text),
    recog_ms: maybe(count),
    exec_ms: count,
    missed: flag,
    grade: oneOf("again", "hard", "good", "easy"),
    at: date,
    updated_at: date,
    split: flag,
  },
};

/** The first column of the row that holds what the history cannot take, or null. */
export function badColumn(
  table: string,
  row: Readonly<Record<string, SqlValue>>,
): string | null {
  const known = rules[table];
  if (known)
    for (const [column, value] of Object.entries(row))
      if (known[column] && !known[column](value)) return column;
  return null;
}

type Row = Record<string, SqlValue>;

/**
 * Folders or sessions with what a bad page made of them put right, so that no solve is lost
 * for its session's sake: each gets a place after `last`, and a session without a puzzle
 * the one of its solves (`eventOf`). One that has nothing to go by is left out.
 */
export function mendGroups(
  table: "folder" | "session",
  broken: readonly Row[],
  last: string | null,
  now: number,
  eventOf: (id: string) => EventId | undefined = () => undefined,
): Row[] {
  let after = last;
  return broken.flatMap((was) => {
    const event = isEventId(String(was.event))
      ? (was.event as EventId)
      : eventOf(String(was.id));
    if (table === "session" && !event) return [];
    const plain: Row = {
      name: event ? eventInfo(event).name : "",
      collapsed: 0,
      archived: 0,
      folder_id: null,
      created_at: now,
      // Made up: any real row for the same session is the newer one.
      updated_at: 0,
      deleted_at: null,
      ...(event && { event }),
    };
    const row = { ...was };
    for (const [column, value] of Object.entries(was))
      if (column in plain && !rules[table]?.[column]?.(value))
        row[column] = plain[column] ?? null;
    row.order_key = after = generateKeyBetween(after, null);
    return badColumn(table, row) ? [] : [row];
  });
}
