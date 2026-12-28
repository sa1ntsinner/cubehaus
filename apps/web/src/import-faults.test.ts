import type { Solve } from "@cubehaus/core";
import {
  encodeCsTimer,
  encodeCsv,
  parseCsTimer,
  parseCubeTimeCsv,
} from "@cubehaus/importers";
import {
  createStore,
  type Db,
  migrate,
  restore,
  snapshot,
} from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { afterEach, expect, test } from "vitest";
import { dailyMedians, dailyTotals, localDayKey, totalOn } from "./day";
import { reviewFile, runImport } from "./import";
import { parseTimerTable } from "./import-table";
import { progressDetails } from "./progress-data";
import { textFor } from "./text";

const open: Db[] = [];
afterEach(async () => {
  for (const db of open.splice(0)) await db.close();
});
async function fresh() {
  const db = createNodeDb(":memory:");
  await migrate(db);
  open.push(db);
  return { db, store: createStore(db) };
}
const solve = (id: string, sessionId: string): Solve => ({
  id,
  sessionId,
  event: "333",
  timeMs: 12_340,
  plus2: 0,
  dnf: false,
  scramble: `R U F2 ${id}`,
  startedAt: Date.UTC(2026, 10, 2, 10, 0, id.charCodeAt(0) - 96),
  inspectionMs: null,
  comment: null,
  input: "keyboard",
});
const csTimer = (at: number) =>
  JSON.stringify({
    session1: [[[0, 9000], "R U", "", at]],
    properties: {
      sessionData: JSON.stringify({
        1: { name: "Main", opt: { scrType: "333" } },
      }),
    },
  });

test("a csTimer date in milliseconds is read as one, and one that no calendar has is not taken", () => {
  const at = Date.UTC(2026, 10, 2);
  expect(parseCsTimer(csTimer(at)).sessions[0]?.solves[0]?.startedAt).toBe(at);
  expect(
    parseCsTimer(csTimer(at / 1000)).sessions[0]?.solves[0]?.startedAt,
  ).toBe(at);
  for (const wrong of [0, 9e15]) {
    const { sessions, issues } = parseCsTimer(csTimer(wrong));
    expect(sessions[0]?.solves).toEqual([]);
    expect(issues).toHaveLength(1);
  }
});

test("solves dated ahead of today come in with the date as it was written, and leave the other days as they were", () => {
  const now = Date.now();
  // A clock two days ahead, one years ahead, and one that lost all measure.
  for (const at of [now + 2 * 86_400_000, Date.UTC(2099, 0, 2), 9e13]) {
    expect(parseCsTimer(csTimer(at)).sessions[0]?.solves).toMatchObject([
      { startedAt: at },
    ]);
    const day = new Date(at).toISOString().replace(/^\+0*/, "");
    if (at < 9e13)
      expect(
        parseTimerTable(`time,date\n9.00,${day}`, "Main", "333")?.sessions[0]
          ?.solves,
      ).toMatchObject([{ startedAt: at }]);
    const days = [now - 86_400_000, now, at];
    const times = [10_000, 12_000, 99_000];
    const [startedAt, values] = [days, times].map((list) =>
      Float64Array.from(list),
    ) as [Float64Array, Float64Array];
    expect(
      dailyMedians(startedAt, values, now, 30).map(({ medianMs }) => medianMs),
    ).toEqual([10_000, 12_000]);
    expect(
      totalOn(dailyTotals(startedAt, values), localDayKey(now)),
    ).toMatchObject({ count: 1, mean: 12_000 });
    const { practice, today } = progressDetails({ startedAt, values }, now);
    expect(practice.currentRun).toMatchObject({ days: 2, to: today });
  }
});

test("a 3×3 session named for one hand comes back from the app's own csTimer file as it was", async () => {
  const { db, store } = await fresh();
  const session = await store.sessions.create({
    name: "OH day, two hands",
    event: "333",
  });
  for (const id of ["a", "b"]) await store.solves.add(solve(id, session.id));
  const back = parseCsTimer(encodeCsTimer(await snapshot(db)).text);
  expect(back.sessions[0]?.event).toBe("333");
  expect(await reviewFile(store, back)).toMatchObject({ added: 0 });
  // Given another puzzle in csTimer since, that is what it is.
  const changed = encodeCsTimer(await snapshot(db)).text.replaceAll(
    '\\"scrType\\":\\"333\\"',
    '\\"scrType\\":\\"444wca\\"',
  );
  expect(changed).toContain("444wca");
  expect(parseCsTimer(changed).sessions[0]?.event).toBe("444");
});

test("an export's warning is no longer than it was", async () => {
  const { db, store } = await fresh();
  const session = await store.sessions.create({ name: "3×3", event: "333" });
  await store.solves.add({
    ...solve("a", session.id),
    turnStream: "turns",
    crossColour: "white",
  });
  await store.solves.add({ ...solve("b", session.id), repeatOf: "a" });
  const file = await snapshot(db);
  expect(encodeCsTimer(file).issues).toEqual([]);
  expect(encodeCsv(file).issues).toEqual([]);
});

