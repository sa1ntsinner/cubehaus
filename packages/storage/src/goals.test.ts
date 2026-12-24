import { afterEach, beforeEach, expect, test } from "vitest";
import type { Db } from "./db";
import { createGoalReader } from "./goals";
import { migrate } from "./migrations";
import { createNodeDb } from "./node-db";

let db: Db;
beforeEach(async () => {
  db = createNodeDb(":memory:");
  await migrate(db);
  await db.batch([
    {
      sql: `INSERT INTO session (id, name, event, order_key, created_at, updated_at)
        VALUES ('a', 'Main', '333', 'a0', 1, 1), ('b', 'Big', '444', 'a1', 1, 1),
        ('gone', 'Gone', '333', 'a2', 1, 1)`,
    },
  ]);
});
afterEach(async () => {
  await db.close();
});

const solve = (
  id: string,
  session: string,
  event: string,
  at: number,
  extra = "",
) => ({
  sql: `INSERT INTO solve (id, session_id, event, time_ms, dnf, scramble, started_at,
    inspection_ms, input, updated_at, deleted_at)
    VALUES (?, ?, ?, 10000, ?, '', ?, ?, 'timer', 1, ?)`,
  params: [
    id,
    session,
    event,
    extra === "dnf" ? 1 : 0,
    at,
    extra === "inspected" ? 8_120 : null,
    extra === "deleted" ? 5 : null,
  ],
});

test("solves in a span: every live one with its puzzle and inspection, a DNF too, none deleted", async () => {
  await db.batch([
    solve("1", "a", "333", 100, "inspected"),
    solve("2", "a", "333", 200, "dnf"),
    solve("3", "b", "444", 250),
    solve("4", "a", "333", 300, "deleted"),
    solve("5", "a", "333", 400),
    solve("6", "a", "333", 99),
  ]);
  const reader = createGoalReader(db);
  expect(await reader.solves(100, 400)).toEqual([
    { at: 100, event: "333", inspectionMs: 8_120 },
    { at: 200, event: "333", inspectionMs: null },
    { at: 250, event: "444", inspectionMs: null },
  ]);
});

