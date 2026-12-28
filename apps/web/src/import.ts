import {
  type EventId,
  eventInfo,
  hasTimePenalty,
  isCrossColour,
  isEventId,
  isSolveMark,
  packComment,
  readSplitParts,
} from "@cubehaus/core";
import {
  type CubeTimeOptions,
  eventOfScrType,
  hasTwistyBackupHeader,
  ImportFormatError,
  type ImportFormatProblem,
  type ImportIssue,
  type ImportResult,
  importHash,
  parseCsTimerData,
  parseCubeDeskData,
  parseCubeTimeCsv,
  parseTwistyBackup,
  readDelimited,
} from "@cubehaus/importers";
import type {
  ImportPlan,
  ImportPlanSolve,
  ImportReview,
  Store,
} from "@cubehaus/storage";

import { isPendingSolve } from "./db/pending";
import { parseTimerTable } from "./import-table";
import { eventNamed } from "./session-switch";

/** The puzzle a session's name speaks of; 3×3 when it speaks of none. */
export function puzzleOfName(name: string): EventId {
  return eventNamed(name) ?? eventOfScrType("333", name).id;
}

export type TimerImport = Omit<ImportResult, "source"> & {
  source: ImportResult["source"] | "prisma" | "csv" | "pending";
  /** The file has no session column: its one session is named after the file. */
  named?: "file";
  /** Solves with no date in the file, dated at the import in the file's order. */
  undated?: number;
};

/** The largest file the app reads: about ten times a 50,000-solve backup. */
export const maxImportBytes = 256 * 1024 * 1024;

type BackupImport = { source: "cubehaus"; document: Record<string, unknown> };

export type CubeTimeImport = {
  files: readonly File[];
  sessions: readonly Pick<CubeTimeOptions, "name" | "event">[];
  timeZone: string;
};

export type ImportInput = File | CubeTimeImport;

/** Row issues of a CubeTime CSV, one line each in the preview. */
export const csvIssueCodes = [
  "invalid-time",
  "invalid-date",
  "ambiguous-local-date",
  "nonexistent-local-date",
  "missing-dnf-time",
  "ambiguous-plus2",
] as const satisfies readonly ImportIssue["code"][];

export type CsvIssueCode = (typeof csvIssueCodes)[number];

/**
 * What a file is, read whole: a cubehaus backup, another timer's file, or a table or list
 * of times. A file of another timer in which not one solve reads has no times.
 */
export async function detectImport(
  file: File,
): Promise<TimerImport | BackupImport> {
  const result = await detectFormat(file);
  if (
    result.source !== "cubehaus" &&
    result.issues.some(({ row }) => row !== null) &&
    result.sessions.every(({ solves }) => solves.length === 0)
  )
    throw new ImportFormatError("no-times", "No solve could be read.");
  return result;
}

async function detectFormat(file: File): Promise<TimerImport | BackupImport> {
  if (file.size > maxImportBytes)
    throw new ImportFormatError("too-large", "The file is too large.");
  const text = (await file.text()).replace(/^\uFEFF/, "");
  if (!text.trim()) throw new ImportFormatError("empty", "The file is empty.");
  // Pictures, PDFs and other binary files: control characters a text never holds.
  const head = text.slice(0, 4096);
  for (let i = 0; i < head.length; i++) {
    const code = head.charCodeAt(i);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13 && code !== 12)
      throw unsupportedFile();
  }
  if (text.trimStart().startsWith("{")) {
    const parsed = parseTimerJson(text);
    if (parsed) return parsed;
  } else {
    if (hasTwistyBackupHeader(text)) {
      const [header, first] = text.split(/\r\n?|\n/, 2);
      if (!first || /^(?:"(?:[^"]|"")*"|[^",;]*);/.test(first))
        return parseTwistyBackup(text);
      try {
        const [, ...rows] = readDelimited(text, ",");
        const encoded = rows.map((row) =>
          row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(";"),
        );
        return parseTwistyBackup([header, ...encoded].join("\n"));
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        throw unsupportedFile();
      }
    }
    const name =
      file.name
        .replace(/\.[^.]+$/, "")
        .replace(/^CubeTime - /i, "")
        .trim() || eventInfo("333").label;
    const guessed = puzzleOfName(name);
    const event = eventInfo(guessed).kind === "time" ? guessed : "333";
    if (/^"?Time"?,"?Comment"?,"?Scramble"?,"?Date"?(?:[\r\n]|$)/.test(text)) {
      const result = parseCubeTimeCsv(text, {
        name,
        event,
        timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      const key = JSON.stringify([file.name, event]);
      for (const draft of result.sessions) {
        draft.key = key;
        draft.meta = { fileName: file.name };
      }
      for (const issue of result.issues) issue.sessionKey = key;
      return result;
    }
    const table = parseTimerTable(text, name, event);
    if (table) return table;
  }
  throw unsupportedFile();
}