const cubeTime = (timeZone: string, rows: number) =>
  parseCubeTimeCsv(
    [
      "Time,Comment,Scramble,Date",
      ...Array.from(
        { length: rows },
        (_, n) => `${10 + n}.50,,R U${n},2026-11-0${n + 1}T10:00:00`,
      ),
    ].join("\n"),
    { name: "Main", event: "333", timeZone },
  );

test("a file with no time zone read again after a trip adds only what is new", async () => {
  const { store } = await fresh();
  expect(await runImport(store, cubeTime("Europe/Berlin", 2))).toMatchObject({
    added: 2,
  });
  expect(await runImport(store, cubeTime("Asia/Dubai", 3))).toMatchObject({
    added: 1,
    skipped: 2,
  });
});

test("what an earlier version took from such a file is still known", async () => {
  const { store } = await fresh();
  const before = cubeTime("Europe/Berlin", 2);
  for (const session of before.sessions)
    for (const each of session.solves) delete each.localAt;
  await runImport(store, before);
  // From the zone it was read in, and from another one after a trip.
  expect(await reviewFile(store, cubeTime("Asia/Dubai", 3))).toMatchObject({
    added: 1,
  });
  expect(await runImport(store, cubeTime("Europe/Berlin", 3))).toMatchObject({
    added: 1,
    skipped: 2,
  });
  expect(await runImport(store, cubeTime("Asia/Kolkata", 4))).toMatchObject({
    added: 1,
    skipped: 3,
  });
});

test("a few solves of an earlier version are found at the end of a long file", async () => {
  const { store } = await fresh();
  const file = (timeZone: string, rows: number[]) =>
    parseCubeTimeCsv(
      [
        "Time,Comment,Scramble,Date",
        ...rows.map(
          (n) =>
            `${10 + (n % 50)}.50,,R U${n},${new Date(Date.UTC(2024, 0, 1, 10, n)).toISOString().slice(0, 19)}`,
        ),
      ].join("\n"),
      { name: "Main", event: "333", timeZone },
    );
  const all = Array.from({ length: 2000 }, (_, n) => 1999 - n);
  const before = file("Europe/Berlin", all.slice(-20));
  for (const session of before.sessions)
    for (const each of session.solves) delete each.localAt;
  await runImport(store, before);
  expect(await runImport(store, file("Asia/Dubai", all))).toMatchObject({
    added: 1980,
    skipped: 20,
  });
});

/** A CubeTime file of rows `[time, comment, date]`, all on one scramble. */
const attempts = (
  timeZone: string,
  rows: readonly (readonly [string, string, string])[],
) =>
  parseCubeTimeCsv(
    [
      "Time,Comment,Scramble,Date",
      ...rows.map(([time, comment, at]) => `${time},${comment},R U,${at}`),
    ].join("\n"),
    { name: "Main", event: "333", timeZone },
  );
/** The same file as the versions before knew it: by the moment in the zone it was read in. */
const earlier = (file: ReturnType<typeof attempts>) => {
  for (const session of file.sessions)
    for (const each of session.solves) delete each.localAt;
  return file;
};
const comments = async (db: Db) =>
  (
    await db.all<{ comment: string }>(
      "SELECT comment FROM solve ORDER BY started_at, comment",
    )
  ).map(({ comment }) => comment);

const first = ["12.50", "first", "2026-11-01T10:00:00"] as const;
const second = ["12.50", "second", "2026-11-01T11:00:00"] as const;
const third = ["14.80", "third", "2026-11-01T12:00:00"] as const;

test.each([
  ["this version", (file: ReturnType<typeof attempts>) => file],
  ["an earlier one", earlier],
])(
  "a file that grew keeps an equal attempt an hour later, after an import by %s",
  async (_, taken) => {
    const { db, store } = await fresh();
    await runImport(store, taken(attempts("Asia/Baku", [first])));
    const whole = attempts("Asia/Baku", [first, second, third]);
    expect(await reviewFile(store, whole)).toMatchObject({ added: 2 });
    expect(await runImport(store, whole)).toMatchObject({
      added: 2,
      skipped: 1,
    });
    expect(await comments(db)).toEqual(["first", "second", "third"]);
    expect(await runImport(store, whole)).toMatchObject({
      added: 0,
      skipped: 3,
    });
  },
);

test.each([
  ["this version", (file: ReturnType<typeof attempts>) => file],
  ["an earlier one", earlier],
])(
  "an equal attempt some hours from one here is taken from a file without that one, after an import by %s",
  async (_, taken) => {
    for (const hour of ["06", "09", "11", "14"]) {
      const { db, store } = await fresh();
      await runImport(store, taken(attempts("Asia/Baku", [first])));
      const other = attempts("Asia/Baku", [
        ["12.50", "other", `2026-11-01T${hour}:00:00`],
      ]);
      expect(await reviewFile(store, other)).toMatchObject({ added: 1 });
      expect(await runImport(store, other)).toMatchObject({ added: 1 });
      expect((await comments(db)).sort()).toEqual(["first", "other"]);
    }
  },
);

