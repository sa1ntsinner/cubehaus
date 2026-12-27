import { readFile } from "node:fs/promises";
import { expect, test } from "./fixtures";
import { choose } from "./helpers";

test("tests a wired timer, then saves exactly one hardware result", async ({
  page,
}) => {
  await page.goto("/?hardware=sim#/settings/timer");
  await choose(page.getByLabel("Device", { exact: true }), "stackmat");
  await expect(page.locator('[data-action="hardware-connect"]')).toBeVisible();
  await page.locator('[data-action="settings-close"]').click();
  await page.locator('[data-action="hardware-reconnect"]').click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(sheet.getByText("Start and stop the timer once")).toBeVisible();

  const solve = (ms: number) =>
    page.evaluate(async (time) => {
      const sim = (
        window as Window & {
          cubehausTimerSim?: { stackmatSolve(time: number): void };
        }
      ).cubehausTimerSim;
      if (!sim) throw new Error("Hardware simulator did not start");
      sim.stackmatSolve(time);
    }, ms);

  await solve(1240);
  await expect(sheet.getByText("Received: 1.24")).toBeVisible();
  await sheet.getByRole("button", { name: "Done" }).click();
  await page.evaluate(() => {
    location.hash = "/";
  });
  const timer = page.locator("main");
  await expect(timer).toHaveAttribute("data-phase", "idle");
  await expect(page.locator("li[data-solve-id]")).toHaveCount(0);
  await solve(1730);
  await expect(page.locator('[data-part="time"]')).toHaveText("1.73");
  await expect(page.locator("li[data-solve-id]")).toHaveCount(1);
  // The simulator keeps sending the stopped time until reset. Start the
  // recording on a fresh signal so its three seconds include the next stop.
  await expect(timer).toHaveAttribute("data-phase", "idle");

  await page.evaluate(() => {
    location.hash = "/capture";
  });
  await expect(
    page.getByRole("heading", { name: "Signal capture" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Record", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Stop", exact: true }),
  ).toBeVisible();
  await solve(850);
  await expect(page.getByText("1 s", { exact: true })).toBeVisible();
  await page.getByLabel("Time on the timer").fill("0.85");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("listitem").getByText("0.85")).toBeVisible();
  await expect(page.getByText("3 s", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Stop", exact: true }).click();

  const jsonSaved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save JSON (CC0)" }).click();
  const json = await jsonSaved;
  expect(JSON.parse(await readFile(await json.path(), "utf8"))).toMatchObject({
    kind: "audio",
    license: "CC0-1.0",
    sampleRate: 48000,
    displayed: ["0.85"],
    decoded: [{ timeMs: 850 }],
  });
  const wavSaved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save WAV (CC0)" }).click();
  const wav = await wavSaved;
  const data = await readFile(await wav.path());
  expect(data.toString("ascii", 0, 4)).toBe("RIFF");
  expect(data.readUInt32LE(24)).toBe(48000);
  expect(data.length).toBeGreaterThan(48_000 * 2);
});

test("keys time solves while the chosen device is not connected yet", async ({
  page,
}) => {
  await page.goto("/#/settings/timer");
  await choose(page.getByLabel("Device", { exact: true }), "stackmat");
  await page.locator('[data-action="settings-close"]').click();
  await expect(page.locator('[data-kind="hardware"]')).toContainText(
    "Stackmat: Not connected",
  );
  // Settings leaves with its own motion; the timer is then the only main.
  await expect(page.locator('main[data-part="settings"]')).toHaveCount(0);
  const timer = page.locator("main");
  // Inspection is on: the first press starts it, the next hold readies the start.
  await page.keyboard.press("Space");
  await expect(timer).toHaveAttribute("data-phase", "inspecting");
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "holding");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(300);
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "stopped");
  await page.keyboard.up("Space");
  await expect(page.locator("li[data-solve-id]")).toHaveCount(1);
});

test("Escape closes the device sheet only, and the device line stays", async ({
  page,
}) => {
  await page.goto("/?hardware=sim#/settings/timer");
  await choose(page.getByLabel("Device", { exact: true }), "stackmat");
  await page.locator('[data-action="hardware-connect"]').click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/#\/settings\/timer$/);
  await page.locator('[data-action="settings-close"]').click();
  await page.locator('[data-action="hardware-reconnect"]').click();
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/settings\/timer$/);
  await page.locator('[data-action="settings-close"]').click();
  await expect(page.locator('[data-kind="hardware"]')).toBeVisible();
});

test("a browser without Web Bluetooth says so in Settings before any tap", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "bluetooth", {
      get: () => undefined,
    });
  });
  await page.goto("/#/settings/timer");
  await choose(page.getByLabel("Device", { exact: true }), "bluetooth");
  await expect(page.locator('[data-part="hardware-status"]')).toHaveText(
    "This browser has no Bluetooth. Open Chrome or Edge.",
  );
  await expect(page.locator('[data-action="hardware-connect"]')).toHaveCount(0);
});
