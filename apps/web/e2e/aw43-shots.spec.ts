import type { Browser, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, tourSeen } from "./helpers";

// Shots of the way back and the folds gone (notes/redesign/aw-43-back-and-folds), taken
// only when asked: AW43_SHOTS=1.
test.skip(!process.env.AW43_SHOTS, "shots only when asked");

const out = "../../notes/redesign/aw-43-back-and-folds";

async function open(
  browser: Browser,
  width: number,
  height: number,
  touch: boolean,
) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    hasTouch: touch,
    isMobile: touch,
  });
  await tourSeen(context);
  return { context, page: await context.newPage() };
}

const still = (page: Page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .map((animation) => animation.finished.catch(() => {})),
    ),
  );

async function caseH(page: Page, lang: string, theme: string) {
  await page.goto(`/?state=session&algorithms=1&lang=${lang}&theme=${theme}`);
  await expect(action(page, "session-switch")).toBeEnabled();
  await page.evaluate(() => {
    location.hash = "#/train/pll/learn";
  });
  await page
    .locator('[data-part="train-case-list"] li button[aria-label="H"]')
    .click();
  await expect(
    page.locator('[data-part="train-learn"][data-open]'),
  ).toBeVisible();
  await page.mouse.move(1, 1);
  await still(page);
}

for (const [name, width, height, touch, lang, theme, both] of [
  ["390-dark-en", 390, 844, true, "en", "dark", true],
  ["320-light-ru", 320, 640, true, "ru", "light", true],
  ["1280-dark-en", 1280, 800, false, "en", "dark", true],
] as const)
  test(`PLL Learn H ${name}`, async ({ browser }) => {
    const { context, page } = await open(browser, width, height, touch);
    await caseH(page, lang, theme);
    await page.screenshot({ path: `${out}/pll-h-${name}-closed.png` });
    if (both) {
      await action(page, "train-alg").click();
      await expect(page.locator('[data-part="choice-list"]')).toBeVisible();
      await still(page);
      await page.screenshot({ path: `${out}/pll-h-${name}-open.png` });
    }
    await context.close();
  });

