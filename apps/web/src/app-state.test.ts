import { ok } from "node:assert/strict";
import type { Session, Solve } from "@cubehaus/core";
import { shownAverage, statOf } from "@cubehaus/stats";
import { createStore, migrate } from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { expect, test, vi } from "vitest";
import { createAppState } from "./app-state";
import { createNoteJournal } from "./db/notes";
import { createPendingJournal, memoryStorage } from "./db/pending";
import { createTimerController } from "./useTimer";

function solve(
  session: Session,
  n: number,
  timeMs: number,
  patch?: Partial<Solve>,
): Solve {
  return {
    id: String(n).padStart(5, "0"),
    sessionId: session.id,
    event: session.event,
    timeMs,
    plus2: 0,
    dnf: false,
    scramble: "R U",
    startedAt: n,
    inspectionMs: null,
    comment: null,
    input: "keyboard",
    ...patch,
  };
}

async function setup() {
  const db = createNodeDb(":memory:");
  await migrate(db);
  const store = createStore(db);
  const journal = createPendingJournal(memoryStorage());
  const app = createAppState(journal, () => {});
  return {
    db,
    store,
    app,
    journal,
    open: () => app.open({ kind: "persistent", store }),
  };
}

test("busy recovery publishes the persistent store and flushes a pending solve once", async () => {
  const { db, app, store, journal } = await setup();
  try {
    const session = await store.sessions.create({
      name: "Three",
      event: "333",
    });
    const pending = solve(session, 1, 1000, { sessionId: "" });
    const save = vi.spyOn(store.solves, "add");
    await app.open({ kind: "busy" });
    await app.add(pending);
    expect(app.view.dbState?.kind).toBe("busy");
    expect(app.view.rows[0]?.solve).toEqual(pending);
    expect(journal.all()).toEqual([pending]);
    expect(save).not.toHaveBeenCalled();

    const list = vi.spyOn(store.sessions, "list");
    const persistent = { kind: "persistent", store } as const;
    await Promise.all([
      app.open(persistent),
      app.open(persistent),
      app.open({ kind: "busy" }),
    ]);
    expect(app.view.dbState?.kind).toBe("persistent");
    expect(app.view.current).toEqual(session);
    expect(app.view.rows[0]?.solve.id).toBe(pending.id);
    expect(list).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledExactlyOnceWith({
      ...pending,
      sessionId: session.id,
    });
    expect(journal.all()).toEqual([]);
    expect(await store.solves.count(session.id)).toBe(1);
  } finally {
    await db.close();
  }
});

test("the fifth row and current ao5 match statOf as shown, and penalty undo restores both exactly", async () => {
  const { db, app, open } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    const values = [1000, 2000, 3000, 8000, 4000];
    for (const [i, ms] of values.entries())
      await app.add(solve(session, i, ms));
    const ao5 = shownAverage(statOf(values, { kind: "ao", n: 5 }));
    expect(app.view.stats.ao5).toBe(ao5);
    expect(app.view.rows[0]).toMatchObject({ no: 5, ao5 });
    const latest = app.view.rows[0];
    ok(latest);
    await app.penalty(latest.solve, "plus2");
    expect(app.view.stats.ao5).toBe(
      shownAverage(
        statOf([1000, 2000, 3000, 8000, 6000], { kind: "ao", n: 5 }),
      ),
    );
    expect(app.view.stats["ao5-best"]).toBe(app.view.stats.ao5);
    await app.undo();
    expect(app.view.stats.ao5).toBe(ao5);
    expect(app.view.rows[0]?.ao5).toBe(ao5);
  } finally {
    await db.close();
  }
});

test("delete undo restores order even with tied timestamps and a later insertion", async () => {
  const { db, app, store, open } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    const one = solve(session, 1, 1000);
    const two = solve(session, 2, 2000, { startedAt: 1 });
    const three = solve(session, 3, 3000, { startedAt: 1 });
    await app.add(two);
    await app.add(one);
    await app.deleteSolve(two);
    await app.add(three);
    await app.undo();
    expect(app.view.rows.map(({ solve }) => solve.id)).toEqual([
      three.id,
      two.id,
      one.id,
    ]);
    expect(app.view.stats.mo3).toBe(2000);
    await app.setComment(two, "practice");
    expect(app.view.rows[1]?.solve.comment).toBe("practice");
    await app.undo();
    expect(app.view.rows[1]?.solve.comment).toBeNull();

    // A reconstruction is saved as it is typed: the whole sitting is one undo. The
    // comment that held the moves goes over with the first save and comes back with it.
    const row = () => app.view.rows[1]?.solve as Solve;
    await app.setComment(two, "R U R' U'");
    await app.setReconstruction(row(), "R U R' U'", null);
    expect(row()).toMatchObject({ solution: "R U R' U'", comment: null });
    await app.setReconstruction(row(), "R U R' U' // cross\nF");
    await app.setReconstruction(row(), "R U R' U' // cross\nF R // 1st pair");
    expect((await store.solves.get(two.id))?.solution).toBe(
      "R U R' U' // cross\nF R // 1st pair",
    );
    await app.undo();
    expect(row()).toMatchObject({ solution: null, comment: "R U R' U'" });
    expect(await store.solves.get(two.id)).toMatchObject({
      solution: null,
      comment: "R U R' U'",
    });
    // Emptied, it is no reconstruction at all.
    await app.setReconstruction(row(), "R U");
    await app.setReconstruction(row(), "  \n");
    expect(row().solution).toBeNull();
  } finally {
    await db.close();
  }
});

test("deleting the open session prefers the previous neighbour, then the next, and undo reopens it", async () => {
  const { db, app, store, open } = await setup();
  try {
    await open();
    const first = app.view.current;
    ok(first);
    await app.newSession("Two", "222");
    const second = app.view.current;
    ok(second);
    await app.newSession("Four", "444");
    await app.selectSession(second.id);
    await app.deleteSessions([second.id]);
    expect(app.view.current?.id).toBe(first.id);
    expect(await store.settings.get("session.current")).toBe(first.id);
    await app.deleteSessions([first.id]);
    expect(app.view.current?.event).toBe("444");
    await app.undo();
    expect(app.view.current?.id).toBe(first.id);
  } finally {
    await db.close();
  }
});

test("deleting the only session opens a fresh 3×3", async () => {
  const { db, app, open } = await setup();
  try {
    await open();
    const first = app.view.current;
    ok(first);
    await app.deleteSessions([first.id]);
    expect(app.view.sessions).toEqual([app.view.current]);
    expect(app.view.current).toMatchObject({ event: "333", name: "3×3" });
    expect(app.view.current?.id).not.toBe(first.id);
  } finally {
    await db.close();
  }
});

