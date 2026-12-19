import type { Page, Request } from "@playwright/test";
import { USAGE_EVENTS } from "../src/usage/events";
import { expect, test } from "./fixtures";
import { inspectionOff, keyboardSolve, tourSeen } from "./helpers";

// The usage counts (src/usage/count.ts, server/usage.ts): what one batch holds, and that
// nothing is sent when they are off. Runs in webkit too (the name ends in "csp").

async function watch(page: Page, on: boolean, extra?: () => void) {
  const sent: Request[] = [];
  // No account server here: the other screens' own requests get a plain answer.
  await page.route(/\/api\/(?!usage$)/, (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  await page.route("**/api/usage", (route) => {
    sent.push(route.request());
    return route.fulfill({ status: 204, body: "" });
  });
  await page.addInitScript(
    ([turnOn]) => {
      if (turnOn)
        (window as { cubehausUsageTest?: boolean }).cubehausUsageTest = true;
      const seen: string[] = [];
      (window as { cspSeen?: string[] }).cspSeen = seen;
      // WebKit hands Playwright no body for a beacon: the page's copy of each is kept.
      const bodies: Promise<string>[] = [];
      (window as { usageBodies?: Promise<string>[] }).usageBodies = bodies;
      const beacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = (url, data) => {
        if (data instanceof Blob) bodies.push(data.text());
        return beacon(url, data);
      };
      document.addEventListener("securitypolicyviolation", (event) =>
        seen.push(`${event.violatedDirective} ${event.blockedURI}`),
      );
    },
    [on] as const,
  );
  extra?.();
  return sent;
}

const leave = (page: Page) =>
  page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pagehide", { persisted: true }),
    ),
  );

async function walk(page: Page) {
  await page.goto("/");
  await inspectionOff(page);
  const scramble =
    (await page.locator('[data-part="scramble"]').textContent())?.trim() ?? "";
  await keyboardSolve(page);
  const time = (
    await page.locator('main > output[data-part="time"]').textContent()
  )
    ?.trim()
    .replace(/[^\d.:]/g, "");
  await page.evaluate(() => {
    location.hash = "#/progress";
  });
  await expect(page).toHaveURL(/#\/progress$/);
  await page.evaluate(() => {
    location.hash = "#/u/secret_handle";
  });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    location.hash = "#/settings/data";
  });
  await expect(page.locator('[data-setting="usage"]')).toBeVisible();
  return { scramble, time };
}

test.beforeEach(async ({ context }) => {
  await tourSeen(context);
});

test("one batch holds only names from the list, and no time, scramble or address part", async ({
  page,
}) => {
  const sent = await watch(page, true);
  const { scramble, time } = await walk(page);
  await leave(page);
  await expect.poll(() => sent.length).toBe(1);
  await page.waitForTimeout(500);
  expect(sent).toHaveLength(1);

  const pageCopies = await page.evaluate(() =>
    Promise.all(
      (window as { usageBodies?: Promise<string>[] }).usageBodies ?? [],
    ),
  );
  expect(pageCopies).toHaveLength(1);
  const body = sent[0]?.postData() || pageCopies[0] || "";
  // Where the browser shows the body on the wire, it is the page's copy.
  if (sent[0]?.postData()) expect(sent[0].postData()).toBe(pageCopies[0]);
  const batch = JSON.parse(body) as {
    surface: string;
    version: string;
    language: string;
    counts: Record<string, number>;
  };
  expect(Object.keys(batch).sort()).toEqual([
    "counts",
    "language",
    "surface",
    "version",
  ]);
  expect(batch.surface).toBe("web");
  expect(batch.language).toBe("en");
  for (const name of Object.keys(batch.counts))
    expect(USAGE_EVENTS.has(name), name).toBe(true);
  expect(batch.counts).toMatchObject({
    open: 1,
    "solve:333": 1,
    "screen:timer": 1,
    "screen:progress": 1,
    "screen:profile-other": 1,
    "screen:settings-data": 1,
  });
  expect(batch.counts["timer:keyboard"] ?? batch.counts["timer:touch"]).toBe(1);
  // Nothing of the solve, the scramble or the address.
  expect(time).toMatch(/\d/);
  expect(body).not.toContain(time ?? "");
  expect(body).not.toMatch(/\d+\.\d{2}/);
  expect(scramble.length).toBeGreaterThan(10);
  expect(body).not.toContain(scramble.slice(0, 8));
  expect(body).not.toContain("secret_handle");
  expect(body).not.toContain("#/");
  // The send is the page's own: nothing refused by the Content-Security-Policy.
  expect(
    await page.evaluate(() => (window as { cspSeen?: string[] }).cspSeen),
  ).toEqual([]);
});

