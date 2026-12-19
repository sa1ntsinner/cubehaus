import { type Db, migrate, snapshot } from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { afterEach, expect, test } from "vitest";
import { createDbServices } from "./db/services";

const open: Db[] = [];
afterEach(async () => {
  for (const db of open.splice(0)) await db.close();
});

async function empty(): Promise<Db> {
  const db = createNodeDb(":memory:");
  open.push(db);
  await migrate(db);
  return db;
}

const solves = 50_000;
const moves = ["R", "U", "F", "L", "D", "B", "R'", "U2"];

/** 50,000 solves over five sessions as a table: preview, import, import again. */
test("50,000 solves preview and import within a minute, once only", async () => {
  const rows = ["session,date,time,scramble,comment"];
  const start = Date.UTC(2024, 0, 1);
  for (let i = 0; i < solves; i++)
    rows.push(
      [
        `Session ${i % 5}`,
        new Date(start + i * 61_000).toISOString(),
        (8 + (i % 997) / 100).toFixed(2),
        Array.from({ length: 20 }, (_, j) => moves[(i + j * 7) % 8]).join(" "),
        i % 50 === 0 ? `"note ${i}, ок"` : "",
      ].join(","),
    );
  const file = new File([rows.join("\n")], "big.csv");
  const db = await empty();
  const services = createDbServices(db);

  let at = performance.now();
  const preview = await services.previewImport(file);
  const read = performance.now() - at;
  expect(preview).toMatchObject({ added: solves, created: 5 });

  at = performance.now();
  expect(await services.importFile(file)).toMatchObject({
    added: solves,
    created: 5,
  });
  const written = performance.now() - at;

  at = performance.now();
  expect(await services.importFile(file)).toMatchObject({
    added: 0,
    skipped: solves,
  });
  const again = performance.now() - at;
  console.info(
    `50,000 solves (${(file.size / 1e6).toFixed(1)} MB): preview ${read.toFixed(0)} ms, import ${written.toFixed(0)} ms, again ${again.toFixed(0)} ms`,
  );
  expect(read + written + again).toBeLessThan(60_000);

  // And the backup of them restores into an empty database.
  const backup = new File([JSON.stringify(await snapshot(db))], "b.json");
  const into = createDbServices(await empty());
  at = performance.now();
  expect(await into.importFile(backup)).toMatchObject({ added: solves });
  console.info(
    `Their backup (${(backup.size / 1e6).toFixed(1)} MB) restores in ${(performance.now() - at).toFixed(0)} ms`,
  );
  // Its own budget is the minute it names; the default five seconds fail on a busy machine.
}, 60_000);

test.each([1, 1000, 100000])(
  "undo and reimport %i csTimer solves without changing penalties, dates or notes",
  async (n) => {
    const db = await empty();
    const service = createDbServices(db);
    const rows = Array.from({ length: n }, (_, i) => [
      [i % 5 === 0 ? 2000 : i % 7 === 0 ? -1 : 0, 10000 + i],
      "R U",
      `note ${i}`,
      1700000000 + i,
    ]);
    const file = new File([JSON.stringify({ session1: rows })], "history.json");
    const first = await service.importFile(file);
    if (!("undoToken" in first) || !first.undoToken)
      throw Error("Missing import receipt");
    expect(first.added).toBe(n);
    expect(await service.importFile(file)).toMatchObject({
      skipped: n,
      added: 0,
    });
    await service.store.undoImport(first.undoToken);
    expect(await service.store.sessions.list()).toEqual([]);
    expect(await db.all("SELECT count(*) AS n FROM solve")).toEqual([{ n: 0 }]);
    expect(await service.importFile(file)).toMatchObject({ added: n });
    const exported = JSON.parse(
      (await service.exportFile("cstimer")).text,
    ).session1;
    expect(exported.length).toBe(n);
    for (const field of [0, 2, 3])
      expect(
        exported.findIndex(
          (row: unknown[], i: number) =>
            JSON.stringify(row[field]) !== JSON.stringify(rows[i]?.[field]),
        ),
      ).toBe(-1);
  },
);