test("a visited session is open for a while: its solves show, and the one open last stays as it was", async () => {
  const { db, app, store, open } = await setup();
  try {
    await open();
    const a = app.view.current;
    ok(a);
    for (const n of [1, 2]) await app.add(solve(a, n, 10000 + n));
    await app.newSession("B", "333");
    const b = app.view.current;
    ok(b);
    await app.add(solve(b, 3, 9000));
    await app.add(solve(b, 4, 9500));
    await app.selectSession(a.id);
    const stored = await store.settings.entries("");
    expect(app.view.previousId).toBe(b.id);

    await app.visitSession(b.id);
    expect(app.view.current?.id).toBe(b.id);
    await app.showSolve("00003");
    expect(app.view.shown?.solve.id).toBe("00003");
    await app.visitSession(a.id);
    expect(app.view.current?.id).toBe(a.id);
    expect(app.view.shown).toBeNull();
    expect(app.view.previousId).toBe(b.id);
    expect(await store.settings.entries("")).toEqual(stored);
  } finally {
    await db.close();
  }
});

test("archive and trash: out of the list, back by undo or from the trash, the last one gives a fresh 3×3", async () => {
  const { db, app, store, open } = await setup();
  try {
    await open();
    const a = app.view.current;
    ok(a);
    for (const n of [1, 2, 3]) await app.add(solve(a, n, 10000 + n));
    await app.newSession("B", "222");
    const b = app.view.current;
    ok(b);
    await app.selectSession(a.id);

    // Archiving the open session opens its neighbour; the puzzle goes free.
    await app.archiveSession(a.id, true);
    expect(app.view.current?.id).toBe(b.id);
    expect(app.view.sessions.map(({ id, archived }) => [id, archived])).toEqual(
      [
        [a.id, true],
        [b.id, false],
      ],
    );
    // Its solves stay where they were, counted with their puzzle.
    expect(await store.solves.count(a.id)).toBe(3);
    await app.undo();
    expect(app.view.current?.id).toBe(a.id);
    expect(app.view.current?.archived).toBe(false);
    await app.archiveSession(a.id, true);
    // Picking 3×3 again makes a new session; the archived one stays put away.
    await app.openEvent("333", "3×3");
    expect(app.view.current?.id).not.toBe(a.id);
    const fresh = app.view.current;
    ok(fresh);
    // Opened from a search it is open, still archived; back into the list by hand.
    await app.selectSession(a.id);
    expect(app.view.current).toMatchObject({ id: a.id, archived: true });
    await app.archiveSession(a.id, false);
    expect(app.view.current).toMatchObject({ id: a.id, archived: false });

    // Into the trash and back out of it, with all three solves in order.
    await app.deleteSessions([a.id]);
    const [entry] = await app.trash();
    expect(entry).toMatchObject({ kind: "session", id: a.id, count: 3 });
    ok(entry);
    await app.restoreFromTrash(entry);
    expect(app.view.sessions.map(({ id }) => id)).toContain(a.id);
    await app.selectSession(a.id);
    expect(app.view.rows.map(({ solve }) => solve.id)).toEqual([
      "00003",
      "00002",
      "00001",
    ]);
    // A solve deleted on its own comes back from the trash into the open session.
    await app.deleteSolve(app.view.rows[0]?.solve as Solve);
    expect(app.view.stats.count).toBe(2);
    const [deleted] = await app.trash();
    ok(deleted?.kind === "solve");
    await app.restoreFromTrash(deleted);
    expect(app.view.stats.count).toBe(3);
    expect(app.view.rows[0]?.solve.id).toBe("00003");

    // Several at once are one step each way: archived with the open one among them, the
    // one that stays opens; a new group stands first; moved together they keep their order.
    const listing = () =>
      app.view.sessions.map(({ id, archived, folderId }) => [
        id,
        archived,
        folderId,
      ]);
    const before = listing();
    await app.archiveSession([a.id, fresh.id], true);
    expect(app.view.current?.id).toBe(b.id);
    await app.undo();
    expect(app.view.current?.id).toBe(a.id);
    expect(listing()).toEqual(before);
    const late = await app.groupSessions([b.id], "Late");
    const early = await app.groupSessions([fresh.id], "Early");
    expect(
      [...app.view.folders]
        .sort((x, y) => (x.orderKey < y.orderKey ? -1 : 1))
        .map(({ id }) => id),
    ).toEqual([early, late]);
    await app.placeItem(
      [
        { kind: "session", id: a.id },
        { kind: "session", id: fresh.id },
      ],
      { parent: late, before: b.id },
    );
    expect(
      app.view.sessions
        .filter(({ folderId }) => folderId === late)
        .sort((x, y) => (x.orderKey < y.orderKey ? -1 : 1))
        .map(({ id }) => id),
    ).toEqual([a.id, fresh.id, b.id]);
    for (let step = 0; step < 3; step++) await app.undo();
    expect(listing()).toEqual(before);

    // With every other session put away, archiving the last shown one opens a new 3×3.
    await app.archiveSession(b.id, true);
    await app.archiveSession(fresh.id, true);
    await app.archiveSession(a.id, true);
    const last = app.view.current;
    expect(last).toMatchObject({ event: "333", archived: false });
    expect([a.id, b.id, fresh.id]).not.toContain(last?.id);
  } finally {
    await db.close();
  }
});

