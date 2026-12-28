import {
  decodeTurns,
  type EventId,
  eventInfo,
  isEventId,
  parseTime,
  readSplitParts,
} from "@cubehaus/core";
import {
  eventOfScrType,
  ImportFormatError,
  LAST_DATE,
  readDelimited,
  type SolveDraft,
} from "@cubehaus/importers";
import type { TimerImport } from "./import";
import { eventNamed } from "./session-switch";

type Session = TimerImport["sessions"][number];

/**
 * A date cell as epoch milliseconds: epoch seconds or milliseconds, ISO 8601 (a date
 * alone is UTC, a time with no offset is local), `20261120`, or `20.11.2026 12:00`.
 */
function dateOf(value: string): number {
  if (/^\d{10}(?:\d{3})?$/.test(value))
    return Number(value) * (value.length === 10 ? 1000 : 1);
  const dotted =
    /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
      value,
    );
  if (dotted) {
    const [day, month, year, hour, minute, second] = dotted
      .slice(1)
      .map((part) => Number(part ?? 0));
    const at = new Date(
      year ?? 0,
      (month ?? 0) - 1,
      day ?? 0,
      hour ?? 0,
      minute ?? 0,
      second ?? 0,
    );
    return at.getDate() === day &&
      at.getMonth() === (month ?? 0) - 1 &&
      at.getHours() === hour &&
      at.getMinutes() === minute &&
      at.getSeconds() === second
      ? at.getTime()
      : Number.NaN;
  }
  const iso = value.replace(/^(\d{4})(\d{2})(\d{2})\b/, "$1-$2-$3");
  if (!/^\d{4}-\d{2}-\d{2}(?!\d)/.test(iso)) return Number.NaN;
  // Validate the written date before applying an offset that may change the day.
  const date = iso.slice(0, 10);
  if (new Date(date).toJSON()?.slice(0, 10) !== date) return Number.NaN;
  return Date.parse(iso);
}

/** A date that names no zone, as written and read as UTC; none for one that does. */
function wallOf(value: string): number | undefined {
  const parts =
    /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
      value,
    );
  if (parts) {
    const [day, month, year, hour, minute, second] = parts
      .slice(1)
      .map((part) => Number(part ?? 0)) as [number, ...number[]];
    return Date.UTC(year ?? 0, (month ?? 0) - 1, day, hour, minute, second);
  }
  const iso = value.replace(/^(\d{4})(\d{2})(\d{2})\b/, "$1-$2-$3");
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(iso))
    return;
  const wall = Date.parse(`${iso}Z`);
  return Number.isFinite(wall) ? wall : undefined;
}

const normalize = (label: string) =>
  label.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Header words for each column the reader knows, after `normalize`. */
const columns = {
  sessionId: /^sessionid$/,
  session: /^(session|sessionname|sessiontitle)$/,
  event: /^(event|eventid|puzzle)$/,
  id: /^(id|solveid)$/,
  timeMs: /^(timems|timemillis|timemilliseconds|timeinms)$/,
  time: /^(time|times|duration|solvetime|result|single)$/,
  final: /^(finaltime|final)$/,
  plus2: /^(plus2|plustwo)$/,
  dnf: /^dnf$/,
  penalty: /^(penalty|penalties)$/,
  date: /^(date|datems|datemillis|datetime|timestamp|startedat|startedatutc|start|starttime|startdate)$/,
  scramble: /^(scramble|scrambles|scramblesequence)$/,
  comment: /^(comment|comments|notes?)$/,
  inspection: /^inspectionms$/,
  moves: /^moves$/,
  cubesSolved: /^cubessolved$/,
  cubesAttempted: /^cubesattempted$/,
  splits: /^splits$/,
  turnStream: /^turnstream$/,
  drill: /^drill$/,
} as const;
type Column = keyof typeof columns;

/** A time cell: seconds (`12.34`, `12,34`, `1:02.34`), with `+`, `+2`, `DNF`, `DNF(12.34)`. */
function timeOf(
  cell: string,
): { timeMs: number; plus2: number; dnf: boolean } | undefined {
  const value = cell.trim();
  if (!value) return;
  // Integer seconds keep their unit: the typing shorthand would read 1234 as 12.34.
  const parsed = parseTime(
    value.replace(/^(?:dnf\(\s*)?\d+(?=\s*(?:$|\+|dnf|\)))/i, "$&.0"),
  );
  return "error" in parsed ? undefined : parsed;
}

