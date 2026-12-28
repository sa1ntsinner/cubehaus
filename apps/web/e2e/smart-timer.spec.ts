import { decodeTurns } from "@cubehaus/core";
import type { Page } from "@playwright/test";
import { ganCipher } from "../../../packages/hardware/src/gan-cube";
import { fromHex } from "../../../packages/hardware/src/recording";
import { expect, test } from "./fixtures";
import { inspectionOff } from "./helpers";

const mac = "02:00:00:00:EE:FE";
const cipher = ganCipher(mac);
const encrypt = (bytes: Uint8Array) => Array.from(cipher.encrypt(bytes));
const frame = (hex: string) => encrypt(fromHex(hex.padEnd(40, "0")));
type Radio = typeof window & {
  notifyCube: (packet: number[]) => void;
  /** Takes the cube out of reach for good. */
  loseCube: () => void;
};

async function pair(page: Page, browserName: string) {
  await page.addInitScript(
    ({ solved }) => {
      const channel = Object.assign(new EventTarget(), {
        properties: { write: true },
        value: new DataView(new ArrayBuffer(0)),
        async startNotifications() {},
        async writeValueWithResponse() {
          if (sent) return;
          sent = true;
          notify(solved);
        },
      });
      let sent = false;
      function notify(packet: number[]) {
        channel.value = new DataView(Uint8Array.from(packet).buffer);
        channel.dispatchEvent(new Event("characteristicvaluechanged"));
      }
      (window as Radio).notifyCube = notify;
      let gone = false;
      const gatt = {
        disconnect() {},
        async connect() {
          if (gone) throw new DOMException("Out of reach", "NetworkError");
          return {
            getPrimaryService: async () => ({
              getCharacteristic: async () => channel,
            }),
          };
        },
      };
      const device = Object.assign(new EventTarget(), {
        name: "GANi4_EEFE",
        id: "fake",
        gatt,
      });
      (window as Radio).loseCube = () => {
        gone = true;
        device.dispatchEvent(new Event("gattserverdisconnected"));
      };
      Object.defineProperty(navigator, "bluetooth", {
        value: { requestDevice: async () => device },
      });
    },
    { solved: frame("ed0e05000539700000091a2b3c4d") },
  );
  await page.goto("/#/rooms/practice");
  if (browserName === "chromium")
    console.log(
      "renderer",
      await page.evaluate(() => {
        const gl = document.createElement("canvas").getContext("webgl");
        const info = gl?.getExtension("WEBGL_debug_renderer_info");
        return info
          ? gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)
          : "unavailable";
      }),
    );
  await page.getByRole("button", { name: "Connect GAN i4" }).click();
  await page.getByLabel("Cube MAC address").fill(mac);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.locator("[data-turn]")).toBeVisible();
  await page
    .getByRole("main")
    .getByRole("link", { name: "Timer", exact: true })
    .click();
  const main = page.locator("main[data-timer-surface]");
  await expect(main).toHaveAttribute("data-cube-phase", "setup");
  let serial = 5;
  function packet(move: string) {
    const bytes = new Uint8Array(20);
    bytes.set([1, 7]);
    new DataView(bytes.buffer).setUint32(2, ++serial * 100, true);
    bytes[6] = serial;
    bytes[8] =
      ([2, 32, 8, 1, 16, 4]["URFDLB".indexOf(move.charAt(0))] ?? 0) +
      (move.endsWith("'") ? 64 : 0);
    return encrypt(bytes);
  }
  const deliver = async (packets: number[][]) =>
    page.evaluate((list) => {
      for (const p of list) (window as Radio).notifyCube(p);
    }, packets);
  const arm = async () => {
    await expect(main.locator('[data-part="scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
    );
    const turns = (
      await main
        .locator('[data-part="scramble-moves"] [data-move]')
        .allTextContents()
    ).flatMap((m) => (m.endsWith("2") ? [m.charAt(0), m.charAt(0)] : [m]));
    expect(turns.length).toBeGreaterThan(10);
    await deliver([frame("ec0a7fff"), ...turns.map(packet)]);
    await expect(main).toHaveAttribute("data-cube-phase", "armed");
    return turns
      .reverse()
      .map((m) => (m.endsWith("'") ? m.charAt(0) : `${m}'`));
  };
  return { main, arm, deliver, packet };
}