test("scrubbing targets the displayed ID across equal timestamps", async () => {
  const db = createNodeDb(":memory:");
  await migrate(db);
  const store = createStore(db);
  const app = createAppState(createPendingJournal(memoryStorage()), () => {}, {
    pageSize: 2,
  });
  try {
    await app.open({ kind: "persistent", store });
    const session = app.view.current;
    ok(session);
    const at = (id: string, startedAt: number, timeMs: number): Solve => ({
      ...solve(session, 0, timeMs),
      id,
      startedAt,
      scramble: `scramble ${id}`,
    });
    // b and c share a timestamp; ids order them a, b, c, d.
    for (const item of [
      at("a", 1000, 11000),
      at("b", 2000, 12340),
      at("c", 2000, 13000),
      at("d", 3000, 14000),
    ])
      await app.add(item);
    expect(app.view.rows.map(({ solve }) => solve.id)).toEqual(["d", "c"]);
    expect(app.view.shown).toBeNull();

    // From d, up twice: past the loaded page, to b, number 2.
    await app.browse(-1);
    expect(app.view.shown).toMatchObject({ solve: { id: "c" }, no: 3 });
    await app.browse(-1);
    expect(app.view.browsing).toBe(true);
    expect(app.view.shown).toMatchObject({
      solve: { id: "b", scramble: "scramble b", startedAt: 2000 },
      no: 2,
    });
    const shown = () => app.view.shown?.solve as Solve;

    // Edits land on b, never on its twin c.
    await app.penalty(shown(), "plus2");
    expect(shown()).toMatchObject({ id: "b", plus2: 1, timeMs: 12340 });
    expect(await store.solves.get("c")).toMatchObject({ plus2: 0 });
    await app.setComment(shown(), "old");
    expect(shown().comment).toBe("old");
    expect((await store.solves.get("c"))?.comment).toBeNull();
    await app.penalty(shown(), "plus2");
    await app.penalty(shown(), "dnf");
    expect(shown()).toMatchObject({ id: "b", plus2: 0, dnf: true });
    expect(await store.solves.get("b")).toMatchObject({
      dnf: true,
      comment: "old",
    });
    expect(app.view.stats.count).toBe(4);

    // Delete b: its detail closes (no neighbour opens); undo brings b back as it was.
    await app.deleteSolve(shown());
    expect(app.view.shown).toBeNull();
    expect(app.view.stats.count).toBe(3);
    await app.undo();
    expect(app.view.shown).toMatchObject({
      solve: { id: "b", startedAt: 2000 },
      no: 2,
    });
    expect(await store.solves.get("b")).toMatchObject({ startedAt: 2000 });
    expect(app.view.stats.count).toBe(4);
    // Walking by keys, a delete shows the one before; undo brings b back again.
    await app.deleteSolve(shown(), true);
    expect(app.view.shown).toMatchObject({ solve: { id: "a" }, no: 1 });
    await app.undo();
    expect(app.view.shown).toMatchObject({ solve: { id: "b" }, no: 2 });

    // Down twice: c, then d, the newest, which is live again.
    await app.browse(1);
    expect(app.view.shown).toMatchObject({ solve: { id: "c" }, no: 3 });
    await app.browse(1);
    expect(app.view.shown).toBeNull();
    // A row picked in the file shows it; live() and a new solve return to now.
    await app.showSolve("a");
    expect(app.view.shown).toMatchObject({ solve: { id: "a" }, no: 1 });
    await app.live();
    expect(app.view.browsing).toBe(false);
    await app.showSolve("b");
    await app.add(at("e", 4000, 9000));
    expect(app.view.shown).toBeNull();
    expect(app.view.rows[0]?.solve.id).toBe("e");
  } finally {
    await db.close();
  }
});

test("the open session merges into another of its puzzle, and undo opens it again", async () => {
  const db = createNodeDb(":memory:");
  await migrate(db);
  const store = createStore(db);
  const app = createAppState(createPendingJournal(memoryStorage()), () => {}, {
    pageSize: 2,
  });
  try {
    await app.open({ kind: "persistent", store });
    const a = app.view.current;
    ok(a);
    await app.add(solve(a, 1000, 11000));
    await app.add(solve(a, 3000, 13000));
    const b = await store.sessions.create({ name: "B", event: "333" });
    const two = await store.sessions.create({ name: "Two", event: "222" });
    await store.solves.add(solve(b, 2000, 12000));

    // Another puzzle refuses; nothing changes.
    expect(await app.mergeSessions([a.id], two.id)).toEqual({
      error: "event",
    });
    expect(app.view.current?.id).toBe(a.id);
    expect(app.view.stats.count).toBe(2);

    // The open session went into B: B opens with all three, in time order.
    expect(await app.mergeSessions([a.id], b.id)).toMatchObject({
      into: { id: b.id, name: "B" },
    });
    expect(app.view.current?.id).toBe(b.id);
    expect(app.view.stats.count).toBe(3);
    expect(app.view.rows.map(({ solve }) => solve.id)).toEqual([
      "03000",
      "02000",
    ]);
    expect(app.view.sessions.map(({ id }) => id)).toEqual([b.id, two.id]);

    // A solve timed in B meanwhile stays in B after the undo.
    await store.solves.add(solve(b, 4000, 14000));
    await app.undo();
    expect(app.view.current?.id).toBe(a.id);
    expect(app.view.stats.count).toBe(2);
    expect(app.view.sessions.map(({ id }) => id)).toEqual([a.id, b.id, two.id]);
    expect(await store.solves.count(b.id)).toBe(2);
  } finally {
    await db.close();
  }
});

test("the open session splits before the solve on show and stays open; undo joins it again", async () => {
  const db = createNodeDb(":memory:");
  await migrate(db);
  const store = createStore(db);
  const app = createAppState(createPendingJournal(memoryStorage()), () => {}, {
    pageSize: 2,
  });
  try {
    await app.open({ kind: "persistent", store });
    const a = app.view.current;
    ok(a);
    await app.add(solve(a, 1000, 11000));
    await app.add(solve(a, 2000, 12000));
    await app.add(solve(a, 3000, 13000));
    const name = (last: Solve, session: Session) =>
      `${session.name} until ${last.startedAt}`;

    // Nothing comes before the first solve.
    expect(await app.splitBefore("01000", name)).toEqual({ error: "first" });

    await app.showSolve("02000");
    expect(await app.splitBefore("02000", name)).toMatchObject({
      moved: 1,
      into: { name: `${a.name} until 1000`, event: a.event },
    });
    expect(app.view.current?.id).toBe(a.id);
    expect(app.view.stats.count).toBe(2);
    expect(app.view.shown?.solve.id).toBe("02000");
    const made = app.view.sessions[0];
    ok(made);
    expect(app.view.sessions.map(({ id }) => id)).toEqual([made.id, a.id]);
    expect(await store.solves.count(made.id)).toBe(1);

    await app.undo();
    expect(app.view.current?.id).toBe(a.id);
    expect(app.view.stats.count).toBe(3);
    expect(app.view.sessions.map(({ id }) => id)).toEqual([a.id]);
  } finally {
    await db.close();
  }
});

test("a divided session comes back from Undo exactly: its solves, their order and its bests", async () => {
  const { db, app, store, open } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    const times = [14, 9.5, 12, 11, 13, 10.2, 15, 12.4, 11.1, 16, 12.9, 13.3];
    for (const [index, seconds] of times.entries())
      await app.add(
        solve(session, index + 1, seconds * 1000, {
          plus2: index === 3 ? 2 : 0,
          dnf: index === 6,
          comment: index === 1 ? "the best" : null,
        }),
      );
    // Read back from the store, as it is after an undo.
    await open();
    const whole = async () => ({
      rows: app.view.rows,
      stats: app.view.stats,
      records: app.view.records,
      sessions: app.view.sessions,
      open: app.view.current,
      solves: await store.solves.page(session.id, { limit: 50 }),
    });
    const before = await whole();
    await app.splitBefore("00006", () => "Before");
    expect(app.view.stats.count).toBe(7);
    expect(app.view.stats.best).toBe(10200);
    // A phone, where no key undoes, offers it beside the word of what happened.
    expect(app.view.undoOffer?.kind).toBe("split");
    await app.undo(app.view.undoOffer?.at);
    expect(await whole()).toEqual(before);
    expect(app.view.stats.best).toBe(9500);
  } finally {
    await db.close();
  }
});