/**
 * What a time looks like where nothing names the column: a fraction or minutes
 * (`12.34`, `12,34`, `1:02`), maybe with `+`/`+2`, or a DNF form. A bare number could be
 * anything, so only a heading makes it a time.
 */
const timeShape =
  /^(?:DNF|DNF\s*\(\s*\d[\d:.,]*\s*\)|\d+(?::\d{1,2}){0,2}[.,]\d{1,3}(?:\s*\+[24]?)?|\d+(?::\d{2}){1,2}(?:\s*\+[24]?)?|(?:\d+(?::\d{1,2}){0,2}[.,]\d{1,3})\s*DNF)$/i;

/** A penalty cell: `+2`, `+4`, `2`, `DNF`, `-1`, `1`/`true` (in a DNF column), or none. */
function penaltyOf(
  cell: string | undefined,
  column: "penalty" | "plus2" | "dnf",
) {
  const value = cell?.trim().toUpperCase() ?? "";
  if (column === "dnf")
    return { plus2: 0, dnf: /^(1|TRUE|YES|DNF)$/.test(value) };
  if (value === "+2" || value === "+4")
    return { plus2: Number(value) / 2, dnf: false };
  if (column === "plus2") {
    if (value === "TRUE" || value === "YES") return { plus2: 1, dnf: false };
    const n = Number(value);
    return {
      plus2: Number.isSafeInteger(n) && n > 0 ? n : 0,
      dnf: false,
    };
  }
  if (/^(DNF|-1)$/.test(value)) return { plus2: 0, dnf: true };
  if (value === "4") return { plus2: 2, dnf: false };
  if (value === "2" || value === "2000") return { plus2: 1, dnf: false };
  return { plus2: 0, dnf: false };
}

const integer = (cell: string | undefined) => {
  const value = cell?.trim() ?? "";
  return /^-?\d+$/.test(value) && Number.isSafeInteger(Number(value))
    ? Number(value)
    : null;
};

/** The puzzle a session name suggests, a timed one. */
function guessEvent(name: string, fallback: EventId): EventId {
  const guessed = eventNamed(name) ?? eventOfScrType("333", name).id;
  if (guessed !== "333")
    return eventInfo(guessed).kind === "time" ? guessed : fallback;
  return fallback === "333" || eventInfo(fallback).kind === "time"
    ? fallback
    : "333";
}

/**
 * A list of times, one solve a line: an optional number (`3.`), date, the time with its
 * penalty, then the scramble (`2026-11-20 12.34+ R U R'`). Lines that read are most of
 * them; the first may be a heading.
 */
function readList(lines: string[]) {
  const rows: {
    cells: string[];
    date?: string;
    time: string;
    scramble: string;
    row: number;
  }[] = [];
  const unread: number[] = [];
  const date = String.raw`\d{4}-\d{2}-\d{2}(?:[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?|\d{1,2}\.\d{1,2}\.\d{4}`;
  const line = new RegExp(
    String.raw`^(?:\d+[.)]\s+)?(?:(${date})\s+)?(\S+)(?:\s+(.*))?$`,
  );
  lines.forEach((text, index) => {
    const match = line.exec(text.trim());
    const time = match?.[2];
    if (
      !match ||
      time === undefined ||
      !timeShape.test(time) ||
      !timeOf(time)
    ) {
      if (index > 0 || /\d/.test(text)) unread.push(index + 1);
      return;
    }
    rows.push({
      cells: [text],
      ...(match[1] ? { date: match[1] } : {}),
      time,
      scramble: (match[3] ?? "").trim().replace(/^\((.*)\)$/, "$1"),
      row: index + 1,
    });
  });
  return { rows, unread };
}