function unsupportedFile() {
  return new ImportFormatError(
    "unsupported-shape",
    "No supported export shape was found.",
  );
}

export async function parseImport(input: ImportInput): Promise<TimerImport> {
  if (input instanceof File) {
    const result = await detectImport(input);
    if (result.source === "cubehaus") throw unsupportedFile();
    return result;
  }

  const { files, sessions, timeZone } = input;
  if (
    files.length === 0 ||
    files.length !== sessions.length ||
    new Set(files.map(({ name }) => name)).size !== files.length
  )
    throw new ImportFormatError(
      "cubetime-selection",
      "Select distinct CubeTime CSV filenames.",
    );

  const result: ImportResult = { source: "cubetime", sessions: [], issues: [] };
  for (const [index, file] of files.entries()) {
    const session = sessions[index];
    if (!session?.name.trim())
      throw new ImportFormatError(
        "cubetime-selection",
        "Each CubeTime file needs a session name.",
      );
    const parsed = parseCubeTimeCsv(await file.text(), {
      ...session,
      name: session.name.trim(),
      timeZone,
    });
    // A file can gain rows on the next export. Its name on disk is its source key.
    // Event corrections go into a distinct session, as the store links compatible events.
    const key = JSON.stringify([file.name, session.event]);
    for (const draft of parsed.sessions)
      result.sessions.push({ ...draft, key, meta: { fileName: file.name } });
    for (const issue of parsed.issues)
      result.issues.push({ ...issue, sessionKey: key });
    result.localDates = (result.localDates ?? 0) + (parsed.localDates ?? 0);
  }
  return result;
}

// A rescue file contains solves only. It must never replace a history or settings.
function parsePending(data: Record<string, unknown>): TimerImport {
  if (data.version !== 1 || !Array.isArray(data.solves) || !data.solves.length)
    throw unsupportedFile();
  const ids = new Set<string>();
  const groups = new Map<string, TimerImport["sessions"][number]>();
  for (const item of data.solves) {
    if (
      !isPendingSolve(item) ||
      !item.id.trim() ||
      ids.has(item.id) ||
      item.startedAt < 0 ||
      item.startedAt > 8640000000000000 ||
      [item.moves, item.cubesSolved, item.cubesAttempted].some(
        (v) => v != null && (!Number.isSafeInteger(v) || v < 0),
      ) ||
      (item.solution != null && typeof item.solution !== "string") ||
      (item.crossColour != null && !isCrossColour(item.crossColour)) ||
      (item.mark != null && !isSolveMark(item.mark)) ||
      (item.repeatOf !== undefined && typeof item.repeatOf !== "string") ||
      (item.splits !== undefined &&
        !readSplitParts(JSON.stringify(item.splits), item.timeMs))
    )
      throw unsupportedFile();
    ids.add(item.id);
    // Keep retries out of the primary session when their original is unavailable.
    const key = JSON.stringify([item.sessionId, item.event, !!item.repeatOf]);
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        name:
          "cubehaus · " +
          eventInfo(item.event).label +
          (item.repeatOf ? " ↻" : ""),
        event: item.event,
        solves: [],
      };
      groups.set(key, group);
    }
    const {
      id,
      timeMs,
      plus2,
      dnf,
      scramble,
      comment,
      startedAt,
      inspectionMs,
    } = item;
    group.solves.push({
      id,
      timeMs,
      plus2,
      dnf,
      scramble,
      comment: packComment(comment, item.mark ?? null),
      crossColour: item.crossColour ?? null,
      startedAt,
      inspectionMs,
      row: group.solves.length + 1,
      moves: item.moves ?? null,
      solution: item.solution ?? null,
      cubesSolved: item.cubesSolved ?? null,
      cubesAttempted: item.cubesAttempted ?? null,
      ...(item.turnStream ? { turnStream: item.turnStream } : {}),
      ...(item.splits ? { splits: item.splits } : {}),
      ...(item.drill ? { drill: item.drill } : {}),
    });
  }
  return { source: "pending", sessions: [...groups.values()], issues: [] };
}

