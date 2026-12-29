import type { Solve } from "@cubehaus/core";
import { createStore, type Db, migrate } from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { afterEach, expect, test } from "vitest";
import { createAppState } from "../app-state";
import { localSync } from "./local-sync";
import { createPendingJournal, memoryStorage } from "./pending";

// One browser, several people: what one of them timed never comes into the history of
// another, whatever was full, slow or closed when the accounts changed.

const dbs: Db[] = [];
afterEach(async () => {
  for (const db of dbs.splice(0)) await db.close();
});

async function browser() {
  const raw = createNodeDb(":memory:");
  await migrate(raw);
  dbs.push(raw);
  // As the worker does it: one transaction round the whole work.
  let inside = false;
  const db: Db = Object.assign(Object.create(raw), raw, {
    async batch(statements: Parameters<Db["batch"]>[0]) {
      if (!inside) return raw.batch(statements);
      for (const { sql, params } of statements) await raw.all(sql, params);
    },
  });
  const sync = localSync(db, async (work) => {
    await raw.all("BEGIN IMMEDIATE");
    await raw.all("PRAGMA defer_foreign_keys = ON");
    inside = true;
    try {
      const result = await work();
      await raw.all("COMMIT");
      return result;
    } catch (error) {
      await raw.all("ROLLBACK");
      throw error;
    } finally {
      inside = false;
    }
  });
  await sync.init();
  const kept = memoryStorage();
  /** Who is signed in, for every tab, and what the device refuses at the moment. */
  const now = {
    account: null as string | null,
    noRoom: false,
    noPending: false,
  };
  const disk = Object.create(kept, {
    length: { get: () => kept.length },
    setItem: {
      value: (key: string, value: string) => {
        if (now.noPending) throw new Error("QuotaExceededError");
        kept.setItem(key, value);
      },
    },
  }) as typeof kept;
  const crowded: Db = {
    ...db,
    async batch(statements) {
      if (now.noRoom) throw new Error("SQLITE_FULL: database or disk is full");
      return db.batch(statements);
    },
  };
  async function tab() {
    const journal = createPendingJournal(disk);
    const state = createAppState(journal, () => {}, {
      signedIn: () => now.account,
    });
    await state.open({ kind: "persistent", store: createStore(crowded) });
    return {
      state,
      journal,
      times: () => state.view.rows.map(({ solve }) => solve.timeMs),
      time: (timeMs: number, startedAt = timeMs) =>
        state.add(solve(timeMs, state.session()?.id ?? "", startedAt)),
    };
  }
  /** The history here becomes this account's, by the answer to the question. */
  async function become(account: string, choice: "merge" | "clean") {
    const attached = await sync.attach(account, choice);
    if (attached.stage !== undefined) {
      await sync.stage(account, { cursor: 0, more: false, changes: [] });
      await sync.commit(account, null);
    }
    await sync.finish();
  }
  /** What the account holds, as the server would send it back. */
  const held = async () => ({
    cursor: 1,
    more: false,
    changes: (await sync.pending()).map(({ create: _, ...change }) => change),
  });
  return {
    now,
    db,
    disk,
    tab,
    sync,
    become,
    held,
    stored: async () =>
      (
        await db.all<{ time_ms: number }>(
          "SELECT time_ms FROM solve WHERE deleted_at IS NULL ORDER BY time_ms",
        )
      ).map(({ time_ms }) => time_ms),
    /** What would go up, in the account whose the history is now. */
    async goesUp() {
      return (await sync.pending())
        .filter(({ table }) => table === "solve")
        .map(({ fields }) => fields.time_ms)
        .sort();
    },
  };
}

const solve = (
  timeMs: number,
  sessionId: string,
  startedAt = timeMs,
): Solve => ({
  id: `solve-${timeMs}`,
  sessionId,
  event: "333",
  timeMs,
  plus2: 0,
  dnf: false,
  scramble: "R U",
  startedAt,
  inspectionMs: null,
  comment: null,
  input: "keyboard",
});

