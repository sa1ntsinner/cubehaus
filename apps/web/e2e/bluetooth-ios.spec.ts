import { encodeGanPacket, GanState } from "@cubehaus/hardware";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { choose } from "./helpers";

type Radio = {
  drop(): void;
  send(bytes: number[]): void;
  allow(): void;
};
declare global {
  interface Window {
    testRadio: Radio;
  }
}

// Replace only the OS chooser and radio. The app still uses the Web Bluetooth
// transport, packet parser, external input guard and normal storage.
async function setup(page: Page, wait = false) {
  await page.addInitScript((pending) => {
    const device = new EventTarget();
    const channel = Object.assign(new EventTarget(), {
      value: new DataView(new ArrayBuffer(0)),
      async startNotifications() {},
    });
    let allow = () => {};
    const permission = new Promise<void>((resolve) => {
      allow = resolve;
    });
    const gatt = {
      connected: false,
      async connect() {
        this.connected = true;
        return this;
      },
      async getPrimaryService() {
        return {
          async getCharacteristic() {
            return channel;
          },
        };
      },
      disconnect() {
        this.connected = false;
        device.dispatchEvent(new Event("gattserverdisconnected"));
      },
    };
    Object.defineProperty(navigator, "bluetooth", {
      value: {
        async requestDevice() {
          if (pending) await permission;
          return Object.assign(device, { name: "GAN-Test", gatt });
        },
      },
    });
    window.testRadio = {
      allow,
      drop: () => gatt.disconnect(),
      send(bytes) {
        channel.value = new DataView(Uint8Array.from(bytes).buffer);
        channel.dispatchEvent(new Event("characteristicvaluechanged"));
      },
    };
  }, wait);
  await page.goto("/#/settings/timer");
  await choose(page.getByLabel("Device", { exact: true }), "bluetooth");
  await page.locator('[data-action="hardware-connect"]').click();
  await page.locator('[data-action="hardware-start"]').click();
}

test("leaving the Bluetooth chooser cancels the pending connection", async ({
  page,
}) => {
  await setup(page, true);
  await expect(page.locator('[data-status="asking"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.evaluate(() => window.testRadio.allow());
  await expect(page.locator('[data-part="hardware-status"]')).toHaveText(
    "Not connected",
  );
  await expect(page.locator('[data-action="hardware-connect"]')).toHaveText(
    "Connect",
  );
});

test("a dropped Bluetooth solve is said and not saved, the timer comes back by itself, then one new time survives reload", async ({
  page,
}) => {
  await setup(page);
  const packet = async (state: GanState, timeMs = 0) => {
    const bytes = encodeGanPacket(timeMs ? { state, timeMs } : { state });
    await page.evaluate(
      (data) => window.testRadio.send(data),
      Array.from(bytes),
    );
  };
  const timer = page.locator("main[data-timer-surface]");
  const rows = page.locator("li[data-solve-id]");
  async function leaveSettings() {
    await page.locator('[data-action="hardware-done"]').click();
    await page.locator('[data-action="settings-close"]').click();
    await expect(page.locator("main")).toHaveCount(1);
    await expect(timer).toHaveAttribute("data-phase", "idle");
  }
  async function start() {
    await packet(GanState.GetSet);
    await packet(GanState.Running);
    await expect(timer).toHaveAttribute("data-phase", "running");
  }
  await leaveSettings();
  await start();
  // Under 0.06 s there is no solve to lose.
  await page.waitForTimeout(300);
  await page.evaluate(() => window.testRadio.drop());
  await expect(timer).toHaveAttribute("data-phase", "idle");
  await packet(GanState.Stopped, 5700);
  await expect(rows).toHaveCount(0);
  // What became of it is said, with a way to keep it as it stood.
  await expect(page.locator('[data-kind="undo-discard"]')).toContainText(
    "Timer disconnected at",
  );
  // In reach again it connects by itself.
  await expect(page.locator('[data-kind="hardware"]')).toHaveCount(0);
  await packet(GanState.Stopped, 5700);
  await expect(rows).toHaveCount(0);
  await start();
  await packet(GanState.Stopped, 3210);
  await packet(GanState.Stopped, 3210);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("3.21");
  await page.reload();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("3.21");
});