test("the solve on show and a selection move to another session of their puzzle, and back by undo", async () => {
  const db = createNodeDb(":memory:");
  await migrate(db);
  const store = createStore(db);
  const app = createAppState(createPendingJournal(memoryStorage()), () => {}, {
    pageSize: 2,
  });
  try {
    await app.open({ kind: "persistent", store });
    const a = app.view.current;
    ok(a);
    const other = await store.sessions.create({ name: "Other", event: "333" });
    const two = await store.sessions.create({ name: "Two", event: "222" });
    const at = (id: string, startedAt: number): Solve => ({
      ...solve(a, 0, 10000 + startedAt),
      id,
      startedAt,
      scramble: `scramble ${id}`,
    });
    for (const item of [
      at("a", 1000),
      at("b", 2000),
      at("c", 3000),
      at("d", 4000),
    ])
      await app.add(item);
    const selected = () => [...app.view.selected].sort();

    // b on show, d added with a toggle: the selection is both.
    await app.browse(-1);
    await app.browse(-1);
    expect(app.view.shown).toMatchObject({ solve: { id: "b" }, no: 2 });
    await app.toggleSelected("d");
    expect(selected()).toEqual(["b", "d"]);

    // Another puzzle refuses the whole batch; nothing changes, the selection stays.
    expect(await app.moveSolves(two.id)).toEqual({ error: "event" });
    expect(selected()).toEqual(["b", "d"]);
    expect(app.view.stats.count).toBe(4);

    const moved = await app.moveSolves(other.id);
    expect(moved).toMatchObject({
      moved: 2,
      to: { id: other.id, name: "Other" },
    });
    expect(app.view.stats.count).toBe(2);
    expect(app.view.rows.map(({ solve }) => solve.id)).toEqual(["c", "a"]);
    // The shown solve went: the one before it shows.
    expect(app.view.shown).toMatchObject({ solve: { id: "a" }, no: 1 });
    expect(selected()).toEqual([]);
    expect(
      (await store.solves.page(other.id, { limit: 5 })).map((row) => [
        row.id,
        row.scramble,
        row.timeMs,
      ]),
    ).toEqual([
      ["d", "scramble d", 14000],
      ["b", "scramble b", 12000],
    ]);

    // Undo moves them back by ID; a comment written there meanwhile stays.
    await store.solves.setComment("b", "new");
    await app.undo();
    expect(app.view.stats.count).toBe(4);
    expect(app.view.shown).toMatchObject({
      solve: { id: "b", comment: "new" },
      no: 2,
    });
    expect(await store.solves.count(other.id)).toBe(0);

    // Shift+arrows: a range from where they start, which shrinks on the way back.
    await app.live();
    expect(await app.extend(-1)).toBe(true);
    expect(selected()).toEqual(["c", "d"]);
    await app.extend(-1);
    expect(selected()).toEqual(["b", "c", "d"]);
    await app.extend(1);
    expect(selected()).toEqual(["c", "d"]);
    expect(app.view.shown).toMatchObject({ solve: { id: "c" } });
    // Shift+click: from the same start to the line clicked, past the loaded page.
    await app.selectRange("a");
    expect(selected()).toEqual(["a", "b", "c", "d"]);
    await app.clearSelection();
    expect(selected()).toEqual([]);
    expect(app.view.shown).toMatchObject({ solve: { id: "c" } });

    // Delete takes the whole selection, and undo brings it all back.
    await app.toggleSelected("a");
    expect(selected()).toEqual(["a", "c"]);
    await app.deleteSelected();
    expect(app.view.stats.count).toBe(2);
    expect(selected()).toEqual([]);
    await app.undo();
    expect(app.view.stats.count).toBe(4);

    // Into a new session of the same puzzle, made by name; the open one stays open.
    await app.showSolve("c");
    const split = await app.moveSolves({ name: "Split" });
    ok("to" in split);
    expect(split.to).toMatchObject({ name: "Split", event: "333" });
    expect(app.view.current?.id).toBe(a.id);
    expect(app.view.sessions.map(({ name }) => name)).toContain("Split");
    expect(await store.solves.count(split.to.id)).toBe(1);

    // Another session drops the selection; a plain arrow does too.
    await app.toggleSelected("a");
    await app.browse(1);
    expect(selected()).toEqual([]);
    await app.toggleSelected("a");
    await app.selectSession(other.id);
    expect(selected()).toEqual([]);
  } finally {
    await db.close();
  }
});

test("a solve finished during a session switch stays with its start session and event", async () => {
  const { db, app, store, open } = await setup();
  try {
    await open();
    const first = app.view.current;
    ok(first);
    const second = await store.sessions.create({ name: "Two", event: "222" });
    await open();

    let entered = () => {};
    let resume = () => {};
    const opening = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const paused = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const readSeries = store.solves.series;
    store.solves.series = async (id) => {
      if (id === second.id) {
        entered();
        await paused;
      }
      return readSeries(id);
    };

    let saved = Promise.resolve();
    const timer = createTimerController({
      clock: () => ({ wall: 2000, perf: 1400 }),
      scramble: () => "R U",
      session: app.session,
      onChange: () => {},
      onSolve: (result) => {
        saved = app.add(result);
      },
    });
    timer.dispatch({ type: "press", at: 0 });
    timer.dispatch({ type: "release", at: 400 });
    const switching = app.selectSession(second.id);
    await opening;
    timer.dispatch({ type: "press", at: 1400 });
    resume();
    await switching;
    await saved;
    expect(app.view.current?.id).toBe(second.id);
    expect(app.view.rows).toEqual([]);
    expect(await store.solves.page(first.id, { limit: 1 })).toEqual([
      expect.objectContaining({
        event: "333",
        sessionId: first.id,
        scramble: "R U",
      }),
    ]);
  } finally {
    await db.close();
  }
});