test("a solve one account timed in a tab with no room never goes into the next one's history", async () => {
  const { now, tab, become, stored, goesUp } = await browser();
  const one = await tab();
  now.account = "a";
  await become("a", "merge");
  await one.state.syncChanged();
  await one.time(1000);
  const two = await tab();
  now.noRoom = true;
  now.noPending = true;
  await two.time(2000);
  expect(two.times()).toEqual([2000, 1000]);
  expect(two.state.view.unsaved).toBe(1);
  // Signed out, the next person signs in, has the history removed, and there is room.
  now.account = null;
  await two.state.accountChanged();
  now.account = "b";
  await two.state.accountChanged();
  now.noRoom = false;
  await become("b", "clean");
  await one.state.syncChanged();
  await two.state.otherTabChanged();
  expect(two.times()).toEqual([]);
  // It is in this tab alone, which says so and can still save it.
  expect(two.state.view.unsaved).toBe(1);
  expect(two.state.view.full).toBe(false);
  expect(two.state.pendingSolves()).toEqual([
    { ...solve(2000, expect.any(String) as unknown as string) },
  ]);
  now.noPending = false;
  await two.time(3000);
  await two.state.otherTabChanged();
  expect(await stored()).toEqual([3000]);
  expect(await goesUp()).toEqual([3000]);
  expect(two.times()).toEqual([3000]);
  // Kept in the journal by now: under its own account, so nothing is lost with the tab.
  expect(two.state.view.unsaved).toBe(0);
  expect(two.journal.all().map(({ timeMs }) => timeMs)).toEqual([2000]);
  // Nor does a new tab, or a copy of the history, give it to anyone else.
  const three = await tab();
  expect(three.times()).toEqual([3000]);
  expect(await stored()).toEqual([3000]);
  // That account comes back to this browser: the solve is there, and goes up as its own.
  now.account = "a";
  await become("a", "clean");
  await three.state.syncChanged();
  expect(three.times()).toEqual([2000]);
  expect(await goesUp()).toEqual([2000]);
  expect(three.journal.all()).toEqual([]);
});

test("a tab that has heard of nothing writes nothing into the history that came instead", async () => {
  const { now, tab, become, stored } = await browser();
  await become("a", "merge");
  const two = await tab();
  now.noRoom = true;
  now.noPending = true;
  // Timed while nobody was signed in, in the history that is the first account's.
  await two.time(2000);
  now.noRoom = false;
  now.noPending = false;
  now.account = "b";
  await become("b", "clean");
  // The next change in this tab is the first it does since.
  await two.time(3000);
  expect(await stored()).toEqual([3000]);
  expect(two.times()).toEqual([3000]);
});

test("what is timed on another account's history goes to the account signed in, not to that one", async () => {
  const { now, tab, become, stored, goesUp } = await browser();
  const one = await tab();
  now.account = "a";
  await become("a", "merge");
  await one.state.syncChanged();
  await one.time(1000);
  // Signed in as the next one, the question not answered yet, or refused and asked again.
  now.account = "b";
  await one.state.accountChanged();
  await one.time(2000);
  expect(one.times()).toEqual([2000, 1000]);
  expect(one.state.view.stats.count).toBe(2);
  expect(one.state.view.full).toBe(false);
  expect(await stored()).toEqual([1000]);
  // An edit of it stays with it.
  await one.state.pressPenalty(
    solve(2000, one.state.session()?.id ?? ""),
    "dnf",
  );
  // Closed and opened again it is still there.
  const again = await tab();
  expect(again.times()).toEqual([2000, 1000]);
  // Signed out without an answer: the first account's history is as it was.
  now.account = null;
  await one.state.accountChanged();
  expect(one.times()).toEqual([1000]);
  now.account = "a";
  await one.state.accountChanged();
  await one.time(4000);
  expect(await stored()).toEqual([1000, 4000]);
  expect(await goesUp()).not.toContain(2000);
  // Back again, and this time the history is removed.
  now.account = "b";
  await one.state.accountChanged();
  expect(one.times()).toEqual([4000, 2000, 1000]);
  await one.state.flushPending();
  await become("b", "clean");
  await one.state.syncChanged();
  expect(one.times()).toEqual([2000]);
  expect(one.state.view.rows[0]?.solve.dnf).toBe(true);
  expect(await goesUp()).toEqual([2000]);
  expect(one.journal.all()).toEqual([]);
});

