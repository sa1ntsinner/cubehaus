import { mkdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import { PHONE_APP_URL } from "../src/support-config";
import { expect, test } from "./fixtures";
import { choose } from "./helpers";

// Where a person on the web or a computer gets the iPhone app, and that the app itself
// never offers itself. Runs in webkit too (the name ends in "ios").

const row = (page: Page) => page.locator('li[data-setting="phone-app"] > a');

// The app's bundled Capacitor core builds its own bridge over a bare stub, and asks the
// platform of `CapacitorCustomPlatform`; a static page has no core and reads the stub.
const inTheApp = (page: Page) =>
  page.addInitScript(() => {
    Object.assign(window, {
      Capacitor: { isNativePlatform: () => true },
      CapacitorCustomPlatform: { name: "ios", plugins: {} },
    });
  });

const noBluetooth = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "bluetooth", {
      get: () => undefined,
    });
  });

async function expectRow(page: Page, label: string, value: string) {
  await expect(row(page)).toHaveAttribute("href", PHONE_APP_URL);
  await expect(row(page)).toHaveAttribute("target", "_blank");
  await expect(row(page)).toHaveAttribute("rel", "noopener noreferrer");
  await expect(row(page).locator("span").first()).toHaveText(label);
  await expect(row(page).locator('[data-part="row-value"]')).toHaveText(value);
  await expect(row(page).locator('[data-part="row-mark"]')).toHaveAttribute(
    "data-kind",
    "out",
  );
}

test.describe("on a computer", () => {
  test("Settings › Data › About has the iPhone app row, first", async ({
    page,
  }) => {
    await page.goto("/?state=settings-data&lang=en#/settings/data/about");
    await expectRow(page, "iPhone app", "Beta");
    await expect(
      page.locator('[data-group="about"] li').first(),
    ).toHaveAttribute("data-setting", "phone-app");
  });

  test("in Russian", async ({ page }) => {
    await page.goto("/?state=settings-data&lang=ru#/settings/data/about");
    await expectRow(page, "Приложение для iPhone", "Бета");
  });

  test("the row opens the beta in a new tab", async ({
    page,
    context,
    browserName,
  }) => {
    // In Playwright's WebKit the new tab never reached the test (it timed out); the
    // row's href and target are checked in both browsers above.
    test.skip(browserName === "webkit", "the new tab is checked in Chromium");
    // Nothing leaves the machine: the new tab's request is answered here.
    await context.route("https://testflight.apple.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<p>beta</p>" }),
    );
    await page.goto("/?state=settings-data&lang=en#/settings/data/about");
    const [tab] = await Promise.all([
      context.waitForEvent("page"),
      row(page).click(),
    ]);
    await tab.waitForLoadState();
    expect(tab.url()).toBe(PHONE_APP_URL);
    await expect(page).toHaveURL(/#\/settings\/data\/about$/);
    await tab.close();
  });

  test("support.html links its mention of the app", async ({ page }) => {
    await page.goto("/support.html");
    const links = page.locator("a[data-phone-app]");
    await expect(links).toHaveCount(2);
    for (const link of await links.all())
      await expect(link).toHaveAttribute("href", PHONE_APP_URL);
    await expect(links.first()).toHaveText("iPhone or iPad app");
  });
});

test.describe("on a touch phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("Settings › Data › About has the row", async ({ page }) => {
    await page.goto("/?state=settings&lang=en#/settings/data/about");
    await expectRow(page, "iPhone app", "Beta");
  });

  test("an iPhone browser's Bluetooth timer row offers the app", async ({
    page,
  }) => {
    await noBluetooth(page);
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "userAgent", {
        get: () =>
          "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1",
      });
    });
    await page.goto("/?lang=en#/settings/timer");
    await choose(page.getByLabel("Device", { exact: true }), "bluetooth");
    await expect(page.locator('[data-part="hardware-status"]')).toHaveText(
      "On iPhone and iPad a Bluetooth timer needs the cubehaus app.",
    );
    const plate = page.locator('[data-action="phone-app"]');
    await expect(plate).toHaveText("Get the app");
    await expect(plate).toHaveAttribute("href", PHONE_APP_URL);
    await expect(plate).toHaveAttribute("target", "_blank");
  });
});