test.describe("while writing on a phone", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  test("the next cube attempt keeps the draft on its own solve", async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { main, arm, deliver, packet } = await pair(page, browserName);
    const solve = async () => {
      const solution = await arm();
      await expect(main).toHaveAttribute("data-phase", "inspecting");
      await deliver(solution.map(packet));
      await expect(main).toHaveAttribute("data-phase", "stopped");
    };
    const field = main.locator('[name="solve-comment"]');
    const rows = main.locator("li[data-solve-id]");
    await solve();
    await expect(rows).toHaveCount(1);
    await page.waitForTimeout(750);
    await page.keyboard.press("c");
    await field.fill("draft on first");
    await solve();
    await expect(rows).toHaveCount(2);
    await page.waitForTimeout(750);
    await expect(field).toHaveCount(0);
    await expect(
      rows.nth(1).locator('[title="// draft on first"]'),
    ).toHaveCount(1);
    await page.keyboard.press("c");
    await expect(field).toHaveValue("");
    await field.fill("second");
    await field.press("Enter");
    await expect(rows.first().locator('[title="// second"]')).toHaveCount(1);
    await expect(
      rows.nth(1).locator('[title="// draft on first"]'),
    ).toHaveCount(1);
  });
});

test("a paired i4 arms, starts and stops the main timer, then records a Space solve", async ({
  page,
  browserName,
}) => {
  test.setTimeout(60000);
  const { main, arm, deliver, packet } = await pair(page, browserName);
  const solution = await arm();
  await expect(main).toHaveAttribute("data-phase", "inspecting");
  const packets = solution.map(packet);
  const metrics = await page.evaluate(
    async ({ packets, rest, gyro }) => {
      const main = document.querySelector("main[data-timer-surface]");
      if (!main) throw Error();
      const notify = (window as Radio).notifyCube;
      const frame = () =>
        new Promise<number>((resolve) => requestAnimationFrame(resolve));
      const baseline: number[] = [];
      let prev = await frame();
      for (let i = 0; i < 60; i++) {
        const t = await frame();
        baseline.push(t - prev);
        prev = t;
      }
      const span = (values: number[]) =>
        values.reduce((total, ms) => total + ms, 0);
      const period = span(baseline) / baseline.length;
      let domMs = -1;
      const observer = new MutationObserver(() => {
        if (main.getAttribute("data-phase") === "running") {
          domMs = performance.now() - start;
          observer.disconnect();
        }
      });
      observer.observe(main, {
        attributes: true,
        attributeFilter: ["data-phase"],
      });
      const gaps: number[] = [];
      const callbacks: number[] = [];
      let maxNotification = 0;
      function deliver(packet: number[]) {
        const before = performance.now();
        notify(packet);
        maxNotification = Math.max(maxNotification, performance.now() - before);
      }
      const start = performance.now();
      let lastCallback = start;
      notify(packets[0] ?? []);
      const packetMs = performance.now() - start;
      for (let i = 1; i < packets.length; i++) {
        for (let n = 0; n < 3; n++) {
          const t = await frame();
          const now = performance.now();
          callbacks.push(now - lastCallback);
          lastCallback = now;
          gaps.push(t - prev);
          prev = t;
          deliver(i < 2 ? rest : gyro);
        }
        if (i < packets.length - 1) deliver(packets[i] ?? []);
      }
      observer.disconnect();
      return {
        packetMs,
        domMs,
        period,
        baselineMax: Math.max(...baseline),
        maxNotification,
        frames: gaps.length,
        span: span(gaps),
        callbackMax: Math.max(...callbacks),
        maxGap: Math.max(...gaps),
        longGaps: gaps.flatMap((ms, i) =>
          ms > period * 1.5 ? [{ i, ms, next: gaps[i + 1] }] : [],
        ),
        // A late callback followed by an early one can still deliver both
        // frames. Report long intervals separately from lost throughput.
        missingAtBaseline: Math.max(
          0,
          Math.round(span(gaps) / period) - gaps.length,
        ),
      };
    },
    { packets, rest: frame("ec0a7fff"), gyro: frame("ec0a5a825a82") },
  );
  console.log(browserName, JSON.stringify(metrics));
  expect(metrics.packetMs).toBeLessThan(10);
  expect(metrics.domMs).toBeGreaterThanOrEqual(0);
  await expect(main).toHaveAttribute("data-phase", "running");
  await deliver(packets.slice(-1));
  await expect(main).toHaveAttribute("data-phase", "stopped");
  const records = () =>
    page.evaluate(async () => {
      if (
        !(await indexedDB.databases()).some(
          (db) => db.name === "cubehaus-coach",
        )
      )
        return [];
      const db = await new Promise<IDBDatabase>((ok, fail) => {
        const r = indexedDB.open("cubehaus-coach");
        r.onsuccess = () => ok(r.result);
        r.onerror = () => fail(r.error);
      });
      if (!db.objectStoreNames.contains("records")) {
        db.close();
        return [];
      }
      const rows = await new Promise<
        { input: { source: string; turnStream: string } }[]
      >((ok, fail) => {
        const req = db.transaction("records").objectStore("records").getAll();
        req.onsuccess = () => ok(req.result);
        req.onerror = () => fail(req.error);
      });
      db.close();
      return rows
        .filter((r) => r.input.source === "smart-cube")
        .map((r) => r.input.turnStream);
    });
  await expect.poll(records, { timeout: 15000 }).toHaveLength(1);
  const first = decodeTurns((await records())[0]);
  expect(first).toMatchObject({
    device: "gan-i4",
    moves: solution,
    clock: "cube-clock",
    rotations: [{ move: "x", ms: expect.any(Number) }],
  });
  expect(first?.offsets.at(-1)).toBe((solution.length - 1) * 100);
  await inspectionOff(page);
  const second = await arm();
  await page.keyboard.down("Space");
  await expect(main).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(main).toHaveAttribute("data-phase", "running");
  await deliver(second.map(packet));
  await page.waitForTimeout(120);
  await expect(main).toHaveAttribute("data-phase", "running");
  await page.keyboard.down("Space");
  await expect(main).toHaveAttribute("data-phase", "stopped");
  await page.keyboard.up("Space");
  await expect.poll(records, { timeout: 15000 }).toHaveLength(2);
  expect((await records()).map((s) => decodeTurns(s)?.moves)).toContainEqual(
    second,
  );

  // Out of reach in the middle of a solve: the clock runs on and the person stops it.
  const third = await arm();
  await deliver(third.slice(0, 8).map(packet));
  await expect(main).toHaveAttribute("data-phase", "running");
  await page.evaluate(() => (window as Radio).loseCube());
  const notice = page.locator('[data-part="notice"]');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("Stop the timer yourself");
  await page.waitForTimeout(400);
  await expect(main).toHaveAttribute("data-phase", "running");
  // A running clock fades what is around it. This line must stay to be read.
  const strength = (node: Element) => {
    let seen = 1;
    for (let at: Element | null = node; at; at = at.parentElement)
      seen *= Number(getComputedStyle(at).opacity);
    return seen;
  };
  expect(await notice.evaluate(strength)).toBe(1);
  await page.keyboard.down("Space");
  await expect(main).toHaveAttribute("data-phase", "stopped");
  await page.keyboard.up("Space");
  const time = main.locator('output[data-part="time"]').first();
  expect(Number.parseFloat((await time.textContent()) ?? "0")).toBeGreaterThan(
    0.4,
  );
  await expect(notice).toBeHidden();
});
