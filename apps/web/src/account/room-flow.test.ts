import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { handleApi } from "../../server/api";
import { hash } from "../../server/auth";
import type { Env } from "../../server/platform";
import { outbox } from "../rooms/outbox";

test.each([2, 6, 20])(
  "%i players share a smart round, recover a seat and submit once",
  async (size) => {
    const db = new DatabaseSync(":memory:");
    try {
      const dir = new URL("../../server/migrations/", import.meta.url);
      for (const name of readdirSync(dir)
        .filter((n) => n.endsWith(".sql"))
        .sort())
        db.exec(readFileSync(new URL(name, dir), "utf8"));
      const bearer = "a".repeat(64);
      const now = Math.floor(Date.now() / 1000);
      db.exec(
        "INSERT INTO account(id,email,salt,password,verified) VALUES ('one','one@example.invalid','','',1)",
      );
      db.exec(
        "INSERT INTO profile(account,name,updated) VALUES ('one','Blue',0)",
      );
      db.prepare(
        "INSERT INTO auth_session(id,token,account,device,name,created,expires) VALUES ('s',?,'one','device','phone',?,?)",
      ).run(await hash(bearer), now, now + 3600);
      const env = {
        DB: {
          prepare(sql: string) {
            const stmt = db.prepare(sql);
            return {
              bind(...args: (number | string | null)[]) {
                return {
                  first: () => stmt.get(...args),
                  run: () => ({ meta: stmt.run(...args) }),
                };
              },
            };
          },
        },
      } as unknown as Env;
      let id: string | undefined;
      const send = async (
        action: string,
        seat: number,
        extra: object = {},
        signed = seat === 0,
      ) => {
        const request = new Request("https://cubehaus.app/api/rooms", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(signed ? { Authorization: `Bearer ${bearer}` } : {}),
          },
          body: JSON.stringify({
            action,
            id,
            key: seat.toString(16).padStart(32, "0"),
            name: `Guest ${seat}`,
            profile: seat === 0,
            ...extra,
          }),
        });
        const response = await handleApi(request, env);
        return { status: response.status, body: await response.json() };
      };
      const host = await send("create", 0, {
        limit: size,
        format: "best",
        count: 1,
        smart: true,
      });
      expect(host.status).toBe(200);
      id = host.body.id;
      const swapped = await handleApi(
        new Request("https://cubehaus.app/api/sync/pull?cursor=0", {
          headers: {
            Authorization: `Bearer ${bearer}`,
            "X-Cubehaus-Account": "other",
          },
        }),
        env,
      );
      expect(swapped.status).toBe(401);
      expect(host.body.expiresAt).toBeGreaterThan(Date.now());
      expect(host.body.players[0]).toMatchObject({
        name: "Blue",
        profile: true,
      });
      expect((await send("join", 0, {}, false)).status).toBe(401);
      for (let i = 1; i < size; i++)
        expect((await send("join", i)).body.seat).toBe(i);
      expect((await send("join", 1)).body.players).toHaveLength(size);
      const profileRead = await send("read", 1, { profile: true }, true);
      expect(profileRead.body).toMatchObject({ seat: 0, guestSeat: true });
      const wrong = await send("read", 0, { owner: "another" });
      expect(wrong.status).toBe(401);
      const scramble = "R U F2 B L D B2 U R' F";
      expect((await send("start", 0, { scrambles: [scramble] })).status).toBe(
        409,
      );
      for (let i = 0; i < size; i++)
        expect((await send("read", i, { cubeReady: true })).status).toBe(200);
      expect((await send("start", 0, { scrambles: [scramble] })).status).toBe(
        200,
      );
      const outside = await send("read", size);
      expect(outside.body.players).toEqual([]);
      expect(outside.body.scramble).toBe("");
      const read = await send("read", 1);
      expect(read.body.scramble).toBe(scramble);
      expect(JSON.stringify(read.body)).not.toMatch(/identity|@example|Bearer/);
      const solve = { round: 0, ms: 12345 };
      expect((await send("solve", 1, solve)).status).toBe(400);
      expect(
        (await send("solve", 1, { ...solve, moves: ["U", "R"] })).status,
      ).toBe(400);
      const moves = ["F'", "R", "U'", "B2", "D'", "L'", "B'", "F2", "U'", "R'"];
      expect(
        (
          await send("solve", 1, {
            ...solve,
            moves,
            rawMs: 12345,
            penalty: true,
          })
        ).status,
      ).toBe(400);
      const resume = await send("read", 1, { profile: false }, true);
      expect(resume.body.seat).toBe(1);
      expect(resume.body.players[1].profile).toBe(false);
      const submissions = await Promise.all(
        Array.from({ length: size }, (_, i) =>
          send("solve", i, {
            ...solve,
            moves,
            rawMs: 10345,
            penalty: true,
            receipt: i.toString().padStart(32, "0"),
          }),
        ),
      );
      expect(submissions.map((r) => r.status)).toEqual(Array(size).fill(200));
      const done = await send("read", 1);
      expect(done.body.players[1].results[0]).toEqual({
        rawMs: 10345,
        penalty: true,
      });
      expect(done.body.receipts).toEqual(["1".padStart(32, "0")]);
      expect(done.body.round).toBe(1);
      expect(done.body.players[1].sources).toEqual(["moves"]);
      expect(JSON.stringify(done.body)).not.toContain("Rx27");
      expect(
        done.body.players.map((p: { times: number[] }) => p.times),
      ).toEqual(Array(size).fill([12345]));
      expect((await send("solve", 1, { ...solve, moves })).status).toBe(409);
      if (size === 2) {
        const created = await send("create", 1, {
          limit: 2,
          count: 5,
          format: "ao5",
          smart: false,
        });
        id = created.body.id;
        const login = await send(
          "read",
          1,
          { profile: true, owner: "one" },
          true,
        );
        expect(login.body).toMatchObject({
          seat: -1,
          guestSeat: true,
          players: [],
        });
        expect((await send("join", 1, { profile: true }, true)).status).toBe(
          409,
        );
        expect((await send("join", 2)).body.seat).toBe(1);
        expect(
          (await send("start", 1, { scrambles: Array(5).fill(scramble) }))
            .status,
        ).toBe(200);
        const data = new Map<string, string>();
        const open = () =>
          outbox(created.body.id, () => ({
            getItem: (k) => data.get(k) ?? null,
            setItem: (k, v) => data.set(k, v),
            removeItem: (k) => data.delete(k),
          }));
        for (let round = 0; round < 5; round++) {
          const item = {
            round,
            ms: 10000 + round,
            receipt: round.toString().padStart(32, "0"),
          };
          open().save(0, item, created.body.expiresAt);
          const before = (await send("read", 1, {}, true)).body;
          const retry = open().check(0, before.round, before.players[0].times);
          expect(retry).toEqual(item);
          await send("solve", 1, retry, true);
          const after = (await send("read", 1, {}, true)).body;
          const conflicts: string[] = [];
          expect(
            open().check(
              0,
              after.round,
              after.players[0].times,
              () => conflicts.push("changed"),
              after.receipts,
            ),
          ).toBeUndefined();
          expect(conflicts).toEqual([]);
          expect(
            (await send("solve", 2, { round, ms: 11000 })).body.round,
          ).toBe(round + 1);
        }
        expect(data.size).toBe(0);
        expect((await send("read", 1)).body.players[0].times).toEqual([
          10000, 10001, 10002, 10003, 10004,
        ]);
      }
      db.exec("UPDATE solve_room SET expires=0");
      expect((await send("read", 0)).status).toBe(404);
    } finally {
      db.close();
    }
  },
);
