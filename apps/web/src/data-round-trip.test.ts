import { readSplitParts } from "@cubehaus/core";
import {
  type Db,
  migrate,
  type SqlValue,
  type Statement,
  snapshot,
} from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { afterEach, expect, test } from "vitest";
import { createDbServices } from "./db/services";
import type { ImportFileResult } from "./import";

const open: Db[] = [];
afterEach(async () => {
  for (const db of open.splice(0)) await db.close();
});

async function empty(): Promise<Db> {
  const db = createNodeDb(":memory:");
  open.push(db);
  await migrate(db);
  return db;
}

/** A small seeded generator, so a failing history can be made again. */
function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    int: (low: number, high: number) =>
      low + Math.floor(next() * (high - low + 1)),
    pick: <T>(items: readonly T[]): T =>
      items[Math.floor(next() * items.length)] as T,
    chance: (p: number) => next() < p,
  };
}

const comments = [
  null,
  "хорошая сборка, F2L без пауз",
  'fast, "clean"\r\nsecond line',
  "🧊🔥 PB!",
  "a;b\tc",
  "  spaces kept  ",
  "=1+1",
];
const drills = ["easy-cross", "pll", "two-gen"];
const moves = ["R", "U", "F", "L", "D", "B"];

/**
 * A varied history: several puzzles (two sessions of one), +2 and +4, DNFs, comments in
 * Cyrillic, emoji, quotes, commas and line breaks, inspection times, named splits,
 * typed entries, Fewest Moves and Multi-Blind results, Square-1 scrambles with commas,
 * and solves in the trash.
 */
async function history(seed: number): Promise<Db> {
  const db = await empty();
  const r = random(seed);
  const sessions: [string, string, string][] = [
    ["s1", "3×3 Practice", "333"],
    ["s2", "Двушка 🧊", "222"],
    ["s3", 'OH "one, hand"', "333oh"],
    ["s4", "FMC", "333fm"],
    ["s5", "Multi", "333mbf"],
    ["s6", "Sq-1", "sq1"],
    ["s7", "3×3 Home", "333"],
  ];
  const statements: Statement[] = [];
  const insert = (table: string, row: Record<string, SqlValue>) =>
    statements.push({
      sql: `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.keys(
        row,
      )
        .map(() => "?")
        .join(", ")})`,
      params: Object.values(row),
    });
  // Session order is not the order of IDs or names.
  const order = ["a5", "a1", "a3", "a0", "a6", "a2", "a4"];
  for (const [i, [id, name, event]] of sessions.entries())
    insert("session", {
      id,
      name,
      event,
      order_key: order[i] ?? "a9",
      created_at: 1,
      updated_at: 1,
    });
  let at = 1_760_000_000_000 + r.int(0, 999);
  let n = 0;
  for (const [sessionId, , event] of sessions) {
    for (let i = r.int(4, 9); i > 0; i--) {
      at += r.int(1500, 90_000);
      const id = `x${String(n++).padStart(4, "0")}`;
      const timeMs = r.int(1_000, 180_000);
      const scramble =
        event === "sq1"
          ? `(1,0) / (${r.int(-5, 6)},${r.int(-5, 6)}) / (3,0)`
          : Array.from({ length: r.int(8, 20) }, () => r.pick(moves)).join(" ");
      const dnf = r.chance(0.15);
      const row: Record<string, SqlValue> = {
        id,
        session_id: sessionId,
        event,
        time_ms: event === "333fm" ? 0 : timeMs,
        plus2: event === "333fm" || dnf ? 0 : r.pick([0, 0, 0, 1, 2]),
        dnf: Number(dnf),
        scramble,
        started_at: at,
        inspection_ms: r.chance(0.5) ? r.int(1_000, 16_000) : null,
        comment: r.pick(comments),
        input: r.pick(["timer", "timer", "typed"]),
        updated_at: 1,
        deleted_at: r.chance(0.1) ? at + 1 : null,
      };
      // Some were timed on a drill's scramble.
      if (event === "333" && i % 3 === 0)
        row.import_extra = JSON.stringify({ v: 1, drill: r.pick(drills) });
      if (event === "333fm") {
        row.moves = r.int(20, 45);
        row.solution = "R U R' U' // ok, done\nU2 // AUF";
      }
      if (event === "333mbf") {
        row.cubes_attempted = r.int(2, 8);
        row.cubes_solved = r.int(0, Number(row.cubes_attempted));
      }
      if (event === "333oh") row.turn_stream = "1BAACAAADhE";
      if (event === "333" && r.chance(0.5)) {
        const first = r.int(0, timeMs);
        row.splits = JSON.stringify([
          { name: "Cross, F2L", durationMs: first },
          { name: "Последний слой", durationMs: timeMs - first },
        ]);
      }
      insert("solve", row);
    }
  }
  await db.batch(statements);
  return db;
}