test("what is timed before the question is answered counts on every screen, and in every tab", async () => {
  const { now, tab, become, db } = await browser();
  const one = await tab();
  now.account = "a";
  await become("a", "merge");
  await one.state.syncChanged();
  await one.time(1000);
  const two = await tab();
  now.account = "b";
  await one.state.accountChanged();
  await two.state.accountChanged();
  for (const ms of [2000, 3000, 4000, 5000, 6000]) await one.time(ms);
  expect(await db.all("SELECT id FROM solve")).toHaveLength(1);
  const counted = async ({ state }: typeof one) => {
    const { dbState, current } = state.view;
    if (dbState?.kind !== "persistent" || !current) throw new Error("not open");
    const { values } = await dbState.store.solves.scopedSeries({
      kind: "session",
      id: current.id,
      event: "333",
    });
    return [...values];
  };
  const all = [1000, 2000, 3000, 4000, 5000, 6000];
  expect(await counted(one)).toEqual(all);
  expect([...(await one.state.sessionCounts()).values()]).toEqual([6]);
  // The other tab hears of the journal (db/tabs.ts, watchWaiting) and reads again.
  await two.state.otherTabChanged();
  expect(two.times()).toEqual(all.toReversed());
  expect(await counted(two)).toEqual(all);
});

test("a solve finished in another tab while the history is being removed is kept, in its own account", async () => {
  const { now, tab, become, stored } = await browser();
  const one = await tab();
  now.account = "a";
  await become("a", "merge");
  await one.state.syncChanged();
  await one.time(1000);
  const two = await tab();
  now.account = "b";
  await one.state.accountChanged();
  // Pressed: everything that waits is written, and then the server takes its time.
  await one.state.flushPending();
  await two.time(2000);
  await two.time(2500);
  await become("b", "clean");
  await one.state.syncChanged();
  await two.state.otherTabChanged();
  expect(await stored()).toEqual([2000, 2500]);
  for (const { times } of [one, two]) expect(times()).toEqual([2500, 2000]);
});

test("added to the account signed in, the history takes what waited for it", async () => {
  const { now, tab, become, stored } = await browser();
  await become("a", "merge");
  const one = await tab();
  now.noRoom = true;
  await one.time(1000);
  now.noRoom = false;
  now.account = "b";
  await one.state.accountChanged();
  await one.time(2000);
  // Not into the first account's history, which may be removed at a press instead.
  expect(await stored()).toEqual([]);
  expect(one.times()).toEqual([2000, 1000]);
  await become("b", "merge");
  await one.state.syncChanged();
  expect(await stored()).toEqual([1000, 2000]);
  expect(one.journal.all()).toEqual([]);
});

test("a solve timed during a first sign-in is stored here at once, and stays when that is given up", async () => {
  const { now, tab, stored } = await browser();
  const one = await tab();
  await one.time(1000);
  // Which solves to keep is being asked in one tab, and the person times in another.
  now.account = "a";
  await one.state.accountChanged();
  await one.time(2000);
  await one.time(3000);
  expect(await stored()).toEqual([1000, 2000, 3000]);
  expect(one.journal.all()).toEqual([]);
  now.account = null;
  await one.state.accountChanged();
  expect(one.times()).toEqual([3000, 2000, 1000]);
  expect(await stored()).toEqual([1000, 2000, 3000]);
});

test("solves timed while the first sync could not get through are there for the next account too", async () => {
  const { now, tab, become, stored, goesUp } = await browser();
  const one = await tab();
  now.account = "a";
  await one.state.accountChanged();
  await one.time(1000);
  // One the device had no room for is this history's as well.
  now.noRoom = true;
  await one.time(2000);
  now.account = null;
  await one.state.accountChanged();
  now.account = "b";
  await one.state.accountChanged();
  expect(one.times()).toEqual([2000, 1000]);
  now.noRoom = false;
  await become("b", "merge");
  await one.state.syncChanged();
  expect(await stored()).toEqual([1000, 2000]);
  expect(await goesUp()).toEqual([1000, 2000]);
  expect(one.times()).toEqual([2000, 1000]);
});

