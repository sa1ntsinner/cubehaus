import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import type { Env } from "../../server/platform";
import { roomApi } from "../../server/rooms";
import { score, standings } from "./score";

it("drops the fastest solve and one DNF in Ao5", () => {
  expect(score([1000, 2000, 3000, 4000, 0], "ao5")).toBe(3000);
  expect(score([1000, 2000, 3000, 0, 0], "ao5")).toBe(Infinity);
});
it("shares only the active scramble and accepts one result per seat and round", async () => {
  const db = new DatabaseSync(":memory:");
  for (const file of ["0001_accounts", "0002_limits", "0010_rooms"])
    db.exec(
      readFileSync(
        new URL(`../../server/migrations/${file}.sql`, import.meta.url),
        "utf8",
      ),
    );
  const env = {
    DB: {
      prepare(sql: string) {
        const s = db.prepare(sql);
        return {
          bind(...args: string[]) {
            return {
              first: () => s.get(...args),
              run: () => ({ meta: s.run(...args) }),
            };
          },
        };
      },
    },
  } as unknown as Env;
  const a = "a".repeat(32),
    b = "b".repeat(32);
  let id: string | undefined;
  async function send(action: string, key = a, extra: object = {}) {
    const response = await roomApi(
      new Request("https://cubehaus.app/api/rooms", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, id, key, name: key[0], ...extra }),
      }),
      env,
    );
    return response.json();
  }
  id = (
    await send("create", a, {
      limit: 2,
      count: 3,
      format: "best",
      smart: false,
    })
  ).id;
  await send("join", b);
  await expect(send("join", "c".repeat(32))).rejects.toMatchObject({
    status: 409,
  });
  const scrambles = [
    "U R F B D L U R F B",
    "B D L F U R F B D L",
    "D L U F R B L F D B",
  ];
  await expect(send("start", b, { scrambles })).rejects.toMatchObject({
    status: 403,
  });
  const live = await send("start", a, { scrambles });
  expect(live.scramble).toBe(scrambles[0]);
  expect(JSON.stringify(live)).not.toContain(scrambles[1]);
  expect((await send("read", b)).scramble).toBe(live.scramble);
  await expect(
    send("solve", a, { round: 0, ms: 1234, seat: 1 }),
  ).rejects.toMatchObject({ status: 403 });
  await send("solve", a, { round: 0, ms: 1234 });
  await expect(send("solve", a, { round: 0, ms: 123 })).rejects.toMatchObject({
    status: 409,
  });
  expect((await send("solve", b, { round: 0, ms: 3210 })).scramble).toBe(
    scrambles[1],
  );
  await Promise.all([
    send("solve", a, { round: 1, ms: 800 }),
    send("solve", b, { round: 1, ms: 2000 }),
  ]);
  expect((await send("read")).round).toBe(2);
  await expect(send("claim", b)).rejects.toMatchObject({ status: 409 });
  db.exec("UPDATE solve_room SET state=json_set(state,'$.hostUntil',0)");
  await expect(send("claim", "c".repeat(32))).rejects.toMatchObject({
    status: 403,
  });
  expect((await send("read", b)).canClaim).toBe(true);
  expect((await send("claim", b)).host).toBe(1);
  await expect(send("advance", a, { round: 2 })).rejects.toMatchObject({
    status: 403,
  });
  await expect(send("handoff", a, { next: 0 })).rejects.toMatchObject({
    status: 403,
  });
  expect((await send("handoff", b, { next: 0 })).host).toBe(0);
  const finished = await send("advance", a, { round: 2 });
  await expect(send("handoff", a, { next: 1 })).rejects.toMatchObject({
    status: 409,
  });
  expect(finished.round).toBe(3);
  expect(finished.players.map((p: { times: number[] }) => p.times)).toEqual([
    [1234, 800, 0],
    [3210, 2000, 0],
  ]);
  expect((await send("read", "c".repeat(32))).players).toEqual([]);
  db.exec("UPDATE solve_room SET expires=0");
  await expect(send("read")).rejects.toMatchObject({ status: 404 });
  db.close();
});
it("counts tied wins only after everyone reports, never a DNF", () => {
  const players = [
    { name: "A", profile: false, times: [0, 1234, 100] },
    { name: "B", profile: false, times: [0, 1234] },
  ];
  expect(score([0, 1234, 100], "wins", players)).toBe(-1);
});

it("ranks only what the timer displays, with ties at a hundredth", () => {
  const players = [1009, 1001].map((ms) => ({
    name: "Guest",
    profile: false,
    times: [ms],
  }));
  expect(score([1009], "wins", players)).toBe(-1);
  expect(score([1009], "best")).toBe(1000);
  expect(score([901, 1001, 1009, 1019, 1900], "ao5")).toBe(1000);
  expect(score([1000, 1009, 1019, 1029, 2000], "ao5")).toBe(1010);
});

it("shows shared places and leaves DNFs unranked", () => {
  const players = [2000, 0, 1009, 1001].map((ms, i) => ({
    name: String(i),
    profile: false,
    times: [ms],
  }));
  expect(standings(players, "best").map((p) => [p.i, p.place])).toEqual([
    [2, 1],
    [3, 1],
    [0, 3],
    [1, null],
  ]);
  expect(standings(players.slice(1, 2), "wins")[0]?.place).toBeNull();
  expect(standings(players, "wins").map((p) => p.place)).toEqual([1, 1, 3, 3]);
});
