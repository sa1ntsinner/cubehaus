import {
  countedMs,
  type EventId,
  eventInfo,
  isEventId,
  readSplitParts,
  splitsFromCsTimer,
} from "@cubehaus/core";
import { drillKey } from "./cstimer";
import { eventOfScrType, scrTypeOf } from "./cstimer-events";

type Value = string | number | null | undefined;
type Row = Record<string, string | number | null>;

/** The native backup's tables (see @cubehaus/storage), read structurally. */
export interface ExportSource {
  tables: Record<string, Row[]>;
}

/**
 * Something a row holds that the target format cannot: `whole-seconds`, the date loses
 * its milliseconds; `not-in-format`, the field is left out.
 */
export interface ExportIssue {
  id: string;
  field: string;
  reason: "whole-seconds" | "not-in-format";
}

export interface ExportResult {
  text: string;
  issues: ExportIssue[];
}

interface Session {
  id: string;
  name: string;
  event: EventId;
  meta: Record<string, unknown> | undefined;
  solves: Row[];
}

function compare(a: Value, b: Value) {
  const x = String(a);
  const y = String(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

function json(text: Value): Record<string, unknown> | undefined {
  if (typeof text !== "string") return;
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === "object" && !Array.isArray(value))
      return value as Record<string, unknown>;
  } catch {
    return;
  }
}

/** The drill a solve's scramble was made for (`Solve.drill`), or none. */
function drillOf(row: Row): string | null {
  const drill = json(row.import_extra)?.drill;
  return typeof drill === "string" ? drill : null;
}

/** What to export: every live session, or one of them. */
export interface ExportOptions {
  sessionId?: string;
  /** Decimal places on show; the CSV's final_time is written at it (countedMs). */
  precision?: 2 | 3;
}

/** Live sessions in their order, each with its live solves by date. */
function sessions(source: ExportSource, options?: ExportOptions): Session[] {
  const meta = new Map<Value, Record<string, unknown> | undefined>();
  for (const row of source.tables.import_session ?? [])
    if (row.source === "cstimer" && !meta.has(row.session_id))
      meta.set(row.session_id, json(row.source_meta));
  const byId = new Map<Value, Session>();
  const list = (source.tables.session ?? [])
    .filter(
      (row) =>
        row.deleted_at === null &&
        (options?.sessionId === undefined || row.id === options.sessionId),
    )
    .sort((a, b) => compare(a.order_key, b.order_key) || compare(a.id, b.id))
    .map((row): Session => {
      const session: Session = {
        id: String(row.id),
        name: String(row.name),
        event: isEventId(String(row.event)) ? (row.event as EventId) : "333",
        meta: meta.get(row.id),
        solves: [],
      };
      byId.set(row.id, session);
      return session;
    });
  for (const row of source.tables.solve ?? [])
    if (row.deleted_at === null) byId.get(row.session_id)?.solves.push(row);
  for (const session of list)
    session.solves.sort(
      (a, b) =>
        Number(a.started_at) - Number(b.started_at) || compare(a.id, b.id),
    );
  return list;
}

/**
 * csTimer's backup file: `sessionN` arrays of `[[penalty, ms, …splits], scramble,
 * comment, epoch seconds, …]` and the session names and options as serialized JSON. A
 * session that came from csTimer keeps its own options and type; split times and extra
 * row items kept at import go back where they were.
 */