test("a solve still waiting when the next person has the history removed is there for its own account again", async () => {
  const { now, tab, become, stored, goesUp } = await browser();
  const one = await tab();
  now.account = "a";
  await become("a", "merge");
  await one.state.syncChanged();
  await one.time(1000);
  now.noRoom = true;
  await one.time(2000);
  now.account = null;
  await one.state.accountChanged();
  now.account = "b";
  await one.state.accountChanged();
  // Room again: it is not written into the history that is about to go.
  now.noRoom = false;
  await one.state.otherTabChanged();
  expect(one.times()).toEqual([2000, 1000]);
  expect(one.state.view.full).toBe(false);
  await one.state.flushPending();
  await become("b", "clean");
  await one.state.syncChanged();
  expect(one.times()).toEqual([]);
  expect(await stored()).toEqual([]);
  await one.time(3000);
  expect(await goesUp()).toEqual([3000]);
  now.account = "a";
  await one.state.accountChanged();
  await one.state.flushPending();
  await become("a", "clean");
  await one.state.syncChanged();
  expect(one.times()).toEqual([2000]);
  expect(await goesUp()).toEqual([2000]);
});

test("the history does not go while a solve of it is in this tab's memory alone", async () => {
  const { now, tab, become } = await browser();
  now.account = "a";
  await become("a", "merge");
  const one = await tab();
  now.noRoom = true;
  now.noPending = true;
  await one.time(1000);
  now.account = "b";
  await one.state.accountChanged();
  await expect(one.state.flushPending()).rejects.toThrow();
  now.noPending = false;
  await expect(one.state.flushPending()).resolves.toBeUndefined();
});

test("solves from before anyone signed in go into the history they were timed in", async () => {
  const { now, tab, become, stored } = await browser();
  const one = await tab();
  now.noRoom = true;
  await one.time(1000);
  now.noRoom = false;
  now.account = "a";
  await become("a", "merge");
  await one.state.syncChanged();
  expect(await stored()).toEqual([1000]);
  expect(one.state.view.full).toBe(false);
});

test("a solve timed before the history opened is stored while its account has none here yet", async () => {
  const { now, tab, become, stored, disk } = await browser();
  await tab();
  now.account = "a";
  createPendingJournal(disk).add({
    ...solve(1000, ""),
    under: { account: "a" },
  });
  now.noRoom = true;
  const one = await tab();
  expect(one.times()).toEqual([1000]);
  await one.state.pressPenalty(one.state.view.rows[0]?.solve as Solve, "dnf");
  expect(one.times()).toEqual([1000]);
  expect(one.state.view.stats.count).toBe(1);
  now.noRoom = false;
  await one.time(2000);
  expect(await stored()).toEqual([1000, 2000]);
  await become("a", "merge");
  await one.state.syncChanged();
  expect(await stored()).toEqual([1000, 2000]);
  expect(one.times()).toEqual([2000, 1000]);
  expect(one.state.view.rows[1]?.solve.dnf).toBe(true);
  expect(one.state.view.stats.count).toBe(2);
});

test("a solve waiting for a history that was lost is on show in the new one", async () => {
  const first = await browser();
  await first.become("a", "merge");
  const one = await first.tab();
  first.now.noRoom = true;
  await one.time(1000);
  const { db } = await browser();
  const state = createAppState(createPendingJournal(first.disk), () => {});
  await state.open({ kind: "persistent", store: createStore(db) });
  expect(state.view.rows.map(({ solve }) => solve.timeMs)).toEqual([1000]);
});

test("after a tab learns of the change by a write that is refused, the next solve is written", async () => {
  const { now, tab, become, stored } = await browser();
  now.account = "a";
  await become("a", "merge");
  const one = await tab();
  await one.time(500);
  now.noRoom = true;
  now.noPending = true;
  await one.time(1000);
  now.noRoom = false;
  now.noPending = false;
  now.account = "b";
  await become("b", "clean");
  await one.state.setSetting("theme", "dark");
  await one.time(2000);
  await one.state.otherTabChanged();
  await one.time(3000);
  expect(await stored()).toEqual([2000, 3000]);
  expect(one.times()).toEqual([3000, 2000]);
  expect(one.state.view.full).toBe(false);
});

