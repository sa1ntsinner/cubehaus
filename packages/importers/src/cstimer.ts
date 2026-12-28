import {
  type CrossColour,
  type EventId,
  isEventId,
  type SplitPart,
  splitsFromCsTimer,
} from "@cubehaus/core";
import { eventOfScrType } from "./cstimer-events";

export interface SolveDraft {
  timeMs: number;
  plus2: number;
  dnf: boolean;
  scramble: string;
  comment: string | null;
  startedAt: number;
  /** The row's position in its session in the file, counted from 1. */
  row: number;
  /**
   * csTimer's split times after the total, as in the file: for a multi-phase solve, the
   * time at which each earlier phase ended, latest first.
   */
  phases?: number[];
  turnStream?: string;
  splits?: readonly SplitPart[];
  /** Row items after the date that cubehaus does not read, kept unchanged. */
  extra?: unknown[];
  /** Original cells from a CubeTime CSV row. */
  csv?: string[];
  /** Original cells from a Twisty Timer backup row. */
  twisty?: string[];
  /** Original object from a CubeDesk solve. */
  cubedesk?: Record<string, unknown>;
  /** The solve's ID in a file this app wrote: finds it again when it is still here. */
  id?: string;
  /** The file gave no date: `startedAt` is the import's, so the identity leaves it out. */
  undated?: boolean;
  /**
   * The date as written, read as UTC, where the file names no zone: the solve is the same
   * one wherever the file is read, so its identity takes this and not `startedAt`.
   */
  localAt?: number;
  /** That date, letter for letter: what an earlier import kept of the row holds it too. */
  writtenAt?: string;
  inspectionMs?: number | null;
  crossColour?: CrossColour | null;
  /** The drill the scramble was made for, in a file this app wrote. */
  drill?: string;
  moves?: number | null;
  solution?: string | null;
  cubesSolved?: number | null;
  cubesAttempted?: number | null;
}

export interface SessionDraft {
  /** The session's key in the file, such as `session3`. */
  key: string;
  name: string;
  event: EventId;
  solves: SolveDraft[];
  /** The session's own entry in the file's session data, every field kept. */
  meta?: Record<string, unknown>;
}

/**
 * Something in the file that the import handles in a way the person should know about.
 * `unknown-event`: the session's scramble type is not a puzzle cubehaus knows, so it
 * becomes a 3×3 session (`value` holds the type, absent when the file names none).
 * `invalid-row`: a row that cannot be read and is left out.
 */
export interface ImportIssue {
  sessionKey: string;
  /** The row in the session, counted from 1, or null for the whole session. */
  row: number | null;
  code:
    | "unknown-event"
    | "invalid-row"
    | "missing-session"
    | "invalid-time"
    | "invalid-date"
    | "ambiguous-local-date"
    | "nonexistent-local-date"
    | "missing-dnf-time"
    | "ambiguous-plus2";
  /** The original event type or offending CSV cell, when known. */
  value?: string;
}

export interface ImportResult {
  source: "cstimer" | "cubetime" | "twisty" | "cubedesk";
  sessions: SessionDraft[];
  issues: ImportIssue[];
  /** CSV rows whose date had no offset and were read in the chosen time zone. */
  localDates?: number;
}

/** A file or selection the picker cannot use. */
export type ImportFormatProblem =
  | "json"
  | "object"
  | "sessions"
  | "cubetime-csv"
  | "cubetime-selection"
  | "twisty-backup"
  | "cubedesk"
  | "unsupported-shape"
  /** Nothing in it but white space. */
  | "empty"
  /** A table or list was found, but not one time in it could be read. */
  | "no-times"
  /** Over the size the app reads (`maxImportBytes`). */
  | "too-large";