export function encodeCsTimer(
  source: ExportSource,
  options?: ExportOptions,
): ExportResult {
  const issues: ExportIssue[] = [];
  const file: Record<string, unknown> = {};
  const sessionData: Record<string, unknown> = {};
  const only = options?.sessionId !== undefined;
  sessions(source, options).forEach((session, index) => {
    const n = index + 1;
    const opt = session.meta?.opt;
    const options =
      opt && typeof opt === "object" && !Array.isArray(opt)
        ? (opt as Record<string, unknown>)
        : {};
    const original =
      typeof options.scrType === "string" ? options.scrType : undefined;
    // The original type when it still reads as this puzzle, else this puzzle's own.
    const scrType =
      original !== undefined &&
      eventOfScrType(original, session.name).id === session.event
        ? original
        : scrTypeOf(session.event);
    // csTimer's rows have no place for a drill: its name goes beside the session's.
    const drills = Object.fromEntries(
      session.solves.flatMap((row) => {
        const drill = drillOf(row);
        return drill
          ? [[drillKey(Number(row.started_at), Number(row.time_ms)), drill]]
          : [];
      }),
    );
    sessionData[n] = {
      name: session.name,
      opt: { ...options, scrType },
      cubehausEvent: session.event,
      // A file of one session numbers it 1 whichever it is: its own ID keeps it apart.
      ...(only ? { cubehausSession: session.id } : {}),
      ...(Object.keys(drills).length ? { cubehausDrills: drills } : {}),
    };
    file[`session${n}`] = session.solves.map((row) => {
      const id = String(row.id);
      const extra = json(row.import_extra);
      const startedAt = Number(row.started_at);
      if (startedAt % 1000 !== 0)
        issues.push({ id, field: "started_at", reason: "whole-seconds" });
      for (const field of [
        "inspection_ms",
        "moves",
        "solution",
        "cubes_solved",
        "cubes_attempted",
      ])
        if (row[field] !== null && row[field] !== undefined)
          issues.push({ id, field, reason: "not-in-format" });
      const plus2 =
        Number(row.plus2) ||
        (typeof extra?.plus2 === "number" ? extra.plus2 : 0);
      const splits = readSplitParts(row.splits, Number(row.time_ms));
      const ends: number[] = [];
      if (splits) {
        let elapsed = 0;
        for (const part of splits.slice(0, -1)) {
          elapsed += part.durationMs;
          ends.push(elapsed);
        }
        ends.reverse();
      }
      const timing = [
        Number(row.dnf) ? -1 : plus2 * 2000,
        Number(row.time_ms),
        ...(splits ? ends : Array.isArray(extra?.phases) ? extra.phases : []),
      ];
      return [
        timing,
        String(row.scramble),
        row.comment === null ? "" : String(row.comment),
        Math.floor(startedAt / 1000),
        ...(Array.isArray(extra?.extra) ? extra.extra : []),
      ];
    });
  });
  file.properties = { sessionData: JSON.stringify(sessionData) };
  return { text: JSON.stringify(file), issues };
}

export const csvHeadings = [
  "session_id",
  "session_name",
  "event",
  "id",
  "time_ms",
  "plus2",
  "dnf",
  "started_at_utc",
  "scramble",
  "comment",
  "inspection_ms",
  "moves",
  "solution",
  "cubes_solved",
  "cubes_attempted",
  "turn_stream",
  "splits",
  "drill",
  "final_time",
] as const;

/**
 * The result as a spreadsheet reads it: seconds with a point and the +2 applied, `DNF`
 * for a DNF, the move count for Fewest Moves. A time counts as the timer shows it
 * (countedMs at the precision on show), written with that many decimals.
 */
function finalTime(
  event: EventId,
  row: Row,
  precision: 2 | 3 = 2,
): string | null {
  if (Number(row.dnf)) return "DNF";
  const kind = eventInfo(event).kind;
  if (kind === "moves") return row.moves == null ? null : String(row.moves);
  const total = Number(row.time_ms) + 2000 * Number(row.plus2 ?? 0);
  if (!Number.isFinite(total)) return null;
  // Multi-Blind times are whole seconds at any length (9f2).
  if (kind === "multi") return String(Math.floor(total / 1000));
  return (countedMs(total, precision) / 1000).toFixed(precision);
}

/** RFC 4180: quoted when it holds a comma, a quote or a line break. */
function cell(value: Value): string {
  if (value === null) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * One row per live solve, UTF-8 with a byte order mark (Excel reads the file as UTF-8
 * only with one), CRLF lines, dates in RFC 3339 UTC with milliseconds and durations in
 * whole milliseconds. Named splits are a JSON array; the last column is the final result.
 */
export function encodeCsv(
  source: ExportSource,
  options?: ExportOptions,
): ExportResult {
  const issues: ExportIssue[] = [];
  const lines = [csvHeadings.join(",")];
  for (const session of sessions(source, options))
    for (const row of session.solves) {
      const total = Number(row.time_ms);
      const source = json(row.import_extra);
      const legacyParts = splitsFromCsTimer(total, source?.phases);
      const splits = readSplitParts(row.splits, total) ?? legacyParts;
      const written =
        source &&
        Object.keys(source).every(
          (key) =>
            key === "v" ||
            key === "drill" ||
            (key === "phases" && legacyParts !== undefined),
        );
      if (row.import_extra != null && !written)
        issues.push({
          id: String(row.id),
          field: "import_extra",
          reason: "not-in-format",
        });
      lines.push(
        [
          session.id,
          session.name,
          session.event,
          row.id ?? null,
          row.time_ms ?? null,
          row.plus2 ?? null,
          row.dnf ?? null,
          new Date(Number(row.started_at)).toISOString(),
          row.scramble ?? null,
          row.comment ?? null,
          row.inspection_ms ?? null,
          row.moves ?? null,
          row.solution ?? null,
          row.cubes_solved ?? null,
          row.cubes_attempted ?? null,
          row.turn_stream ?? null,
          splits ? JSON.stringify(splits) : null,
          drillOf(row),
          finalTime(session.event, row, options?.precision),
        ]
          .map(cell)
          .join(","),
      );
    }
  return { text: `\uFEFF${lines.join("\r\n")}\r\n`, issues };
}
