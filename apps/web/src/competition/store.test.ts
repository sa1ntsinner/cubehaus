import {
  createStore,
  type Db,
  installSyncJournal,
  migrate,
  restore,
  snapshot,
} from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { validChange } from "@cubehaus/sync";
import { localInfo, outbox } from "@cubehaus/sync/local";
import { afterEach, expect, test } from "vitest";
import {
  abandon,
  addScramble,
  begin,
  createRun,
  type Run,
  record,
  runKey,
  runText,
} from "./run";
import { liveRun, readRuns, saveRun } from "./store";

const open: Db[] = [];
async function fresh() {
  const db = createNodeDb(":memory:");
  await migrate(db);
  open.push(db);
  return { db, store: createStore(db, () => 5000) };
}
afterEach(async () => {
  for (const db of open.splice(0)) await db.close();
});

function aRun(id: string, startedAt: number, solves = 2): Run {
  let run = createRun(id, "333", startedAt);
  for (let i = 0; i < 25; i++) run = addScramble(run, `R U R' F${i}`);
  for (let i = 0; i < solves; i++)
    run = record(begin(run), {
      timeMs: 10_000 + i,
      plus2: i % 2,
      dnf: false,
      inspectionMs: 7_000,
      startedAt: startedAt + i,
    });
  return run;
}

test("a run is kept as one setting and read back as it was, oldest first", async () => {
  const { store } = await fresh();
  const later = aRun("b", 2000);
  const earlier = aRun("a", 1000, 7);
  await saveRun(store.settings, later);
  await saveRun(store.settings, earlier);
  expect(await store.settings.get(runKey("a"))).toBe(runText(earlier));
  expect(await readRuns(store.settings)).toEqual([earlier, later]);
});

test("the run in progress is the newest one not done or abandoned", async () => {
  const done: Run = { ...aRun("a", 1000), stage: "done", endedAt: 1500 };
  const going = aRun("b", 2000);
  expect(liveRun([done, going])).toBe(going);
  expect(liveRun([done])).toBeNull();
  expect(liveRun([{ ...going, stage: "abandoned", endedAt: 2 }])).toBeNull();
});

test("a value that is not a run, from another version or broken, is passed over", async () => {
  const { store } = await fresh();
  await store.settings.setAll({
    [runKey("broken")]: "{",
    [runKey("later")]: JSON.stringify({ v: 2, id: "later" }),
  });
  await saveRun(store.settings, aRun("good", 1));
  expect((await readRuns(store.settings)).map((run) => run.id)).toEqual([
    "good",
  ]);
});

test("a run travels in the backup and comes back from it whole", async () => {
  const from = await fresh();
  const run = aRun("a", 1000, 12);
  await saveRun(from.store.settings, run);
  const file = JSON.parse(JSON.stringify(await snapshot(from.db)));
  const to = await fresh();
  await restore(to.db, file);
  expect(await readRuns(to.store.settings)).toEqual([run]);
});

test("an older backup, with no runs in it, restores with none", async () => {
  const from = await fresh();
  await from.store.settings.set("theme", "dark");
  const file = JSON.parse(JSON.stringify(await snapshot(from.db)));
  file.schema = 10;
  delete file.tables.activity;
  const to = await fresh();
  await restore(to.db, file);
  expect(await readRuns(to.store.settings)).toEqual([]);
});

test("each change of a run is one synced setting change another device takes", async () => {
  const { db, store } = await fresh();
  await installSyncJournal(db);
  const run = aRun("a", 1000, 3);
  await saveRun(store.settings, run);
  const changes = await outbox(db);
  const change = changes.find(
    ({ table, key }) => table === "setting" && key[0] === runKey("a"),
  );
  expect(change?.fields).toEqual({ value: runText(run) });
  const { device } = await localInfo(db);
  expect(validChange(change, device)).toBe(true);
});

/** The browser's synchronous storage, as a map. */
function memoryJournal() {
  const items = new Map<string, string>();
  return {
    items,
    get length() {
      return items.size;
    },
    key: (i: number) => [...items.keys()][i] ?? null,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

test("a run abandoned the moment before the page goes is abandoned when read again", async () => {
  const { store } = await fresh();
  const journal = memoryJournal();
  const going = aRun("r1", 1000);
  await saveRun(store.settings, going, journal);
  expect(journal.items.size).toBe(0);
  // The database's write never finishes: the page went.
  const dying = {
    ...store.settings,
    set: () => new Promise<void>(() => {}),
  };
  void saveRun(dying, abandon(going, 2000), journal);
  expect(journal.items.size).toBe(1);
  // Opened again: the journal's copy wins, and is written to the database.
  const runs = await readRuns(store.settings, journal);
  expect(runs.map((run) => run.stage)).toEqual(["abandoned"]);
  expect(liveRun(runs)).toBeNull();
  await new Promise((done) => setTimeout(done, 20));
  expect(journal.items.size).toBe(0);
  expect((await readRuns(store.settings, null))[0]?.stage).toBe("abandoned");
});