function parseTimerJson(text: string): TimerImport | BackupImport | undefined {
  let data: Record<string, unknown>;
  try {
    // The caller has already checked for an opening object brace.
    data = JSON.parse(text);
  } catch {
    throw new ImportFormatError("json", "This file is not valid JSON.");
  }
  if (data.format === "cubehaus-pending") return parsePending(data);
  if (data.format === "cubehaus") return { source: "cubehaus", document: data };
  const sessionKeys = Object.keys(data).filter((key) =>
    /^session[0-9]+$/.test(key),
  );
  if (sessionKeys.some((key) => Array.isArray(data[key])))
    return parseCsTimerData(data);
  if (Object.hasOwn(data, "sessions") && Object.hasOwn(data, "solves"))
    return parseCubeDeskData(data);
  const { properties } = data;
  if (
    sessionKeys.length ||
    (properties !== null &&
      typeof properties === "object" &&
      Object.hasOwn(properties, "sessionData"))
  )
    return parseCsTimerData(data);
}

/** What a file holds and what importing it would add, read before anything is written. */
export interface ImportPreview {
  source: TimerImport["source"] | "cubehaus";
  sessions: {
    key: string;
    name: string;
    event: EventId;
    solves: number;
    /**
     * The session here it goes into (one an earlier import of the same source session
     * went into, or the one holding its solves), and how many of its solves are new
     * there; absent where it makes its own session.
     */
    into?: { name: string; added: number };
  }[];
  /** Solves in the file. */
  solves: number;
  /** Of them, the ones not here yet. */
  added: number;
  penalized: number;
  /** Sessions the import would create. */
  created: number;
  issues: ImportIssue[];
  /** CSV dates with no offset, read in the chosen time zone. */
  localDates: number;
  /** The file names no session: its solves go into one named after the file. */
  named?: string;
  /** Solves the file gives no date, dated at the import. */
  undated?: number;
  /** A cubehaus backup: restoring it also brings settings, folders and trash. */
  backup?: true;
  /** A backup's solves here already that it holds a newer edit of. */
  updated?: number;
}

export interface ImportSummary {
  undoToken?: string;
  /** Sessions in the file. */
  sessions: number;
  /** Sessions the import created. */
  created: number;
  added: number;
  skipped: number;
  penalized: number;
  issues: ImportIssue[];
  /** Where the file's first session went, to show when the open session is gone. */
  firstSession: string | null;
}

/** Why a file was not read, or a backup not restored; nothing was written. */
export type FileProblem =
  | ImportFormatProblem
  /** A backup from a newer cubehaus. */
  | "newer"
  /** A backup with solves whose session is in neither it nor here. */
  | "reference"
  /** A file that says it is a cubehaus backup but whose rows do not read. */
  | "damaged";

/** What a restored backup came to, counted as a person counts. */
export interface BackupSummary {
  backup: true;
  /** Live solves added. */
  added: number;
  /** Live solves here already. */
  skipped: number;
  /** Of those, the ones that took the backup's newer edit. */
  updated: number;
  /** Live sessions added. */
  created: number;
}