test("inspection +2 stacks, DNF preserves the count, and OK clears both", async () => {
  const { db, app, open } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    const initial = solve(session, 1, 11280, { inspectionMs: 15800, plus2: 1 });
    await app.add(initial);
    await app.penalty(initial, "plus2");
    expect(app.view.rows[0]?.solve).toMatchObject({ plus2: 2, dnf: false });
    await app.penalty(initial, "dnf");
    expect(app.view.rows[0]?.solve).toMatchObject({ plus2: 2, dnf: true });
    await app.penalty(initial, "dnf");
    expect(app.view.rows[0]?.solve).toMatchObject({ plus2: 2, dnf: false });
    await app.penalty(initial, "plus2");
    expect(app.view.rows[0]?.solve).toMatchObject({ plus2: 1, dnf: false });
    await app.penalty(initial, "dnf");
    await app.penalty(initial, "ok");
    expect(app.view.rows[0]?.solve).toMatchObject({ plus2: 0, dnf: false });
    await app.undo();
    expect(app.view.rows[0]?.solve).toMatchObject({ plus2: 1, dnf: true });
  } finally {
    await db.close();
  }
});

test("+2 leaves a Fewest Moves solve untouched in storage and undo history", async () => {
  const { db, app, open, store } = await setup();
  try {
    const setPenalty = vi.spyOn(store.solves, "setPenalty");
    await open();
    await app.newSession("Moves", "333fm");
    const session = app.view.current;
    ok(session);
    const initial = solve(session, 1, 0, { moves: 25, input: "manual" });
    await app.add(initial);
    expect(app.view.canUndo).toBe(false);

    await app.penalty(initial, "plus2");

    expect(app.view.rows[0]?.solve).toMatchObject(initial);
    expect((await store.solves.get(initial.id))?.plus2).toBe(0);
    expect(setPenalty).not.toHaveBeenCalled();
    expect(app.view.canUndo).toBe(false);
    await app.penalty(initial, "dnf");
    expect(app.view.rows[0]?.solve).toMatchObject({ plus2: 0, dnf: true });
  } finally {
    await db.close();
  }
});

test("+2 extends the time of a Multi-Blind result", async () => {
  const { db, app, open } = await setup();
  try {
    await open();
    await app.newSession("Multi", "333mbf");
    const session = app.view.current;
    ok(session);
    const initial = solve(session, 1, 60_000, {
      cubesSolved: 2,
      cubesAttempted: 2,
    });
    await app.add(initial);
    const best = app.view.stats.best;

    await app.penalty(initial, "plus2");

    expect(app.view.rows[0]?.solve.plus2).toBe(1);
    expect(app.view.stats.best).toBe(best + 200);
  } finally {
    await db.close();
  }
});

test("paging and edits use the full time series and keep the same order after reopening", async () => {
  const { db, app, open, store } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    for (let i = 1; i <= 205; i++) {
      await store.solves.add(solve(session, i, 500 + ((i * 37) % 1000)));
    }
    await open();
    expect(app.view.rows).toHaveLength(200);
    expect(app.view.rows.at(-1)?.no).toBe(6);
    await app.more();
    expect(app.view.rows).toHaveLength(205);
    expect(app.view.rows.at(-1)?.no).toBe(1);

    const row = app.view.rows[185];
    ok(row);
    const old = row.solve;
    await app.deleteSolve(old);
    await app.add(solve(session, 206, 1100, { startedAt: old.startedAt - 2 }));
    await app.undo();
    await app.penalty(old, "dnf");
    await app.setComment(old, "practice");
    const edited = app.view;
    await open();
    await app.more();
    expect(app.view.rows).toEqual(
      edited.rows.map((row) => ({
        ...row,
        solve: {
          moves: null,
          solution: null,
          cubesSolved: null,
          cubesAttempted: null,
          ...row.solve,
        },
      })),
    );
    expect(app.view.stats).toEqual(edited.stats);
  } finally {
    await db.close();
  }
});

test("a pre-open 3×3 solve keeps its event when the saved current session uses another puzzle", async () => {
  const { db, app, store, open } = await setup();
  try {
    const second = await store.sessions.create({ name: "Two", event: "222" });
    await store.settings.set("session.current", second.id);
    await app.add({
      id: "early",
      sessionId: "",
      event: "333",
      timeMs: 1000,
      plus2: 0,
      dnf: false,
      startedAt: 1,
      scramble: "R U",
      inspectionMs: null,
      comment: null,
      input: "keyboard",
    });
    expect(app.view.rows[0]?.solve.id).toBe("early");
    await open();
    expect(app.view.current?.id).toBe(second.id);
    expect(app.view.rows).toEqual([]);
    const three = app.view.sessions.find((item) => item.event === "333");
    ok(three);
    expect(await store.solves.page(three.id, { limit: 1 })).toEqual([
      expect.objectContaining({ event: "333", scramble: "R U" }),
    ]);
  } finally {
    await db.close();
  }
});

test("9i1a: an equal best single and equal shown average set record marks", async () => {
  const { db, app, open } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    for (let i = 0; i < 6; i++) await app.add(solve(session, i, 10_000));
    expect(app.view.rows[0]).toMatchObject({ record: true });
    expect(app.view.records).toMatchObject({ best: true, ao5: true });
  } finally {
    await db.close();
  }
});

test("A4d1+: switching inspection off leaves the stored 15.00 s penalty intact", async () => {
  const { db, app, open } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    const penalised = solve(session, 1, 10_000, {
      inspectionMs: 15_000,
      plus2: 1,
    });
    await app.add(penalised);
    await app.setSetting("inspection", "off", session.id);
    expect(app.view.settings.inspection).toBe("off");
    await open();
    expect(app.view.settings.inspection).toBe("off");
    expect(app.view.rows[0]?.solve).toMatchObject(penalised);
  } finally {
    await db.close();
  }
});

