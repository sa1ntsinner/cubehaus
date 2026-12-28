import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { choose, keyboardSolve } from "./helpers";

// The preview sends the live site's headers (vite.config.ts); the local Worker beside it
// (the phone pad's server) is the live Worker itself. A normal session on either must not
// trip the Content-Security-Policy or the Permissions-Policy.
const worker = `http://127.0.0.1:${Number(process.env.PW_PORT ?? 4173) + 1}`;
const security =
  /Content.Security.Policy|Refused to|Permissions.Policy|Unrecognized feature|Mixed Content|Cross-Origin/i;

async function session(page: Page, origin: string) {
  const first = await page.goto(`${origin}/?test-offline=1`);
  expect(first?.headers()["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  await keyboardSolve(page);
  // The offline copy installs and serves the next load.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  // The spoken calls' clips are fetched and decoded once the voice is chosen.
  await page.evaluate(() => {
    // The browser lists 250 fetched files and then stops: the clips must still be listed.
    performance.setResourceTimingBufferSize(2000);
    location.hash = "#/settings/timer";
  });
  // The browser lists the first 250 files of a page alone, and the app has that many.
  await page.evaluate(() => performance.setResourceTimingBufferSize(2000));
  await choose(page.locator("#setting-calls"), "voice");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          performance
            .getEntriesByType("resource")
            .filter((entry) => /\/en-(8|12)-[^/]*\.mp3$/.test(entry.name))
            .length,
      ),
    )
    .toBeGreaterThanOrEqual(2);
  for (const route of ["#/settings", "#/settings/look", "#/progress", "#/"]) {
    await page.evaluate((hash) => {
      location.hash = hash;
    }, route);
    // The screen's code and styles load lazily: they are what the policy has to allow.
    await page.waitForLoadState("networkidle");
    await expect(page.locator("#root")).not.toBeEmpty();
  }
  for (const path of ["/privacy.html", "/support", "/licenses"]) {
    const response = await page.goto(`${origin}${path}`);
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1").first()).toBeVisible();
  }
}

test("a normal session breaks no security policy", async ({
  page,
  baseURL,
  browserName,
}) => {
  if (!baseURL) throw new Error("The preview URL is required");
  const violations: string[] = [];
  await page.exposeFunction("cubehausViolation", (text: string) => {
    violations.push(text);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (
        window as unknown as { cubehausViolation(text: string): void }
      ).cubehausViolation(
        `${event.effectiveDirective} ${event.blockedURI} ${event.sourceFile}:${event.lineNumber}`,
      );
    });
  });
  page.on("console", (message) => {
    // Chromium on Linux has no Web Bluetooth and says so about the header's entry.
    if (/Unrecognized feature: 'bluetooth'/.test(message.text())) return;
    if (security.test(message.text())) violations.push(message.text());
  });

  await session(page, baseURL);
  // WebKit keeps one file system per origin for the whole machine (fixtures.ts): the
  // Worker's origin runs in Chromium only.
  if (browserName === "chromium") await session(page, worker);
  expect(violations).toEqual([]);
});

// The pictures of Pyraminx, Skewb, Megaminx and FTO are read from the library's drawings,
// whose stickers carry inline styles; WebKit refused each under `style-src 'self'`.
for (const event of ["pyram", "skewb", "minx", "fto"])
  test(`the ${event} picture breaks no security policy`, async ({ page }) => {
    const violations: string[] = [];
    await page.exposeFunction("cubehausViolation", (text: string) => {
      violations.push(text);
    });
    await page.addInitScript(() => {
      document.addEventListener("securitypolicyviolation", (event) => {
        (
          window as unknown as { cubehausViolation(text: string): void }
        ).cubehausViolation(
          `${event.effectiveDirective} ${event.blockedURI} ${event.sourceFile}:${event.lineNumber}`,
        );
      });
    });
    page.on("console", (message) => {
      // An engine without Web Bluetooth says so about the header; no policy is broken.
      if (/Unrecognized feature: 'bluetooth'/.test(message.text())) return;
      if (security.test(message.text())) violations.push(message.text());
    });
    await page.goto(`/?state=event-${event}`);
    await expect(
      page.locator('[data-part="picture-drawing"] [data-sticker]').first(),
    ).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(300);
    expect(violations).toEqual([]);
  });

// cubing.js starts its search worker from the hashed entry, and when that start is cut
// off (a reload, a chunk that does not arrive) used to try two more ways that cannot work
// here: the entry without its hash, and its source as a `blob:` worker the policy
// refuses (vite.config.ts, cubingWorkerOneWay).
test("a search worker that cannot start tries no other way", async ({
  page,
}) => {
  const tries: string[] = [];
  await page.exposeFunction("cubehausViolation", (text: string) => {
    tries.push(text);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (
        window as unknown as { cubehausViolation(text: string): void }
      ).cubehausViolation(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  });
  page.on("console", (message) => {
    if (/Unrecognized feature: 'bluetooth'/.test(message.text())) return;
    if (security.test(message.text())) tries.push(message.text());
  });
  page.on("request", (request) => {
    if (/\/search-worker-entry\.js$/.test(request.url()))
      tries.push(`asked for ${request.url()}`);
  });
  let cut = 0;
  await page.route(/\/search-worker-entry-[\w-]+\.js$/, (route) => {
    cut++;
    return route.abort();
  });
  await page.goto("/?state=empty");
  await expect.poll(() => cut).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  expect(tries).toEqual([]);
});

// Inside the search worker the solver is a dynamic import through Vite's helper, whose
// failure path called `window.dispatchEvent`: a worker has no `window`, so the real error
// became a ReferenceError (vite.config.ts, preloadErrorAnywhere).
test("a solver that does not arrive in the worker says why", async ({
  page,
}) => {
  const said: string[] = [];
  page.on("console", (message) => said.push(message.text()));
  page.on("pageerror", (error) => said.push(error.message));
  page.on("worker", (worker) =>
    worker.on("console", (message) => said.push(message.text())),
  );
  let cut = 0;
  await page.route(/\/inside-[\w-]+\.js$/, (route) => {
    cut++;
    return route.abort();
  });
  await page.goto("/?state=empty");
  await expect.poll(() => cut).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  // Chromium's words and WebKit's; a notice about the window's load is neither.
  expect(
    said.filter((text) => /window is not defined|variable: window/.test(text)),
  ).toEqual([]);
});