type Tables = Record<string, Record<string, SqlValue>[]>;
const live = (rows: Record<string, SqlValue>[] = []) =>
  rows.filter((row) => row.deleted_at === null);

/**
 * What a person sees, per session in order: its name and puzzle, and each live solve
 * with the fields a format holds (`all` for the backup and the table; the time-and-date
 * fields alone, the date to the second, for csTimer's file).
 */
function view(tables: Tables, fields: "table" | "cstimer") {
  const sessions = live(tables.session).sort((a, b) =>
    String(a.order_key).localeCompare(String(b.order_key)),
  );
  return sessions.map((session) => ({
    name: session.name,
    event: session.event,
    solves: live(tables.solve)
      .filter((solve) => solve.session_id === session.id)
      .sort((a, b) => Number(a.started_at) - Number(b.started_at))
      .map((solve) => {
        const total = Number(solve.time_ms);
        const splits = readSplitParts(solve.splits, total);
        const base = {
          time_ms: solve.time_ms,
          plus2: solve.plus2,
          dnf: solve.dnf,
          scramble: solve.scramble,
          comment: solve.comment,
          drill: solve.import_extra
            ? (JSON.parse(String(solve.import_extra)).drill ?? null)
            : null,
        };
        if (fields === "cstimer")
          return {
            ...base,
            second: Math.floor(Number(solve.started_at) / 1000),
            // csTimer keeps where each part ends, not its name.
            parts: splits?.map(({ durationMs }) => durationMs) ?? null,
          };
        return {
          ...base,
          started_at: solve.started_at,
          inspection_ms: solve.inspection_ms,
          moves: solve.moves,
          solution: solve.solution,
          cubes_solved: solve.cubes_solved,
          cubes_attempted: solve.cubes_attempted,
          splits: splits ?? null,
          turn_stream: solve.turn_stream ?? null,
        };
      }),
  }));
}

function counts(result: ImportFileResult) {
  if ("formatError" in result) throw new Error(result.formatError);
  return { added: result.added, here: result.skipped };
}