test.describe("inside the iPhone app", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("no row offers the app to itself", async ({ page }) => {
    await inTheApp(page);
    await page.goto("/?state=settings&lang=en#/settings/data/about");
    await expect(page.locator('[data-setting="licences"]')).toBeVisible();
    await expect(page.locator('[data-setting="phone-app"]')).toHaveCount(0);
    await expect(page.locator(`a[href="${PHONE_APP_URL}"]`)).toHaveCount(0);
  });

  test("the Bluetooth timer row has no app plate", async ({ page }) => {
    await inTheApp(page);
    await noBluetooth(page);
    await page.goto("/?lang=en#/settings/timer");
    await choose(page.getByLabel("Device", { exact: true }), "bluetooth");
    await expect(
      page.locator('[data-action="hardware-connect"]'),
    ).toBeVisible();
    await expect(page.locator('[data-action="phone-app"]')).toHaveCount(0);
  });

  test("support.html keeps the words without the link", async ({ page }) => {
    await inTheApp(page);
    await page.goto("/support.html");
    await expect(page.locator("main")).toContainText(
      "the iPhone or iPad app, or the Mac app",
    );
    await expect(page.locator("a[data-phone-app]")).toHaveCount(0);
    await expect(page.locator(`a[href="${PHONE_APP_URL}"]`)).toHaveCount(0);
  });
});

// Shots for review: BETA_SHOTS=1, at scale 2.
test.describe("shots", () => {
  test.skip(!process.env.BETA_SHOTS, "shots only on request");
  const out = new URL(
    "../../../../../notes/redesign/aw-40-beta-link/",
    import.meta.url,
  ).pathname;

  for (const [width, height, theme, lang, phone] of [
    [390, 844, "dark", "en", true],
    [320, 640, "light", "ru", true],
    [1280, 800, "dark", "en", false],
  ] as const) {
    test(`Settings About ${width} ${theme} ${lang}`, async ({
      browser,
      browserName,
    }) => {
      test.skip(browserName !== "chromium", "one set of shots");
      mkdirSync(out, { recursive: true });
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 2,
        hasTouch: phone,
        isMobile: phone,
      });
      const page = await context.newPage();
      const hash = "#/settings/data/about";
      const state = phone ? "settings" : "settings-data";
      await page.goto(`/?state=${state}&lang=${lang}&theme=${theme}${hash}`);
      await expect(row(page)).toBeVisible();
      await page
        .locator('[data-group="about"]')
        .evaluate((group) => group.scrollIntoView({ block: "center" }));
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `${out}settings-about-${width}-${theme}-${lang}.png`,
      });

      if (phone) {
        // The iPhone browser's Bluetooth row, with its plate.
        await page.addInitScript(() => {
          Object.defineProperty(Navigator.prototype, "bluetooth", {
            get: () => undefined,
          });
          Object.defineProperty(Navigator.prototype, "userAgent", {
            get: () =>
              "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1",
          });
        });
        // The seeded states give no browser without Bluetooth: language and theme
        // are set in Settings, as a person would.
        await page.goto("/#/settings/look");
        await choose(page.locator("#setting-language"), lang);
        await choose(page.locator("#setting-theme"), theme);
        await page.goto("/#/settings/timer");
        await choose(page.locator("#setting-timerInput"), "bluetooth");
        await expect(page.locator('[data-action="phone-app"]')).toBeVisible();
        await page
          .locator('[data-setting="hardware"]')
          .evaluate((li) => li.scrollIntoView({ block: "center" }));
        await page.screenshot({
          path: `${out}bluetooth-row-${width}-${theme}-${lang}.png`,
        });
      }
      await context.close();
    });
  }
});
