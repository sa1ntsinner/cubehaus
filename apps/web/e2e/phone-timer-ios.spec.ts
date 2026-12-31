import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { choose } from "./helpers";

// The iPhone app's side of timing: its Bluetooth search, its screen and its edges. Only the
// native calls are simulated; the plugin's own web half runs as in the app.

type Nearby = { id: string; name: string; rssi: number };
type Radio = { on: boolean; refused?: boolean; nearby: Nearby[] };
declare global {
  interface Window {
    nativeCalls: [string, unknown][];
  }
}

async function inTheApp(page: Page, radio: Radio) {
  await page.addInitScript((radio: Radio) => {
    const promise = (names: string[]) =>
      names.map((name) => ({ name, rtype: "promise" }));
    const heard = new Map<string, (data: unknown) => void>();
    window.nativeCalls = [];
    Object.assign(window, {
      CapacitorCustomPlatform: { name: "ios", plugins: {} },
      Capacitor: {
        isNativePlatform: () => true,
        PluginHeaders: [
          { name: "Cubehaus", methods: promise(["keepAwake", "timing"]) },
          {
            name: "BluetoothLe",
            methods: [
              ...promise([
                "initialize",
                "isEnabled",
                "openAppSettings",
                "requestLEScan",
                "stopLEScan",
                "connect",
                "disconnect",
                "startNotifications",
                "stopNotifications",
              ]),
              { name: "addListener", rtype: "callback" },
              { name: "removeListener", rtype: "promise" },
            ],
          },
        ],
        nativeCallback(
          _plugin: string,
          _method: string,
          options: { eventName: string },
          callback: (data: unknown) => void,
        ) {
          heard.set(options.eventName, callback);
          return Promise.resolve(options.eventName);
        },
        async nativePromise(_plugin: string, method: string, args: unknown) {
          window.nativeCalls.push([method, args]);
          if (method === "initialize" && radio.refused)
            throw new Error("BLE permission denied");
          if (method === "isEnabled") return { value: radio.on };
          if (method === "requestLEScan")
            setTimeout(() => {
              for (const { id, name, rssi } of radio.nearby)
                heard.get("onScanResult")?.({
                  device: { deviceId: id, name },
                  localName: name,
                  rssi,
                });
            }, 50);
          return {};
        },
      },
    });
  }, radio);
}

const line = (page: Page) =>
  page.locator('dialog [data-part="hardware-line"]').first();
async function connect(page: Page) {
  await page.goto("/?lang=en#/settings/timer");
  await choose(page.getByLabel("Device", { exact: true }), "bluetooth");
  await page.locator('[data-action="hardware-connect"]').click();
  await page.locator('[data-action="hardware-start"]').click();
}
const calls = (page: Page, name: string) =>
  page.evaluate(
    (name) =>
      window.nativeCalls
        .filter(([method]) => method === name)
        .map(([, args]) => args),
    name,
  );

test("with Bluetooth off the app says so at once", async ({ page }) => {
  await inTheApp(page, { on: false, nearby: [] });
  await connect(page);
  await expect(line(page)).toHaveText(
    "Bluetooth is off. Switch it on and try again",
    { timeout: 3000 },
  );
  expect(await calls(page, "requestLEScan")).toHaveLength(0);
});

test("a refused permission leads to the iPhone's Settings", async ({
  page,
}) => {
  await inTheApp(page, { on: true, refused: true, nearby: [] });
  await connect(page);
  await expect(line(page)).toHaveText(
    "No access. Allow it for cubehaus in the iPhone’s Settings",
  );
  await page.getByRole("button", { name: "Open Settings" }).click();
  await expect.poll(() => calls(page, "openAppSettings")).toHaveLength(1);
});

test("among several timers the person chooses, and the choice holds", async ({
  page,
}) => {
  await inTheApp(page, {
    on: true,
    nearby: [
      { id: "far", name: "GAN-1111", rssi: -88 },
      { id: "near", name: "GAN-2222", rssi: -41 },
    ],
  });
  await connect(page);
  await expect(line(page)).toHaveText("Looking for the timer…");
  const picks = page.locator('[data-action="hardware-pick"]');
  await expect(picks).toHaveText(["GAN-2222 · nearest", "GAN-1111"]);
  await expect(line(page)).toHaveText("Which timer is yours?");
  await picks.nth(1).click();
  await expect(line(page)).toHaveText("Connected · GAN-1111");
  await page.reload();
  await page.locator('[data-action="hardware-connect"]').click();
  await page.locator('[data-action="hardware-start"]').click();
  await expect(line(page)).toHaveText("Connected · GAN-1111");
  await expect(picks).toHaveCount(0);
  await page.getByRole("button", { name: "Another timer" }).click();
  await expect(picks).toHaveCount(2);
  expect(await calls(page, "initialize")).toHaveLength(1);
});

test("a solve keeps the screen on and the edges quiet with the setting off", async ({
  page,
}) => {
  await inTheApp(page, { on: true, nearby: [] });
  await page.goto("/?lang=en#/settings/timer/device");
  const setting = page.locator("#setting-awake");
  await choose(setting, "off");
  await page.goto("/?lang=en");
  const main = page.locator("main[data-timer-surface]");
  await expect(main).toHaveAttribute("data-phase", "idle");
  const last = async (name: string) => (await calls(page, name)).at(-1);
  await expect.poll(() => last("keepAwake")).not.toEqual({ on: true });
  await page.keyboard.press("Space");
  await expect(main).toHaveAttribute("data-phase", "inspecting");
  await expect.poll(() => last("keepAwake")).toEqual({ on: true });
  await page.keyboard.down("Space");
  await expect(main).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(main).toHaveAttribute("data-phase", "running");
  await expect.poll(() => last("keepAwake")).toEqual({ on: true });
  await expect.poll(() => last("timing")).toEqual({ on: true });
  await page.keyboard.press("Space");
  await expect.poll(() => last("keepAwake")).toEqual({ on: false });
  await expect.poll(() => last("timing")).toEqual({ on: false });
});

// A wide picture shrank twice as the first three cards came in beside it, and a newest solve
// that is the best took the line of `best` away and let the cards down onto its place.
for (const [width, height] of [
  [320, 568],
  [390, 844],
  [430, 932],
  [844, 390],
] as const)
  test.describe(`the foot at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });
    test("stays put as the first solves come, a best one too", async ({
      page,
    }) => {
      const box = async (selector: string) => {
        const box = await page.locator(selector).first().boundingBox();
        return box && Object.values(box).map(Math.round);
      };
      for (const event of ["minx", "777"]) {
        const pictures: unknown[] = [];
        const cards: unknown[] = [];
        for (const rows of [0, 1, 2, 3, 5]) {
          await page.goto(`/?state=event-${event}&rows=${rows}&test-seed=42`);
          await expect(
            page.locator('main > [data-part="scramble"]'),
          ).toHaveAttribute("data-ready", "true");
          await expect(page.locator("main li[data-card]")).toHaveCount(
            Math.min(rows, 3),
          );
          await page.evaluate(() => document.fonts.ready);
          pictures.push(await box('main > [data-part="scramble-picture"] svg'));
          if (rows > 0)
            cards.push(
              (await box("main li[data-card]:last-of-type"))?.slice(1),
            );
        }
        expect(new Set(pictures.map(String)).size, `${event} picture`).toBe(1);
        expect(new Set(cards.map(String)).size, `${event} cards`).toBe(1);
      }
    });
  });