test.each([1, 2, 3, 4, 5])(
  "every file the app writes comes back whole and only once (seed %i)",
  async (seed) => {
    const source = await history(seed);
    const from = createDbServices(source);
    const original = (await snapshot(source)).tables as Tables;
    const solves = live(original.solve).length;
    // One file a session, saved and imported in the list's order.
    const sessionIds = live(original.session)
      .sort((a, b) => String(a.order_key).localeCompare(String(b.order_key)))
      .map(({ id }) => String(id));
    const names = new Map(
      live(original.session).map(({ id, name }) => [id, String(name)]),
    );

    const files = {
      backup: [new File([await from.exportBackup()], "backup.json")],
      csv: [new File([(await from.exportFile("csv")).text], "all.csv")],
      cstimer: [new File([(await from.exportFile("cstimer")).text], "a.json")],
      csvSessions: await Promise.all(
        sessionIds.map(
          async (id) =>
            new File(
              [(await from.exportFile("csv", id)).text],
              `${names.get(id)}.csv`,
            ),
        ),
      ),
      cstimerSessions: await Promise.all(
        sessionIds.map(
          async (id) =>
            new File(
              [(await from.exportFile("cstimer", id)).text],
              `${names.get(id)}.json`,
            ),
        ),
      ),
    };

    // Every file, imported back where it was made, adds nothing.
    for (const [kind, list] of Object.entries(files))
      for (const file of list) {
        const preview = await from.previewImport(file);
        expect(preview, kind).not.toHaveProperty("formatError");
        expect(preview, kind).toMatchObject({ added: 0, created: 0 });
        expect(counts(await from.importFile(file)), kind).toMatchObject({
          added: 0,
        });
      }
    expect((await snapshot(source)).tables.solve).toEqual(original.solve);

    for (const [kind, list] of Object.entries(files)) {
      const db = await empty();
      const into = createDbServices(db);
      let added = 0;
      for (const file of list) {
        const preview = await into.previewImport(file);
        if ("formatError" in preview) throw new Error(preview.formatError);
        const result = counts(await into.importFile(file));
        expect(result.added, kind).toBe(preview.added);
        added += result.added;
      }
      expect(added, kind).toBe(solves);
      const tables = (await snapshot(db)).tables as Tables;
      if (kind === "backup") {
        // The backup is the whole history: every row of every table, typed entries,
        // tombstones and settings included.
        expect(tables.session).toEqual(original.session);
        expect(tables.solve).toEqual(original.solve);
      } else {
        const fields = kind.startsWith("csv") ? "table" : "cstimer";
        expect(view(tables, fields), kind).toEqual(view(original, fields));
      }
      // A second time, and every other file of the same history: nothing more.
      for (const [other, again] of Object.entries(files))
        for (const file of again)
          expect(
            counts(await into.importFile(file)).added,
            `${kind} then ${other}`,
          ).toBe(0);
      expect(
        live((await snapshot(db)).tables.solve as Tables["solve"]),
      ).toHaveLength(solves);
    }
  },
);

test("a restore counts solves and sessions, never settings rows", async () => {
  const source = await history(9);
  await source.batch([
    {
      sql: "INSERT INTO setting (key, value, updated_at) VALUES ('theme', '\"light\"', 1), ('lang', '\"ru\"', 1)",
    },
  ]);
  const from = createDbServices(source);
  const file = new File([await from.exportBackup()], "backup.json");
  const original = (await snapshot(source)).tables as Tables;
  const solves = live(original.solve).length;
  const into = createDbServices(await empty());
  expect(await into.previewImport(file)).toMatchObject({
    backup: true,
    solves,
    added: solves,
    created: 7,
  });
  expect(await into.importFile(file)).toEqual({
    backup: true,
    added: solves,
    skipped: 0,
    updated: 0,
    created: 7,
  });
  expect(await into.importFile(file)).toEqual({
    backup: true,
    added: 0,
    skipped: solves,
    updated: 0,
    created: 0,
  });
});

test("a failed import leaves the database as it was", async () => {
  const db = await history(11);
  const before = await snapshot(db);
  const services = createDbServices(db);
  // Another history: every solve in it is new here.
  const csv = (
    await createDbServices(await history(12)).exportFile("csv")
  ).text.replaceAll(",x0", ",y0");
  const batch = db.batch.bind(db);
  // The write fails halfway: the transaction takes all of it back.
  db.batch = async (statements) => {
    await batch([
      ...statements.slice(0, 3),
      { sql: "INSERT INTO nowhere VALUES (1)" },
    ]);
  };
  await expect(services.importFile(new File([csv], "x.csv"))).rejects.toThrow();
  db.batch = batch;
  expect((await snapshot(db)).tables).toEqual(before.tables);
});