test("the list under the case, 390", async ({ browser }) => {
  const { context, page } = await open(browser, 390, 844, true);
  await caseH(page, "en", "dark");
  await page.goBack();
  await expect(page.locator('[data-part="train-cases"]')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await still(page);
  await page.screenshot({ path: `${out}/pll-list-390-dark-en.png` });
  await context.close();
});

test("session folders, 390", async ({ browser }) => {
  const { context, page } = await open(browser, 390, 844, true);
  await page.goto("/?state=switch&lang=en&theme=dark");
  await expect(action(page, "session-switch")).toBeEnabled();
  // The state opens the sessions by itself.
  if (
    (await action(page, "session-switch").getAttribute("aria-expanded")) !==
    "true"
  )
    await action(page, "session-switch").tap();
  const sheet = page.locator('dialog[data-part="switch"]');
  await expect(sheet).toBeVisible();
  await still(page);
  await page.screenshot({ path: `${out}/folders-390-dark-en.png` });
  const folder = sheet.locator(
    'li[data-tile="folder"] [data-action="switch-pick"]',
  );
  if (await folder.count()) {
    await folder.first().tap();
    await still(page);
    await page.screenshot({ path: `${out}/folders-390-dark-en-open.png` });
  }
  await context.close();
});

test("session folders, 1280", async ({ browser }) => {
  const { context, page } = await open(browser, 1280, 800, false);
  await page.goto("/?state=switch&lang=en&theme=dark");
  await expect(action(page, "session-switch")).toBeEnabled();
  if (
    (await action(page, "session-switch").getAttribute("aria-expanded")) !==
    "true"
  )
    await action(page, "session-switch").click();
  const sheet = page.locator('dialog[data-part="switch"]');
  await expect(sheet).toBeVisible();
  const folder = sheet.locator(
    'li[data-tile="folder"] [data-action="switch-pick"]',
  );
  if (await folder.count()) await folder.first().click();
  await page.mouse.move(1, 1);
  await still(page);
  await page.screenshot({ path: `${out}/folders-1280-dark-en-open.png` });
  await context.close();
});

test("Today, 390 and 1280", async ({ browser }) => {
  for (const [width, height, touch] of [
    [390, 844, true],
    [1280, 900, false],
  ] as const) {
    const { context, page } = await open(browser, width, height, touch);
    await page.goto("/?state=goals-mid&algorithms=1&lang=en&theme=dark#/today");
    await expect(page.locator('main[data-part="today"]')).toBeVisible();
    await still(page);
    await page.screenshot({
      path: `${out}/today-${width}-dark-en.png`,
      fullPage: true,
    });
    await context.close();
  }
});

test("Patterns on Progress, 390", async ({ browser }) => {
  const { context, page } = await open(browser, 390, 844, true);
  await page.goto("/?state=progress-coach&lang=en&theme=dark#/progress");
  const coach = page.locator('[data-part="progress-coach"]');
  await expect(coach.locator("h2")).toBeVisible();
  await coach.scrollIntoViewIfNeeded();
  await still(page);
  await coach.screenshot({ path: `${out}/coach-390-dark-en.png` });
  await action(page, "coach-more").tap();
  await still(page);
  await coach.screenshot({ path: `${out}/coach-390-dark-en-all.png` });
  await context.close();
});

test("Settings › Account, 390 and 1280", async ({ browser }) => {
  for (const [width, height, touch] of [
    [390, 844, true],
    [1280, 800, false],
  ] as const) {
    const { context, page } = await open(browser, width, height, touch);
    await page.goto("/?state=settings&lang=en&theme=dark#/settings/account");
    await expect(page.locator('main[data-screen="account"]')).toBeVisible();
    await page.mouse.move(1, 1);
    await still(page);
    await page.screenshot({
      path: `${out}/settings-account-${width}-dark-en.png`,
    });
    await context.close();
  }
});

test("Settings and Progress, the way back to the timer, 390", async ({
  browser,
}) => {
  const { context, page } = await open(browser, 390, 844, true);
  for (const [hash, file] of [
    ["#/settings", "settings"],
    ["#/progress", "progress"],
  ] as const) {
    await page.goto(`/?state=settings&lang=en&theme=dark${hash}`);
    await expect(page.locator('main [data-look="back"]').first()).toBeVisible();
    await still(page);
    await page.screenshot({ path: `${out}/${file}-390-dark-en.png` });
  }
  await context.close();
});

test("the average window from a solve, 390 and 1280", async ({ browser }) => {
  for (const [width, height, touch] of [
    [390, 844, true],
    [1280, 800, false],
  ] as const) {
    const { context, page } = await open(browser, width, height, touch);
    await page.goto("/?state=stat-picker&lang=en&theme=dark");
    await expect(page.locator("li[data-solve-id]").first()).toBeVisible();
    const show = page
      .locator('li[data-solve-id] [data-action="solve-show"]')
      .first();
    if (touch) await show.tap();
    else await show.click();
    const solve = page.locator('dialog[data-part="solve-window"]');
    await expect(solve).toBeVisible();
    await still(page);
    await solve
      .locator('[data-action="solve-average"][data-slot="ao12"]')
      .click();
    const average = page.locator('dialog[data-part="average-window"]');
    await expect(average.locator('[data-look="back"]')).toBeVisible();
    await page.mouse.move(1, 1);
    await still(page);
    await page.screenshot({
      path: `${out}/average-from-solve-${width}-dark-en.png`,
    });
    await context.close();
  }
});

test("the reconstruction's way back, 1280", async ({ browser }) => {
  const { context, page } = await open(browser, 1280, 800, false);
  await page.goto("/?state=stat-picker&lang=en&theme=dark");
  await expect(page.locator("li[data-solve-id]").first()).toBeVisible();
  await page
    .locator('li[data-solve-id] [data-action="solve-show"]')
    .first()
    .click();
  const solve = page.locator('dialog[data-part="solve-window"]');
  await expect(solve).toBeVisible();
  const recon = solve.locator('[data-action="recon-open"]');
  if (await recon.count()) {
    await recon.first().click();
    await expect(action(page, "recon-back")).toBeVisible();
    await page.mouse.move(1, 1);
    await still(page);
    await page.screenshot({ path: `${out}/recon-1280-dark-en.png` });
  }
  await context.close();
});
