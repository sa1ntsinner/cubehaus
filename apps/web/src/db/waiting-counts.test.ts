import type { Solve } from "@cubehaus/core";
import { createStore, type Db, migrate } from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { afterEach, expect, test } from "vitest";
import { type AppView, createAppState } from "../app-state";
import { createProgressReader } from "../progress-worker";
import { createSocialReader } from "../social/reader";
import { createPendingJournal, memoryStorage } from "./pending";

// A solve that waits counts on every screen as a stored one does. The same solves are in
// two histories: all stored in one, in the other some wait. Every reader says the same.

const dbs: Db[] = [];
afterEach(async () => {
  for (const db of dbs.splice(0)) await db.close();
});

const NOW = Date.UTC(2026, 10, 20, 12);
const TPERM = "R U R' U' R' F R2 U' R' U' R U R' F'";
const FULL = [
  "D2 B2 U' F2 L2 U R2 D' B2 U2 L' F D2 R B' U L2 D F' R2",
  "F2 R' D L2 B' U R2 F D2 L' U2 B R' F2 D' L B2 U' R F'",
];

function solves(
  sessions: Record<"333" | "222" | "333fm", string>,
  drilled: (n: number) => boolean,
): Solve[] {
  const all: Solve[] = [];
  for (let n = 0; n < 40; n++) {
    const event = n % 7 === 3 ? "222" : n % 11 === 5 ? "333fm" : "333";
    all.push({
      id: `solve-${String(n).padStart(2, "0")}`,
      sessionId: sessions[event],
      event,
      timeMs: event === "333fm" ? 0 : 10_000 + ((n * 7919) % 4000),
      plus2: n % 9 === 0 ? 1 : 0,
      dnf: n % 13 === 4,
      scramble: FULL[n % 2] as string,
      startedAt: NOW - (40 - n) * 3 * 3_600_000,
      inspectionMs: n % 3 ? 8000 + n : null,
      comment: null,
      input: "keyboard",
      ...(event === "333fm" ? { moves: 28 + (n % 3) } : {}),
      ...(event === "333" && n % 2 ? { crossColour: "white" as const } : {}),
      ...(event === "333" && drilled(n)
        ? { drill: "pll", scramble: TPERM }
        : {}),
      ...(event === "333" && n % 6 === 1 ? { mark: "cross" as const } : {}),
      ...(event === "333" && n % 4 === 2
        ? {
            splits: [
              { name: "Cross", durationMs: 2000 },
              { name: "F2L", durationMs: 8000 + ((n * 7919) % 4000) },
            ],
          }
        : {}),
    });
  }
  return all;
}

/** The app over a history in which the solves `late` says wait; `late` none: all stored. */
async function history(
  late: (n: number) => boolean,
  drilled = (n: number) => n % 10 === 8,
) {
  const db = createNodeDb(":memory:");
  await migrate(db);
  dbs.push(db);
  let full = false;
  const store = createStore({
    ...db,
    async batch(statements) {
      if (full) throw new Error("SQLITE_FULL: database or disk is full");
      return db.batch(statements);
    },
  });
  const session = async (event: "333" | "222" | "333fm") =>
    (await store.sessions.create({ name: event, event })).id;
  const sessions = {
    "333": await session("333"),
    "222": await session("222"),
    "333fm": await session("333fm"),
  };
  const state = createAppState(createPendingJournal(memoryStorage()), () => {});
  const worker = createStore(db);
  await state.open({
    kind: "persistent",
    store,
    // As the worker has them: over what is stored, and nothing else.
    progress: createProgressReader(worker),
    social: createSocialReader(worker),
  });
  const all = solves(sessions, drilled);
  for (const [n, solve] of all.entries()) if (!late(n)) await state.add(solve);
  full = true;
  for (const [n, solve] of all.entries()) if (late(n)) await state.add(solve);
  expect(await worker.solves.count(sessions["333"])).toBe(
    all.filter(({ event }, n) => event === "333" && !late(n)).length,
  );
  return { state, sessions };
}

