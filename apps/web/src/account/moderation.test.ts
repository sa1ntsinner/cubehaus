import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { handleApi } from "../../server/api";
import { hash } from "../../server/auth";
import type { Env } from "../../server/platform";

test("reports without notes, blocking, moderation and access revocation without a network listener", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    const dir = new URL("../../server/migrations/", import.meta.url);
    for (const name of readdirSync(dir)
      .filter((n) => n.endsWith(".sql"))
      .sort())
      db.exec(readFileSync(new URL(name, dir), "utf8"));
    const admin = "d".repeat(64),
      token = "a".repeat(64);
    const env = {
      ADMIN_KEY: admin,
      DB: {
        prepare(sql: string) {
          const numbered = sql.includes("?1");
          const stmt = db.prepare(sql);
          function bind(...args: string[]) {
            const named = Object.fromEntries(
              args.map((a, i) => [String(i + 1), a]),
            );
            return {
              bind,
              first: () => (numbered ? stmt.get(named) : stmt.get(...args)),
              run: () => ({
                meta: numbered ? stmt.run(named) : stmt.run(...args),
              }),
              all: () => ({
                results: numbered ? stmt.all(named) : stmt.all(...args),
              }),
            };
          }
          return bind();
        },
        batch: (statements: { run(): unknown }[]) =>
          statements.map((s) => s.run()),
      },
    } as unknown as Env;
    for (const name of ["blue", "green"]) {
      db.prepare(
        "INSERT INTO account(id,email,salt,password,verified) VALUES (?,?,'','',1)",
      ).run(name, `${name}@example.invalid`);
      db.prepare(
        "INSERT INTO profile(account,handle,name,public,updated) VALUES (?,?,?,1,1)",
      ).run(name, name, name);
    }
    const now = Math.floor(Date.now() / 1000);
    db.prepare(
      "INSERT INTO auth_session(id,token,account,device,name,created,expires) VALUES ('s',?,'blue','device','phone',?,?)",
    ).run(await hash(token), now, now + 86400 * 30);
    function post(path: string, body: object, bearer = token) {
      return handleApi(
        new Request(`https://cubehaus.app/api/${path}`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${bearer}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ handle: "green", ...body }),
        }),
        env,
      );
    }
    expect((await post("social/follow", { account: "green" })).status).toBe(
      401,
    );
    expect((await post("social/follow", {})).status).toBe(200);
    expect((await post("social/report", { reason: "name" })).status).toBe(200);
    expect((await post("social/block", {})).status).toBe(200);
    expect((await post("social/follow", {})).status).toBe(404);
    expect(db.prepare("SELECT * FROM profile_follow").all()).toEqual([]);
    expect((await post("admin/profile", { action: "hide" })).status).toBe(404);
    expect(
      (await post("admin/profile", { action: "hide" }, admin)).status,
    ).toBe(200);
    expect(
      db.prepare("SELECT hidden FROM profile WHERE handle='green'").get(),
    ).toMatchObject({ hidden: 1 });
    expect(
      db
        .prepare("SELECT count(*) n FROM profile_report WHERE resolved=0")
        .get(),
    ).toMatchObject({ n: 0 });
    expect((await post("social/summary", { account: "green" })).status).toBe(
      401,
    );
    expect((await post("sync/push", { account: "green" })).status).toBe(401);
    for (const action of ["revoke", "unlink", "passkey/remove", "delete"]) {
      expect((await post(`auth/${action}`, { account: "green" })).status).toBe(
        401,
      );
    }
    expect(db.prepare("SELECT count(*) n FROM account").get()).toMatchObject({
      n: 2,
    });
    db.exec("DELETE FROM auth_session");
    expect((await post("social/block", {})).status).toBe(401);
  } finally {
    db.close();
  }
});
