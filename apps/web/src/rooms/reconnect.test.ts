import { expect, it, vi } from "vitest";
import type { Room } from "../../room-protocol";
import { localWorker } from "../../server/local-fixture";
import { outbox } from "./outbox";

it("recovers an offline host's seat and queued solves through takeover and lost replies", async () => {
  const worker = await localWorker();
  try {
    let id: string | undefined;
    async function send(
      seat: number,
      action: string,
      extra: object = {},
      status = 200,
    ) {
      const response = await worker.request("rooms", {
        id,
        key: seat.toString().repeat(32),
        name: `Guest ${seat}`,
        action,
        ...extra,
      });
      expect(response.status).toBe(status);
      return (await response.json()) as Room;
    }
    const created = await send(0, "create", {
      limit: 2,
      count: 3,
      format: "best",
      smart: false,
    });
    id = created.id;
    expect((await send(1, "join")).seat).toBe(1);
    await send(0, "start", { scrambles: Array(3).fill("U R F B D L U R F B") });
    const disk = new Map<string, string>();
    const open = () =>
      outbox(created.id, () => ({
        getItem: (key) => disk.get(key) ?? null,
        setItem: (key, value) => disk.set(key, value),
        removeItem: (key) => disk.delete(key),
      }));
    const conflict = vi.fn();
    const reconcile = (view: Room) =>
      open().check(
        view.seat,
        view.round,
        view.players[view.seat]?.times ?? [],
        conflict,
        view.receipts,
        view.expiresAt,
      );
    // The host goes offline before sending. Only advance the lease in local D1.
    const first = {
      round: 0,
      ms: 12345,
      rawMs: 10345,
      penalty: true,
      receipt: "a".repeat(32),
    };
    open().save(0, first, created.expiresAt);
    await send(1, "claim", {}, 409);
    worker.query("UPDATE solve_room SET state=json_set(state,'$.hostUntil',0)");
    expect((await send(1, "claim")).host).toBe(1);
    await send(0, "advance", { round: 0 }, 403);
    const rejoined = await send(0, "join");
    expect(rejoined).toMatchObject({ seat: 0, host: 1, round: 0 });
    const retry = reconcile(rejoined);
    expect(retry).toEqual(first);
    // Discard the response, then reconnect after the next round starts.
    await send(0, "solve", retry);
    await send(1, "solve", { round: 0, ms: 12345 });
    const secondRound = await send(0, "read");
    expect(secondRound.receipts).toEqual([first.receipt]);
    expect(reconcile(secondRound)).toBeUndefined();
    expect(disk.size).toBe(0);
    expect(conflict).not.toHaveBeenCalled();
    await send(0, "solve", first, 409);

    // One tab is still reconciling round 1 when the other queues round 2.
    const second = { round: 1, ms: 11000, receipt: "b".repeat(32) };
    const slowTab = open();
    slowTab.save(0, second, created.expiresAt);
    await send(0, "solve", second);
    const oldRead = await send(0, "read");
    await send(1, "solve", { round: 1, ms: 10700 });
    const third = { round: 2, ms: 11200, receipt: "c".repeat(32) };
    open().save(0, third, created.expiresAt);
    expect(
      slowTab.check(
        0,
        oldRead.round,
        oldRead.players[0]?.times ?? [],
        conflict,
        oldRead.receipts,
      ),
    ).toBeUndefined();
    expect(reconcile(await send(0, "read"))).toEqual(third);
    expect((await send(1, "handoff", { next: 0 })).host).toBe(0);
    await send(1, "advance", { round: 2 }, 403);
    await send(0, "solve", third);
    const final = await send(0, "advance", { round: 2 });
    expect(final.players.map((player) => player.times)).toEqual([
      [12345, 11000, 11200],
      [12345, 10700, 0],
    ]);
    expect(reconcile(await send(0, "read"))).toBeUndefined();
    expect(conflict).not.toHaveBeenCalled();
    expect(disk.size).toBe(0);
  } finally {
    await worker.close();
  }
}, 120000);