function open(view: AppView) {
  if (view.dbState?.kind !== "persistent") throw new Error("not open");
  return view.dbState;
}

/** What every screen that counts solves reads, without the names of rows and sessions. */
async function everything({
  state,
  sessions,
}: Awaited<ReturnType<typeof history>>) {
  const { store, progress, social } = open(state.view);
  if (!progress || !social) throw new Error("no readers");
  const read = async (scope: Parameters<typeof progress.readProgress>[0]) => {
    const model = await progress.readProgress(scope, {
      revision: 1,
      now: NOW,
      timeZone: "UTC",
      width: 300,
      stat: null,
      crossColour: "white",
    });
    const opened = [];
    for (const { rows } of model.records)
      opened.push((await store.solves.atRows(rows)).map(({ id }) => id));
    const { key, records, ...rest } = model;
    const last = model.trend?.end;
    return {
      ...rest,
      records: records.map(({ rows: _, sessionId: __, ...best }) => best),
      opened,
      coach: await progress.coach(key),
      point: last && (await progress.point(key, last.index)),
      average:
        last &&
        (
          await store.solves.atRows(
            (await progress.solves(key, last.index))?.rows ?? [],
          )
        ).map(({ id }) => id),
    };
  };
  const names = new Map(Object.entries(sessions).map(([k, id]) => [id, k]));
  const named = (counts: Iterable<[string, number]>) =>
    Object.fromEntries([...counts].map(([id, n]) => [names.get(id), n]));
  const s333 = { kind: "session", id: sessions["333"], event: "333" } as const;
  return {
    session: await read(s333),
    selection: await read({
      kind: "selection",
      ids: Object.values(sessions),
      event: "333",
    }),
    cube222: await read({ kind: "session", id: sessions["222"], event: "222" }),
    moves: await read({
      kind: "session",
      id: sessions["333fm"],
      event: "333fm",
    }),
    counts: named(Object.entries(await progress.counts(1))),
    cards: named(await state.sessionCounts()),
    last: (await store.sessions.switchRows()).map(({ last }) => last?.id),
    colours: await store.solves.colourSeries(s333),
    splits: await store.solves.splitSeries(sessions["333"]),
    today: await store.goals.solves(NOW - 86_400_000, NOW),
    marks: await store.goals.marks(NOW - 5 * 86_400_000, NOW),
    social: await social.read(NOW),
  };
}

test.each([
  ["the newest", (n: number) => n >= 30],
  ["some in between", (n: number) => n % 3 === 1],
  ["all of them", () => true],
])("%s waiting, every screen counts them as stored ones", async (_, late) => {
  const stored = await everything(await history(() => false));
  expect(stored.session.count).toBeGreaterThan(20);
  expect(stored.splits.length).toBeGreaterThan(3);
  expect(stored.marks.length).toBeGreaterThan(1);
  expect(await everything(await history(late))).toEqual(stored);
});

test("waiting drill solves that outnumber the full ones are what Progress is about", async () => {
  const drills = (n: number) => n >= 14;
  const stored = await everything(await history(() => false, drills));
  expect(stored.session.drills).toBe(true);
  const waiting = await history(drills, drills);
  expect(await everything(waiting)).toEqual(stored);
});

test("once they are stored the figures are read where they were before", async () => {
  const { state, sessions } = await history(() => false);
  let asked = 0;
  const { store, progress } = open(state.view);
  expect(progress).toBeDefined();
  const db = createNodeDb(":memory:");
  await migrate(db);
  dbs.push(db);
  const next = createAppState(createPendingJournal(memoryStorage()), () => {});
  await next.open({
    kind: "persistent",
    store,
    progress: {
      ...createProgressReader(store),
      counts: async () => {
        asked++;
        return {};
      },
    },
  });
  await open(next.view).progress?.counts(1);
  expect(asked).toBe(1);
  expect(sessions).toBeDefined();
});
