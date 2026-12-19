import { afterAll, beforeAll, expect, it } from "vitest";
import { fetchLocal, localWorker } from "../../server/local-fixture";
import { dayOf } from "../../server/usage";

// The Worker on a fresh local D1 with every migration applied (server/local-fixture.ts).
// Each read of the database runs `wrangler d1`, seconds apiece on a slow machine (the
// whole file took 46 s on the public runner): every test gets two minutes.
const SLOW = 120_000;
let worker: Awaited<ReturnType<typeof localWorker>>;
beforeAll(async () => {
  worker = await localWorker();
});
afterAll(async () => {
  await worker?.close();
});

const send = (body: unknown, browser = "Browser/1", headers: object = {}) =>
  fetchLocal(`${worker.origin}/api/usage`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": browser,
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const batch = (counts: object, extra: object = {}) => ({
  surface: "web",
  version: "1.0.2+d196a2d",
  language: "en",
  counts,
  ...extra,
});

it(
  "adds up named actions, counts each visitor once a day, and keeps no address",
  async () => {
    const today = dayOf(Date.now());
    const first = await send(batch({ open: 1, "solve:333": 3 }));
    expect(first.status).toBe(204);
    expect(await first.text()).toBe("");
    await send(batch({ open: 1, "screen:progress": 1 }));
    await send(batch({ open: 1 }), "Browser/2");
    await send(batch({ open: 2 }, { surface: "ios", language: "ru" }), "App/1");

    const counts = worker.query(
      `SELECT surface, language, event, sum(count) AS n FROM usage_count
     WHERE day = '${today}' GROUP BY surface, language, event ORDER BY surface, event`,
    );
    expect(counts).toEqual([
      { surface: "ios", language: "ru", event: "open", n: 2 },
      { surface: "web", language: "en", event: "open", n: 3 },
      { surface: "web", language: "en", event: "screen:progress", n: 1 },
      { surface: "web", language: "en", event: "solve:333", n: 3 },
    ]);
    // One row per visitor and surface today: two browsers on the web, one app.
    expect(
      worker.query(
        `SELECT surface, count(*) AS n FROM usage_visitor WHERE day = '${today}'
       GROUP BY surface ORDER BY surface`,
      ),
    ).toEqual([
      { surface: "ios", n: 1 },
      { surface: "web", n: 2 },
    ]);
    // Nothing anywhere holds the address or the browser's name.
    const everything = JSON.stringify([
      ...worker.query("SELECT * FROM usage_count"),
      ...worker.query("SELECT * FROM usage_visitor"),
      ...worker.query("SELECT * FROM usage_salt"),
    ]);
    expect(everything).not.toMatch(/127\.0\.0\.1|Browser\/|App\/1/);
  },
  SLOW,
);

it(
  "answers a refused batch the same way and counts nothing of it",
  async () => {
    const before = worker.query("SELECT sum(count) AS n FROM usage_count");
    for (const wrong of [
      batch({ "screen:#/u/ann": 1 }),
      batch({ "solve:333": 1 }, { time: 12.34 }),
      batch({ open: 5000 }),
      "not json",
      "x".repeat(9000),
    ]) {
      const answer = await send(wrong);
      expect(answer.status).toBe(204);
      expect(await answer.text()).toBe("");
    }
    // Another site's page cannot count.
    expect(
      (
        await send(batch({ open: 1 }), "Browser/1", {
          Origin: "https://evil.example",
        })
      ).status,
    ).toBe(204);
    expect(worker.query("SELECT sum(count) AS n FROM usage_count")).toEqual(
      before,
    );
  },
  SLOW,
);

it(
  "turns the day: yesterday's visitors become a count, their hashes and salt go",
  async () => {
    const today = dayOf(Date.now());
    const yesterday = dayOf(Date.now() - 86_400_000);
    // As the database stood at yesterday's end: only yesterday's salt and visitors.
    worker.query("DELETE FROM usage_salt");
    worker.query("DELETE FROM usage_visitor");
    worker.query(
      `INSERT INTO usage_salt (day, salt) VALUES ('${yesterday}', 'old-salt')`,
    );
    worker.query(`INSERT INTO usage_visitor (day, surface, hash) VALUES
    ('${yesterday}', 'web', 'a'), ('${yesterday}', 'web', 'b'),
    ('${yesterday}', 'ios', 'a'), ('${yesterday}', 'desktop', 'c')`);

    expect((await send(batch({ open: 1 }))).status).toBe(204);

    expect(
      worker.query(
        `SELECT surface, count FROM usage_count WHERE day = '${yesterday}'
       AND event = 'visitors' ORDER BY surface`,
      ),
    ).toEqual([
      { surface: "all", count: 3 },
      { surface: "desktop", count: 1 },
      { surface: "ios", count: 1 },
      { surface: "web", count: 2 },
    ]);
    expect(worker.query("SELECT day FROM usage_salt")).toEqual([
      { day: today },
    ]);
    expect(
      worker.query(
        `SELECT count(*) AS n FROM usage_visitor WHERE day < '${today}'`,
      ),
    ).toEqual([{ n: 0 }]);
    expect(
      worker.query(
        `SELECT count(*) AS n FROM usage_visitor WHERE day = '${today}'`,
      ),
    ).toEqual([{ n: 1 }]);
  },
  SLOW,
);
