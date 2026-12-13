import { createStore, type Db, migrate } from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { afterEach, expect, test } from "vitest";
import { createRun, type Run, type RunSolve } from "../competition/run";
import { saveRun } from "../competition/store";
import { runsFinishedOn } from "./competition-runs";
import { addDays, dayOfMs } from "./model";

const open: Db[] = [];
afterEach(async () => {
  for (const db of open.splice(0)) await db.close();
});

test("the competition goal counts the rounds finished on a day, and no round under way", async () => {
  const db = createNodeDb(":memory:");
  await migrate(db);
  open.push(db);
  const store = createStore(db, () => 5000);
  const noon = new Date(2026, 11, 13, 12).getTime();
  const today = dayOfMs(noon);
  const solves = (count: number, at: number): RunSolve[] =>
    Array.from({ length: count }, () => ({
      timeMs: 10_000,
      plus2: 0,
      dnf: false,
      inspectionMs: 6000,
      startedAt: at,
    }));
  const run = (id: string, patch: Partial<Run>): Run => {
    const made = { ...createRun(id, "333", noon - 3_600_000), ...patch };
    return {
      ...made,
      scrambles: made.solves.map((_, index) => `S${index}`),
    };
  };
  // Two rounds done today, then left in the third: two results.
  await saveRun(
    store.settings,
    run("two", { solves: solves(12, noon), stage: "abandoned", endedAt: noon }),
  );
  // A round of one finished today.
  await saveRun(
    store.settings,
    run("one", { rounds: 1, solves: solves(5, noon), stage: "done" }),
  );
  // Four solves: no round yet.
  await saveRun(store.settings, run("going", { solves: solves(4, noon) }));
  // A round yesterday.
  await saveRun(
    store.settings,
    run("before", {
      rounds: 1,
      solves: solves(5, noon - 24 * 3_600_000),
      stage: "done",
    }),
  );
  const days = [addDays(today, -2), addDays(today, -1), today];
  expect([...(await runsFinishedOn(store.settings, days))]).toEqual([
    [days[0], 0],
    [days[1], 1],
    [today, 3],
  ]);
});