test("a first sign-in that lands as a solve is written holds nothing up", async () => {
  const { tab, become, stored } = await browser();
  const one = await tab();
  await become("a", "merge");
  await one.time(1000);
  expect(await stored()).toEqual([1000]);
  expect(one.state.view.full).toBe(false);
  expect(one.journal.all()).toEqual([]);
});

test("a waiting solve and a waiting attempt come back to the session and the solve they are of", async () => {
  const { now, tab, become, db, sync, held } = await browser();
  const one = await tab();
  now.account = "a";
  await become("a", "merge");
  await one.state.syncChanged();
  await one.time(1000);
  const session = one.state.session()?.id;
  const server = await held();
  now.noRoom = true;
  await one.time(2000);
  await one.state.add({
    ...solve(3000, session ?? ""),
    repeatOf: "solve-1000",
  });
  now.account = "b";
  await one.state.accountChanged();
  now.noRoom = false;
  await one.state.flushPending();
  await become("b", "clean");
  await one.state.syncChanged();
  now.account = "a";
  await one.state.accountChanged();
  await one.state.flushPending();
  await sync.attach("a", "clean");
  // Told at once, before anything of the account has come.
  await one.state.syncChanged();
  expect(one.times()).toEqual([2000]);
  expect(one.state.view.full).toBe(false);
  await sync.apply("a", server as Parameters<typeof sync.apply>[1]);
  await sync.prune();
  await sync.finish();
  await one.state.syncChanged();
  expect(
    await db.all("SELECT time_ms, session_id FROM solve ORDER BY time_ms"),
  ).toEqual([
    { time_ms: 1000, session_id: session },
    { time_ms: 2000, session_id: session },
  ]);
  expect(await db.all("SELECT solve_id, time_ms FROM solve_repeat")).toEqual([
    { solve_id: "solve-1000", time_ms: 3000 },
  ]);
  expect(one.journal.all()).toEqual([]);
});

test("an attempt on the scramble of someone else's waiting solve is stored as a solve of its own", async () => {
  const { now, tab, become, stored } = await browser();
  const one = await tab();
  now.account = "a";
  await become("a", "merge");
  await one.state.syncChanged();
  now.noRoom = true;
  await one.time(1000);
  now.account = "b";
  await one.state.accountChanged();
  now.noRoom = false;
  await one.state.add({
    ...solve(2000, one.state.session()?.id ?? ""),
    repeatOf: "solve-1000",
  });
  await one.state.flushPending();
  await become("b", "clean");
  await one.state.syncChanged();
  expect(await stored()).toEqual([2000]);
  expect(one.times()).toEqual([2000]);
  await expect(one.state.flushPending()).resolves.toBeUndefined();
});

test("a waiting solve of a lost history does not reach the next person through the new one", async () => {
  const first = await browser();
  first.now.account = "a";
  await first.become("a", "merge");
  const one = await first.tab();
  first.now.noRoom = true;
  await one.time(1000);
  const next = await browser();
  let account: string | null = "a";
  const state = createAppState(createPendingJournal(first.disk), () => {}, {
    signedIn: () => account,
  });
  await state.open({ kind: "persistent", store: createStore(next.db) });
  expect(state.view.rows).toHaveLength(1);
  account = null;
  await state.accountChanged();
  account = "b";
  await state.accountChanged();
  await next.become("b", "merge");
  await state.syncChanged();
  expect(await next.goesUp()).toEqual([]);
});

test("a tab that slept through two sign-ins stores what is timed in it for the one signed in", async () => {
  const { now, tab, become, stored } = await browser();
  const one = await tab();
  await become("a", "merge");
  now.account = "b";
  // The first person's history is still here: it is not theirs.
  await one.time(2000);
  expect(await stored()).toEqual([]);
  expect(one.times()).toEqual([2000]);
  const two = await browser();
  const slept = await two.tab();
  await two.become("a", "merge");
  two.now.account = "b";
  await two.become("b", "clean");
  await slept.time(3000);
  expect(await two.stored()).toEqual([3000]);
  expect(slept.times()).toEqual([3000]);
});