export type ImportFileResult =
  | ImportSummary
  | BackupSummary
  | { formatError: FileProblem };
export type ImportPreviewResult = ImportPreview | { formatError: FileProblem };

export function previewImport(
  result: TimerImport,
  review: ImportReview,
): ImportPreview {
  const sessions = result.sessions.map(({ key, name, event, solves }, i) => {
    const goes = review.sessions[i];
    return {
      key,
      name,
      event,
      solves: solves.length,
      ...(goes?.targetName != null
        ? { into: { name: goes.targetName, added: goes.added } }
        : {}),
    };
  });
  return {
    source: result.source,
    sessions,
    solves: sessions.reduce((sum, { solves }) => sum + solves, 0),
    added: review.added,
    penalized: review.penalized,
    created: review.sessions.filter(({ create }) => create).length,
    issues: result.issues,
    localDates: result.localDates ?? 0,
    ...(result.named && sessions[0] ? { named: sessions[0].name } : {}),
    ...(result.undated ? { undated: result.undated } : {}),
  };
}

/** A backup's live sessions in their order, each with its live solves counted. */
export function backupSessions(document: Record<string, unknown>) {
  const tables = (document.tables ?? {}) as Record<
    string,
    Record<string, unknown>[] | undefined
  >;
  const live = (row: Record<string, unknown>) =>
    row.deleted_at === null || row.deleted_at === undefined;
  const counts = new Map<unknown, number>();
  for (const solve of tables.solve ?? [])
    if (live(solve))
      counts.set(solve.session_id, (counts.get(solve.session_id) ?? 0) + 1);
  return (tables.session ?? [])
    .filter(live)
    .sort((a, b) =>
      String(a.order_key) < String(b.order_key)
        ? -1
        : String(a.order_key) > String(b.order_key)
          ? 1
          : 0,
    )
    .map((row) => ({
      key: String(row.id),
      name: String(row.name),
      event: (isEventId(String(row.event)) ? row.event : "333") as EventId,
      solves: counts.get(row.id) ?? 0,
    }));
}

/** The file read against the database: nothing is written. */
export async function reviewFile(
  store: Store,
  result: TimerImport,
): Promise<ImportPreview> {
  return previewImport(
    result,
    await store.reviewImport(await importPlan(result, store)),
  );
}

const hashSourceOf = (result: TimerImport, key: string) =>
  result.source === "cstimer"
    ? result.source
    : JSON.stringify([result.source, key]);

const HOUR = 3_600_000;
/** Every distance from UTC that a zone has: the whole hours, and the others. */
const zoneOffsets = [
  ...Array.from({ length: 27 }, (_, n) => n - 12),
  ...[
    -9.5, -3.5, -2.5, 3.5, 4.5, 5.5, 5.75, 6.5, 8.75, 9.5, 10.5, 12.75, 13.75,
  ],
].map((hours) => hours * HOUR);

/** One solve of the file whose date names no zone, still to be found or not. */
interface Local {
  solve: ImportPlanSolve;
  wall: number;
  written: string;
  /** What a version before called it, had it been read in a zone where it was `startedAt`. */
  before(startedAt: number): Promise<string>;
}

/**
 * Before dates without a zone were known as written, such a solve was known by its moment
 * in the zone it was read in. Those here are looked for over the whole file: first what is
 * known as written, then what was read in the zone of now, by the very name it had. What
 * was read in another zone kept the row's cells: the same date stands in them, letter for
 * letter, so an equal attempt an hour later is never taken for it. Each solve here answers
 * for one row only.
 */