export class ImportFormatError extends Error {
  constructor(
    readonly problem: ImportFormatProblem,
    message: string,
  ) {
    super(message);
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (value !== null && typeof value === "object" && !Array.isArray(value))
    return value as Record<string, unknown>;
}

function sessionMetadata(value: unknown) {
  if (typeof value !== "string") return record(value);
  try {
    return record(JSON.parse(value));
  } catch {
    return undefined;
  }
}

/** Newer csTimer keeps the type in `opt.scrType`, older versions beside the name. */
function scrambleType(meta: Record<string, unknown> | undefined) {
  const nested = record(meta?.opt)?.scrType;
  if (typeof nested === "string") return nested;
  return typeof meta?.scrType === "string" ? meta.scrType : undefined;
}

/** How a file for csTimer names a solve in the list of those made on a drill. */
export const drillKey = (startedAt: number, timeMs: number) =>
  `${Math.floor(startedAt / 1000)}:${timeMs}`;

/** The last moment a date can name. A clock that ran ahead wrote its solves so: they stay. */
export const LAST_DATE = 8.64e15;

function parseSolve(row: unknown, index: number): SolveDraft | undefined {
  if (!Array.isArray(row)) return;
  const [timing, scramble, comment, unixSeconds] = row;
  if (
    !Array.isArray(timing) ||
    timing.length < 2 ||
    typeof scramble !== "string" ||
    typeof comment !== "string" ||
    typeof unixSeconds !== "number"
  )
    return;

  const [penalty, timeMs, ...phases] = timing as unknown[];
  // Seconds; thirteen digits are milliseconds, as some tools write them.
  const startedAt =
    unixSeconds >= 1e12 ? Math.floor(unixSeconds) : unixSeconds * 1000;
  if (
    !Number.isSafeInteger(startedAt) ||
    startedAt <= 0 ||
    startedAt > LAST_DATE ||
    typeof timeMs !== "number" ||
    !Number.isSafeInteger(timeMs) ||
    timeMs < 0 ||
    typeof penalty !== "number" ||
    !Number.isSafeInteger(penalty) ||
    (penalty !== -1 && (penalty < 0 || penalty % 2000 !== 0)) ||
    !phases.every(
      (phase) => typeof phase === "number" && Number.isFinite(phase),
    )
  )
    return;

  const draft: SolveDraft = {
    timeMs,
    plus2: penalty === -1 ? 0 : penalty / 2000,
    dnf: penalty === -1,
    scramble,
    comment: comment === "" ? null : comment,
    startedAt,
    row: index + 1,
  };
  if (phases.length > 0) {
    const splits = splitsFromCsTimer(timeMs, phases);
    if (splits) draft.splits = splits;
    draft.phases = phases as number[];
  }
  if (row.length > 4) draft.extra = row.slice(4);
  return draft;
}

export function parseCsTimer(text: string): ImportResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ImportFormatError("json", "This file is not valid JSON.");
  }
  return parseCsTimerData(value);
}

export function parseCsTimerData(value: unknown): ImportResult {
  const data = record(value);
  if (!data)
    throw new ImportFormatError(
      "object",
      "A csTimer export must be a JSON object.",
    );

  const entries = Object.entries(data)
    .filter(
      (entry): entry is [string, unknown[]] =>
        /^session[0-9]+$/.test(entry[0]) && Array.isArray(entry[1]),
    )
    .sort(([a], [b]) => Number(a.slice(7)) - Number(b.slice(7)));
  if (entries.length === 0)
    throw new ImportFormatError(
      "sessions",
      "This file has no csTimer session arrays.",
    );

  const metadata = sessionMetadata(record(data.properties)?.sessionData);
  const issues: ImportIssue[] = [];
  const sessions = entries.map(([number, rows]): SessionDraft => {
    const meta = record(metadata?.[number.slice(7)]);
    // cubehaus names the session of a one-session file, numbered 1 whichever it was.
    const key =
      typeof meta?.cubehausSession === "string"
        ? `cubehaus:${meta.cubehausSession}`
        : number;
    const label = meta?.name;
    // csTimer names a new session by its number.
    const name =
      typeof label === "string" && label.trim() !== ""
        ? label.replace(/^CubeTime Export - /, "")
        : typeof label === "number" && Number.isFinite(label)
          ? String(label)
          : number;
    const scrType = scrambleType(meta);
    // A file this app wrote names the puzzle itself: a 3×3 session called OH is no OH one.
    // Only as long as csTimer's own type agrees: the session may have been changed there.
    const own = meta?.cubehausEvent;
    const event =
      typeof own === "string" &&
      isEventId(own) &&
      eventOfScrType(scrType, "").id === own
        ? { id: own, known: true }
        : eventOfScrType(scrType, name);
    if (!event.known)
      issues.push(
        scrType === undefined
          ? { sessionKey: key, row: null, code: "unknown-event" }
          : {
              sessionKey: key,
              row: null,
              code: "unknown-event",
              value: scrType,
            },
      );

    const solves: SolveDraft[] = [];
    const drills = record(meta?.cubehausDrills);
    rows.forEach((row, index) => {
      const solve = parseSolve(row, index);
      if (solve) {
        const drill = drills?.[drillKey(solve.startedAt, solve.timeMs)];
        if (typeof drill === "string") solve.drill = drill;
        solves.push(solve);
      } else
        issues.push({ sessionKey: key, row: index + 1, code: "invalid-row" });
    });
    const draft: SessionDraft = { key, name, event: event.id, solves };
    if (meta) {
      const { cubehausDrills: _, cubehausEvent: __, ...kept } = meta;
      draft.meta = kept;
    }
    return draft;
  });
  return { source: "cstimer", sessions, issues };
}