test("a write tried again after a first sign-in does not go into the history another person may remove", async () => {
  const { now, tab, become, stored } = await browser();
  const one = await tab();
  now.account = "a";
  await one.state.accountChanged();
  now.noRoom = true;
  await one.time(1000);
  now.noRoom = false;
  await become("a", "merge");
  now.account = "b";
  await one.state.flushPending();
  expect(await stored()).toEqual([]);
  expect(one.times()).toEqual([1000]);
});

test("a solve stored just before the page closed is on show once while the next person is asked", async () => {
  const { now, tab, become } = await browser();
  const one = await tab();
  now.account = "a";
  await become("a", "merge");
  await one.state.syncChanged();
  await one.time(1000);
  const owner = await one.state.store()?.owner();
  one.journal.add({
    ...solve(1000, one.state.session()?.id ?? ""),
    under: { account: "a", history: owner?.name ?? "" },
  });
  now.account = "b";
  const two = await tab();
  expect(two.times()).toEqual([1000]);
  expect(two.state.view.stats.count).toBe(1);
});

test("a deleted waiting solve can be restored or purged before the account decision", async () => {
  const { now, tab, become } = await browser();
  now.account = "a";
  await become("a", "merge");
  const one = await tab();
  await one.time(1000);
  now.account = "b";
  await one.state.accountChanged();
  const session = one.state.session();
  if (!session) throw Error("no session");
  for (const ms of [2000, 3000, 4000]) {
    await one.time(ms);
    await one.state.deleteSolve(solve(ms, session.id));
  }
  const { state, times } = await tab();
  const trash = await state.trash();
  expect(trash).toMatchObject(
    [4000, 3000, 2000].map((timeMs) => ({
      kind: "solve",
      sessionName: session.name,
      solve: { timeMs },
    })),
  );
  const [restore, remove] = trash;
  if (!restore || !remove) throw Error("missing solves");
  await state.restoreFromTrash(restore);
  expect(times()).toEqual([4000, 1000]);
  expect(await state.purgeTrash([remove])).toBe(1);
  now.account = "a";
  await state.accountChanged();
  expect(await state.trash()).toEqual([]);
  await state.purgeTrash("all");
  now.account = "b";
  await state.accountChanged();
  expect(await state.trash()).toMatchObject([{ id: "solve-2000" }]);
  expect(await state.purgeTrash("all")).toBe(1);
  await become("b", "merge");
  await state.syncChanged();
  expect(await state.trash()).toEqual([]);
  expect(times()).toEqual([4000, 1000]);
});

test("a waiting solve can leave Trash even when the store refuses writes", async () => {
  const { now, tab } = await browser();
  const { state, time, times, journal } = await tab();
  const row = solve(1000, state.session()?.id ?? "");
  now.noRoom = true;
  await time(1000);
  await state.deleteSolve(row);
  const [first] = await state.trash();
  if (!first) throw Error("missing solve");
  await state.restoreFromTrash(first);
  expect(times()).toEqual([1000]);
  await state.deleteSolve(row);
  expect(await state.purgeTrash(await state.trash())).toBe(1);
  expect(journal.all()).toEqual([]);
});

for (const all of [true, false]) {
  test(`purging a waiting solve removes its attempts before the account decision (all: ${all})`, async () => {
    const { now, tab, become, goesUp, stored } = await browser();
    now.account = "a";
    await become("a", "merge");
    const { state, time, journal } = await tab();
    now.account = "b";
    await state.accountChanged();
    const root = solve(2000, state.session()?.id ?? "");
    await time(2000);
    await state.repeat();
    for (const ms of [2500, 3000])
      await state.add({ ...solve(ms, root.sessionId), repeatOf: root.id });
    await state.leaveRepeat();
    await state.deleteSolve(root);
    const other = {
      ...solve(4000, root.sessionId),
      repeatOf: root.id,
      under: { account: "c" },
    };
    journal.add(other);
    expect(await state.purgeTrash(all ? "all" : await state.trash())).toBe(1);
    expect(await goesUp()).toEqual([]);
    await become("b", "merge");
    await state.syncChanged();
    expect(await stored()).toEqual([]);
    expect(await goesUp()).toEqual([]);
    expect((await tab()).state.view.stats.count).toBe(0);
    expect(journal.all()).toEqual([other]);
  });
}