async function underEarlierNames(
  store: Store,
  source: string,
  locals: readonly Local[],
): Promise<void> {
  if (!locals.length) return;
  let from = Number.POSITIVE_INFINITY;
  let to = Number.NEGATIVE_INFINITY;
  for (const { wall } of locals) {
    from = Math.min(from, wall);
    to = Math.max(to, wall);
  }
  const rows = await store.importedBetween(
    source,
    from - 14 * HOUR,
    to + 12 * HOUR,
  );
  const names = new Set(rows.map(({ hash }) => hash));
  let left = locals.filter(({ solve }) => !names.has(solve.importHash));
  const keyOf = (startedAt: number, timeMs: number, scramble: string | null) =>
    JSON.stringify([startedAt, timeMs, scramble]);
  const alike = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = keyOf(row.startedAt, row.timeMs, row.scramble);
    const list = alike.get(key);
    if (list) list.push(row);
    else alike.set(key, [row]);
  }
  const at = ({ solve }: Local, startedAt: number) =>
    alike.get(keyOf(startedAt, solve.timeMs, solve.scramble)) ?? [];
  const settle = ({ solve }: Local, name: string) => {
    solve.importHash = name;
    return names.delete(name);
  };

  const elsewhere: Local[] = [];
  for (const one of left) {
    const { startedAt } = one.solve;
    const same = at(one, startedAt);
    const name = same.length ? await one.before(startedAt) : "";
    if (names.has(name) && same.some(({ hash }) => hash === name))
      settle(one, name);
    else elsewhere.push(one);
  }

  left = [];
  const read: { wall: number; offset: number }[] = [];
  for (const one of elsewhere) {
    const cell = JSON.stringify(one.written);
    let found = false;
    for (const offset of zoneOffsets) {
      const same = at(one, one.wall - offset).filter(
        ({ hash, cells }) => names.has(hash) && cells?.includes(cell),
      );
      if (!same.length) continue;
      const name = await one.before(one.wall - offset);
      found = same.some(({ hash }) => hash === name) && settle(one, name);
      if (!found) continue;
      read.push({ wall: one.wall, offset });
      break;
    }
    if (!found) left.push(one);
  }

  // What the trash purged left only its name: known in the zone of now, and in the one
  // that the solve nearest to it in time was read in.
  if (!left.length) return;
  const purged = await store.purgedImports(
    source,
    left.map(({ solve }) => solve.importHash),
  );
  left = left.filter(({ solve }) => !purged.has(solve.importHash));
  read.sort((a, b) => a.wall - b.wall);
  const nearest = (wall: number) => {
    let low = 0;
    let high = read.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((read[middle]?.wall ?? 0) < wall) low = middle + 1;
      else high = middle;
    }
    const [under, over] = [read[low - 1], read[low]];
    if (!under || !over) return under ?? over;
    return wall - under.wall <= over.wall - wall ? under : over;
  };
  for (const zone of ["now", "then"]) {
    const old = await Promise.all(
      left.map((one) => {
        if (zone === "now") return one.before(one.solve.startedAt);
        const near = nearest(one.wall);
        return near ? one.before(one.wall - near.offset) : "";
      }),
    );
    const gone = await store.purgedImports(source, old);
    left = left.filter((one, i) => {
      const name = old[i] ?? "";
      if (!gone.delete(name)) return true;
      one.solve.importHash = name;
      return false;
    });
  }
}

/**
 * The parsed selection as one write. Hash occurrences across the whole csTimer file
 * to match earlier imports. Other sources count occurrences within each source session.
 */
