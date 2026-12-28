import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Solve } from "@cubehaus/core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  createStore,
  type Db,
  type ImportedSolve,
  type ImportPlan,
  type ImportPlanSolve,
  installSyncJournal,
  MergeError,
  MoveError,
  migrate,
  SplitError,
  type Store,
  starterKey,
} from "./index";
import { createNodeDb } from "./node-db";

let db: Db;
let store: Store;
let sessionId: string;
let clock = 1000;
beforeEach(async () => {
  db = createNodeDb(":memory:");
  await migrate(db);
  clock = 1000;
  store = createStore(db, () => clock++);
  sessionId = (await store.sessions.create({ name: "Practice", event: "333" }))
    .id;
});
afterEach(async () => {
  await db.close();
});

function solve(
  id: string,
  startedAt = Number(id),
  extra: Partial<Solve> = {},
): Solve {
  return {
    id,
    sessionId,
    event: "333",
    timeMs: 10000,
    plus2: 0,
    dnf: false,
    scramble: "R U",
    startedAt,
    inspectionMs: null,
    comment: null,
    input: "keyboard",
    ...extra,
  };
}

test("with the clock a month ahead, what is deleted for good takes nothing else out of the trash", async () => {
  const day = 86_400_000;
  const now = 1_700_000_000_000;
  const ahead = now + 40 * day;
  clock = now;
  const old = await store.sessions.create({ name: "Old", event: "333" });
  const last = await store.sessions.create({ name: "Last", event: "333" });
  for (const id of ["1", "2", "3", "4"]) await store.solves.add(solve(id));
  for (const id of ["1", "2"]) await store.solves.remove(id);
  await store.sessions.remove(old.id);
  // Deleted since the clock jumped: these alone are in the list.
  clock = ahead;
  for (const id of ["3", "4"]) await store.solves.remove(id);
  await store.sessions.remove(last.id);
  const listed = async (at: number) =>
    (await store.trash.list(at)).map(({ id }) => id).sort();
  expect(await listed(ahead)).toEqual(["3", "4", last.id].sort());
  expect(
    await store.trash.purge([{ kind: "solve", id: "3" }], ahead + 10),
  ).toBe(1);
  expect(await store.trash.purge("all", ahead + 10)).toBe(2);
  // The clock is right again, and what it hid is there.
  expect(await listed(now + day)).toEqual(["1", "2", old.id].sort());
});

test("batch rolls back every statement when the third violates a CHECK", async () => {
  await expect(
    db.batch([
      { sql: "INSERT INTO setting VALUES ('atomic', 'no', 0)" },
      {
        sql: "INSERT INTO solve (id, session_id, event, time_ms, scramble, started_at, input, updated_at) VALUES (?, ?, '333', 100, '', 0, 'keyboard', 0)",
        params: ["valid", sessionId],
      },
      { sql: "UPDATE solve SET time_ms = -1 WHERE id = 'valid'" },
    ]),
  ).rejects.toThrow();
  expect(await store.settings.get("atomic")).toBeNull();
  expect(await store.solves.count(sessionId)).toBe(0);
  await store.solves.add(solve("1"));
  expect(await store.solves.count(sessionId)).toBe(1);
});

test("a session's count reads only the live chronological index, not the table", async () => {
  // The planner took the time index (session_id, time_ms), which does not hold
  // deleted_at: each count of 100,000 solves read every row, 16 s from a cold file.
  const asked: string[] = [];
  const counting = createStore(
    {
      ...db,
      all: (sql, params) => {
        asked.push(sql);
        return db.all(sql, params);
      },
    },
    () => clock++,
  );
  await counting.solves.count(sessionId);
  const [sql] = asked.filter((text) => /count\(\*\)/.test(text));
  expect(sql).toBeDefined();
  const plan = await db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, [
    sessionId,
  ]);
  expect(plan.map(({ detail }) => detail)).toEqual([
    "SEARCH solve USING INDEX solve_by_session (session_id=?)",
  ]);
  // The index's own condition stands for deleted_at: no column of a row is read, so the
  // deferred seek into the table never happens.
  const program = await db.all<{ opcode: string }>(`EXPLAIN ${sql}`, [
    sessionId,
  ]);
  expect(program.map(({ opcode }) => opcode)).not.toContain("Column");
});

test("add, count and cursor pagination preserve chronological ties without gaps", async () => {
  for (const id of ["3", "1", "5", "2", "4"])
    await store.solves.add(solve(id, id === "3" ? 2 : Number(id)));
  expect(await store.solves.count(sessionId)).toBe(5);
  expect(
    (await store.solves.page(sessionId, { limit: 10 })).map((s) => s.id),
  ).toEqual(["5", "4", "3", "2", "1"]);
  const ids: string[] = [];
  let before: { startedAt: number; id: string } | undefined;
  for (;;) {
    const page = await store.solves.page(sessionId, {
      limit: 2,
      ...(before ? { before } : {}),
    });
    if (!page.length) break;
    ids.push(...page.map((s) => s.id));
    const last = page.at(-1) as Solve;
    before = { startedAt: last.startedAt, id: last.id };
  }
  expect(ids).toEqual(["5", "4", "3", "2", "1"]);
  expect(await store.solves.series(sessionId)).toEqual({
    values: new Float64Array([10000, 10000, 10000, 10000, 10000]),
    startedAt: new Float64Array([1, 2, 2, 4, 5]),
  });
  expect(await store.solves.count("missing")).toBe(0);
  expect(await store.solves.series("missing")).toEqual({
    values: new Float64Array(),
    startedAt: new Float64Array(),
  });
});

test("E2d and E2d1: Fewest Moves series reports move counts and Infinity for DNF", async () => {
  const session = await store.sessions.create({
    name: "Fewest Moves",
    event: "333fm",
  });
  const accepted = solve("accepted", 1, {
    sessionId: session.id,
    event: "333fm",
    input: "manual",
    moves: 25,
    solution: "r2' U",
  });
  await store.solves.add(accepted);
  await store.solves.add({ ...accepted, id: "dnf", startedAt: 2, dnf: true });
  // Old timer rows can have a timed event and no move count in this session.
  await store.solves.add(solve("legacy", 3, { sessionId: session.id }));
  expect(
    await store.solves.page(session.id, {
      limit: 1,
      before: { id: "dnf", startedAt: 2 },
    }),
  ).toEqual([{ ...accepted, cubesSolved: null, cubesAttempted: null }]);
  expect(await store.solves.series(session.id)).toEqual({
    values: new Float64Array([25, Infinity, Infinity]),
    startedAt: new Float64Array([1, 2, 3]),
  });
});

test("9f12c and WCA export readme: Multi-Blind series uses the stored cube counts", async () => {
  const session = await store.sessions.create({
    name: "Multi-Blind",
    event: "333mbf",
  });
  const accepted = solve("accepted", 1, {
    sessionId: session.id,
    event: "333mbf",
    input: "manual",
    timeMs: 2430870,
    cubesSolved: 3,
    cubesAttempted: 5,
  });
  await store.solves.addImported([
    { ...accepted, importSource: "fixture", importHash: "multi" },
  ]);
  await store.solves.add({
    ...accepted,
    id: "dnf",
    startedAt: 2,
    cubesSolved: 2,
  });
  expect(
    await store.solves.page(session.id, {
      limit: 1,
      before: { id: "dnf", startedAt: 2 },
    }),
  ).toEqual([{ ...accepted, moves: null, solution: null }]);
  expect(await store.solves.series(session.id)).toEqual({
    values: new Float64Array([980243002, Infinity]),
    startedAt: new Float64Array([1, 2]),
  });
});

