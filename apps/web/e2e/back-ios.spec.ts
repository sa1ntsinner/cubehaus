import type { Browser, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, tourSeen } from "./helpers";

// The way back (DESIGN.md section 17c, *The way back*): one control on every screen, and
// the system's Back, the browser's swipe, the way back and a swipe from the left edge all
// lead to the same place, one level up. Named `-ios` so WebKit runs it too.

const url = "/?state=session&algorithms=1&lang=en";

async function phone(browser: Browser, owns = false) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await tourSeen(context);
  // A Home Screen web app owns its left edge, as the iPhone app does (main.tsx).
  if (owns)
    await context.addInitScript(() =>
      Object.defineProperty(navigator, "standalone", { value: true }),
    );
  const page = await context.newPage();
  await page.goto(url);
  await expect(action(page, "session-switch")).toBeEnabled();
  return { context, page };
}

const go = (page: Page, hash: string) =>
  page.evaluate((to) => {
    location.hash = to;
  }, hash);

const caseView = (page: Page) =>
  page.locator('[data-part="train-learn"][data-open]');
const cases = (page: Page) => page.locator('[data-part="train-cases"]');
const onTimer = (page: Page) =>
  expect(page.locator('main[data-part="train"]')).toHaveCount(0);

async function openCase(page: Page, name = "Ga") {
  await page
    .locator(
      '[data-part="train-case-list"] li button[aria-label="' + name + '"]',
    )
    .click();
  await expect(caseView(page)).toBeVisible();
}

/** A finger from the left edge across half the screen, as touch events. */
async function edgeSwipe(page: Page) {
  await page.waitForFunction(() => !document.documentElement.dataset.nav);
  await page.evaluate(async () => {
    const target =
      document.elementFromPoint(8, 400) ??
      document.querySelector('[data-part="screen-layer"] main');
    if (!target) throw new Error("nothing under the edge");
    const touch = (x: number) =>
      new Touch({ identifier: 7, target, clientX: x, clientY: 400 });
    const fire = (type: string, x: number) => {
      const at = touch(x);
      target.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches: type === "touchend" ? [] : [at],
          changedTouches: [at],
        }),
      );
    };
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    fire("touchstart", 8);
    for (let x = 30; x <= 330; x += 30) {
      await wait(12);
      fire("touchmove", x);
    }
    fire("touchend", 330);
  });
}

test("a case on a phone is a level: one way back, and Back comes to the list", async ({
  browser,
}) => {
  const { context, page } = await phone(browser);
  await go(page, "#/train/pll/learn");
  await openCase(page);
  // One way back at the top, to the list; the timer's is the list's.
  const backs = page.locator('main [data-look="back"]:visible');
  await expect(backs).toHaveCount(1);
  await expect(backs).toHaveText("Cases");
  // The system's Back closes the case and stays in Algorithms.
  await page.goBack();
  await expect(caseView(page)).toHaveCount(0);
  await expect(cases(page)).toBeVisible();
  await expect(page.locator('main [data-look="back"]:visible')).toHaveText(
    "Timer",
  );
  // The way back from a case, then the system's Back: no copy of the list in between.
  await openCase(page);
  await backs.click();
  await expect(caseView(page)).toHaveCount(0);
  await page.goBack();
  await onTimer(page);
  await context.close();
});

test("tabs of one screen are not steps of the history", async ({ browser }) => {
  const { context, page } = await phone(browser);
  await go(page, "#/train/pll/learn");
  await expect(cases(page)).toBeVisible();
  await page.locator('[data-action="train-set"][data-set="oll"]').click();
  await expect(page).toHaveURL(/#\/train\/oll\/learn$/);
  await action(page, "train-mode").filter({ hasText: "Drill" }).click();
  await expect(page).toHaveURL(/#\/train\/oll\/drill$/);
  // Back leaves Algorithms in one step, as its way back does.
  await page.goBack();
  await onTimer(page);
  await go(page, "#/trainers/pll/learn");
  await page.locator('[data-action="trainer"][data-trainer="oll"]').click();
  await expect(page).toHaveURL(/#\/trainers\/oll\//);
  await page.goBack();
  await expect(page.locator("main[data-trainers]")).toHaveCount(0);
  await context.close();
});

test("a nested screen opened from the timer goes back to its parent", async ({
  browser,
}) => {
  const { context, page } = await phone(browser);
  await go(page, "#/settings/account");
  const back = page.locator('main[data-screen="account"] [data-look="back"]');
  await expect(back).toHaveText("Settings");
  await page.goBack();
  await expect(page).toHaveURL(/#\/settings$/);
  await page.goBack();
  await expect(page.locator('main[data-part="settings"]')).toHaveCount(0);
  // The way back does the same, and the timer's after it.
  await go(page, "#/settings/account");
  await back.click();
  await expect(page).toHaveURL(/#\/settings$/);
  await action(page, "settings-close").click();
  await expect(page.locator('main[data-part="settings"]')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('main[data-part="settings"]')).toHaveCount(0);
  await context.close();
});

test("a swipe from the left edge goes where the way back goes", async ({
  browser,
}) => {
  const { context, page } = await phone(browser, true);
  test.skip(
    !(await page.evaluate(() => {
      try {
        return Boolean(new Touch({ identifier: 1, target: document.body }));
      } catch {
        return false;
      }
    })),
    "no touch events to send in this browser",
  );
  await go(page, "#/train/pll/learn");
  await openCase(page);
  // From the case: the list, not the timer.
  await edgeSwipe(page);
  await expect(caseView(page)).toHaveCount(0);
  await expect(cases(page)).toBeVisible();
  await page.waitForFunction(() => !document.documentElement.dataset.nav);
  await expect(page.locator('[data-part="screen-layer"]')).not.toHaveAttribute(
    "style",
    /translate/,
  );
  // From the list: the timer.
  await edgeSwipe(page);
  await onTimer(page);
  // From Settings › Account: Settings.
  await go(page, "#/settings/account");
  await expect(page.locator('main[data-screen="account"]')).toBeVisible();
  await edgeSwipe(page);
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(page.locator('main[data-part="settings"]')).toBeVisible();
  await context.close();
});