test("trainer attempts in a span, with what says whether each went right", async () => {
  const attempt = (id: string, set: string, at: number, missed = 0) => ({
    sql: `INSERT INTO trainer_attempt (id, set_id, case_id, mode, auf, scramble, exec_ms,
      missed, grade, at, updated_at) VALUES (?, ?, 'c', 'picture', 0, ?, 0, ?, ?, ?, 1)`,
    params: [
      id,
      set,
      set === "tr-cross" ? "R U F // 7 // 8 // 15 // 8" : "pll-x",
      missed,
      missed ? "again" : "good",
      at,
    ],
  });
  await db.batch([
    attempt("1", "pll", 50),
    attempt("2", "pll", 150, 1),
    attempt("3", "tr-cross", 160),
    attempt("4", "oll", 500),
  ]);
  expect(await createGoalReader(db).attempts(100, 500)).toEqual([
    {
      setId: "pll",
      caseId: "c",
      mode: "picture",
      missed: true,
      grade: "again",
      at: 150,
      scramble: null,
    },
    {
      setId: "tr-cross",
      caseId: "c",
      mode: "picture",
      missed: false,
      grade: "good",
      at: 160,
      // Cross keeps the lengths of its plan there; no other row's is read.
      scramble: "R U F // 7 // 8 // 15 // 8",
    },
  ]);
  // An answer taken back is no work done; given again it is.
  const undone = (value: string) => ({
    sql: `INSERT INTO setting (key, value, updated_at) VALUES ('trainer.undone.2', ?, 1)
      ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    params: [value],
  });
  await db.batch([undone("1")]);
  expect(
    (await createGoalReader(db).attempts(100, 500)).map((each) => each.setId),
  ).toEqual(["tr-cross"]);
  await db.batch([undone("0")]);
  expect(await createGoalReader(db).attempts(100, 500)).toHaveLength(2);
});

test("cases added to learning in a span, not those taken out again", async () => {
  await db.batch([
    {
      sql: `INSERT INTO trainer_case (set_id, case_id, card, due_at, added_at, updated_at,
        removed_at) VALUES ('pll', 'Aa', '{}', 0, 120, 1, NULL),
        ('pll', 'Ab', '{}', 0, 130, 1, 140), ('oll', '1', '{}', 0, 10, 1, NULL)`,
    },
  ]);
  expect(await createGoalReader(db).cases(100, 200)).toEqual([
    { setId: "pll", at: 120 },
  ]);
});

test("a 2×2 state learnt as EG-2 and as Anti-CLL counts once, when it was put in first", async () => {
  await db.batch([
    {
      sql: `INSERT INTO trainer_case (set_id, case_id, card, due_at, added_at, updated_at,
        removed_at) VALUES ('two-diag', 'two-diag-1', '{}', 0, 50, 1, NULL),
        ('two-anti', 'two-anti-1', '{}', 0, 120, 1, NULL),
        ('two-anti', 'two-anti-2', '{}', 0, 130, 1, NULL),
        ('two-diag', 'two-diag-2', '{}', 0, 140, 1, NULL),
        ('two-anti', 'two-anti-3', '{}', 0, 150, 1, NULL),
        ('two-diag', 'two-diag-3', '{}', 0, 100, 1, 145)`,
    },
  ]);
  expect(await createGoalReader(db).cases(100, 200)).toEqual([
    { setId: "two-anti", at: 130 },
    { setId: "two-anti", at: 150 },
  ]);
});

test("active time by day, and by screen, a stretch in progress counted once at its newest", async () => {
  await db.batch([
    {
      sql: `INSERT INTO activity (id, device, section, event, day, started_at, ended_at,
        active_ms, counts, updated_at) VALUES
        ('x', NULL, 'timer', '333', '2026-12-07', 0, 100000, 60000, '{}', 1),
        ('y', NULL, 'cross', NULL, '2026-12-08', 0, 100000, 30000, '{}', 1),
        ('z', NULL, 'timer', '333', '2026-12-08', 0, 100000, 1000, '{}', 1),
        ('old', NULL, 'timer', '333', '2026-12-01', 0, 100000, 5000, '{}', 1)`,
    },
    {
      sql: `INSERT INTO activity_draft (id, writer, device, section, event, day, started_at,
        ended_at, active_ms, counts, updated_at) VALUES
        ('z', 'tab', NULL, 'timer', '333', '2026-12-08', 0, 100000, 9000, '{}', 2)`,
    },
  ]);
  expect(await createGoalReader(db).active("2026-12-07", "2026-12-08")).toEqual(
    [
      { day: "2026-12-07", ms: 60000 },
      { day: "2026-12-08", ms: 39000 },
    ],
  ); // By screen and puzzle, for goals in their work's minutes.
  expect(
    await createGoalReader(db).screens("2026-12-07", "2026-12-08"),
  ).toEqual([
    { day: "2026-12-07", section: "timer", event: "333", ms: 60000 },
    { day: "2026-12-08", section: "cross", event: null, ms: 30000 },
    { day: "2026-12-08", section: "timer", event: "333", ms: 9000 },
  ]);
});

test("settings under a prefix, and nothing that only starts like it", async () => {
  await db.batch([
    {
      sql: `INSERT INTO setting (key, value, updated_at) VALUES ('goals.day.2026-12-07', 'a', 1),
        ('goals.day.2026-12-08', 'b', 1), ('goals.v1', 'c', 1), ('goals.dayz', 'd', 1)`,
    },
  ]);
  expect(await createGoalReader(db).settings("goals.day.")).toEqual({
    "goals.day.2026-12-07": "a",
    "goals.day.2026-12-08": "b",
  });
});

test("marked solves in a span: their start and stored comment, none deleted", async () => {
  await db.batch([
    solve("m1", "a", "333", 100),
    solve("m2", "a", "333", 200),
    solve("m3", "a", "333", 300, "deleted"),
    solve("m4", "a", "333", 400),
    solve("m5", "a", "333", 500),
    {
      sql: `UPDATE solve SET comment = CASE id WHEN 'm1' THEN '#f2l' WHEN 'm2' THEN 'x
#cross' WHEN 'm3' THEN '#pll' WHEN 'm4' THEN 'only words' WHEN 'm5' THEN '#oll' END`,
    },
  ]);
  const reader = createGoalReader(db);
  expect(await reader.marks(100, 500)).toEqual([
    { startedAt: 100, mark: "f2l" },
    { startedAt: 200, mark: "cross" },
  ]);
});