test("R times a past scramble again: attempts are listed under it and stay out of the averages", async () => {
  const { db, app, open, store } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    for (const [n, ms] of [
      [1, 10000],
      [2, 12000],
      [3, 14000],
      [4, 11000],
      [5, 13000],
    ] as const)
      await app.add(solve(session, n, ms, { scramble: `S${n}` }));
    const ao5 = app.view.stats.ao5;
    expect(ao5).toBe(12000);

    await app.browse(-1);
    await app.browse(-1);
    expect(app.view.shown?.solve.id).toBe("00003");
    expect(await app.repeat()).toBe(true);
    expect(app.view.browsing).toBe(false);
    expect(app.view.repeat?.root.id).toBe("00003");
    expect(app.view.repeat?.no).toBe(3);
    expect(app.view.repeat?.shown.id).toBe("00003");

    // The timer times the root's scramble and saves each attempt as its repeat.
    const repeat = app.view.repeat;
    ok(repeat);
    let now = 100;
    const timer = createTimerController({
      clock: () => ({ wall: 50_000 + now, perf: now }),
      scramble: () => repeat.root.scramble,
      session: () => session,
      onChange: () => {},
      onSolve: (timed) => void app.add({ ...timed, repeatOf: repeat.root.id }),
    });
    for (const ms of [9000, 8000]) {
      now += 10;
      timer.dispatch({ type: "press", at: now });
      now += 400;
      timer.dispatch({ type: "release", at: now });
      now += ms;
      timer.dispatch({ type: "press", at: now });
      timer.dispatch({ type: "release", at: now + 50 });
      now += 300;
    }
    await vi.waitFor(() => expect(app.view.repeat?.attempts.length).toBe(3));
    const attempts = app.view.repeat?.attempts ?? [];
    expect(attempts.map(({ timeMs }) => timeMs)).toEqual([14000, 9000, 8000]);
    expect(attempts.slice(1).every(({ scramble }) => scramble === "S3")).toBe(
      true,
    );
    expect(app.view.repeat?.shown.timeMs).toBe(8000);
    expect(app.view.stats.ao5).toBe(ao5);
    expect(app.view.stats.count).toBe(5);
    expect(
      app.view.rows.find(({ solve: row }) => row.id === "00003")?.solve.repeats,
    ).toBe(2);

    // Edits go to the attempt on show; undo puts it back.
    const newest = app.view.repeat?.shown;
    ok(newest);
    await app.penalty(newest, "dnf");
    expect(app.view.repeat?.shown.dnf).toBe(true);
    expect(app.view.stats.ao5).toBe(ao5);
    await app.deleteSolve(app.view.repeat?.shown as Solve);
    expect(app.view.repeat?.attempts.map(({ timeMs }) => timeMs)).toEqual([
      14000, 9000,
    ]);
    await app.undo();
    expect(app.view.repeat?.attempts.length).toBe(3);
    await app.undo();
    expect(app.view.repeat?.attempts.at(-1)?.dnf).toBe(false);

    // Leaving brings the new scrambles back; the repeats stay with their root.
    await app.leaveRepeat();
    expect(app.view.repeat).toBeNull();
    expect((await store.repeats.list("00003")).length).toBe(2);
    expect([...(await store.solves.series(session.id)).values]).toEqual([
      10000, 12000, 14000, 11000, 13000,
    ]);

    // The newest solve can be repeated too; a new session leaves the mode.
    expect(await app.repeat()).toBe(true);
    expect(app.view.repeat?.root.id).toBe("00005");
    await app.newSession("Other", "333");
    expect(app.view.repeat).toBeNull();
  } finally {
    await db.close();
  }
});

test("another tab's change is read again without a write, on this tab's own session", async () => {
  const db = createNodeDb(":memory:");
  await migrate(db);
  const store = createStore(db);
  // Two tabs over one history; the journal is shared, as localStorage is.
  const storage = memoryStorage();
  const first = createAppState(createPendingJournal(storage), () => {});
  const second = createAppState(createPendingJournal(storage), () => {});
  try {
    await first.open({ kind: "persistent", store });
    const three = first.view.current;
    ok(three);
    await second.open({ kind: "persistent", store });
    await second.newSession("Two", "222");
    const two = second.view.current;
    ok(two);
    await first.add(solve(three, 1, 1000));
    expect(second.view.rows).toHaveLength(0);

    const writes = vi.spyOn(store.settings, "setAll");
    await second.otherTabChanged();
    expect(writes).not.toHaveBeenCalled();
    // Still on its own session, and it knows the other tab's.
    expect(second.view.current?.id).toBe(two.id);
    expect(second.view.sessions.map(({ id }) => id)).toContain(three.id);
    await second.selectSession(three.id);
    expect(second.view.rows.map(({ solve }) => solve.id)).toEqual(["00001"]);
  } finally {
    await db.close();
  }
});

test("N4: a second session of a puzzle is numbered, in the order made", async () => {
  const { app, open } = await setup();
  await open();
  const first = app.view.sessions[0];
  ok(first);
  const a = await app.createSession(first.name, first.event);
  const b = await app.createSession(first.name, first.event);
  const names = app.view.sessions.map(({ id, name }) => [id, name]);
  expect(names).toContainEqual([a, `${first.name} 2`]);
  expect(names).toContainEqual([b, `${first.name} 3`]);
  // A name typed by the person is kept as typed.
  await app.newSession(first.name, first.event);
  expect(
    app.view.sessions.filter(({ name }) => name === first.name),
  ).toHaveLength(2);
});

test("a mark is set, replaced and taken off, and the comment's words keep it", async () => {
  const { db, app, store, open } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    await app.add(solve(session, 1, 11_280, { comment: "smooth" }));
    const row = () => app.view.rows[0]?.solve as Solve;
    const stored = () => store.solves.get(row().id);
    await app.setMark(row(), "f2l");
    expect(row()).toMatchObject({ comment: "smooth", mark: "f2l" });
    expect(await stored()).toMatchObject({ comment: "smooth", mark: "f2l" });
    await app.setMark(row(), "pll");
    expect((await stored())?.mark).toBe("pll");
    // Editing the comment keeps the mark; emptying it keeps the mark alone.
    await app.setComment(row(), "lost the pll");
    expect(await stored()).toMatchObject({
      comment: "lost the pll",
      mark: "pll",
    });
    await app.setComment(row(), "");
    expect(await stored()).toMatchObject({ comment: null, mark: "pll" });
    // A comment of moves moving into the reconstruction leaves the mark.
    await app.setComment(row(), "R U R' U'");
    await app.setReconstruction(row(), "R U R' U'", null);
    expect(await stored()).toMatchObject({
      solution: "R U R' U'",
      comment: null,
      mark: "pll",
    });
    await app.setMark(row(), null);
    expect((await stored())?.mark).toBeUndefined();
    expect(row().mark).toBeUndefined();
    // Undo puts the mark back.
    await app.undo();
    expect((await stored())?.mark).toBe("pll");
    expect(row().mark).toBe("pll");
  } finally {
    await db.close();
  }
});

test("a solve of a puzzle without these stages takes no mark", async () => {
  const { db, app, store, open } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    const two = solve({ ...session, event: "222" }, 1, 3_000);
    await app.add(two);
    await app.setMark(two, "f2l");
    expect((await store.solves.get(two.id))?.comment).toBeNull();
  } finally {
    await db.close();
  }
});

test("a session's card reads only how many live solves it holds, in one query, no average", async () => {
  const { db, app, store, open } = await setup();
  try {
    const one = await store.sessions.create({ name: "One", event: "333" });
    const two = await store.sessions.create({ name: "Two", event: "444" });
    for (let n = 1; n <= 7; n++)
      await store.solves.add(solve(one, n, 10_000 + n));
    await store.solves.add(solve(two, 100, 50_000));
    await store.solves.remove("00003");
    await open();
    const window = vi.spyOn(store.solves, "getStatWindow");
    const counts = await app.sessionCounts();
    expect(counts.get(one.id)).toBe(6);
    expect(counts.get(two.id)).toBe(1);
    expect(window).not.toHaveBeenCalled();
    expect("sessionFigures" in app).toBe(false);
  } finally {
    await db.close();
  }
});

