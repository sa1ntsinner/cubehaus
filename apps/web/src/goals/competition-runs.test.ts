import { createStore, type Db, migrate } from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { afterEach, expect, test } from "vitest";
import { createRun, type Run } from "../competition/run";
import { saveRun } from "../competition/store";
import { runsFinishedOn } from "./competition-runs";
import { addDays, dayOfMs } from "./model";

const open: Db[] = [];
afterEach(async () => {
  for (const db of open.splice(0)) await db.close();
});

test("the competition goal counts the runs finished on a day, and no other", async () => {
  const db = createNodeDb(":memory:");
  await migrate(db);
  open.push(db);
  const store = createStore(db, () => 5000);
  const noon = new Date(2026, 11, 13, 12).getTime();
  const today = dayOfMs(noon);
  const run = (id: string, patch: Partial<Run>): Run => ({
    ...createRun(id, "333", noon - 3_600_000),
    ...patch,
  });
  await saveRun(store.settings, run("done", { stage: "done", endedAt: noon }));
  await saveRun(
    store.settings,
    run("left", { stage: "abandoned", endedAt: noon }),
  );
  await saveRun(store.settings, run("going", {}));
  await saveRun(
    store.settings,
    run("before", { stage: "done", endedAt: noon - 24 * 3_600_000 }),
  );
  const days = [addDays(today, -2), addDays(today, -1), today];
  expect([...(await runsFinishedOn(store.settings, days))]).toEqual([
    [days[0], 0],
    [days[1], 1],
    [today, 1],
  ]);
});
