import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

const dir = new URL("../../server/migrations/", import.meta.url);

function server() {
  const db = new DatabaseSync(":memory:", {
    enableForeignKeyConstraints: true,
  });
  for (const file of readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort())
    db.exec(readFileSync(new URL(file, dir), "utf8"));
  db.exec(
    "INSERT INTO account (id, email, salt, password, verified) VALUES ('a', 'a@example.invalid', '', '', 1)",
  );
  return db;
}

const batch = (changes: object[]) => JSON.stringify(changes);
const solve = (id: string, extra: object = {}) => ({
  table: "solve",
  key: [id],
  fields: {},
  ...extra,
});

it("counts each account's stored bytes and refuses a batch past its share", () => {
  const db = server();
  const insert = db.prepare(
    "INSERT INTO sync_batch (account, changes) VALUES ('a', ?)",
  );
  const first = batch([solve("x", { create: true })]);
  insert.run(first);
  const usage = () => db.prepare("SELECT solves, bytes FROM sync_usage").get();
  expect(usage()).toEqual({
    solves: 1,
    bytes: new TextEncoder().encode(first).length,
  });
  db.exec("UPDATE sync_usage SET bytes = 400000000 - 10");
  expect(() => insert.run(batch([solve("y")]))).toThrow(/bytes <= 400000000/);
  expect(db.prepare("SELECT count(*) AS n FROM sync_batch").get()).toEqual({
    n: 1,
  });
});

it("counts a solve when it is new to the account and stops counting it once purged", () => {
  const db = server();
  const insert = db.prepare(
    "INSERT INTO sync_batch (account, changes) VALUES ('a', ?)",
  );
  insert.run(
    batch([solve("x", { create: true }), solve("y", { create: true })]),
  );
  // Sent again without `create` (the account already has it), it does not count twice.
  insert.run(batch([solve("x")]));
  insert.run(batch([solve("y", { deleted: 5, purge: true })]));
  insert.run(batch([solve("y", { deleted: 5, purge: true })]));
  insert.run(batch([solve("x", { deleted: 5, purge: true })]));
  expect(db.prepare("SELECT solves FROM sync_usage").get()).toEqual({
    solves: 0,
  });
});