test("equal times with no scramble and no comment, hours apart, are different solves", async () => {
  const { db, store } = await fresh();
  const table = (at: string) =>
    parseCubeTimeCsv(`Time,Comment,Scramble,Date\n12.50,,,${at}`, {
      name: "Main",
      event: "333",
      timeZone: "Asia/Baku",
    });
  await runImport(store, earlier(table("2026-11-01T10:00:00")));
  await runImport(store, table("2026-11-01T11:00:00"));
  expect(await comments(db)).toHaveLength(2);
});

test("a year of times with no scramble, some commented on here since, is known after a trip", async () => {
  const { db, store } = await fresh();
  // Over both changes of the clocks, whole seconds, many of them equal.
  const rows = Array.from({ length: 300 }, (_, i) => [
    `${12 + (i % 7)}.00,,,${new Date(Date.UTC(2026, 0, 5, i % 24) + i * 86_400_000).toISOString().slice(0, 19)}`,
  ]);
  const read = (timeZone: string) =>
    parseCubeTimeCsv(["Time,Comment,Scramble,Date", ...rows].join("\n"), {
      name: "Main",
      event: "333",
      timeZone,
    });
  await runImport(store, earlier(read("Europe/Berlin")));
  for (const { id } of await db.all<{ id: string }>(
    "SELECT id FROM solve LIMIT 5",
  ))
    await store.solves.setComment(id, "good one");
  for (const zone of ["Asia/Baku", "America/Los_Angeles", "Europe/Berlin"]) {
    expect(await reviewFile(store, read(zone))).toMatchObject({ added: 0 });
    expect(await runImport(store, read(zone))).toMatchObject({
      added: 0,
      skipped: 300,
    });
  }
});

test("an equal attempt an hour later with no word to tell them apart is taken too", async () => {
  const { store } = await fresh();
  const row = (hour: number) =>
    attempts("Asia/Baku", [["12.50", "", `2026-11-01T${hour}:00:00`]]);
  await runImport(store, earlier(row(10)));
  expect(await reviewFile(store, row(11))).toMatchObject({ added: 1 });
  expect(await runImport(store, row(11))).toMatchObject({ added: 1 });
});

test("one attempt an earlier version took is found anywhere in the file after a trip, once", async () => {
  const rows = Array.from(
    { length: 100 },
    (_, i) =>
      [
        `${10 + i}.50`,
        `attempt${i}`,
        `2026-11-01T${10 + Math.floor(i / 60)}:${String(i % 60).padStart(2, "0")}:00`,
      ] as const,
  );
  for (const at of [5, 50, 97]) {
    const { db, store } = await fresh();
    await runImport(
      store,
      earlier(attempts("Asia/Baku", rows.slice(at, at + 1))),
    );
    const whole = attempts("America/Los_Angeles", rows);
    expect(await reviewFile(store, whole)).toMatchObject({ added: 99 });
    expect(await runImport(store, whole)).toMatchObject({
      added: 99,
      skipped: 1,
    });
    expect((await comments(db)).sort()).toEqual(
      rows.map(([, comment]) => comment).sort(),
    );
  }
});

test("a solve an earlier version took and the trash purged does not come back from the same file", async () => {
  const { db, store } = await fresh();
  const rows = [first, second, third];
  await runImport(store, earlier(attempts("Asia/Baku", rows)));
  const [gone] = await db.all<{ id: string }>(
    "SELECT id FROM solve WHERE comment = 'second'",
  );
  await store.solves.remove(gone?.id ?? "");
  await store.trash.purge("all", Date.now());
  for (const zone of ["Asia/Baku", "America/Los_Angeles"])
    expect(await runImport(store, attempts(zone, rows))).toMatchObject({
      added: 0,
    });
  expect(await comments(db)).toEqual(["first", "third"]);
});

test("solves that lie in the trash are named in the words for those that are here", async () => {
  const at = Date.UTC(2026, 10, 2) / 1000;
  const { store } = await fresh();
  const file = parseCsTimer(csTimer(at));
  await runImport(store, file);
  const [session] = await store.sessions.list();
  if (!session) throw new Error("no session");
  await store.sessions.remove(session.id);
  const summary = await runImport(store, file);
  expect(summary).toMatchObject({ added: 0, skipped: 1 });
  expect(textFor("en").settings.imported(summary)).toBe(
    "Nothing new: the solve is already here.",
  );
  expect(textFor("ru").settings).not.toHaveProperty("importTrashed");
});

test("an imported session takes a place of its own after a folder", async () => {
  const { store } = await fresh();
  const a = await store.sessions.create({ name: "A", event: "333" });
  const b = await store.sessions.create({ name: "B", event: "333" });
  await store.solves.add(solve("a", a.id));
  await store.folders.create("F", [b.id]);
  await runImport(store, parseCsTimer(csTimer(Date.UTC(2026, 10, 2) / 1000)));
  const places = [
    ...(await store.sessions.list())
      .filter(({ folderId }) => folderId == null)
      .map(({ orderKey }) => orderKey),
    ...(await store.folders.list()).map(({ orderKey }) => orderKey),
  ];
  expect(new Set(places).size).toBe(places.length);
});