async function interruptedWrite(deleted: boolean) {
  const device = await browser();
  device.now.account = "a";
  await device.become("a", "merge");
  const first = await device.tab();
  await first.time(1000);
  const row = solve(1000, first.state.session()?.id ?? "");
  const owner = await first.state.store()?.owner();
  if (deleted) await first.state.deleteSolve(row);
  first.journal.add({
    ...row,
    under: { account: "a", history: owner?.name ?? "" },
    ...(deleted && { deletedAt: Date.now() }),
  });
  device.now.account = "b";
  return { ...device, row, next: await device.tab() };
}

for (const all of [true, false]) {
  test(`purging an unconfirmed write also removes the stored solve (all: ${all})`, async () => {
    const { next, now, tab, row, db } = await interruptedWrite(false);
    await next.state.deleteSolve(row);
    const trash = await next.state.trash();
    expect(trash).toHaveLength(1);
    expect(await next.state.purgeTrash(all ? "all" : trash)).toBe(1);
    expect((await tab()).times()).toEqual([]);
    now.account = "a";
    const back = await tab();
    expect(back.times()).toEqual([]);
    expect(await back.state.trash()).toEqual([]);
    expect(await db.all("SELECT id FROM solve")).toEqual([]);
    expect(back.journal.all()).toEqual([]);
  });
}

test("restoring an unconfirmed write survives the original account returning", async () => {
  const { next, now, tab } = await interruptedWrite(true);
  const [entry] = await next.state.trash();
  if (!entry) throw Error("missing solve");
  await next.state.restoreFromTrash(entry);
  expect(next.times()).toEqual([1000]);
  expect(await next.state.trash()).toEqual([]);
  expect(next.state.view.stats.count).toBe(1);
  expect((await tab()).times()).toEqual([1000]);
  now.account = "a";
  const back = await tab();
  expect(back.times()).toEqual([1000]);
  expect(await back.state.trash()).toEqual([]);
  expect(back.journal.all()).toEqual([]);
});

for (const mode of ["waiting", "both", "all"]) {
  test(`a full store does not block purging waiting solves from mixed Trash (${mode})`, async () => {
    const { now, tab } = await browser();
    const { state, time, journal } = await tab();
    const session = state.session()?.id ?? "";
    await time(1000);
    await state.deleteSolve(solve(1000, session));
    now.noRoom = true;
    await time(2000);
    await state.deleteSolve(solve(2000, session));
    const entries = await state.trash();
    expect(entries).toHaveLength(2);
    const selected =
      mode === "waiting"
        ? entries.filter((e) => e.id === "solve-2000")
        : entries;
    expect(await state.purgeTrash(mode === "all" ? "all" : selected)).toBe(1);
    expect(journal.all()).toEqual([]);
    expect(await state.trash()).toMatchObject([{ id: "solve-1000" }]);
    now.noRoom = false;
    const back = await tab();
    expect(back.times()).toEqual([]);
    expect(await back.state.purgeTrash("all")).toBe(1);
    expect(await back.state.trash()).toEqual([]);
  });
}

test("emptying mixed Trash purges both kinds when the store can write", async () => {
  const { now, tab, become, goesUp } = await browser();
  now.account = "a";
  await become("a", "merge");
  const { state, time, journal } = await tab();
  const session = state.session()?.id ?? "";
  await time(1000);
  await state.deleteSolve(solve(1000, session));
  now.account = "b";
  await state.accountChanged();
  await time(2000);
  await state.deleteSolve(solve(2000, session));
  expect(await state.purgeTrash("all")).toBe(2);
  expect(journal.all()).toEqual([]);
  expect(await state.trash()).toEqual([]);
  await become("b", "merge");
  expect(await goesUp()).not.toContain(2000);
});