export async function importPlan(
  result: TimerImport,
  /** Where to look up what a version before took from such a file, under its old name. */
  store?: Store,
): Promise<ImportPlan> {
  const occurrences = new Map<string, number>();
  const locals: Local[] = [];
  const sessions: ImportPlan["sessions"][number][] = [];
  for (const { key, name, event, solves, meta } of result.sessions) {
    const allowPlus2 = hasTimePenalty(event);
    const hashSource = hashSourceOf(result, key);
    const planned: ImportPlanSolve[] = [];
    for (const draft of solves) {
      // A solve with no date in the file is the same solve whenever it is imported.
      // One dated without a zone is the same solve in every zone: its date as written.
      const solve = draft.undated
        ? { ...draft, startedAt: 0 }
        : draft.localAt === undefined
          ? draft
          : { ...draft, startedAt: draft.localAt };
      const identity = JSON.stringify([
        hashSource,
        event,
        solve.timeMs,
        solve.plus2,
        solve.dnf,
        solve.startedAt,
        solve.scramble,
      ]);
      const occurrence = occurrences.get(identity) ?? 0;
      occurrences.set(identity, occurrence + 1);
      // What the row held that the solve's columns do not: kept to export it back.
      const extra: Record<string, unknown> = {};
      if (solve.phases && !solve.splits) extra.phases = solve.phases;
      if (solve.extra) extra.extra = solve.extra;
      if (solve.csv) extra.csv = solve.csv;
      if (solve.twisty) extra.twisty = solve.twisty;
      if (solve.cubedesk) extra.cubedesk = solve.cubedesk;
      if (!allowPlus2 && solve.plus2) extra.plus2 = solve.plus2;
      if (solve.drill) extra.drill = solve.drill;
      const written = solve !== draft && !draft.undated;
      const plan: ImportPlanSolve = {
        timeMs: solve.timeMs,
        ...(solve.turnStream ? { turnStream: solve.turnStream } : {}),
        ...(solve.splits ? { splits: solve.splits } : {}),
        plus2: allowPlus2 ? solve.plus2 : 0,
        dnf: solve.dnf,
        scramble: solve.scramble,
        comment: solve.comment,
        startedAt: draft.startedAt,
        inspectionMs: solve.inspectionMs ?? null,
        ...(solve.crossColour && { crossColour: solve.crossColour }),
        moves: solve.moves ?? null,
        solution: solve.solution ?? null,
        cubesSolved: solve.cubesSolved ?? null,
        cubesAttempted: solve.cubesAttempted ?? null,
        ...(solve.id ? { sourceId: solve.id } : {}),
        importHash:
          result.source === "pending" && solve.id
            ? solve.id
            : await importHash(
                // A name of its own kind: read as UTC, it is another moment's.
                written ? JSON.stringify([hashSource, "local"]) : hashSource,
                event,
                solve,
                occurrence,
              ),
        importExtra: Object.keys(extra).length
          ? JSON.stringify({ v: 1, ...extra })
          : null,
      };
      planned.push(plan);
      if (written)
        locals.push({
          solve: plan,
          wall: solve.startedAt,
          written: draft.writtenAt ?? "",
          before: (startedAt) =>
            importHash(hashSource, event, { ...draft, startedAt }, occurrence),
        });
    }
    sessions.push({
      sourceKey: key,
      name,
      event,
      meta: JSON.stringify(meta ?? {}),
      solves: planned,
    });
  }
  if (store) await underEarlierNames(store, result.source, locals);
  return {
    source: result.source,
    sessions,
    retireStarter: true,
    ...(result.source === "cstimer" ? { penaltiesFor: ["cubetime"] } : {}),
  };
}

const pending = new WeakMap<Store, Promise<ImportSummary>>();

export function runImport(
  store: Store,
  result: TimerImport,
): Promise<ImportSummary> {
  const previous = pending.get(store);
  const current = (
    previous ? previous.catch(() => {}) : Promise.resolve()
  ).then(() => writeImport(store, result));
  pending.set(store, current);
  const clear = () => {
    if (pending.get(store) === current) pending.delete(store);
  };
  void current.then(clear, clear);
  return current;
}

async function writeImport(
  store: Store,
  result: TimerImport,
): Promise<ImportSummary> {
  const counts = await store.importBatch(await importPlan(result, store));
  return {
    sessions: result.sessions.length,
    ...(counts.undoToken ? { undoToken: counts.undoToken } : {}),
    created: counts.sessions,
    added: counts.added,
    skipped: counts.skipped,
    penalized: counts.penalized,
    issues: result.issues,
    firstSession: counts.sessionIds.find((id) => id !== null) ?? null,
  };
}