/** Records split by the separator, quotes honoured where they are well formed. */
function records(text: string, separator: "," | ";" | "\t"): string[][] {
  let rows: string[][];
  try {
    rows = readDelimited(text, separator);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    rows = text.split(/\r\n?|\n/).map((row) => row.split(separator));
  }
  return rows.filter((row) => row.some((cell) => cell.trim()));
}

/**
 * Reads a table of solves (CSV, TSV, semicolons; with or without a heading, a date, a
 * session column) or a plain list of times. Sessions come in the order the file first
 * names them; a file with no session column is one session named `name`. A file with
 * no dates gets the import's time, a second apart in the file's order. Undefined when
 * the text is neither a table nor a list; `no-times` when it is one with no time in it.
 */
export function parseTimerTable(
  text: string,
  name: string,
  event: EventId,
  now = Date.now(),
): TimerImport | undefined {
  const body = text.replace(/^﻿/, "");
  const lines = body.split(/\r\n?|\n/).filter((line) => line.trim());
  const [first] = lines;
  if (!first) return;
  const separator = first.includes("\t")
    ? "\t"
    : first.includes(";")
      ? ";"
      : first.includes(",")
        ? ","
        : undefined;

  const ownKey = JSON.stringify([name, event]);
  const single = (source: TimerImport["source"]): [TimerImport, Session] => {
    const session: Session = { key: ownKey, name, event, solves: [] };
    return [{ source, sessions: [session], issues: [] }, session];
  };

  // One time a line, with no separator or only a decimal comma.
  const commaHeader =
    separator === "," &&
    records(first, ",")[0]?.some((cell) => {
      const word = normalize(cell);
      return (
        columns.time.test(word) ||
        columns.timeMs.test(word) ||
        columns.final.test(word) ||
        word === "solution"
      );
    });
  if (!separator || (!commaHeader && !/[\t;]/.test(body))) {
    const list = readList(lines);
    if (list.rows.length > 0 && list.rows.length >= list.unread.length) {
      const [result, session] = single("csv");
      const dated = list.rows.every(({ date }) => date !== undefined);
      fill(
        session,
        result,
        list.rows.map(({ cells, date, time, scramble, row }) => ({
          row,
          cells,
          time,
          date: dated ? date : undefined,
          scramble,
          keep: true,
        })),
        now,
      );
      for (const row of list.unread)
        result.issues.push({ sessionKey: ownKey, row, code: "invalid-row" });
      result.named = "file";
      return finish(result);
    }
    if (!separator) return;
  }

  const rows = records(body, separator);
  const header = rows[0]?.map(normalize) ?? [];
  const find = (column: Column) =>
    header.findIndex((word) => columns[column].test(word));
  const at = Object.fromEntries(
    (Object.keys(columns) as Column[]).map((column) => [column, find(column)]),
  ) as Record<Column, number>;
  // A time column named "solution" is Prisma's; beside a time it is FMC's solution.
  const prismaTime =
    at.time < 0 && at.timeMs < 0 ? header.indexOf("solution") : -1;
  if (prismaTime >= 0) at.time = prismaTime;
  const solution = prismaTime < 0 ? header.indexOf("solution") : -1;
  const headed = at.time >= 0 || at.timeMs >= 0 || at.final >= 0;

  if (!headed) {
    // Headless shapes another timer copies: Twisty's time;scramble;date, Prisma's six.
    const cells = rows[0] ?? [];
    const twisty =
      separator === ";" &&
      cells.length === 3 &&
      Number.isFinite(dateOf(cells[2] ?? "")) &&
      timeOf(cells[0] ?? "") !== undefined;
    const prisma =
      cells.length === 6 &&
      /^\d+$/.test(cells[0] ?? "") &&
      Number.isFinite(dateOf(cells[1] ?? "")) &&
      timeOf(cells[2] ?? "") !== undefined;
    let time = twisty ? 0 : prisma ? 2 : -1;
    let date = twisty ? 2 : prisma ? 1 : -1;
    let scramble = twisty ? 1 : prisma ? 5 : -1;
    const comment = prisma ? 4 : -1;
    const penalty = prisma ? 3 : -1;
    if (!twisty && !prisma) {
      // A table with no heading: the first cell that reads as a time, a date, and text.
      cells.forEach((cell, i) => {
        if (
          date < 0 &&
          /[-./]/.test(cell) &&
          Number.isFinite(dateOf(cell.trim()))
        )
          date = i;
        else if (
          time < 0 &&
          timeShape.test(cell.trim()) &&
          timeOf(cell) !== undefined
        )
          time = i;
        else if (
          scramble < 0 &&
          time >= 0 &&
          cell.trim() &&
          timeOf(cell) === undefined
        )
          scramble = i;
      });
      // A few cells a row, and a time in most rows: not any text with a number in it.
      if (
        time < 0 ||
        cells.length > 12 ||
        rows.filter((row) => timeShape.test(row[time]?.trim() ?? "")).length *
          2 <
          rows.length
      )
        return;
    }
    const [result, session] = single(
      twisty ? "twisty" : prisma ? "prisma" : "csv",
    );
    fill(
      session,
      result,
      rows.map((cells, i) => ({
        row: i + 1,
        cells,
        time: cells[time] ?? "",
        date: date >= 0 ? (cells[date] ?? "") : undefined,
        scramble: scramble >= 0 ? (cells[scramble] ?? "") : "",
        comment: comment >= 0 ? cells[comment] : undefined,
        penalty: penalty >= 0 ? cells[penalty] : undefined,
        keep: true,
      })),
      now,
    );
    if (!twisty && !prisma) result.named = "file";
    return finish(result);
  }

  const source: TimerImport["source"] =
    header[at.time] === "solution" ||
    header.includes("end") ||
    (header.includes("start") && header.includes("penalty"))
      ? "prisma"
      : "csv";
  // A file this app wrote: every column it holds comes back, and no copy of the row.
  const own =
    at.timeMs >= 0 &&
    at.plus2 >= 0 &&
    at.dnf >= 0 &&
    at.date >= 0 &&
    at.id >= 0;
  const result: TimerImport = { source, sessions: [], issues: [] };
  const byKey = new Map<string, { session: Session; rows: Row[] }>();
  rows.slice(1).forEach((cells, i) => {
    const sessionName =
      at.session >= 0 ? cells[at.session]?.trim() || name : name;
    const sessionId =
      at.sessionId >= 0 ? cells[at.sessionId]?.trim() : undefined;
    const named = cells[at.event]?.trim() ?? "";
    const sessionEvent =
      at.event >= 0 && isEventId(named)
        ? named
        : at.session >= 0
          ? guessEvent(sessionName, event)
          : event;
    const key =
      sessionId ||
      (at.session >= 0 ? JSON.stringify([sessionName, sessionEvent]) : ownKey);
    let group = byKey.get(key);
    if (!group) {
      group = {
        session: { key, name: sessionName, event: sessionEvent, solves: [] },
        rows: [],
      };
      byKey.set(key, group);
      result.sessions.push(group.session);
    }
    const raw =
      at.timeMs >= 0
        ? (cells[at.timeMs] ?? "")
        : at.time >= 0
          ? (cells[at.time] ?? "")
          : (cells[at.final] ?? "");
    const penalties = [
      at.penalty >= 0 ? penaltyOf(cells[at.penalty], "penalty") : undefined,
      at.plus2 >= 0 ? penaltyOf(cells[at.plus2], "plus2") : undefined,
      at.dnf >= 0 ? penaltyOf(cells[at.dnf], "dnf") : undefined,
    ];
    group.rows.push({
      row: i + 1,
      cells,
      time: raw,
      ms: at.timeMs >= 0,
      date: at.date >= 0 ? (cells[at.date] ?? "") : undefined,
      scramble: at.scramble >= 0 ? (cells[at.scramble] ?? "") : "",
      comment: at.comment >= 0 ? cells[at.comment] : undefined,
      plus2: Math.max(0, ...penalties.map((p) => p?.plus2 ?? 0)),
      dnf: penalties.some((p) => p?.dnf),
      keep: !own,
      ...(own
        ? {
            own: {
              id: cells[at.id]?.trim() || undefined,
              inspectionMs: integer(cells[at.inspection]),
              moves: integer(cells[at.moves]),
              solution: (solution >= 0 && cells[solution]) || null,
              cubesSolved: integer(cells[at.cubesSolved]),
              cubesAttempted: integer(cells[at.cubesAttempted]),
              turnStream: cells[at.turnStream],
              splits: at.splits >= 0 ? cells[at.splits] : undefined,
              drill: (at.drill >= 0 && cells[at.drill]?.trim()) || undefined,
            },
          }
        : {}),
    });
  });
  if (at.session < 0 && at.sessionId < 0) result.named = "file";
  for (const { session, rows } of byKey.values())
    fill(session, result, rows, now);
  return finish(result);
}

