import { createStore, migrate, type Store } from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { beforeEach, expect, test } from "vitest";
import { dayKey, parseDay } from "./days";
import { GOALS_KEY, type Goal, planText } from "./model";
import { readToday, setRest } from "./read";

const at = (day: string, hour: number) => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d, hour).getTime();
};
const NOW = at("2026-12-08", 18);

let store: Store;
beforeEach(async () => {
  const db = createNodeDb(":memory:");
  await migrate(db);
  store = createStore(db, () => NOW);
  await db.batch([
    {
      sql: `INSERT INTO session (id, name, event, order_key, created_at, updated_at)
        VALUES ('s', 'Main', '333', 'a0', 1, 1)`,
    },
  ]);
  const solves = [
    at("2026-12-06", 10),
    at("2026-12-07", 10),
    at("2026-12-07", 11),
    at("2026-12-08", 9),
    at("2026-12-08", 10),
    at("2026-12-08", 11),
  ];
  await db.batch(
    solves.map((startedAt, index) => ({
      sql: `INSERT INTO solve (id, session_id, event, time_ms, scramble, started_at, input,
        updated_at) VALUES (?, 's', '333', 10000, '', ?, 'timer', 1)`,
      params: [`solve-${index}`, startedAt],
    })),
  );
});

const plan = (goals: Goal[]) => store.settings.set(GOALS_KEY, planText(goals));
const solvesGoal = (over: Partial<Goal> = {}): Goal => ({
  id: "g",
  kind: "solves",
  target: 2,
  days: 127,
  createdAt: at("2026-12-07", 8),
  ...over,
});

test("a goal made late in the day already counts the morning", async () => {
  await plan([solvesGoal({ createdAt: at("2026-12-08", 17) })]);
  const model = await readToday(store, { now: NOW });
  expect(model.done.get("g")).toBe(3);
  // Days before the goal are not part of the record.
  expect([...model.days.keys()]).toEqual(["2026-12-08"]);
});

test("past days are filled in and kept; a target raised later leaves them as they were", async () => {
  await plan([solvesGoal()]);
  const first = await readToday(store, { now: NOW });
  expect(first.days.get("2026-12-07")?.goals[0]).toMatchObject({
    target: 2,
    done: 2,
  });
  expect(first.streak).toEqual({ current: 2, best: 2 });
  expect(
    parseDay(await store.settings.get(dayKey("2026-12-07"))),
  ).not.toBeNull();

  await plan([solvesGoal({ target: 5 })]);
  const raised = await readToday(store, { now: NOW });
  expect(raised.days.get("2026-12-07")?.goals[0]?.target).toBe(2);
  expect(raised.days.get("2026-12-08")?.goals[0]?.target).toBe(5);
  // Today, not kept yet, breaks nothing.
  expect(raised.streak.current).toBe(1);
});

test("today's record is written when its goals change, not at every solve", async () => {
  await plan([solvesGoal()]);
  await readToday(store, { now: NOW });
  const written = await store.settings.get(dayKey("2026-12-08"));
  await store.solves.add({
    id: "late",
    sessionId: "s",
    event: "333",
    timeMs: 9000,
    plus2: 0,
    dnf: false,
    scramble: "",
    startedAt: at("2026-12-08", 17),
    input: "timer",
  } as never);
  const model = await readToday(store, { now: NOW });
  expect(model.done.get("g")).toBe(4);
  expect(await store.settings.get(dayKey("2026-12-08"))).toBe(written);
});

test("a rest day is kept and does not break the run", async () => {
  await plan([solvesGoal({ target: 3, createdAt: at("2026-12-06", 8) })]);
  const before = await readToday(store, { now: NOW });
  expect(before.streak.current).toBe(1);
  await setRest(store, "2026-12-07", before.days.get("2026-12-07"), true);
  // A past rest mark is the record's own: it stays when the day is read again.
  const after = await readToday(store, { now: NOW });
  expect(after.days.get("2026-12-07")?.rest).toBe(true);
  expect(after.streak.current).toBe(1);
  expect(after.rest).toBe(false);
});

test("minutes have no count while the activity record is off", async () => {
  await plan([solvesGoal(), { ...solvesGoal({ id: "m" }), kind: "minutes" }]);
  await store.activity.enable(false);
  const model = await readToday(store, { now: NOW });
  expect(model.recordOn).toBe(false);
  expect(model.done.get("m")).toBeNull();
  expect(model.days.get("2026-12-08")?.goals.map((g) => g.id)).toEqual(["g"]);
});

test("a competition goal counts the runs finished that day, as the runs say", async () => {
  await plan([
    {
      id: "c",
      kind: "competition",
      target: 1,
      days: 127,
      createdAt: at("2026-12-07", 8),
    },
  ]);
  const asked: string[][] = [];
  const model = await readToday(store, {
    now: NOW,
    runs: async (_settings, days) => {
      asked.push([...days]);
      return new Map([
        ["2026-12-07", 2],
        ["2026-12-08", 1],
      ]);
    },
  });
  expect(asked).toEqual([["2026-12-07", "2026-12-08"]]);
  expect(model.done.get("c")).toBe(1);
  expect(model.days.get("2026-12-07")?.goals[0]?.done).toBe(2);
  // With no runs to read, none.
  const none = await readToday(store, { now: NOW });
  expect(none.done.get("c")).toBe(0);
});
