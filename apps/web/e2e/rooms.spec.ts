import type { Room } from "../room-protocol";
import { clientKeyOf, localWorker } from "../server/local-fixture";
import { expect, test } from "./fixtures";
import { choose } from "./helpers";

// One browser guest and independent HTTP players share the preview's local D1.
for (const size of [2, 6, 20]) {
  test(`room of ${size}: host transfer, lost reply, re-entry and a tie`, async ({
    page,
    baseURL,
  }) => {
    if (!baseURL || new URL(baseURL).hostname !== "127.0.0.1")
      throw new Error("Expected an isolated local preview");
    test.setTimeout(120000);
    const worker = await localWorker(Number(new URL(baseURL).port) + 2);
    try {
      const email = "room-test@example.invalid";
      const key = await clientKeyOf("room-test-password", email);
      expect(
        (await worker.request("auth/register", { email, key })).status,
      ).toBe(202);
      expect(
        (
          await worker.request("auth/verify", {
            token: await worker.token("verify"),
            key,
          })
        ).status,
      ).toBe(200);
      const login = await worker.request("auth/login", {
        email,
        key,
        device: crypto.randomUUID(),
      });
      expect(login.status).toBe(200);
      const cookie = login.headers.get("set-cookie")?.split(";")[0];

      await page.goto("/#/rooms");
      const room = page.locator('main[data-part="room"]');
      await room.getByLabel("Guest name").fill("Guest zero");
      await choose(page.locator("#room-seats"), String(size));
      await choose(page.locator("#room-scoring"), "best");
      await choose(page.locator("#room-solves"), "1");
      await room.getByRole("button", { name: "Create room" }).click();
      await expect(page).toHaveURL(/#\/rooms\/[a-f0-9]{32}$/);
      const id = page.url().split("/").at(-1);
      async function peer(seat: number, action: string, extra: object = {}) {
        const response = await worker.request(
          "rooms",
          {
            id,
            action,
            key: seat.toString(16).padStart(32, "0"),
            name: `Player ${seat}`,
            profile: seat === 1,
            ...extra,
          },
          seat === 1 ? cookie : undefined,
        );
        expect(response.status).toBe(200);
        return (await response.json()) as Room;
      }
      for (let i = 1; i < size; i++)
        expect((await peer(i, "join")).seat).toBe(i);
      await expect(room.locator("ol li")).toHaveCount(size, { timeout: 10000 });
      await room.getByRole("button", { name: "Start match" }).click();
      const attempt = room.locator('[data-part="room-attempt"]');
      await expect(attempt).toBeVisible({ timeout: 30000 });
      const transfer = room.locator('[data-part="room-transfer"]');
      await transfer.getByRole("button", { name: "Transfer host" }).click();
      const heir = transfer.getByRole("button", {
        name: "Player 1",
        exact: true,
      });
      // The room asks on its own page: no window of the browser's.
      await heir.click();
      const ask = transfer.locator('[data-part="room-ask"]');
      await expect(ask).toContainText("Make Player 1 the host?");
      await expect(ask.getByRole("button", { name: "Cancel" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(ask).toHaveCount(0);
      await expect(heir).toBeFocused();
      await heir.click();
      await ask.getByRole("button", { name: "Make host" }).click();
      await expect(transfer).toHaveCount(0);
      const started = await peer(1, "read");
      expect(started.host).toBe(1);
      expect(started.players[1]?.profile).toBe(true);

      // The time stays where it was watched: waiting, running and stopped.
      const clockTop = () =>
        attempt
          .locator("[data-clock]")
          .evaluate((el) => el.getBoundingClientRect().top + scrollY);
      const waiting = await clockTop();
      await attempt.locator("button[data-clock]").focus();
      await page.keyboard.down("Space");
      await expect(attempt).toHaveAttribute("data-phase", "ready");
      await page.keyboard.up("Space");
      await expect(attempt).toHaveAttribute("data-phase", "running");
      // The timer rejects stops less than 60 ms from release.
      await page.waitForTimeout(160);
      expect(Math.abs((await clockTop()) - waiting)).toBeLessThanOrEqual(1);
      await page.keyboard.press("Space");
      await expect(attempt.locator("strong[data-clock]")).toBeVisible();
      // Said once to a screen reader, as every other clock says its result.
      await expect(attempt.locator("[data-heard][role=status]")).toHaveText(
        (await attempt.locator("strong[data-clock]").textContent()) ?? "",
      );
      expect(Math.abs((await clockTop()) - waiting)).toBeLessThanOrEqual(1);
      let sent = 0;
      let disconnected = false;
      await page.route("**/api/rooms", async (route) => {
        if (disconnected) return route.abort();
        if (route.request().postDataJSON().action !== "solve")
          return route.continue();
        sent++;
        disconnected = true;
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        await route.abort();
      });
      await attempt.getByRole("button", { name: "Submit" }).click();
      await expect(
        room.getByText("Will send when online", { exact: false }),
      ).toBeVisible();
      disconnected = false;
      await page.reload();
      await expect(room.getByText("Waiting for others")).toBeVisible();
      expect(
        await page.evaluate(
          (key) => localStorage.getItem(key),
          `cubehaus.room.pending.${id}.0`,
        ),
      ).toBeNull();
      const ms = (await peer(1, "read")).players[0]?.times[0];
      expect(ms).toBeGreaterThan(0);
      await peer(1, "solve", { ms, round: 0 });
      if (size > 2) await peer(1, "advance", { round: 0 });
      await expect(room.locator("li[data-winner]")).toHaveCount(2, {
        timeout: 10000,
      });
      const final = await peer(1, "read");
      expect(final.players.map((p) => p.times)).toEqual(
        Array.from({ length: size }, (_, i) => [i < 2 ? ms : 0]),
      );
      expect(sent).toBe(1);

      worker.query(`UPDATE solve_room SET expires=0 WHERE id='${id}'`);
      await page.reload();
      await expect(
        room.getByText("Room expired or link invalid"),
      ).toBeVisible();
    } finally {
      await worker.close();
    }
  });
}