interface Row {
  row: number;
  cells?: string[];
  time: string;
  /** The time cell holds whole milliseconds. */
  ms?: boolean;
  /** Undefined: the file has no date column. */
  date?: string | undefined;
  scramble: string;
  comment?: string | undefined;
  penalty?: string | undefined;
  plus2?: number;
  dnf?: boolean;
  /** Keep the row's cells to write them back. */
  keep?: boolean;
  own?: {
    id: string | undefined;
    inspectionMs: number | null;
    moves: number | null;
    solution: string | null;
    cubesSolved: number | null;
    cubesAttempted: number | null;
    turnStream: string | undefined;
    splits: string | undefined;
    drill: string | undefined;
  };
}

/** The rows as solves of one session; a row that cannot be read becomes an issue. */
function fill(session: Session, result: TimerImport, rows: Row[], now: number) {
  const undated = rows.every(({ date }) => date === undefined);
  let previous = Number.NaN;
  let repeat = 0;
  rows.forEach((row, index) => {
    const value = row.time.trim();
    const timed = row.ms
      ? /^\d+$/.test(value) && Number.isSafeInteger(Number(value))
        ? { timeMs: Number(value), plus2: 0, dnf: false }
        : /^dnf$/i.test(value)
          ? { timeMs: 0, plus2: 0, dnf: true }
          : undefined
      : timeOf(value);
    const mark =
      row.penalty === undefined ? undefined : penaltyOf(row.penalty, "penalty");
    let startedAt = undated
      ? now - (rows.length - index) * 1000
      : dateOf(row.date?.trim() ?? "");
    // Equal dates (a day alone) keep the file's order a millisecond apart.
    if (!undated) {
      repeat = startedAt === previous ? repeat + 1 : 0;
      previous = startedAt;
      startedAt += repeat;
    }
    const plus2 = Math.max(timed?.plus2 ?? 0, row.plus2 ?? 0, mark?.plus2 ?? 0);
    if (
      !timed ||
      !Number.isSafeInteger(timed.timeMs + 2000 * plus2) ||
      !Number.isFinite(startedAt) ||
      startedAt > LAST_DATE
    ) {
      result.issues.push({
        sessionKey: session.key,
        row: row.row,
        code: "invalid-row",
      });
      return;
    }
    const solve: SolveDraft = {
      timeMs: timed.timeMs,
      plus2,
      dnf: timed.dnf || !!row.dnf || !!mark?.dnf,
      startedAt,
      scramble: row.scramble.trim(),
      comment: row.comment || null,
      row: row.row,
    };
    if (undated) solve.undated = true;
    const wall = undated ? undefined : wallOf(row.date?.trim() ?? "");
    if (wall !== undefined) {
      solve.localAt = wall + repeat;
      solve.writtenAt = row.date ?? "";
    }
    if (row.keep && row.cells) solve.csv = row.cells;
    if (row.own) {
      const { id, splits, turnStream, ...rest } = row.own;
      if (id) solve.id = id;
      Object.assign(solve, rest);
      const parts = readSplitParts(splits, timed.timeMs);
      if (turnStream && decodeTurns(turnStream)) solve.turnStream = turnStream;
      if (parts) solve.splits = parts;
    }
    session.solves.push(solve);
  });
  if (undated) result.undated = (result.undated ?? 0) + session.solves.length;
}

function finish(result: TimerImport): TimerImport {
  if (result.sessions.every(({ solves }) => solves.length === 0))
    throw new ImportFormatError(
      "no-times",
      "No time in the file could be read.",
    );
  return result;
}
