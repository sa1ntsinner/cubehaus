import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, expect } from "@playwright/test";
import { build } from "vite";
import {
  choose,
  chooseDataFile,
  createSession,
  inspectionOff,
  keyboardSolve,
  sessionButton,
  switchSession,
  tourSeen,
} from "./helpers";
import { pngFixture } from "./png";

const contentTypes: Record<string, string> = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".mp3": "audio/mpeg",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};
const firstRelease = fileURLToPath(new URL("../dist/", import.meta.url));

const test = base.extend<
  { releases: { url: string; publish(): void } },
  { nextRelease: string }
>({
  // Built once for all the checks of a worker, in a time of its own: a build is no part of
  // what they check, and took most of their half minute on a busy machine.
  nextRelease: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructured fixture argument.
    async ({}, use) => {
      const directory = await mkdtemp(join(tmpdir(), "cubehaus-offline-"));
      try {
        await build({
          root: fileURLToPath(new URL("../", import.meta.url)),
          build: { outDir: directory },
          define: { "import.meta.env.VITE_TEST_HOOKS": '"1"' },
          plugins: [
            {
              name: "offline-test-release",
              transformIndexHtml: {
                order: "post",
                handler: () => [
                  {
                    tag: "meta",
                    attrs: { name: "offline-test-release", content: "2" },
                  },
                ],
              },
            },
          ],
        });
        await use(directory);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
    { scope: "worker", timeout: 120_000 },
  ],
  releases: async ({ nextRelease }, use) => {
    let current = firstRelease;
    const server = createServer(async (request, response) => {
      const { pathname } = new URL(request.url ?? "/", "http://localhost");
      const file = join(current, pathname === "/" ? "index.html" : pathname);
      try {
        const bytes = await readFile(file);
        response
          .writeHead(200, {
            "Cache-Control": "no-store",
            "Content-Type":
              contentTypes[extname(file)] ?? "application/octet-stream",
          })
          .end(bytes);
      } catch {
        response.writeHead(404).end();
      }
    });

    try {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
      });
      await use({
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/?test-offline=1`,
        publish: () => {
          current = nextRelease;
        },
      });
    } finally {
      if (server.listening)
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
          server.closeAllConnections();
        });
    }
  },
});

// Playwright documents service worker support for Chromium only; these pass in its
// Firefox as well and stay off in WebKit, as before.
// A device after its first run: the tour would cover the timer these tests use.
test.beforeEach(({ context }) => tourSeen(context));

test.skip(
  ({ browserName }) => browserName === "webkit",
  "Playwright documents service worker support for Chromium only.",
);

test("the built app generates a 3×3 scramble and stores a solve offline", {
  tag: "@smoke",
}, async ({ page, context }) => {
  await page.goto("/?test-offline=1");
  await expect(page.locator("html")).toHaveAttribute("data-offline", "ready");
  await inspectionOff(page);

  await context.setOffline(true);
  await page.reload();
  const scramble = page.locator('[data-part="scramble"]');
  await expect(scramble).toHaveAttribute("data-event", "333");
  await expect(scramble).toHaveAttribute("data-ready", "true");
  await expect(scramble).toContainText(/[URFDLB]/);
  await expect(sessionButton(page)).toBeEnabled();
  await expect(page.locator('[data-part="db-state"]')).toHaveCount(0);
  await keyboardSolve(page);
  const row = page.locator('[data-part="solve-time"]');
  await expect(row).toHaveCount(1);
  const result = (await row.textContent())?.trim() ?? "";
  expect(result).not.toBe("");
  await page.reload();
  await expect(row).toHaveText(result);
});

// The release gate "offline after first load", walked in one fresh profile: the app
// loaded once, then a practice session's every kind of step with the network off.
test("offline, the spoken calls' clips load from the offline copy", async ({
  page,
  context,
}) => {
  await page.goto("/?test-offline=1");
  await expect(page.locator("html")).toHaveAttribute("data-offline", "ready");
  await context.setOffline(true);
  await page.reload();
  await expect(sessionButton(page)).toBeEnabled();
  await page.evaluate(() => {
    // The browser lists 250 fetched files and then stops: the clips must still be listed.
    performance.setResourceTimingBufferSize(2000);
    location.hash = "#/settings/timer";
  });
  // Choosing the voice loads its clips; offline they come from the worker's cache.
  // The browser lists the first 250 files of a page alone, and the app has that many.
  await page.evaluate(() => performance.setResourceTimingBufferSize(2000));
  await choose(page.locator("#setting-calls"), "voice");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          performance
            .getEntriesByType("resource")
            .map((entry) => entry.name)
            .filter((name) => /\/(en|ru)-(8|12)-[^/]*\.mp3$/.test(name)).length,
      ),
    )
    .toBeGreaterThanOrEqual(2);
  const decoded = await page.evaluate(async () => {
    const urls = performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((name) => /\/en-(8|12)-[^/]*\.mp3$/.test(name));
    return Promise.all(
      [...new Set(urls)].map(async (url) => {
        const response = await fetch(url);
        const buffer = await new OfflineAudioContext(
          1,
          1,
          48_000,
        ).decodeAudioData(await response.arrayBuffer());
        return response.ok && buffer.duration > 0.5;
      }),
    );
  });
  expect(decoded).toEqual([true, true]);
});

test("after one load, offline: an edit, a puzzle never opened, Progress, files, a second tab and a second reload", async ({
  page,
  context,
}) => {
  await page.goto("/?test-offline=1");
  await expect(page.locator("html")).toHaveAttribute("data-offline", "ready");
  await inspectionOff(page);
  await context.setOffline(true);
  // A plain reload. A forced one (Shift+Reload) goes past the service worker by the
  // browser's own rule and is not the app's to answer: on a Linux runner it ends in
  // ERR_INTERNET_DISCONNECTED.
  await page.reload();
  await expect(sessionButton(page)).toBeEnabled();
  const first = ((await sessionButton(page).textContent()) ?? "").trim();
  const rows = page.locator('[data-part="solves"] [data-solve-id]');
  const newest = page.locator('[data-part="solves"] li[data-newest]');

  await keyboardSolve(page);
  // Keys are ignored for 200 ms after a stop, so a bounce cannot act.
  await page.waitForTimeout(250);
  await page.keyboard.press("Digit2");
  await expect(newest).toHaveAttribute("data-penalty", "plus2");

  // A puzzle this profile never opened: its scrambles come from the cache.
  await createSession(page, "Offline 4x4", "444");
  const scramble = page.locator('[data-part="scramble"]');
  await expect(scramble).toHaveAttribute("data-event", "444");
  await expect(scramble).toHaveAttribute("data-ready", "true", {
    timeout: 15_000,
  });
  await inspectionOff(page);
  await keyboardSolve(page);
  await expect(rows).toHaveCount(1);
  await switchSession(page, first);
  await expect(rows).toHaveCount(1);
  await expect(newest).toHaveAttribute("data-penalty", "plus2");

  await page.keyboard.press("KeyT");
  await expect(page.locator('main[data-part="progress"]')).toBeVisible();
  await page.keyboard.press("KeyT");
  await expect(page.locator('main[data-part="progress"]')).toHaveCount(0);

  // A backup and a csTimer file saved offline; the file reads back as already here.
  await page.evaluate(() => {
    location.hash = "#/settings/data";
  });
  const [backup] = await Promise.all([
    page.waitForEvent("download"),
    page.locator('[data-action="backup-save"]').click(),
  ]);
  const tables = JSON.parse(
    await readFile((await backup.path()) as string, "utf8"),
  ).tables as { solve: unknown[] };
  expect(tables.solve).toHaveLength(2);
  const [cstimer] = await Promise.all([
    page.waitForEvent("download"),
    page.locator('[data-action="export-cstimer"]').click(),
  ]);
  expect(await chooseDataFile(page, (await cstimer.path()) as string)).toBe(
    "All 2 solves are already here.",
  );
  await page.locator('[data-place="timer"]').click();

  // A second tab opens offline on the same history.
  const second = await context.newPage();
  await second.goto("/?test-offline=1");
  await expect(sessionButton(second)).toBeEnabled();
  await expect(sessionButton(second)).toHaveText(first);
  await expect(
    second.locator('[data-part="solves"] [data-solve-id]'),
  ).toHaveCount(1);
  await second.close();

  await page.reload();
  await expect(sessionButton(page)).toHaveText(first);
  await expect(rows).toHaveCount(1);
  await expect(newest).toHaveAttribute("data-penalty", "plus2");
});

test("a custom theme and its picture come back after an offline reload", async ({
  page,
  context,
}) => {
  await page.goto("/?test-offline=1#/settings/look");
  await expect(page.locator("html")).toHaveAttribute("data-offline", "ready");
  // Based on dark: the custom theme starts from the theme in view.
  await choose(page.locator("#setting-theme"), "dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await choose(page.locator("#setting-theme"), "custom");
  await expect(page.locator("#theme-base")).toHaveAttribute(
    "data-value",
    "dark",
  );
  await page.locator("#theme-ink").fill("#f0f0f0");
  const picture = Buffer.from(pngFixture(32, 20, [10, 20, 30]));
  await page.locator('[data-action="theme-picture"] input').setInputFiles({
    name: "ground.png",
    mimeType: "image/png",
    buffer: picture,
  });
  await expect(page.locator("html")).toHaveAttribute("data-image", "");

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#theme-ink")).toHaveValue("#f0f0f0");
  await expect(page.locator("html")).toHaveAttribute("data-image", "");
  const ink = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--ink"),
  );
  expect(ink.trim()).toBe("#f0f0f0");
  // The stored bytes are the chosen file's.
  const shown = await page.evaluate(async () => {
    const url = getComputedStyle(document.documentElement)
      .getPropertyValue("--ground-image")
      .match(/url\("?([^")]+)"?\)/)?.[1];
    if (!url) return null;
    return Array.from(new Uint8Array(await (await fetch(url)).arrayBuffer()));
  });
  expect(shown).toEqual(Array.from(picture));
  await page.locator('[data-action="theme-picture-remove"]').click();
  await expect(page.locator("html")).not.toHaveAttribute("data-image", "");
  await page.reload();
  await expect(page.locator("#theme-ink")).toHaveValue("#f0f0f0");
  await expect(
    page.locator('[data-action="theme-picture-remove"]'),
  ).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-image", "");
});

test("a drill works offline before any drill was ever asked for", {
  tag: "@smoke",
}, async ({ page, context }) => {
  await page.goto("/?test-offline=1");
  await expect(page.locator("html")).toHaveAttribute("data-offline", "ready");
  await inspectionOff(page);

  // The drill worker, its chunks and cubing's search inside it all come from the cache.
  await context.setOffline(true);
  await page.reload();
  const scramble = page.locator('[data-part="scramble"]');
  await expect(scramble).toHaveAttribute("data-ready", "true");
  // A scramble made ahead by the page before shows at once; the drills wait for the store.
  await expect(sessionButton(page)).toBeEnabled();
  await page.keyboard.press("KeyL");
  const sheet = page.locator('dialog[data-part="training"]');
  await sheet.locator('input[value="easy-xcross"]').check();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('[data-part="drill"]')).toContainText(
    "Practice: white X-cross in 3 moves",
  );
  await expect(scramble).toHaveAttribute("data-ready", "true", {
    timeout: 15_000,
  });
  await page.keyboard.press("KeyV");
  const solution = page.locator('[data-part="drill-solution"]');
  await expect(solution).toHaveAttribute("data-state", "found");
  await expect(solution).toHaveText(/ \(3\)\s·\s[UDFBRL]{2}\sslot$/);
  await keyboardSolve(page);
  await expect(page.locator('[data-part="solve-time"]')).toHaveCount(1);
});

test("a new build waits through a running solve and reloads when accepted", async ({
  releases,
  page,
}) => {
  await page.goto(releases.url);
  const html = page.locator("html");
  const timer = page.locator("main");
  const update = page.locator('[data-part="update"]');
  const marker = page.locator('meta[name="offline-test-release"]');
  await expect(html).toHaveAttribute("data-offline", "ready");
  await inspectionOff(page);
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );

  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer).toHaveAttribute("data-phase", "running");

  const navigations: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) navigations.push(frame.url());
  });
  releases.publish();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(html).toHaveAttribute("data-offline", "update-waiting");
  await expect(update).toHaveCount(0);
  await expect(timer).toHaveAttribute("data-phase", "running");
  expect(navigations).toEqual([]);

  await page.waitForTimeout(100);
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "stopped");
  await expect(update).toHaveCount(0);
  await page.keyboard.up("Space");
  const action = update.getByRole("button", {
    name: "Update cubehaus",
    exact: true,
  });
  await expect(action).toBeVisible();
  await expect(action).toHaveAttribute("data-weight", "primary");
  await expect(action.locator("svg")).toBeVisible();
  await expect(marker).toHaveCount(0);

  await action.click();
  await expect(marker).toHaveAttribute("content", "2");
  await expect(html).toHaveAttribute("data-offline", "ready");
  await expect(page.locator('[data-part="solve-time"]')).toHaveCount(1);
  expect(navigations).toEqual([releases.url]);
});

test("accepting an update cannot reload a solve started before activation", async ({
  releases,
  page,
}) => {
  await page.goto(releases.url);
  const html = page.locator("html");
  const timer = page.locator("main");
  await expect(html).toHaveAttribute("data-offline", "ready");
  await inspectionOff(page);
  await page.keyboard.press("Shift");
  releases.publish();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const action = page.locator('[data-action="apply-update"]');
  await expect(action).toBeVisible({ timeout: 15000 });
  // Hold just the request to activate, then deliver it to the real waiting worker.
  await page.evaluate(() => {
    const post = ServiceWorker.prototype.postMessage;
    ServiceWorker.prototype.postMessage = function (
      message,
      options?: StructuredSerializeOptions | Transferable[],
    ) {
      if (message !== "SKIP_WAITING")
        return Reflect.apply(post, this, [message, options]);
      ServiceWorker.prototype.postMessage = post;
      window.addEventListener(
        "release-update",
        () => this.postMessage(message),
        { once: true },
      );
    };
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      document.documentElement.dataset.swChanged = "yes";
    });
  });
  await action.click();
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer).toHaveAttribute("data-phase", "running");
  await page.evaluate(() => window.dispatchEvent(new Event("release-update")));
  await expect(html).toHaveAttribute("data-sw-changed", "yes");
  await page.waitForTimeout(300);
  await expect(timer).toHaveAttribute("data-phase", "running");
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "stopped");
  await page.keyboard.up("Space");
  await expect(page.locator('[data-part="solve-time"]')).toHaveCount(1);
  await action.click();
  await expect(
    page.locator('meta[name="offline-test-release"]'),
  ).toHaveAttribute("content", "2");
  await expect(page.locator('[data-part="solve-time"]')).toHaveCount(1);
});
