import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { keyboardSolve } from "./helpers";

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