test("failed history offers pending solves until replay, even when the journal is durable", async () => {
  const { db, app, store, open } = await setup();
  try {
    const session = await store.sessions.create({
      name: "Three",
      event: "333",
    });
    const row = solve(session, 1, 1000);
    await app.open({ kind: "failed", reason: "offline" });
    await app.add(row);
    expect(app.view.unsaved).toBe(0);
    expect(app.view.rescueCount).toBe(1);
    expect(app.pendingSolves()).toEqual([row]);
    await open();
    expect(app.view.rescueCount).toBe(0);
    expect(await store.solves.count(session.id)).toBe(1);
  } finally {
    await db.close();
  }
});

test("undo the last file after a timer visit, preserving a later manual solve", async () => {
  const { db, app } = await setup();
  try {
    const { createDbServices } = await import("./db/services");
    await app.open({ kind: "persistent", ...createDbServices(db) });
    const file = new File(
      [
        "session,date,time,scramble,comment\nPractice,2024-01-01T00:00:00Z,10.12,R U,hello",
      ],
      "earlier.csv",
    );
    expect(await app.importFile(file)).toMatchObject({ added: 1 });
    expect(await app.importFile(file)).toMatchObject({ skipped: 1 });
    const current = app.view.current;
    ok(current);
    await app.add(solve(current, 2, 2000));
    expect(app.lastImport()?.name).toBe("earlier.csv");
    expect(await app.undoImport()).toBe(true);
    expect(app.view.rows.map((row) => row.solve.timeMs)).toEqual([2000]);
    expect(await app.undoImport()).toBe(false);
    expect(app.view.dbState?.kind).toBe("persistent");
  } finally {
    await db.close();
  }
});

test("a penalty's cell pressed twice before its write returns is on and off again", async () => {
  const { db, app, open, store } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    await app.add(solve(session, 1, 9000));
    const drawn = () => app.view.rows[0]?.solve as Solve;
    // Both presses carry the solve as it was drawn, before the first is written.
    for (const cell of ["plus2", "dnf"] as const) {
      const before = drawn();
      await Promise.all([
        app.pressPenalty(before, cell),
        app.pressPenalty(before, cell),
      ]);
      expect(await store.solves.get(before.id)).toMatchObject({
        plus2: 0,
        dnf: false,
      });
      await Promise.all([1, 2, 3].map(() => app.pressPenalty(before, cell)));
      expect(await store.solves.get(before.id)).toMatchObject(
        cell === "dnf" ? { dnf: true } : { plus2: 1 },
      );
      await app.pressPenalty(before, cell);
    }
    // The three-way choice stands: +2 from a DNF is a +2; a DNF off keeps the +2 under it.
    await app.pressPenalty(drawn(), "dnf");
    await app.pressPenalty(drawn(), "plus2");
    expect(drawn()).toMatchObject({ plus2: 1, dnf: false });
    await app.pressPenalty(drawn(), "dnf");
    await app.pressPenalty(drawn(), "dnf");
    expect(drawn()).toMatchObject({ plus2: 1, dnf: false });
  } finally {
    await db.close();
  }
});

test("an edit lands on the solve it was pressed on, a step to one outside the page under way", async () => {
  const db = createNodeDb(":memory:");
  await migrate(db);
  const store = createStore(db);
  const app = createAppState(createPendingJournal(memoryStorage()), () => {}, {
    pageSize: 2,
  });
  try {
    await app.open({ kind: "persistent", store });
    const session = app.view.current;
    ok(session);
    for (const n of [1, 2, 3, 4]) await app.add(solve(session, n, 9000 + n));
    for (let n = 0; n < 2; n++) await app.browse(-1);
    const two = app.view.shown?.solve as Solve;
    expect(two.id).toBe("00002");
    const stepping = app.browse(-1);
    await app.penalty(two, "plus2");
    await stepping;
    expect(app.view.shown?.solve.id).toBe("00001");
    expect(await store.solves.get("00002")).toMatchObject({ plus2: 1 });
    expect(await store.solves.get("00001")).toMatchObject({ plus2: 0 });
    // And its delete, from the solve after it.
    const one = app.view.shown?.solve as Solve;
    await app.live();
    await app.deleteSolve(one);
    expect(await store.solves.get("00001")).toBeUndefined();
    expect(app.view.stats.count).toBe(3);
  } finally {
    await db.close();
  }
});

test("a comment the history refused is kept, and written when the history opens again", async () => {
  const { db, store, journal } = await setup();
  const storage = memoryStorage();
  const start = () =>
    createAppState(journal, () => {}, { notes: createNoteJournal(storage) });
  try {
    const app = start();
    await app.open({ kind: "persistent", store });
    const session = app.view.current;
    ok(session);
    await app.add(solve(session, 1, 9000));
    const row = app.view.rows[0]?.solve as Solve;
    await app.setMark(row, "oll");
    expect(await app.setComment(row, "a word")).toBe(true);
    expect(app.unkeptComment(row.id)).toBeUndefined();
    vi.spyOn(store.solves, "setComment").mockRejectedValueOnce(
      new Error("disk"),
    );
    expect(await app.setComment(row, "lost the last pair")).toBe(false);
    expect(app.view.dbState?.kind).toBe("failed");
    expect(app.unkeptComment(row.id)).toBe("lost the last pair");

    const again = start();
    expect(again.unkeptComment(row.id)).toBe("lost the last pair");
    await again.open({ kind: "persistent", store });
    expect(again.view.rows[0]?.solve).toMatchObject({
      comment: "lost the last pair",
      mark: "oll",
    });
    expect(again.unkeptComment(row.id)).toBeUndefined();
    expect(storage.map.size).toBe(0);
  } finally {
    await db.close();
  }
});

test("a session kept out of the records stays so when it is divided, and a reset of the settings leaves it", async () => {
  const { db, app, store, open } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    expect(app.view.keptOut.size).toBe(0);
    for (let n = 1; n <= 4; n++)
      await app.add(solve(session, n * 1000, 9000 + n * 10));
    await app.setCountsForRecords(session.id, false);
    expect([...app.view.keptOut]).toEqual([session.id]);
    // It is not set apart: its settings of solving are still everyone's.
    expect(app.view.apart).toBe(false);
    expect(app.view.stats.best).toBe(9010);
    const made = await app.splitBefore("03000", () => "Before");
    ok("into" in made);
    expect(app.view.keptOut).toEqual(new Set([session.id, made.into.id]));
    await app.resetSettings();
    await open();
    expect(app.view.keptOut).toEqual(new Set([session.id, made.into.id]));
    await app.setCountsForRecords(session.id, true);
    expect([...app.view.keptOut]).toEqual([made.into.id]);
    expect(await store.settings.get(`session.records.${session.id}`)).toBe(
      "on",
    );
  } finally {
    await db.close();
  }
});