test("with the Settings row off, nothing is sent", async ({ page }) => {
  const sent = await watch(page, true);
  await page.goto("/#/settings/data");
  const row = page.locator("#setting-usage");
  await expect(row).toHaveAttribute("aria-checked", "true");
  await row.click();
  await expect(row).toHaveAttribute("aria-checked", "false");
  await walk(page);
  await leave(page);
  await page.reload();
  await expect(page.locator("#setting-usage")).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await leave(page);
  await page.waitForTimeout(500);
  expect(sent).toHaveLength(0);
});

test("refusing counts survives a failed local write and a reload in this tab", async ({
  page,
}) => {
  const sent = await watch(page, true);
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && key === "cubehaus.usage")
        throw new DOMException("Full", "QuotaExceededError");
      write.call(this, key, value);
    };
  });
  await page.goto("/#/settings/data");
  const row = page.locator("#setting-usage");
  await expect(row).toHaveAttribute("aria-checked", "true");
  await row.click();
  await expect(row).toHaveAttribute("aria-checked", "false");
  await leave(page);
  await page.reload();
  await expect(row).toHaveAttribute("aria-checked", "false");
  await walk(page);
  await leave(page);
  await page.waitForTimeout(500);
  expect(sent).toHaveLength(0);
});

test("a browser sending Global Privacy Control sends nothing, and the row says off", async ({
  page,
}) => {
  const sent = await watch(page, true);
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "globalPrivacyControl", {
      get: () => true,
    });
  });
  await walk(page);
  const row = page.locator("#setting-usage");
  await expect(row).toHaveAttribute("aria-checked", "false");
  await expect(row).toBeDisabled();
  await leave(page);
  await page.waitForTimeout(500);
  expect(sent).toHaveLength(0);
});

test("a test build counts nothing unless a test turns it on", async ({
  page,
}) => {
  const sent = await watch(page, false);
  await walk(page);
  await leave(page);
  await page.waitForTimeout(500);
  expect(sent).toHaveLength(0);
});

// Shots for review: USAGE_SHOTS=1, at scale 2.
test.describe("shots", () => {
  test.skip(!process.env.USAGE_SHOTS, "shots only on request");
  const out = new URL(
    "../../../../../notes/redesign/aw-42-usage-counts/",
    import.meta.url,
  ).pathname;
  test("the Settings row and the privacy section", async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "one set of shots");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(out, { recursive: true });
    for (const [width, height, theme, lang, phone] of [
      [390, 844, "dark", "en", true],
      [320, 640, "light", "ru", true],
      [1280, 800, "dark", "en", false],
    ] as const) {
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 2,
        hasTouch: phone,
        isMobile: phone,
      });
      await tourSeen(context);
      const page = await context.newPage();
      await page.goto(
        `/?state=settings-data&lang=${lang}&theme=${theme}#/settings/data`,
      );
      await page
        .locator('[data-setting="usage"]')
        .evaluate((row) => row.scrollIntoView({ block: "center" }));
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `${out}settings-usage-${width}-${theme}-${lang}.png`,
      });
      await context.close();
    }
    for (const [lang, anchor] of [
      ["en", "usage"],
      ["ru", "ru-usage"],
    ] as const) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
      });
      const page = await context.newPage();
      await page.goto("/privacy.html");
      await page
        .locator(`#${anchor}`)
        .evaluate((heading) => heading.scrollIntoView({ block: "start" }));
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${out}privacy-usage-390-${lang}.png` });
      await page.screenshot({
        path: `${out}privacy-usage-390-${lang}-full.png`,
        clip: await page.locator(`#${anchor}`).evaluate((heading) => {
          let end = heading.nextElementSibling;
          let last = heading;
          while (end && !/^H[23]$/.test(end.tagName)) {
            last = end as HTMLElement;
            end = end.nextElementSibling;
          }
          const top = heading.getBoundingClientRect().top + scrollY;
          const bottom = last.getBoundingClientRect().bottom + scrollY;
          return { x: 0, y: top - 16, width: 390, height: bottom - top + 32 };
        }),
        fullPage: true,
      });
      await context.close();
    }
  });
});