test("equal timestamps have identical id order after reopening a file database", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cubehaus-storage-"));
  let fileDb: Db | undefined;
  try {
    const path = join(dir, "test.sqlite");
    fileDb = createNodeDb(path);
    await migrate(fileDb);
    let fileStore = createStore(fileDb);
    const session = await fileStore.sessions.create({
      name: "Ties",
      event: "333",
    });
    const expected = ["b", "a"].map((id) => ({
      ...solve(id, 5, { sessionId: session.id }),
      moves: null,
      solution: null,
      cubesSolved: null,
      cubesAttempted: null,
    }));
    for (const row of expected) await fileStore.solves.add(row);
    await fileDb.close();
    fileDb = undefined;
    fileDb = createNodeDb(path);
    fileStore = createStore(fileDb);
    expect(await fileDb.all("PRAGMA integrity_check")).toEqual([
      { integrity_check: "ok" },
    ]);
    expect(await fileStore.sessions.list()).toEqual([session]);
    expect(await fileStore.solves.page(session.id, { limit: 10 })).toEqual(
      expected,
    );
    expect((await fileStore.solves.series(session.id)).startedAt).toEqual(
      new Float64Array([5, 5]),
    );
  } finally {
    if (fileDb) await fileDb.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("penalty updates affect series, DNF wins, invalid counts are rejected", async () => {
  await store.solves.add(solve("1"));
  await store.solves.add(solve("2", 2, { timeMs: 11000 }));
  for (const [plus2, dnf, value] of [
    [1, false, 13000],
    [2, false, 15000],
    [1, true, Infinity],
  ] as const) {
    await store.solves.setPenalty("2", { plus2, dnf });
    expect((await store.solves.series(sessionId)).values).toEqual(
      new Float64Array([10000, value]),
    );
    expect((await store.solves.page(sessionId, { limit: 1 }))[0]).toMatchObject(
      { plus2, dnf },
    );
  }
  await expect(
    store.solves.setPenalty("2", { plus2: -1, dnf: false }),
  ).rejects.toThrow();
  await expect(
    store.solves.setPenalty("2", { plus2: 0.5, dnf: false }),
  ).rejects.toThrow();
  expect((await store.solves.series(sessionId)).values[1]).toBe(Infinity);
});

test("soft deletion, restore, comments and duplicate ids preserve the row", async () => {
  const original = solve("1", 10, { inspectionMs: 15000, plus2: 1 });
  const stored = {
    ...original,
    moves: null,
    solution: null,
    cubesSolved: null,
    cubesAttempted: null,
  };
  await store.solves.add(original);
  await store.solves.add(solve("2", 20));
  await store.solves.add(solve("1", 999));
  expect((await store.solves.page(sessionId, { limit: 10 }))[1]).toEqual(
    stored,
  );
  await store.solves.setComment("1", "Practice note");
  expect((await store.solves.page(sessionId, { limit: 10 }))[1]?.comment).toBe(
    "Practice note",
  );
  // A reconstruction is the solve's `solution`; a comment can go with it in one write.
  await store.solves.setReconstruction("1", "R U // cross\nR' // 1st pair");
  expect(await store.solves.get("1")).toMatchObject({
    solution: "R U // cross\nR' // 1st pair",
    comment: "Practice note",
  });
  await store.solves.setReconstruction("1", "R U", null);
  expect(await store.solves.get("1")).toMatchObject({
    solution: "R U",
    comment: null,
  });
  await store.solves.setReconstruction("1", null, "Practice note");
  expect(await store.solves.get("1")).toMatchObject({
    solution: null,
    comment: "Practice note",
  });
  await store.solves.setComment("1", null);
  await store.solves.remove("1");
  expect(await store.solves.count(sessionId)).toBe(1);
  expect(
    (await store.solves.page(sessionId, { limit: 10 })).map((s) => s.id),
  ).toEqual(["2"]);
  expect((await store.solves.series(sessionId)).startedAt).toEqual(
    new Float64Array([20]),
  );
  const deleted = (
    await db.all("SELECT deleted_at, updated_at FROM solve WHERE id = '1'")
  )[0];
  expect(deleted?.deleted_at).toBe(deleted?.updated_at);
  await store.solves.restore("1");
  expect(await store.solves.count(sessionId)).toBe(2);
  expect((await store.solves.page(sessionId, { limit: 10 }))[1]).toEqual(
    stored,
  );
});

test("imports 12000 rows in 5000-row transactions and skips a repeated import", async () => {
  const rows: ImportedSolve[] = Array.from({ length: 12000 }, (_, i) => ({
    ...solve(String(i)),
    input: "imported",
    importSource: "synthetic",
    importHash: `hash-${i}`,
  }));
  const sizes: number[] = [];
  const traced: Db = {
    all: db.all.bind(db),
    columns: db.columns.bind(db),
    close: db.close.bind(db),
    batch: async (statements) => {
      sizes.push(statements.length);
      await db.batch(statements);
    },
  };
  const importing = createStore(traced);
  const start = performance.now();
  expect(await importing.solves.addImported(rows)).toEqual({
    added: 12000,
    skipped: 0,
  });
  const firstMs = performance.now() - start;
  expect(sizes).toEqual([5000, 5000, 2000]);
  const repeat = performance.now();
  expect(await importing.solves.addImported(rows)).toEqual({
    added: 0,
    skipped: 12000,
  });
  console.info(
    `12000-row import: first ${firstMs.toFixed(2)}ms; repeat ${(performance.now() - repeat).toFixed(2)}ms; total ${(performance.now() - start).toFixed(2)}ms`,
  );
  expect(await store.solves.count(sessionId)).toBe(12000);
  expect(
    await importing.solves.addImported([
      { ...(rows[0] as ImportedSolve), id: "new-id" },
    ]),
  ).toEqual({ added: 0, skipped: 1 });
  await store.solves.remove("0");
  expect(
    await importing.solves.addImported([rows[0] as ImportedSolve]),
  ).toEqual({ added: 0, skipped: 1 });
  expect(await store.solves.count(sessionId)).toBe(11999);
});

test("sessions append in order, rename, hide and restore in the original position", async () => {
  const second = await store.sessions.create({ name: "Second", event: "222" });
  const third = await store.sessions.create({ name: "Third", event: "444" });
  expect((await store.sessions.list()).map((s) => s.id)).toEqual([
    sessionId,
    second.id,
    third.id,
  ]);
  expect(second).toMatchObject({
    archived: false,
    event: "222",
    folderId: null,
    name: "Second",
    createdAt: 1001,
  });
  await store.sessions.rename(second.id, "Renamed");
  await store.sessions.remove(second.id);
  expect((await store.sessions.list()).map((s) => s.id)).toEqual([
    sessionId,
    third.id,
  ]);
  await store.sessions.restore(second.id);
  expect(await store.sessions.list()).toEqual([
    expect.objectContaining({ id: sessionId }),
    { ...second, name: "Renamed" },
    third,
  ]);
  await store.sessions.remove(third.id);
  const fourth = await store.sessions.create({ name: "Fourth", event: "333" });
  await store.sessions.restore(third.id);
  expect((await store.sessions.list()).map((s) => s.id)).toEqual([
    sessionId,
    second.id,
    third.id,
    fourth.id,
  ]);
});

const day = 86_400_000;

test("session trash retains children and respects the 30 day boundary", async () => {
  const other = await store.sessions.create({ name: "B", event: "333" });
  for (const id of ["10", "20", "30"]) await store.solves.add(solve(id));
  await store.solves.add(solve("5"));
  clock = 1000;
  await store.solves.remove("5");

  // Archived: still a live session with live solves, only marked.
  await store.sessions.setArchived(sessionId, true);
  expect(
    (await store.sessions.list()).map(({ id, archived }) => [id, archived]),
  ).toEqual([
    [sessionId, true],
    [other.id, false],
  ]);
  expect(await store.solves.count(sessionId)).toBe(3);
  expect(
    await db.all(
      `SELECT count(*) AS n FROM solve JOIN session ON session.id = solve.session_id
        WHERE solve.event = '333' AND solve.deleted_at IS NULL AND session.deleted_at IS NULL`,
    ),
  ).toEqual([{ n: 3 }]);
  // A solve deleted on its own is in the trash by itself.
  expect(await store.trash.list(1000)).toEqual([
    expect.objectContaining({ kind: "solve", id: "5", deletedAt: 1000 }),
  ]);

  // Trashed at 1000: its solves are hidden with it, their own dates untouched.
  clock = 1000;
  await store.sessions.remove(sessionId);
  const deadline = 1000 + 30 * day;
  expect(await store.trash.list(deadline - 1)).toEqual([
    expect.objectContaining({
      kind: "session",
      id: sessionId,
      deletedAt: 1000,
      expiresAt: deadline,
      count: 3,
    }),
  ]);
  expect(
    await db.all(
      "SELECT id, deleted_at FROM solve WHERE session_id = ? ORDER BY id",
      [sessionId],
    ),
  ).toEqual([
    { id: "10", deleted_at: null },
    { id: "20", deleted_at: null },
    { id: "30", deleted_at: null },
    { id: "5", deleted_at: 1000 },
  ]);

  // One millisecond before the deadline nothing goes, and it comes back whole.
  expect(await store.trash.expire(deadline - 1)).toBe(0);
  clock = deadline - 1;
  await store.trash.restore("session", sessionId);
  expect(
    (await store.solves.page(sessionId, { limit: 10 })).map(({ id }) => id),
  ).toEqual(["30", "20", "10"]);
  expect(
    (await store.sessions.list()).find(({ id }) => id === sessionId),
  ).toMatchObject({ archived: true });
  // The solve deleted on its own stays deleted, in the trash with its own deadline.
  expect(await store.trash.list(deadline - 1)).toEqual([
    expect.objectContaining({
      kind: "solve",
      id: "5",
      deletedAt: 1000,
      expiresAt: deadline,
      sessionName: "Practice",
    }),
  ]);

  // At the deadline exactly it is eligible, and goes with everything in it.
  clock = 1000;
  await store.sessions.remove(sessionId);
  expect(await store.trash.list(deadline)).toEqual([]);
  expect(await store.trash.expire(deadline)).toBe(5);
  expect(
    await db.all("SELECT count(*) AS n FROM solve WHERE session_id = ?", [
      sessionId,
    ]),
  ).toEqual([{ n: 0 }]);
  expect((await store.sessions.list()).map(({ id }) => id)).toEqual([other.id]);
  await store.trash.restore("session", sessionId);
  expect((await store.sessions.list()).map(({ id }) => id)).toEqual([other.id]);
  expect(await store.trash.expire(deadline + day)).toBe(0);
});

test("Delete forever takes one entry out of the trash now; Empty trash takes every listed one", async () => {
  const other = await store.sessions.create({ name: "B", event: "333" });
  const third = await store.sessions.create({ name: "C", event: "333" });
  for (const id of ["10", "20"]) await store.solves.add(solve(id));
  await store.solves.add({ ...solve("40"), sessionId: other.id });
  clock = 1000;
  await store.solves.remove("10");
  await store.sessions.remove(other.id);
  await store.sessions.remove(third.id);
  expect((await store.trash.list(2000)).map(({ id }) => id).sort()).toEqual(
    ["10", other.id, third.id].sort(),
  );

  // One session, with its solve: gone for good, the rest untouched.
  expect(
    await store.trash.purge([{ kind: "session", id: other.id }], 2000),
  ).toBe(2);
  expect((await store.trash.list(2000)).map(({ id }) => id).sort()).toEqual(
    ["10", third.id].sort(),
  );
  await store.trash.restore("session", other.id);
  expect((await store.sessions.list()).map(({ id }) => id)).not.toContain(
    other.id,
  );
  // A live solve is not in the trash: naming it removes nothing.
  expect(await store.trash.purge([{ kind: "solve", id: "20" }], 2000)).toBe(0);
  expect(await store.solves.count(sessionId)).toBe(1);

  // Everything else at once.
  expect(await store.trash.purge("all", 3000)).toBe(2);
  expect(await store.trash.list(3000)).toEqual([]);
  expect(await store.solves.count(sessionId)).toBe(1);
  expect((await store.sessions.list()).map(({ id }) => id)).toEqual([
    sessionId,
  ]);
});

function cubeTimePlan(
  source: "cubetime" | "cstimer",
  rows: readonly Partial<ImportPlanSolve>[],
): ImportPlan {
  return {
    source,
    ...(source === "cstimer" ? { penaltiesFor: ["cubetime"] } : {}),
    sessions: [
      {
        sourceKey: source,
        name: source,
        event: "333",
        meta: "{}",
        solves: rows.map((row, i) => ({
          timeMs: 10000,
          plus2: 0,
          dnf: false,
          scramble: "R U",
          startedAt: 10_123,
          inspectionMs: null,
          comment: null,
          importHash: `${source}-${i}`,
          importExtra: null,
          ...row,
        })),
      },
    ],
  };
}

test.each(["local", "imported"])(
  "import keeps a different score in the same second (%s history)",
  async (kind) => {
    const sessions = [];
    for (const [event, original, incoming] of [
      ["333fm", { moves: 22 }, { moves: 25 }],
      [
        "333mbf",
        { cubesSolved: 2, cubesAttempted: 3 },
        { cubesSolved: 3, cubesAttempted: 3 },
      ],
    ] as const) {
      const { id } = await store.sessions.create({ event, name: event });
      const timeMs = event === "333fm" ? 0 : 10_000;
      const current = solve(event, 10_123, {
        event,
        sessionId: id,
        timeMs,
        ...original,
      });
      await store.solves.add(current);
      if (kind === "imported")
        await db.batch([
          {
            sql: "UPDATE solve SET import_source='pending', import_hash=id WHERE id=?",
            params: [current.id],
          },
        ]);
      const draft = cubeTimePlan("cubetime", [
        { timeMs, ...incoming, importHash: `${event}-new` },
        { timeMs, ...original, importHash: `${event}-original` },
      ]).sessions[0];
      if (!draft) throw new Error("Missing session");
      sessions.push({ ...draft, event, sourceKey: event });
    }
    const plan: ImportPlan = { source: "csv", sessions };
    const preview = await store.reviewImport(plan);
    expect(preview.sessions.map((session) => session.added)).toEqual([1, 1]);
    expect(await store.importBatch(plan)).toMatchObject({
      added: 2,
      skipped: 2,
    });
    expect(
      await db.all(
        "SELECT moves, cubes_solved FROM solve WHERE import_source='csv' ORDER BY event",
      ),
    ).toEqual([
      { moves: 25, cubes_solved: null },
      { moves: null, cubes_solved: 3 },
    ]);
  },
);

test("a later exact ID match cannot also cover an earlier equal CSV row", async () => {
  await store.solves.add(solve("existing", 10_123));
  const file = {
    ...cubeTimePlan("cubetime", [
      { sourceId: "new", startedAt: 10_100 },
      { sourceId: "existing", startedAt: 10_123 },
    ]),
    source: "csv",
  };
  expect(await store.reviewImport(file)).toMatchObject({
    added: 1,
    skipped: 1,
  });
  expect(await store.importBatch(file)).toMatchObject({ added: 1, skipped: 1 });
  expect(await store.solves.count(sessionId)).toBe(2);
  expect(await store.importBatch(file)).toMatchObject({ added: 0, skipped: 2 });
});

test("one history through the CSV and the csTimer route is imported once, in either order", async () => {
  const clean = { timeMs: 11000, startedAt: 10_123 };
  const dnf = { timeMs: 12000, startedAt: 20_456 };
  const plus2 = { timeMs: 13000, startedAt: 30_789 };
  const csv = cubeTimePlan("cubetime", [clean, dnf, plus2]);
  const json = cubeTimePlan("cstimer", [
    { ...clean, startedAt: 10_000 },
    { ...dnf, dnf: true, startedAt: 20_000 },
    { ...plus2, plus2: 1, startedAt: 31_000 },
  ]);
  const penalties = [
    { time_ms: 11000, plus2: 0, dnf: 0 },
    { time_ms: 12000, plus2: 0, dnf: 1 },
    { time_ms: 13000, plus2: 1, dnf: 0 },
  ];
  for (const [first, second, penalized] of [
    [csv, json, 2],
    [json, csv, 0],
  ] as const) {
    const history = createNodeDb(":memory:");
    try {
      await migrate(history);
      const imported = createStore(history, () => clock);
      const read = () =>
        history.all("SELECT time_ms, plus2, dnf FROM solve ORDER BY time_ms");
      const initial = await imported.importBatch(first);
      expect(initial).toMatchObject({ added: 3, skipped: 0 });
      const beforeReview = await read();
      expect(await imported.reviewImport(second)).toMatchObject({
        added: 0,
        skipped: 3,
        penalized,
        sessions: [{ target: initial.sessionIds[0], create: false, here: 3 }],
      });
      expect(await read()).toEqual(beforeReview);
      clock++;
      expect(await imported.importBatch(second)).toMatchObject({
        added: 0,
        skipped: 3,
        penalized,
        sessions: 0,
        sessionIds: initial.sessionIds,
      });
      expect(await read()).toEqual(penalties);
      expect(
        await history.all(
          "SELECT count(*) AS n FROM solve WHERE updated_at = ?",
          [clock],
        ),
      ).toEqual([{ n: penalized }]);
    } finally {
      await history.close();
    }
  }
});

test("a review names the session each source session goes into", async () => {
  // An earlier csTimer file's session1 went into a session the person renamed since.
  const first = await store.importBatch(cubeTimePlan("cstimer", [{}]));
  const [earlier] = first.sessionIds;
  if (!earlier) throw new Error("Missing imported session");
  await store.sessions.rename(earlier, "Old phone");

  // Another csTimer file's session of that key goes into it, by name.
  const other = cubeTimePlan("cstimer", [{ startedAt: 50_000 }, {}]);
  expect(await store.reviewImport(other)).toMatchObject({
    sessions: [
      {
        target: earlier,
        targetName: "Old phone",
        create: false,
        added: 1,
        here: 1,
      },
    ],
  });
  // A session never imported before names none: it makes its own.
  expect(
    await store.reviewImport(cubeTimePlan("cubetime", [{ startedAt: 90_000 }])),
  ).toMatchObject({
    sessions: [{ target: null, targetName: null, create: true }],
  });
});

test("a CubeTime solve keeps the penalty the person already gave it", async () => {
  const first = await store.importBatch(cubeTimePlan("cubetime", [{}]));
  const [target] = first.sessionIds;
  if (!target) throw new Error("Missing imported session");
  const [row] = await store.solves.page(target, { limit: 1 });
  if (!row) throw new Error("Missing imported solve");
  await store.solves.setPenalty(row.id, { plus2: 1, dnf: false });

  expect(
    await store.importBatch(cubeTimePlan("cstimer", [{ dnf: true }])),
  ).toMatchObject({ added: 0, skipped: 1, penalized: 0 });
  expect(await store.solves.get(row.id)).toMatchObject({
    plus2: 1,
    dnf: false,
  });
});

test("two equal solves on both CubeTime routes stay two", async () => {
  const csv = cubeTimePlan("cubetime", [{}, {}]);
  const json = cubeTimePlan("cstimer", [{ dnf: true }, { dnf: true }]);
  const first = await store.importBatch(csv);
  const [target] = first.sessionIds;
  if (!target) throw new Error("Missing imported session");
  expect(first).toMatchObject({ added: 2, skipped: 0 });
  expect(await store.importBatch(json)).toMatchObject({
    added: 0,
    skipped: 2,
    penalized: 2,
  });
  expect(await store.solves.count(target)).toBe(2);
  expect((await store.solves.series(target)).values).toEqual(
    new Float64Array([Infinity, Infinity]),
  );
});

test("reimporting an empty session in the trash does not recreate it", async () => {
  const file = cubeTimePlan("cubetime", []);
  const first = await store.importBatch(file);
  await store.sessions.remove(first.sessionIds[0] as string);
  expect(await store.importBatch(file)).toMatchObject({
    sessions: 0,
    sessionIds: [null],
  });
});

test("an import rolls back when another writer trashes the destination before the batch", async () => {
  const first = await store.importBatch(cubeTimePlan("cubetime", [{}]));
  const other = createStore({
    ...db,
    async batch(statements) {
      await store.sessions.remove(first.sessionIds[0] as string);
      await db.batch(statements);
    },
  });
  await expect(
    other.importBatch(cubeTimePlan("cubetime", [{}, { startedAt: 20_000 }])),
  ).rejects.toThrow();
  expect(await db.all("SELECT started_at FROM solve")).toEqual([
    { started_at: 10_123 },
  ]);
});

test("new rows in a repeat import survive expiry of its trashed session", async () => {
  const first = await store.importBatch(cubeTimePlan("cubetime", [{}]));
  const old = first.sessionIds[0] as string;
  await store.sessions.remove(old);
  const file = cubeTimePlan("cubetime", [{}, { startedAt: 20_000 }]);
  const preview = await store.reviewImport(file);
  const result = await store.importBatch(file);
  await store.trash.expire(clock + 30 * day);
  expect(await db.all("SELECT started_at FROM solve")).toEqual([
    { started_at: 20_000 },
  ]);
  expect(preview.sessions).toMatchObject([
    { target: null, create: true, added: 1, here: 1 },
  ]);
  expect(result.sessionIds[0]).not.toBe(old);
  expect(await store.importBatch(file)).toMatchObject({ added: 0, skipped: 2 });
});

test("expired imports and timed solves never come back with a repeat import", async () => {
  const plan = {
    source: "cstimer",
    sessions: [
      {
        sourceKey: "1",
        name: "Imported",
        event: "333" as const,
        meta: "{}",
        solves: [1, 2].map((n) => ({
          timeMs: 9000 + n,
          plus2: 0,
          dnf: false,
          scramble: `F${n}`,
          startedAt: n * 1000,
          inspectionMs: null,
          comment: null,
          importHash: `h${n}`,
          importExtra: null,
        })),
      },
    ],
  };
  const first = await store.importBatch(plan);
  expect(first).toMatchObject({ added: 2, sessions: 1 });
  const imported = first.sessionIds[0] as string;
  // A solve timed here, exported and imported back, matches by its values.
  await store.solves.add(solve("50", 50_000));
  const exported = {
    ...plan,
    source: "csv",
    sessions: [
      {
        ...(plan.sessions[0] as (typeof plan.sessions)[0]),
        sourceKey: "x",
        solves: [
          {
            timeMs: 10000,
            plus2: 0,
            dnf: false,
            scramble: "R U",
            startedAt: 50_000,
            inspectionMs: null,
            comment: null,
            importHash: "csv-1",
            importExtra: null,
          },
        ],
      },
    ],
  };
  expect(await store.importBatch(exported)).toMatchObject({
    added: 0,
    skipped: 1,
  });

  clock = 1000;
  await store.sessions.remove(imported);
  clock = 1000;
  await store.solves.remove("50");
  // Purged in bounded batches, children before parents (foreign keys are on).
  expect(await store.trash.expire(1000 + 30 * day)).toBe(4);
  expect(
    await db.all("SELECT source, hash FROM import_seen ORDER BY source, hash"),
  ).toEqual([
    { source: "cstimer", hash: JSON.stringify(["session", "", "1"]) },
    { source: "cstimer", hash: "h1" },
    { source: "cstimer", hash: "h2" },
    {
      source: "timed",
      hash: JSON.stringify(["333", 10000, 0, 0, "R U", 50]),
    },
  ]);
  // The purged session's binding is retired; the CSV's, to a live session, stays.
  expect(await db.all("SELECT source, source_key FROM import_session")).toEqual(
    [{ source: "csv", source_key: "x" }],
  );

  // Neither file brings anything back, and no empty session appears.
  const before = await store.sessions.list();
  expect(await store.reviewImport(plan)).toMatchObject({
    added: 0,
    skipped: 2,
  });
  expect(await store.importBatch(plan)).toMatchObject({
    added: 0,
    skipped: 2,
    sessions: 0,
  });
  expect(await store.importBatch(exported)).toMatchObject({
    added: 0,
    skipped: 1,
    sessions: 0,
  });
  // Nor does a file never imported before that holds only purged solves.
  const fresh = {
    ...exported,
    source: "csv-other",
    sessions: [
      {
        ...(exported.sessions[0] as (typeof exported.sessions)[0]),
        sourceKey: "y",
      },
    ],
  };
  expect(await store.reviewImport(fresh)).toMatchObject({
    added: 0,
    sessions: [{ target: null, create: false }],
  });
  expect(await store.importBatch(fresh)).toMatchObject({
    added: 0,
    skipped: 1,
    sessions: 0,
    sessionIds: [null],
  });
  expect(await store.sessions.list()).toEqual(before);
  expect(await db.all("SELECT count(*) AS n FROM solve")).toEqual([{ n: 0 }]);
});

test("moving preserves all fields and rejects a mixed-event destination", async () => {
  const b = (await store.sessions.create({ name: "B", event: "333" })).id;
  const two = (await store.sessions.create({ name: "Two", event: "222" })).id;
  const imported = (row: Solve): ImportedSolve => ({
    ...row,
    importSource: "cstimer",
    importHash: `h${row.id}`,
  });
  await store.solves.addImported(
    [
      solve("a", 1),
      solve("b", 2, { plus2: 1, comment: "old", inspectionMs: 15800 }),
      solve("c", 2),
      solve("d", 3, { dnf: true, scramble: "F2 R'" }),
    ].map(imported),
  );
  const raw = async (id: string) =>
    (
      await db.all(
        `SELECT id, session_id, event, time_ms, plus2, dnf, scramble, started_at,
          inspection_ms, comment, input, import_source, import_hash, deleted_at
          FROM solve WHERE id = ?`,
        [id],
      )
    )[0];
  const before = { b: await raw("b"), d: await raw("d") };
  const reason = (promise: Promise<unknown>) =>
    promise.then(
      () => "moved",
      (error: unknown) => (error instanceof MoveError ? error.reason : error),
    );

  // A range by its two ends, either way round; a deleted solve in it is left out.
  const at = (id: string, startedAt: number) => ({ id, startedAt });
  expect(await store.solves.ids(sessionId, at("d", 3), at("b", 2))).toEqual([
    "b",
    "c",
    "d",
  ]);
  await store.solves.remove("c");
  expect(await store.solves.ids(sessionId, at("a", 1), at("d", 3))).toEqual([
    "a",
    "b",
    "d",
  ]);
  await store.solves.restore("c");

  // A 2×2 session takes no 3×3 solve: the whole batch stays.
  expect(await reason(store.solves.move(["b", "d"], two))).toBe("event");
  // A deleted or unknown solve fails the batch too.
  await store.solves.remove("c");
  expect(await reason(store.solves.move(["b", "c"], b))).toBe("missing");
  expect(await reason(store.solves.move(["b", "zz"], b))).toBe("missing");
  await store.solves.restore("c");
  expect(await store.solves.count(sessionId)).toBe(4);
  expect(await store.solves.count(b)).toBe(0);
  expect(await store.solves.count(two)).toBe(0);

  // The shown b and the selected d move; a repeated ID moves once.
  const moved = await store.solves.move(["b", "d", "b"], b);
  expect(moved).toEqual([
    { id: "b", from: sessionId },
    { id: "d", from: sessionId },
  ]);
  expect(await store.solves.count(sessionId)).toBe(2);
  expect(await store.solves.count(b)).toBe(2);
  expect(await raw("b")).toEqual({ ...before.b, session_id: b });
  expect(await raw("d")).toEqual({ ...before.d, session_id: b });
  expect(
    (await store.solves.page(b, { limit: 10 })).map((row) => row.id),
  ).toEqual(["d", "b"]);
  expect((await store.solves.series(sessionId)).startedAt).toEqual(
    new Float64Array([1, 2]),
  );
  // Already there: nothing to do.
  expect(await store.solves.move(["b"], b)).toEqual([]);
  expect(await store.solves.move([], two)).toEqual([]);

  // A repeat import finds them where they went.
  expect(
    await store.solves.addImported(
      [solve("b", 2), solve("d", 3)].map(imported),
    ),
  ).toEqual({ added: 0, skipped: 2 });

  // Undo is the move back by ID; a comment edited meanwhile stays.
  await store.solves.setComment("b", "new");
  expect(
    await store.solves.move(
      moved.map((entry) => entry.id),
      sessionId,
    ),
  ).toEqual([
    { id: "b", from: b },
    { id: "d", from: b },
  ]);
  expect(await raw("b")).toEqual({ ...before.b, comment: "new" });
  expect(await store.solves.count(b)).toBe(0);

  // A destination in the trash takes nothing.
  await store.sessions.remove(b);
  expect(await reason(store.solves.move(["a"], b))).toBe("destination");
  expect(await store.solves.count(sessionId)).toBe(4);
});

test("a solve that changes between the checks and the write fails the whole move", async () => {
  const b = (await store.sessions.create({ name: "B", event: "333" })).id;
  await store.solves.add(solve("1", 1));
  await store.solves.add(solve("2", 2));
  // Another connection deletes solve 2 just before the move's transaction.
  let interfere = true;
  const racing: Db = {
    ...db,
    async batch(statements) {
      if (interfere) {
        interfere = false;
        await db.batch([
          { sql: "UPDATE solve SET deleted_at = 5 WHERE id = '2'" },
        ]);
      }
      return db.batch(statements);
    },
  };
  const raced = createStore(racing, () => clock++);
  await expect(raced.solves.move(["1", "2"], b)).rejects.toMatchObject({
    reason: "changed",
  });
  expect(await store.solves.count(b)).toBe(0);
  expect((await store.solves.get("1"))?.sessionId).toBe(sessionId);
});

test("merge can be undone after a new destination solve", async () => {
  const a = sessionId;
  const b = (await store.sessions.create({ name: "B", event: "333" })).id;
  const c = (await store.sessions.create({ name: "C", event: "333" })).id;
  const two = (await store.sessions.create({ name: "Two", event: "222" })).id;
  await store.solves.add(solve("1"));
  await store.solves.add({ ...solve("2"), sessionId: b });
  await store.solves.add({ ...solve("3"), sessionId: c });
  // A hidden solve goes with its session and comes back with it.
  await store.solves.add({ ...solve("4"), sessionId: c });
  await store.solves.remove("4");
  // C sat in a folder alone: the folder hides with it and comes back with it.
  const folder = await store.folders.create("Old", [c]);
  // A file imported into A keeps finding its solves after the merge, and A after undo.
  await db.batch([
    {
      sql: `INSERT INTO import_session (source, source_scope, source_key, session_id, source_meta, updated_at)
        VALUES ('cstimer', '', 'session1', ?, '{}', 1)`,
      params: [a],
    },
  ]);
  const members = async (id: string) =>
    (await store.solves.page(id, { limit: 10 })).map((row) => row.id).reverse();
  const reason = (promise: Promise<unknown>) =>
    promise.then(
      () => "merged",
      (error: unknown) => (error instanceof MergeError ? error.reason : error),
    );

  // Nothing merges across puzzles, into one of its sources, or from a missing session.
  expect(await reason(store.sessions.merge([a, two], b))).toBe("event");
  expect(await reason(store.sessions.merge([a, b], b))).toBe("target");
  expect(await reason(store.sessions.merge([a, "zz"], b))).toBe("missing");
  expect(await members(a)).toEqual(["1"]);
  expect(await members(b)).toEqual(["2"]);
  expect(await members(c)).toEqual(["3"]);

  const receipt = await store.sessions.merge([a, c, a], b);
  expect(receipt.sources).toEqual([a, c]);
  expect(receipt.moved).toHaveLength(3);
  expect(await members(b)).toEqual(["1", "2", "3"]);
  expect((await store.sessions.list()).map(({ id }) => id)).toEqual([b, two]);
  expect((await store.folders.list()).map(({ id }) => id)).toEqual([]);
  // The absorbed sessions are not something the person put in the trash.
  expect(await store.trash.list(clock)).toEqual([
    expect.objectContaining({
      kind: "solve",
      solve: expect.objectContaining({ id: "4" }),
    }),
  ]);
  expect(
    await db.all(
      "SELECT session_id FROM import_session WHERE source_key = 'session1'",
    ),
  ).toEqual([{ session_id: b }]);

  await store.solves.add({ ...solve("5"), sessionId: b });
  await store.sessions.undoMerge(receipt);
  expect(await members(a)).toEqual(["1"]);
  expect(await members(c)).toEqual(["3"]);
  expect(await members(b)).toEqual(["2", "5"]);
  expect(
    await db.all(
      "SELECT session_id, deleted_at > 0 AS hidden FROM solve WHERE id = '4'",
    ),
  ).toEqual([{ session_id: c, hidden: 1 }]);
  expect((await store.sessions.list()).map(({ id }) => id).sort()).toEqual(
    [a, b, c, two].sort(),
  );
  expect((await store.folders.list()).map(({ id }) => id)).toEqual([folder.id]);
  expect(
    await db.all(
      "SELECT session_id FROM import_session WHERE source_key = 'session1'",
    ),
  ).toEqual([{ session_id: a }]);
  // A receipt is used once.
  expect(await reason(store.sessions.undoMerge(receipt))).toBe("gone");
});

test("a solve added to a source between the checks and the write fails the whole merge", async () => {
  const b = (await store.sessions.create({ name: "B", event: "333" })).id;
  await store.solves.add(solve("1"));
  let interfere = true;
  const racing: Db = {
    ...db,
    async batch(statements) {
      if (interfere) {
        interfere = false;
        await db.batch([
          {
            sql: `INSERT INTO solve (id, session_id, event, time_ms, scramble, started_at, input, updated_at)
              VALUES ('2', ?, '333', 9000, 'R', 2, 'keyboard', 2)`,
            params: [sessionId],
          },
        ]);
      }
      return db.batch(statements);
    },
  };
  const raced = createStore(racing, () => clock++);
  await expect(raced.sessions.merge([sessionId], b)).rejects.toMatchObject({
    reason: "changed",
  });
  expect(await store.solves.count(sessionId)).toBe(2);
  expect(await store.solves.count(b)).toBe(0);
  expect((await store.sessions.list()).map(({ id }) => id)).toContain(
    sessionId,
  );
});

test("split before the selected tied solve", async () => {
  const settingKey = (id: string) => `settings.session.${id}`;
  const two = (await store.sessions.create({ name: "Two", event: "222" })).id;
  const folder = await store.folders.create("Main", [sessionId, two]);
  await store.settings.set(settingKey(sessionId), '{"inspection":false}');
  await store.solves.add(solve("a", 1000));
  await store.solves.add(solve("b", 1000));
  await store.solves.add(solve("c", 2000));
  // A hidden earlier solve goes with its neighbours, so a later restore finds them.
  await store.solves.add(solve("h", 500));
  await store.solves.remove("h");
  const members = async (id: string) =>
    (await store.solves.page(id, { limit: 10 })).map((row) => row.id).reverse();
  const reason = (promise: Promise<unknown>) =>
    promise.then(
      () => "split",
      (error: unknown) => (error instanceof SplitError ? error.reason : error),
    );

  // Nothing comes before the first live solve, and a solve of another session is no pivot.
  expect(await reason(store.sessions.splitBefore(sessionId, "a", "Old"))).toBe(
    "first",
  );
  expect(await reason(store.sessions.splitBefore(two, "b", "Old"))).toBe(
    "missing",
  );

  const receipt = await store.sessions.splitBefore(sessionId, "b", "Old", {
    settingKey,
  });
  expect(receipt.from).toBe(sessionId);
  expect([...receipt.moved].sort()).toEqual(["a", "h"]);
  expect(await members(receipt.sessionId)).toEqual(["a"]);
  expect(await members(sessionId)).toEqual(["b", "c"]);
  expect(await db.all("SELECT session_id FROM solve WHERE id = 'h'")).toEqual([
    { session_id: receipt.sessionId },
  ]);
  // The earlier part stands just before the session it came from, in its folder.
  const listed = await store.sessions.list();
  const made = listed.find(({ id }) => id === receipt.sessionId);
  expect(made).toMatchObject({
    name: "Old",
    event: "333",
    folderId: folder.id,
  });
  expect(listed.map(({ id }) => id)).toEqual([
    receipt.sessionId,
    sessionId,
    two,
  ]);
  // Its settings are a copy: changing one leaves the other.
  expect(await store.settings.get(settingKey(receipt.sessionId))).toBe(
    '{"inspection":false}',
  );
  await store.settings.set(settingKey(sessionId), '{"inspection":true}');
  expect(await store.settings.get(settingKey(receipt.sessionId))).toBe(
    '{"inspection":false}',
  );

  await store.sessions.undoSplit(receipt);
  expect(await members(sessionId)).toEqual(["a", "b", "c"]);
  expect(await db.all("SELECT session_id FROM solve WHERE id = 'h'")).toEqual([
    { session_id: sessionId },
  ]);
  expect((await store.sessions.list()).map(({ id }) => id)).toEqual([
    sessionId,
    two,
  ]);
  expect(await store.settings.get(settingKey(receipt.sessionId))).toBeNull();
  expect(await reason(store.sessions.undoSplit(receipt))).toBe("gone");

  // A solve timed into the earlier part since stays there, and so does the part.
  const again = await store.sessions.splitBefore(sessionId, "c", "Old");
  await store.solves.add({ ...solve("d", 3000), sessionId: again.sessionId });
  await store.sessions.undoSplit(again);
  expect(await members(sessionId)).toEqual(["a", "b", "c"]);
  expect(await members(again.sessionId)).toEqual(["d"]);
});

test("a split that fails after the checks leaves no session and moves nothing", async () => {
  await store.solves.add(solve("1", 1));
  await store.solves.add(solve("2", 2));
  await store.solves.add(solve("3", 3));
  // Another connection deletes solve 1 for good just before the split's transaction.
  let interfere = true;
  const racing: Db = {
    ...db,
    async batch(statements) {
      if (interfere) {
        interfere = false;
        await db.batch([{ sql: "DELETE FROM solve WHERE id = '1'" }]);
      }
      return db.batch(statements);
    },
  };
  const raced = createStore(racing, () => clock++);
  await expect(
    raced.sessions.splitBefore(sessionId, "3", "Old"),
  ).rejects.toMatchObject({ reason: "changed" });
  expect((await store.sessions.list()).map(({ id }) => id)).toEqual([
    sessionId,
  ]);
  expect(await store.solves.count(sessionId)).toBe(2);
});

test("settings upsert leaves one row and missing keys are null", async () => {
  expect(await store.settings.get("theme")).toBeNull();
  await store.settings.set("theme", "light");
  expect(await store.settings.get("theme")).toBe("light");
  await store.settings.set("theme", "dark");
  expect(await store.settings.get("theme")).toBe("dark");
  expect(await db.all("SELECT count(*) AS n FROM setting")).toEqual([{ n: 1 }]);
});

test("settings under a prefix are read together, in key order, and nothing else", async () => {
  expect(await store.settings.entries("competition.run.")).toEqual([]);
  await store.settings.setAll({
    "competition.run.b": "2",
    "competition.run.a": "1",
    "competition.runs": "no",
    "competition.run": "no",
    "competitionXrun.a": "no",
    theme: "dark",
  });
  expect(await store.settings.entries("competition.run.")).toEqual([
    { key: "competition.run.a", value: "1" },
    { key: "competition.run.b", value: "2" },
  ]);
  // A prefix's wildcard characters are only characters.
  await store.settings.set("x%_y", "1");
  expect(await store.settings.entries("x%")).toEqual([
    { key: "x%_y", value: "1" },
  ]);
  expect(await store.settings.entries("x_")).toEqual([]);
});

test("columns preserve duplicate selected names and reject nonnumeric values", async () => {
  expect(await db.columns("SELECT 1, 2 UNION ALL SELECT 3, 4")).toEqual([
    new Float64Array([1, 3]),
    new Float64Array([2, 4]),
  ]);
  expect(await db.columns("SELECT 1, 2 WHERE 0")).toEqual([
    new Float64Array(),
    new Float64Array(),
  ]);
  await expect(db.columns("SELECT 'text'")).rejects.toThrow();
  await expect(db.columns("SELECT NULL")).rejects.toThrow();
});

test("import skipped counts duplicate import identities, not unrelated id conflicts", async () => {
  await store.solves.add(solve("existing", 1));
  expect(
    await store.solves.addImported([
      {
        ...solve("existing", 1),
        importSource: "synthetic",
        importHash: "different",
      },
    ]),
  ).toEqual({ added: 0, skipped: 0 });
  expect(await store.solves.addImported([])).toEqual({ added: 0, skipped: 0 });
});

test("duplicate import identities within a chunk are counted once as added", async () => {
  const imported = {
    ...solve("first", 1),
    importSource: "synthetic",
    importHash: "same",
  };
  expect(
    await store.solves.addImported([imported, { ...imported, id: "second" }]),
  ).toEqual({ added: 1, skipped: 1 });
});

test("switch rows give every session its newest live solve in one read", async () => {
  await store.sessions.remove(sessionId);
  const a = await store.sessions.create({ name: "A", event: "333" });
  const b = await store.sessions.create({ name: "B", event: "333fm" });
  const empty = await store.sessions.create({ name: "Empty", event: "222" });
  const at = (id: string, session: string, startedAt: number, over = {}) =>
    store.solves.add({ ...solve(id, startedAt), sessionId: session, ...over });
  await at("a1", a.id, 10);
  await at("a2", a.id, 30, { dnf: true });
  await at("a3", a.id, 40);
  await store.solves.remove("a3");
  await at("b1", b.id, 20, { event: "333fm", timeMs: 0, moves: 27 });
  const reads: string[] = [];
  const traced = createStore({
    ...db,
    all: (sql, params) => {
      reads.push(sql);
      return db.all(sql, params);
    },
  });
  const rows = await traced.sessions.switchRows();
  expect(reads).toHaveLength(1);
  expect(rows.map(({ name, last }) => [name, last?.id ?? null])).toEqual([
    ["A", "a2"],
    ["B", "b1"],
    ["Empty", null],
  ]);
  expect(rows[0]?.last).toMatchObject({ dnf: true, sessionId: a.id });
  expect(rows[1]?.last).toMatchObject({ moves: 27, timeMs: 0 });
  expect(rows[2]).toMatchObject({ id: empty.id, archived: false, last: null });
});

test("folders group, place, rename and collapse in one order with root sessions and survive reopening", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cubehaus-folders-"));
  let fileDb: Db | undefined;
  try {
    const path = join(dir, "test.sqlite");
    fileDb = createNodeDb(path);
    await migrate(fileDb);
    let fileStore = createStore(fileDb);
    const A = await fileStore.sessions.create({ name: "A", event: "333" });
    const B = await fileStore.sessions.create({ name: "B", event: "222" });
    const C = await fileStore.sessions.create({ name: "C", event: "444" });
    const root = async () => {
      const [folders, sessions] = await Promise.all([
        fileStore.folders.list(),
        fileStore.sessions.list(),
      ]);
      return [
        ...folders.map((f) => ({ key: f.orderKey, name: `[${f.name}]` })),
        ...sessions
          .filter((s) => s.folderId === null)
          .map((s) => ({ key: s.orderKey, name: s.name })),
      ]
        .sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0))
        .map(({ name }) => name);
    };
    const inside = async (folderId: string) =>
      (await fileStore.sessions.list())
        .filter((s) => s.folderId === folderId)
        .map((s) => s.name);

    // Dropping A on B makes a folder where B stood, holding B then A.
    const F = await fileStore.folders.create("Folder", [B.id, A.id]);
    expect(F).toMatchObject({ name: "Folder", collapsed: false });
    expect(await root()).toEqual(["[Folder]", "C"]);
    expect(await inside(F.id)).toEqual(["B", "A"]);

    // A goes back to the top level before C, then to the end.
    await fileStore.folders.place({ kind: "session", id: A.id }, null, C.id);
    expect(await root()).toEqual(["[Folder]", "A", "C"]);
    await fileStore.folders.place({ kind: "session", id: A.id }, null, null);
    expect(await root()).toEqual(["[Folder]", "C", "A"]);
    // The folder moves among top-level sessions; a session joins it before B.
    await fileStore.folders.place({ kind: "folder", id: F.id }, null, null);
    expect(await root()).toEqual(["C", "A", "[Folder]"]);
    await fileStore.folders.place({ kind: "session", id: C.id }, F.id, B.id);
    expect(await inside(F.id)).toEqual(["C", "B"]);
    expect(await root()).toEqual(["A", "[Folder]"]);

    // Invalid places are refused before anything is written.
    const before = await fileDb.all("SELECT * FROM session ORDER BY id");
    const G = await fileStore.folders.create("Other", [A.id]);
    await expect(
      fileStore.folders.place({ kind: "folder", id: F.id }, F.id, null),
    ).rejects.toThrow(RangeError);
    await expect(
      fileStore.folders.place({ kind: "folder", id: F.id }, G.id, null),
    ).rejects.toThrow(RangeError);
    // `before` must sit where the item goes.
    await expect(
      fileStore.folders.place({ kind: "session", id: A.id }, null, B.id),
    ).rejects.toThrow(RangeError);
    await expect(
      fileStore.folders.place({ kind: "session", id: A.id }, "missing", null),
    ).rejects.toThrow(RangeError);
    await fileStore.folders.place({ kind: "session", id: A.id }, null, null);
    // The folder its last session left goes with it.
    expect((await fileStore.folders.list()).map(({ name }) => name)).toEqual([
      "Folder",
    ]);
    expect(
      (await fileDb.all("SELECT id, folder_id FROM session ORDER BY id")).map(
        (row) => row,
      ),
    ).toEqual(
      (before as { id: string; folder_id: string | null }[]).map(
        ({ id, folder_id }) => ({ id, folder_id }),
      ),
    );

    // A new session lands at the end of the top level, after the folder.
    await fileStore.sessions.create({ name: "D", event: "333" });
    expect((await root()).slice(-1)).toEqual(["D"]);

    await fileStore.folders.rename(F.id, "Cubes");
    await fileStore.folders.collapse(F.id, true);
    const layout = await root();
    await fileDb.close();
    fileDb = createNodeDb(path);
    fileStore = createStore(fileDb);
    expect(await root()).toEqual(
      layout.map((name) => (name === "[Folder]" ? "[Cubes]" : name)),
    );
    expect(
      (await fileStore.folders.list()).find(({ id }) => id === F.id),
    ).toMatchObject({ name: "Cubes", collapsed: true });
    expect(await inside(F.id)).toEqual(["C", "B"]);
  } finally {
    if (fileDb) await fileDb.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("a layout put back restores parents, keys and folders exactly", async () => {
  const B = await store.sessions.create({ name: "B", event: "222" });
  const sessions = await store.sessions.list();
  const layout = {
    sessions: sessions.map(({ id, folderId, orderKey }) => ({
      id,
      folderId,
      orderKey,
    })),
    folders: [],
  };
  const F = await store.folders.create("F", [B.id, sessionId]);
  await store.folders.restoreLayout({
    ...layout,
    folders: [
      { id: F.id, orderKey: F.orderKey, collapsed: false, deleted: true },
    ],
  });
  expect(await store.folders.list()).toEqual([]);
  expect(
    (await store.sessions.list()).map(({ id, folderId, orderKey }) => ({
      id,
      folderId,
      orderKey,
    })),
  ).toEqual(layout.sessions);
});

test("repeats stay out of the series and follow their root", async () => {
  await store.solves.add(
    solve("1", 1000, { timeMs: 10000, scramble: "R U F" }),
  );
  await store.solves.add(
    solve("r1", 5000, { timeMs: 8000, scramble: "ignored", repeatOf: "1" }),
  );
  await store.solves.add(
    solve("r2", 4000, { timeMs: 7500, scramble: "ignored", repeatOf: "1" }),
  );
  // A journal replay writes the same attempt again.
  await store.solves.add(solve("r1", 5000, { timeMs: 8000, repeatOf: "1" }));
  await store.solves.add(solve("2", 2000, { timeMs: 12000 }));

  const series = await store.solves.series(sessionId);
  expect([...series.values]).toEqual([10000, 12000]);
  expect(await store.solves.count(sessionId)).toBe(2);
  expect(await store.solves.progressCounts()).toEqual({ [sessionId]: 2 });
  const page = await store.solves.page(sessionId, { limit: 10 });
  expect(page.map(({ id, repeats }) => [id, repeats])).toEqual([
    ["2", undefined],
    ["1", 2],
  ]);
  const attempts = async () =>
    (await store.repeats.list("1")).map(({ id, timeMs, repeatOf }) => [
      id,
      timeMs,
      repeatOf,
    ]);
  expect(await attempts()).toEqual([
    ["r2", 7500, "1"],
    ["r1", 8000, "1"],
  ]);
  const [first] = await store.repeats.list("1");
  expect(first).toMatchObject({ scramble: "R U F", sessionId, event: "333" });

  await store.repeats.setPenalty("r2", { plus2: 1, dnf: false });
  await store.repeats.setComment("r2", "lucky");
  expect((await store.repeats.list("1"))[0]).toMatchObject({
    plus2: 1,
    comment: "lucky",
  });
  await store.repeats.remove("r2");
  expect(await attempts()).toEqual([["r1", 8000, "1"]]);
  await store.repeats.restore("r2");
  expect((await attempts()).length).toBe(2);

  const other = await store.sessions.create({ name: "Other", event: "333" });
  await store.solves.move(["1"], other.id);
  expect(
    (await store.repeats.list("1")).map(({ sessionId: id }) => id),
  ).toEqual([other.id, other.id]);
  await store.solves.move(["1"], sessionId);
  const receipt = await store.sessions.splitBefore(sessionId, "2", "Before");
  expect((await store.repeats.list("1")).length).toBe(2);
  await store.sessions.undoSplit(receipt);
  await store.sessions.merge([other.id], sessionId);
  expect((await store.repeats.list("1")).length).toBe(2);

  await store.solves.remove("1");
  expect(await store.repeats.list("1")).toEqual([]);
  await store.solves.restore("1");
  expect((await store.repeats.list("1")).length).toBe(2);

  // Deleted for good with its root, after the trash's 30 days.
  await store.solves.remove("1");
  await store.repeats.remove("r1");
  await store.trash.expire(Date.now() + 31 * 86_400_000);
  expect(
    await db.all("SELECT id FROM solve_repeat WHERE solve_id = '1'"),
  ).toEqual([]);
});

test("a repeat of a missing solve or of another repeat is refused", async () => {
  await store.solves.add(solve("1", 1000));
  await store.solves.add(solve("r1", 2000, { repeatOf: "1" }));
  await expect(
    store.solves.add(solve("r2", 3000, { repeatOf: "r1" })),
  ).rejects.toThrow();
  await expect(
    store.solves.add(solve("r3", 3000, { repeatOf: "nothing" })),
  ).rejects.toThrow();
});

test("trainer attempts stay apart from solves and survive a backup", async () => {
  await store.solves.add(solve("1", 1000, { timeMs: 10000 }));
  await store.trainer.putCase({
    setId: "pll",
    caseId: "pll-T",
    card: '{"due":1}',
    dueAt: 9000,
  });
  await store.trainer.putCase({
    setId: "pll",
    caseId: "pll-Y",
    card: '{"due":2}',
    dueAt: 8000,
  });
  await store.trainer.addAttempt({
    id: "t1",
    setId: "pll",
    caseId: "pll-T",
    mode: "picture",
    auf: 2,
    scramble: null,
    recogMs: 640,
    execMs: 1830,
    missed: false,
    grade: "good",
    at: 3000,
  });
  await store.trainer.addAttempt({
    id: "t2",
    setId: "pll",
    caseId: "pll-Y",
    mode: "scramble",
    auf: 0,
    scramble: "R U R' U'",
    recogMs: null,
    execMs: 2400,
    missed: false,
    grade: "good",
    at: 4000,
  });
  // A split attempt: recognition marked by a press, execution from it to the stop.
  await store.trainer.addAttempt({
    id: "t3",
    setId: "pll",
    caseId: "pll-T",
    mode: "scramble",
    auf: 1,
    scramble: "R U R' U'",
    recogMs: 520,
    execMs: 1700,
    split: true,
    missed: false,
    grade: "good",
    at: 5000,
  });
  await store.trainer.markAttempt("t2", { missed: true, grade: "again" });
  // A saved schedule replaces the old one; a case taken out keeps its attempts.
  await store.trainer.putCase({
    setId: "pll",
    caseId: "pll-T",
    card: '{"due":3}',
    dueAt: 20000,
  });
  await store.trainer.removeCase("pll", "pll-Y");

  // Solves see none of it.
  expect([...(await store.solves.series(sessionId)).values]).toEqual([10000]);
  expect(await store.solves.count(sessionId)).toBe(1);
  expect(await store.solves.progressCounts()).toEqual({ [sessionId]: 1 });

  const cases = await store.trainer.cases("pll");
  expect(cases.map((c) => [c.caseId, c.card, c.dueAt])).toEqual([
    ["pll-T", '{"due":3}', 20000],
  ]);
  const attempts = await store.trainer.attempts("pll");
  expect(
    attempts.map((a) => [
      a.id,
      a.recogMs,
      a.execMs,
      a.split,
      a.missed,
      a.grade,
    ]),
  ).toEqual([
    ["t1", 640, 1830, false, false, "good"],
    ["t2", null, 2400, false, true, "again"],
    ["t3", 520, 1700, true, false, "good"],
  ]);
  expect(await store.trainer.attempts("oll")).toEqual([]);
  // An answer taken back counts nowhere until it is given again.
  await store.settings.setAll({ "trainer.undone.t2": "1" });
  expect((await store.trainer.attempts("pll")).map((a) => a.id)).toEqual([
    "t1",
    "t3",
  ]);
  await store.settings.setAll({ "trainer.undone.t2": "0" });
  expect(await store.trainer.attempts("pll")).toEqual(attempts);
  // A kept attempt's scramble written again (a cross's own length given after Y/N):
  // the rest of the row stays.
  await store.trainer.rewriteAttempt("t3", { scramble: "R U R' U' // 7" });
  const rewritten = (await store.trainer.attempts("pll")).find(
    (a) => a.id === "t3",
  );
  expect(rewritten).toEqual({
    ...attempts.find((a) => a.id === "t3"),
    scramble: "R U R' U' // 7",
  });
  await store.trainer.rewriteAttempt("t3", { scramble: "R U R' U'" });

  // The backup carries both tables, and a restore into a fresh file gives them back.
  const { snapshot, restore } = await import("./backup");
  const backup = await snapshot(db);
  const other = createNodeDb(":memory:");
  await migrate(other);
  await restore(other, backup);
  const back = createStore(other);
  expect((await back.trainer.cases("pll")).map((c) => c.caseId)).toEqual([
    "pll-T",
  ]);
  expect(await back.trainer.attempts("pll")).toEqual(attempts);
  // Taken out stays taken out after the restore; putting it back keeps its attempts.
  await back.trainer.putCase({
    setId: "pll",
    caseId: "pll-Y",
    card: "{}",
    dueAt: 1,
  });
  expect((await back.trainer.cases("pll")).map((c) => c.caseId)).toEqual([
    "pll-T",
    "pll-Y",
  ]);
  await other.close();
});

test("a case taken out and put back keeps its schedule", async () => {
  const db = createNodeDb(":memory:");
  await migrate(db);
  const store = createStore(db);
  await store.trainer.putCase({
    setId: "pll",
    caseId: "pll-T",
    card: '{"reps":4}',
    dueAt: 500,
  });
  await store.trainer.removeCase("pll", "pll-T");
  expect(await store.trainer.cases("pll")).toEqual([]);
  expect(await store.trainer.restoreCase("pll", "pll-T")).toBe(true);
  const [back] = await store.trainer.cases("pll");
  expect(back).toMatchObject({
    caseId: "pll-T",
    card: '{"reps":4}',
    dueAt: 500,
  });
  // A case never added, or one in already, has nothing to bring back.
  expect(await store.trainer.restoreCase("pll", "pll-Y")).toBe(false);
  expect(await store.trainer.restoreCase("pll", "pll-T")).toBe(false);
  await db.close();
});

test("a solve keeps its cross colour; one without reads with none", async () => {
  await store.solves.add(solve("1", 1, { crossColour: "yellow" }));
  await store.solves.add(solve("2", 2));
  expect(await store.solves.get("1")).toMatchObject({ crossColour: "yellow" });
  expect(await store.solves.get("2")).not.toHaveProperty("crossColour");
  const page = await store.solves.page(sessionId, { limit: 10 });
  expect(page.map((s) => s.crossColour ?? null)).toEqual([null, "yellow"]);
});

test("colour series: the scope's solves with a cross colour, oldest first, DNF infinite", async () => {
  await store.solves.add(solve("1", 1, { crossColour: "white" }));
  await store.solves.add(solve("2", 2));
  await store.solves.add(
    solve("3", 3, { crossColour: "yellow", plus2: 1, timeMs: 12000 }),
  );
  await store.solves.add(solve("4", 4, { crossColour: "yellow", dnf: true }));
  await store.solves.add(solve("5", 5, { crossColour: "white" }));
  await store.solves.remove("5");
  const other = await store.sessions.create({ name: "B", event: "333" });
  await store.solves.add({
    ...solve("6", 6, { crossColour: "green" }),
    sessionId: other.id,
  });
  const series = await store.solves.colourSeries({
    kind: "session",
    id: sessionId,
    event: "333",
  });
  expect(series.colours).toEqual(["white", "yellow", "yellow"]);
  expect([...series.values]).toEqual([10000, 14000, Infinity]);
  expect([...series.startedAt]).toEqual([1, 3, 4]);
  const both = await store.solves.colourSeries({
    kind: "selection",
    ids: [sessionId, other.id],
    event: "333",
  });
  expect(both.colours).toEqual(["white", "yellow", "yellow", "green"]);
});

test("a series says each solve's session and row, and its rows read back as solves", async () => {
  const other = await store.sessions.create({ name: "B", event: "333" });
  await store.solves.add(solve("a", 1));
  await store.solves.add({ ...solve("b", 2), sessionId: other.id });
  await store.solves.add(solve("c", 3));
  await store.solves.add({ ...solve("d", 3), sessionId: other.id });
  await store.solves.add(solve("x", 2));
  await store.solves.remove("x");
  const series = await store.solves.scopedSeries({
    kind: "selection",
    ids: [sessionId, other.id],
    event: "333",
  });
  expect(
    Array.from(series.session ?? [], (no) => series.sessionIds?.[no]),
  ).toEqual([sessionId, other.id, sessionId, other.id]);
  const rows = [...(series.row ?? [])];
  const ids = async (asked: number[]) =>
    (await store.solves.atRows(asked)).map(({ id }) => id);
  expect(await ids(rows)).toEqual(["a", "b", "c", "d"]);
  expect(await ids([rows[3] as number, rows[0] as number])).toEqual(["d", "a"]);
  expect(await ids([])).toEqual([]);
  await store.solves.remove("a");
  expect(await ids(rows)).toEqual(["b", "c", "d"]);
});

test("a drill's solves are marked: by what they say, else by their scramble, a lone lucky cross not", async () => {
  const standard = "D2 B2 U' F2 L2 U R2 D' B2 U2 L' F D2 R B' U L2 D F' R2";
  const pll = "R U R' U' R' F R2 U' R' U' R U R' F'";
  // A cross that came solved on D, and nothing else home with it.
  const cross = "D R' D2 F' D2 L2 U2 B R2 B' R2 F U2 F2 L' F L2 U' L R' D'";
  const marks = async () => {
    const { drill, row } = await store.solves.scopedSeries({
      kind: "session",
      id: sessionId,
      event: "333",
    });
    return Array.from(row ?? [], (_, i) => drill?.[i] ?? 0);
  };
  expect(await marks()).toEqual([]);
  await store.solves.add(solve("a", 1, { scramble: standard }));
  await store.solves.add(solve("b", 2, { scramble: cross }));
  await store.solves.add(solve("c", 3, { scramble: "" }));
  expect(await marks()).toEqual([0, 0, 0]);
  await store.solves.add(solve("d", 4, { scramble: pll }));
  // An easy cross leaves no trace in its scramble: the solve says it.
  await store.solves.add(
    solve("e", 5, { scramble: standard, drill: "easy-cross" }),
  );
  expect(await marks()).toEqual([0, 0, 0, 1, 1]);
  await store.solves.add(solve("f", 6, { scramble: cross }));
  await store.solves.add(solve("g", 7, { scramble: standard }));
  await store.solves.add(solve("h", 8, { scramble: cross }));
  await store.solves.add(solve("i", 9, { scramble: cross }));
  expect(await marks()).toEqual([0, 0, 0, 1, 1, 1, 0, 1, 1]);
  // Nothing was written; the name of the drill comes back with its solve alone.
  const page = await store.solves.page(sessionId, { limit: 9 });
  expect(page.filter((each) => each.drill).map(({ id }) => id)).toEqual(["e"]);
  expect(
    await db.all(
      "SELECT id, import_extra FROM solve WHERE import_extra IS NOT NULL",
    ),
  ).toEqual([{ id: "e", import_extra: '{"v":1,"drill":"easy-cross"}' }]);
  // Seen by a store opened on them all at once too.
  expect(
    (
      await createStore(db).solves.scopedSeries({
        kind: "session",
        id: sessionId,
        event: "333",
      })
    ).drill,
  ).toEqual(Uint8Array.from([0, 0, 0, 1, 1, 1, 0, 1, 1]));
  // The newest gone for good and another in its row: read anew.
  await db.batch([{ sql: "DELETE FROM solve WHERE id IN ('i', 'h')" }]);
  await store.solves.add(solve("j", 10, { scramble: standard }));
  expect(await marks()).toEqual([0, 0, 0, 1, 1, 1, 0, 0]);
});

test("the parts and the cross colours are of the solves the page counts: no drill among full solves", async () => {
  const standard = "D2 B2 U' F2 L2 U R2 D' B2 U2 L' F D2 R B' U L2 D F' R2";
  const parts = (cross: number) => ({
    scramble: standard,
    crossColour: "white" as const,
    timeMs: 8000 + cross,
    splits: [
      { name: "Cross", durationMs: cross },
      { name: "F2L", durationMs: 8000 },
    ],
  });
  const scope = { kind: "session", id: sessionId, event: "333" } as const;
  const read = async () => ({
    crosses: (await store.solves.splitSeries(sessionId)).map(
      (each) => each[0]?.durationMs,
    ),
    values: [...(await store.solves.colourSeries(scope)).values],
  });
  await store.solves.add(solve("1", 1, parts(2000)));
  await store.solves.add(
    solve("2", 2, { ...parts(300), drill: "cross-solved" }),
  );
  await store.solves.add(solve("3", 3, parts(2100)));
  expect(await read()).toEqual({
    crosses: [2000, 2100],
    values: [10_000, 10_100],
  });
  // Mostly drills: the page is of them, and so are these.
  for (const id of ["4", "5", "6"])
    await store.solves.add(
      solve(id, Number(id), { ...parts(400), drill: "cross-solved" }),
    );
  expect((await read()).crosses).toEqual([300, 400, 400, 400]);
});

test("a 3×3 progress series leaves the scrambles to a read of their own, in the same order", async () => {
  await store.solves.add(solve("1", 2, { scramble: "F", crossColour: "red" }));
  await store.solves.add(solve("2", 1, { scramble: "R U" }));
  await store.solves.add(solve("3", 3, { scramble: "D2" }));
  await store.solves.remove("3");
  const scope = { kind: "session", id: sessionId, event: "333" } as const;
  const series = await store.solves.scopedSeries(scope);
  expect([...series.startedAt]).toEqual([1, 2]);
  expect(series).not.toHaveProperty("scrambles");
  expect(await store.solves.scopedScrambles(scope)).toEqual({
    scrambles: ["R U", "F"],
    crossColours: [null, "red"],
  });
  const timed = await store.sessions.create({ name: "2x2", event: "222" });
  expect(
    await store.solves.scopedScrambles({
      kind: "session",
      id: timed.id,
      event: "222",
    }),
  ).toEqual({ scrambles: [], crossColours: [] });
});

test("scramble reads cross empty pages and stop between sparse matches", async () => {
  const other = await store.sessions.create({ name: "Other", event: "333" });
  await store.solves.add(solve("1", 2, { scramble: "F" }));
  await store.solves.add(solve("2", 3, { sessionId: other.id }));
  await store.solves.add(solve("3", 1, { scramble: "U" }));
  await db.batch([
    { sql: "UPDATE solve SET rowid = 6000 WHERE id = '2'" },
    { sql: "UPDATE solve SET rowid = 1000000 WHERE id = '3'" },
  ]);
  const scope = { kind: "session", id: sessionId, event: "333" } as const;
  const stop = new AbortController();
  const reading = store.solves.scopedScrambles(scope, stop.signal);
  setTimeout(() => stop.abort(), 0);
  await expect(reading).rejects.toMatchObject({ name: "AbortError" });
  expect((await store.solves.scopedScrambles(scope)).scrambles).toEqual([
    "U",
    "F",
  ]);
});

test("a solve saved while many scrambles are read is not held until the read ends", async () => {
  const count = 12_000;
  await store.solves.addImported(
    Array.from({ length: count }, (_, index) => ({
      // Written newest first, so the read must sort them.
      ...solve(`i${index}`, count - index, { scramble: `R${index}` }),
      input: "imported" as const,
      importSource: "test",
      importHash: String(index),
    })),
  );
  const scope = { kind: "session", id: sessionId, event: "333" } as const;
  const order: string[] = [];
  const read = store.solves.scopedScrambles(scope).then((result) => {
    order.push("read");
    return result;
  });
  await Promise.resolve();
  await store.solves.add(solve("new", count + 1, { scramble: "F" }));
  order.push("saved");
  const { scrambles } = await read;
  expect(order).toEqual(["saved", "read"]);
  expect(scrambles.slice(0, 2)).toEqual([`R${count - 1}`, `R${count - 2}`]);
  expect(scrambles.at(-2)).toBe("R0");
});

test("batching trainer membership matches individual writes and rolls back on failure", async () => {
  const other = createNodeDb(":memory:");
  await migrate(other);
  const single = createStore(other, () => clock);
  const batch = createStore(db, () => clock);
  const setId = "pll";
  const seed = (caseId: string, card: string, dueAt: number) => ({
    caseId,
    card,
    dueAt,
  });
  const rows = (from: Db) =>
    from.all("SELECT * FROM trainer_case ORDER BY set_id, case_id");
  try {
    for (const { trainer } of [single, batch]) {
      await trainer.putCase({ setId, ...seed("pll-T", "active", 500) });
      await trainer.putCase({ setId, ...seed("pll-Y", "scheduled", 900) });
      await trainer.removeCase(setId, "pll-Y");
    }
    clock += 100;
    const added = [
      seed("pll-T", "unused", clock),
      seed("pll-Y", "unused", clock),
      seed("pll-Ua", "fresh", clock),
    ];
    const active = new Set(
      (await single.trainer.cases(setId)).map((r) => r.caseId),
    );
    for (const entry of added) {
      if (active.has(entry.caseId)) continue;
      if (!(await single.trainer.restoreCase(setId, entry.caseId)))
        await single.trainer.putCase({ setId, ...entry });
    }
    await batch.trainer.setCaseMembership(setId, added, []);
    expect(await rows(db)).toEqual(await rows(other));

    clock += 100;
    for (const { caseId } of added)
      await single.trainer.removeCase(setId, caseId);
    await batch.trainer.setCaseMembership(
      setId,
      [],
      added.map((r) => r.caseId),
    );
    expect(await rows(db)).toEqual(await rows(other));

    await db.batch([
      {
        sql: `CREATE TRIGGER reject_case BEFORE INSERT ON trainer_case
        WHEN NEW.case_id = 'rejected' BEGIN SELECT RAISE(ABORT, 'test rejection'); END`,
      },
    ]);
    const before = await rows(db);
    await expect(
      batch.trainer.setCaseMembership(
        setId,
        [
          seed("pll-T", "unused", clock),
          seed("new", "fresh", clock),
          seed("rejected", "fresh", clock),
        ],
        [],
      ),
    ).rejects.toThrow("test rejection");
    expect(await rows(db)).toEqual(before);
  } finally {
    await other.close();
  }
});

test("a solve's mark is kept on its comment's last line and read back apart from it", async () => {
  await store.solves.add(
    solve("1", 1, { comment: "Lost a pair", mark: "f2l" }),
  );
  await store.solves.add(solve("2", 2, { mark: "pll" }));
  await store.solves.add(solve("3", 3, { comment: "plain" }));
  const raw = await db.all<{ id: string; comment: string | null }>(
    "SELECT id, comment FROM solve ORDER BY id",
  );
  expect(raw).toEqual([
    { id: "1", comment: "Lost a pair\n#f2l" },
    { id: "2", comment: "#pll" },
    { id: "3", comment: "plain" },
  ]);
  expect(await store.solves.get("1")).toMatchObject({
    comment: "Lost a pair",
    mark: "f2l",
  });
  expect(await store.solves.get("2")).toMatchObject({
    comment: null,
    mark: "pll",
  });
  expect(await store.solves.get("3")).toMatchObject({ comment: "plain" });
  expect((await store.solves.get("3"))?.mark).toBeUndefined();
  // A comment written as stored (app-state packs the mark in) keeps both.
  await store.solves.setComment("3", "plain\n#lockup");
  expect(await store.solves.get("3")).toMatchObject({
    comment: "plain",
    mark: "lockup",
  });
});

test("an old solve's comment reads as before, a hand-written last line `#oll` as its mark", async () => {
  await db.batch([
    {
      sql: `INSERT INTO solve (id, session_id, event, time_ms, dnf, scramble, started_at,
        inspection_ms, comment, input, updated_at) VALUES
        ('old1', ?1, '333', 9000, 0, '', 5, NULL, 'Nice #1', 'keyboard', 1),
        ('old2', ?1, '333', 9000, 0, '', 6, NULL, NULL, 'keyboard', 1),
        ('old3', ?1, '333', 9000, 0, '', 7, NULL, 'bad last layer
#oll', 'keyboard', 1)`,
      params: [sessionId],
    },
  ]);
  expect(await store.solves.get("old1")).toMatchObject({ comment: "Nice #1" });
  expect(await store.solves.get("old2")).toMatchObject({ comment: null });
  expect((await store.solves.get("old1"))?.mark).toBeUndefined();
  expect((await store.solves.get("old2"))?.mark).toBeUndefined();
  expect(await store.solves.get("old3")).toMatchObject({
    comment: "bad last layer",
    mark: "oll",
  });
});

test("the starter stays when it already has session settings", async () => {
  const starter = await store.sessions.create(
    { name: "3×3", event: "333" },
    { starter: true },
  );
  await store.settings.set(`settings.session.${starter.id}`, "{}");
  const result = await store.importBatch({
    ...cubeTimePlan("cubetime", [{}]),
    retireStarter: true,
  });
  expect(result.removedStarter).toBe(false);
  expect(await store.sessions.list()).toContainEqual(starter);
});

test("an import keeps the starter if another writer adopts it before the batch", async () => {
  const starter = await store.sessions.create(
    { name: "3×3", event: "333" },
    { starter: true },
  );
  const other = createStore({
    ...db,
    async batch(statements) {
      await store.sessions.adopt(starter.id);
      await db.batch(statements);
    },
  });
  const result = await other.importBatch({
    ...cubeTimePlan("cubetime", [{}]),
    retireStarter: true,
  });
  expect(result.removedStarter).toBe(false);
  expect(await store.sessions.list()).toContainEqual(starter);
});

test("undoing a file restores the generated session it retired with its original ID", async () => {
  const starter = await store.sessions.create(
    { name: "3×3", event: "333" },
    { starter: true },
  );
  const before = await store.sessions.list();
  const result = await store.importBatch({
    ...cubeTimePlan("cubetime", [{}]),
    retireStarter: true,
  });
  expect(result.removedStarter).toBe(true);
  await store.undoImport(result.undoToken as string);
  expect(await store.sessions.list()).toEqual(before);
  expect(await store.settings.get(starterKey)).toBe(starter.id);
});

test("undo leaves a replacement starter alone", async () => {
  await store.sessions.create({ name: "3×3", event: "333" }, { starter: true });
  const result = await store.importBatch({
    ...cubeTimePlan("cubetime", [{}]),
    retireStarter: true,
  });
  const next = await store.sessions.create(
    { name: "New", event: "333" },
    { starter: true },
  );
  await store.undoImport(result.undoToken as string);
  expect((await store.sessions.list()).map(({ id }) => id)).toEqual([
    sessionId,
    next.id,
  ]);
  expect(await store.settings.get(starterKey)).toBe(next.id);
});

test("undo import keeps edits, repeat parents and later manual solves, even after reimport", async () => {
  const file = cubeTimePlan("cstimer", [
    {},
    { startedAt: 20000 },
    { startedAt: 30000 },
  ]);
  const first = await store.importBatch(file);
  expect(first.undoToken).toBeTruthy();
  const target = first.sessionIds[0] as string;
  expect((await store.importBatch(file)).added).toBe(0);
  await store.solves.add(solve("later", 40000, { sessionId: target }));
  await db.batch([
    { sql: "UPDATE solve SET comment='edited' WHERE started_at=20000" },
    {
      sql: "INSERT INTO solve_repeat(id,solve_id,time_ms,started_at,input,updated_at) SELECT 'repeat',id,1000,31000,'keyboard',1 FROM solve WHERE started_at=30000",
    },
  ]);
  await store.undoImport(first.undoToken as string);
  expect(
    await db.all("SELECT started_at,comment FROM solve ORDER BY started_at"),
  ).toEqual([
    { started_at: 20000, comment: "edited" },
    { started_at: 30000, comment: null },
    { started_at: 40000, comment: null },
  ]);
  expect((await store.importBatch(file)).added).toBe(1);
  await expect(store.undoImport(first.undoToken as string)).rejects.toThrow();
  expect(await store.solves.count(target)).toBe(4);
});

test("undo import reverses clean penalty patches only", async () => {
  await store.importBatch(cubeTimePlan("cubetime", [{}, { startedAt: 20000 }]));
  const patch = await store.importBatch(
    cubeTimePlan("cstimer", [{ plus2: 1 }, { startedAt: 20000, dnf: true }]),
  );
  expect(patch.penalized).toBe(2);
  await db.batch([
    { sql: "UPDATE solve SET comment='new note' WHERE started_at=20000" },
  ]);
  await store.undoImport(patch.undoToken as string);
  expect(
    await db.all("SELECT plus2,dnf,comment FROM solve ORDER BY started_at"),
  ).toEqual([
    { plus2: 0, dnf: 0, comment: null },
    { plus2: 0, dnf: 1, comment: "new note" },
  ]);
});

test("the receipt follows committed files; a refused undo rolls back all rows", async () => {
  const original = cubeTimePlan("cstimer", [{}]);
  const initial = await store.importBatch(original);
  const extra = cubeTimePlan("cstimer", [{}, { startedAt: 30000 }]);
  const next = await store.importBatch({
    ...extra,
    sessions: extra.sessions.map((session) => ({
      ...session,
      meta: '{"new":true}',
    })),
  });
  await expect(store.undoImport(initial.undoToken as string)).rejects.toThrow();
  await db.batch([
    {
      sql: "CREATE TRIGGER refuse BEFORE DELETE ON import_session BEGIN SELECT RAISE(ABORT,'no'); END",
    },
  ]);
  await expect(store.undoImport(next.undoToken as string)).rejects.toThrow();
  expect(await db.all("SELECT count(*) AS n FROM solve")).toEqual([{ n: 2 }]);
  await db.batch([{ sql: "DROP TRIGGER refuse" }]);
  await store.undoImport(next.undoToken as string);
  expect(await db.all("SELECT count(*) AS n FROM solve")).toEqual([{ n: 1 }]);
  expect(
    await db.all("SELECT session_id,source_meta FROM import_session"),
  ).toEqual([{ session_id: initial.sessionIds[0], source_meta: "{}" }]);
});

test("the sync journal sees the undo but never the local receipt", async () => {
  await installSyncJournal(db);
  await db.batch([{ sql: "UPDATE sync_meta SET account='active'" }]);
  const file = await store.importBatch(
    cubeTimePlan("cstimer", [{}, { startedAt: 20000 }]),
  );
  await db.batch([
    {
      sql: "UPDATE solve SET comment='from another device' WHERE started_at=20000",
    },
  ]);
  await store.undoImport(file.undoToken as string);
  expect(await db.all("SELECT comment FROM solve")).toEqual([
    { comment: "from another device" },
  ]);
  expect(
    await db.all(
      "SELECT count(*) AS n FROM sync_outbox WHERE table_name='solve' AND json_extract(payload,'$.purge')=1",
    ),
  ).toEqual([{ n: 1 }]);
  expect(
    await db.all("SELECT count(*) AS n FROM sync_outbox WHERE payload LIKE ?", [
      `%${file.undoToken}%`,
    ]),
  ).toEqual([{ n: 0 }]);
});

test("a scope's series is what the table holds, after every kind of write, read off it once between two", async () => {
  const other = await store.sessions.create({ name: "B", event: "333" });
  const two = await store.sessions.create({ name: "2", event: "222" });
  const scopes = [
    { kind: "session", id: sessionId, event: "333" },
    { kind: "selection", ids: [sessionId, other.id], event: "333" },
    { kind: "session", id: two.id, event: "222" },
  ] as const;
  const reads = vi.spyOn(db, "all");
  const tableReads = () =>
    reads.mock.calls.filter(([sql]) => sql.includes("FROM solve NOT INDEXED"))
      .length;
  const check = async () => {
    reads.mockClear();
    const got = await Promise.all(
      scopes.map((scope) => store.solves.scopedSeries(scope)),
    );
    expect(tableReads()).toBeLessThanOrEqual(1);
    for (const [i, scope] of scopes.entries()) {
      const ids = scope.kind === "session" ? [scope.id] : scope.ids;
      const rows = await db.all<Record<string, number>>(
        `SELECT CASE WHEN dnf = 1 THEN 1e999 ELSE time_ms + 2000 * plus2 END AS "values",
          started_at AS startedAt, plus2, COALESCE(inspection_ms, -1) AS inspectionMs,
          (SELECT rowid FROM session WHERE id = session_id) AS session, rowid AS row
        FROM solve WHERE deleted_at IS NULL AND session_id IN (${ids.map(() => "?")})
        ORDER BY started_at, id`,
        ids,
      );
      for (const name of [
        "values",
        "startedAt",
        "plus2",
        "inspectionMs",
        "session",
        "row",
      ] as const)
        expect(Array.from(got[i]?.[name] ?? []), name).toEqual(
          rows.map((row) => row[name]),
        );
    }
  };
  await check();
  // Written out of order, several at one moment, their ids against the order written.
  for (const [i, id] of ["f", "b", "e", "a", "d", "c"].entries())
    await store.solves.add({
      ...solve(id, [5, 3, 5, 3, 9, 3][i] as number, {
        timeMs: 9000 + i,
        plus2: i % 3,
        inspectionMs: i % 2 ? i * 100 : null,
      }),
      sessionId: [sessionId, other.id, two.id][i % 3] as string,
      event: i % 3 === 2 ? "222" : "333",
    });
  await check();
  await check();
  expect(tableReads()).toBe(0);
  await store.solves.setPenalty("b", { plus2: 0, dnf: true });
  await check();
  await store.solves.remove("f");
  await check();
  await store.solves.restore("f");
  await db.batch([{ sql: "DELETE FROM solve WHERE id = 'c'" }]);
  await check();
  await store.sessions.remove(other.id);
  expect((await store.solves.scopedSeries(scopes[1])).values).toHaveLength(2);
});

test("a solve written between two pages of the table is in the series asked for before it", async () => {
  await store.solves.addImported(
    Array.from({ length: 10_050 }, (_, i) => ({
      ...solve(`p${String(i).padStart(5, "0")}`, i + 10),
      importSource: "cstimer",
      importHash: `h${i}`,
    })),
  );
  const asked = store.solves.scopedSeries({
    kind: "session",
    id: sessionId,
    event: "333",
  });
  const saved = store.solves.add(solve("late", 5, { timeMs: 1234 }));
  await saved;
  const { values } = await asked;
  expect(values).toHaveLength(10_051);
  expect(values[0]).toBe(1234);
});

test("a thousand solves deleted together are one write, and every one is in the trash", async () => {
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    let writes = 0;
    const store = createStore({
      ...db,
      batch(statements) {
        writes++;
        return db.batch(statements);
      },
    });
    const session = await store.sessions.create({ name: "3×3", event: "333" });
    const ids = Array.from({ length: 1000 }, (_, n) => `solve-${n}`);
    await db.batch(
      ids.map((id, n) => ({
        sql: `INSERT INTO solve (id, session_id, event, time_ms, scramble, started_at, input, updated_at)
          VALUES (?, ?, '333', 10000, 'R U', ?, 'keyboard', 1)`,
        params: [id, session.id, n],
      })),
    );
    writes = 0;
    await store.solves.removeAll(ids);
    expect(writes).toBe(1);
    expect(await store.solves.count(session.id)).toBe(0);
    const at = Date.now();
    expect(await store.trash.list(at)).toHaveLength(500);
    expect(
      await db.all("SELECT id FROM solve WHERE deleted_at IS NOT NULL"),
    ).toHaveLength(1000);
    await store.solves.restoreAll(ids);
    expect(writes).toBe(2);
    expect(await store.solves.count(session.id)).toBe(1000);
  } finally {
    await db.close();
  }
});
