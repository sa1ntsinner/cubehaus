import { DatabaseSync } from "node:sqlite";
import { migrate } from "@cubehaus/storage";
import { expect, it } from "vitest";
import type { NativeDb } from "./native";
import { nativeSync } from "./native-sync";

/** A file that records what it is asked, and answers what sync_meta and counts need. */
function recording() {
  const log: string[] = [];
  let release: () => void = () => {};
  const raw = {
    async open() {
      return "/tmp/x";
    },
    async keepSource() {
      return "";
    },
    async all(sql: string) {
      log.push(sql.split(/\s+/).slice(0, 2).join(" "));
      if (sql.includes("FROM sync_stage_meta")) {
        // Held until the test lets go, to see what waits meanwhile.
        await new Promise<void>((done) => {
          release = done;
        });
        return [];
      }
      if (sql.startsWith("SELECT account"))
        return [{ account: null, cursor: 0, device: "d", attached: 0 }];
      return [{ n: 0 }];
    },
    async columns() {
      return [];
    },
    async batch(statements: { sql: string }[]) {
      log.push(`batch ${statements.length}`);
    },
    async close() {},
  } as unknown as NativeDb;
  return { raw, log, release: () => release() };
}

it("runs a sync step alone in one transaction while the page's writes wait", async () => {
  const file = recording();
  const { db, sync } = nativeSync(file.raw);
  const attach = sync.attach("account-1", "merge");
  await new Promise((done) => setTimeout(done, 0));
  const write = db.batch([
    { sql: "INSERT INTO solve VALUES (1)" },
    { sql: "INSERT INTO solve VALUES (2)" },
    { sql: "INSERT INTO solve VALUES (3)" },
  ]);
  await new Promise((done) => setTimeout(done, 0));
  // The page's write has not run: the step holds the file.
  expect(file.log).not.toContain("batch 3");
  file.release();
  const attached = await attach;
  await write;
  // A first sign-in with history here holds the account's pages from the start.
  expect(attached.stage).toBe(0);
  const begin = file.log.indexOf("BEGIN IMMEDIATE");
  const commit = file.log.indexOf("COMMIT");
  expect(begin).toBeGreaterThanOrEqual(0);
  expect(commit).toBeGreaterThan(begin);
  expect(file.log.indexOf("batch 3")).toBeGreaterThan(commit);
});

it("rolls a failed step back and lets the next call through", async () => {
  const file = recording();
  file.raw.batch = async () => {
    throw new Error("disk full");
  };
  const { db, sync } = nativeSync(file.raw);
  const attach = sync.attach("account-2", "merge");
  await new Promise((done) => setTimeout(done, 0));
  file.release();
  await expect(attach).rejects.toThrow("disk full");
  expect(file.log).toContain("ROLLBACK");
  expect(file.log).not.toContain("COMMIT");
  await expect(db.all("SELECT 1")).resolves.toEqual([{ n: 0 }]);
});

/** The desktop's file: a batch inside a transaction opens none of its own (database.rs). */
function opened() {
  const raw = new DatabaseSync(":memory:");
  const all = (sql: string, params: never[] = []) =>
    raw.prepare(sql).all(...params);
  return {
    all: async (sql: string, params?: never[]) => all(sql, params),
    async batch(statements: { sql: string; params?: never[] }[]) {
      const own = !raw.isTransaction;
      if (own) raw.exec("BEGIN IMMEDIATE");
      try {
        for (const { sql, params } of statements) all(sql, params);
        if (own) raw.exec("COMMIT");
      } catch (error) {
        if (own) raw.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as NativeDb;
}

it("opens the history, and what is asked of it meanwhile gets its answer", async () => {
  const file = opened();
  await migrate(file);
  const { db, sync } = nativeSync(file);
  const heard: number[] = [];
  sync.subscribe(() => heard.push(1));
  const init = sync.init();
  const read = db.all("SELECT count(*) AS n FROM solve");
  expect((await init).account).toBeNull();
  expect(await read).toEqual([{ n: 0 }]);
  await db.batch([
    {
      sql: "INSERT INTO session (id, name, event, order_key, created_at, updated_at) VALUES ('s', 'Main', '333', 'a0', 1, 1)",
    },
  ]);
  expect(heard).toHaveLength(1);
}, 3000);