test("solves that go to a new session count as much, or as little, as where they were", async () => {
  const { db, app, open } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    for (let n = 1; n <= 4; n++)
      await app.add(solve(session, n * 1000, 9000 + n * 10));
    await app.setCountsForRecords(session.id, false);
    await app.undo();
    expect(app.view.keptOut.size).toBe(0);
    await app.setCountsForRecords(session.id, false);
    const moved = await app.moveSolves({ name: session.name });
    ok("to" in moved);
    // As kept out as where they were, and told from it by its name.
    expect(moved.to.name).toBe(`${session.name} 2`);
    expect(app.view.keptOut).toEqual(new Set([session.id, moved.to.id]));
  } finally {
    await db.close();
  }
});

test("two quick presses on the records choice are two, not one", async () => {
  const { db, app, open } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    await Promise.all([
      app.setCountsForRecords(session.id),
      app.setCountsForRecords(session.id),
    ]);
    expect(app.view.keptOut.size).toBe(0);
    await app.setCountsForRecords(session.id);
    expect([...app.view.keptOut]).toEqual([session.id]);
  } finally {
    await db.close();
  }
});

test("the history opens whatever waits for it, at every start, and a visit without one takes nothing", async () => {
  const { db, app, store, open } = await setup();
  const storage = memoryStorage();
  vi.stubGlobal("localStorage", storage);
  const waits = "cubehaus.pending-own.trainer.personal.";
  const text = JSON.stringify({
    set: "pll",
    caseId: "T",
    moves: "R U",
    addedAt: 1,
  });
  try {
    storage.setItem(`${waits}one`, text);
    await app.open({ kind: "memory", reason: "test", store });
    expect([...storage.map.keys()]).toEqual([`${waits}one`]);
    storage.setItem(`${waits}broken`, "{");
    const add = vi
      .spyOn(store.settings, "add")
      .mockRejectedValue(new Error("SQLITE_FULL"));
    for (let start = 0; start < 2; start++) {
      const again = createAppState(
        createPendingJournal(memoryStorage()),
        () => {},
      );
      await again.open({ kind: "persistent", store });
      expect(again.view.dbState?.kind).toBe("persistent");
      expect([...storage.map.keys()]).toEqual([`${waits}one`]);
    }
    add.mockRestore();
    await open();
    expect(await store.settings.get("trainer.personal.one")).toBe(text);
    expect(storage.map.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
    await db.close();
  }
});

test("opening the history again writes nothing: the session it opens on is stored already", async () => {
  const { db, store, app, open } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    await app.add(solve(session, 1, 1000));
    // What the first opening put in order is stored by now.
    const again = createAppState(
      createPendingJournal(memoryStorage()),
      () => {},
    );
    const batch = vi.spyOn(db, "batch");
    await again.open({ kind: "persistent", store });
    await store.settings.get("session.current");
    expect(again.view.current?.id).toBe(session.id);
    expect(again.view.rows).toHaveLength(1);
    expect(batch.mock.calls).toEqual([]);
  } finally {
    await db.close();
  }
});

test("another session shows its solves without waiting for the write that remembers it", async () => {
  const { db, store, app, open } = await setup();
  try {
    await open();
    const first = app.view.current;
    ok(first);
    const other = await store.sessions.create({ name: "Two", event: "222" });
    await store.solves.add(solve(other, 1, 1000));
    await app.open({ kind: "busy" });
    await open();
    const setAll = store.settings.setAll;
    let land = () => {};
    const held = new Promise<void>((resolve) => {
      land = resolve;
    });
    vi.spyOn(store.settings, "setAll").mockImplementation(async (values) => {
      await held;
      await setAll(values);
    });
    await app.selectSession(other.id);
    expect(app.view.current?.id).toBe(other.id);
    expect(app.view.rows).toHaveLength(1);
    land();
    await vi.waitFor(async () => {
      expect(await store.settings.get("session.current")).toBe(other.id);
      expect(await store.settings.get("session.previous")).toBe(first.id);
    });
  } finally {
    await db.close();
  }
});

test("a write that failed with the tab that held the history does not fail the one that took over", async () => {
  const { db, store, app, open } = await setup();
  try {
    await open();
    const other = await store.sessions.create({ name: "Two", event: "222" });
    await app.open({ kind: "busy" });
    // Through another tab, which goes away with the write still on its way.
    const remote = createStore(db);
    await app.open({
      kind: "persistent",
      store: remote,
      remote: { close() {} },
    });
    let refuse = (_: Error) => {};
    vi.spyOn(remote.settings, "setAll").mockImplementation(
      () =>
        new Promise((_, no) => {
          refuse = no;
        }),
    );
    await app.selectSession(other.id);
    await open();
    refuse(new Error("Database worker stopped"));
    await new Promise((later) => setTimeout(later, 20));
    expect(app.view.dbState?.kind).toBe("persistent");
    // The session just chosen is still the one open, and the next visit opens it too.
    expect(app.view.current?.id).toBe(other.id);
    expect(await store.settings.get("session.current")).toBe(other.id);
  } finally {
    await db.close();
  }
});

test("reopening the same tab recovers drafts by solve and repeat without changing their marks", async () => {
  const { db, app, store, open, journal } = await setup();
  try {
    await open();
    const session = app.view.current;
    ok(session);
    const root = solve(session, 1, 9000);
    const repeat = solve(session, 2, 8000, { repeatOf: root.id });
    await app.add(root);
    await app.setMark(root, "oll");
    await app.repeat();
    await app.add(repeat);
    const storage = memoryStorage();
    const drafts = createNoteJournal(storage);
    drafts.add({ id: root.id, text: "on first" });
    drafts.add({ id: repeat.id, text: "on repeat", repeat: true });
    const reopened = createAppState(journal, () => {}, {
      drafts: createNoteJournal(storage),
    });
    await reopened.open({ kind: "persistent", store });
    expect(await store.solves.get(root.id)).toMatchObject({
      comment: "on first",
      mark: "oll",
    });
    expect((await store.repeats.list(root.id))[0]?.comment).toBe("on repeat");
    expect(drafts.all()).toEqual([]);
  } finally {
    await db.close();
  }
});
