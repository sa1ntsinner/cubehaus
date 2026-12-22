import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, chooseExercise, openSet, tourSeen } from "./helpers";

// The way back (DESIGN.md section 17c, *The way back*): one control on every screen, and
// the system's Back, the browser's swipe, the way back and a swipe from the left edge all
// lead to the same place, one level up. Named `-ios` so WebKit runs it too.

const url = "/?state=session&algorithms=1&lang=en";

// Closed after each test, one skipped or failed half way too. A phone left open stays in
// the browser every later test shares, and each of those has WebKit film it once more: some
// 150 tests on, that browser took tens of seconds to open the pairing page (pad-ios).
let opened: BrowserContext | undefined;
test.afterEach(async () => {
  await opened?.close();
  opened = undefined;
});

async function phone(browser: Browser, owns = false) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  opened = context;
  await tourSeen(context);
  // A Home Screen web app owns its left edge, as the iPhone app does (main.tsx).
  if (owns)
    await context.addInitScript(() =>
      Object.defineProperty(navigator, "standalone", { value: true }),
    );
  const page = await context.newPage();
  await page.goto(url);
  await expect(action(page, "session-switch")).toBeEnabled();
  return page;
}

const go = (page: Page, hash: string) =>
  page.evaluate((to) => {
    location.hash = to;
  }, hash);

const caseView = (page: Page) =>
  page.locator('[data-part="train-learn"][data-open]');
const cases = (page: Page) => page.locator('[data-part="train-cases"]');
const onTimer = (page: Page) =>
  expect(page.locator('[data-part="screen-layer"] main')).toHaveCount(0);

const onPractice = (page: Page) =>
  expect(page.locator('main [data-part="practice-exercises"]')).toBeVisible();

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
  const page = await phone(browser);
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
    "Practice",
  );
  // The way back from a case, then the system's Back: no copy of the list in between.
  await openCase(page);
  await backs.click();
  await expect(caseView(page)).toHaveCount(0);
  await page.goBack();
  await onPractice(page);
});

// Practice, a list, a case, its drill: four steps down and four back, whichever way back
// is taken (owner, 2026-12-22: "When you swipe back, I would like to return to the cases,
// not to the timer").
const drilling = (page: Page) =>
  page.locator('main[data-part="train"][data-mode="drill"]');
const WAYS = {
  "the browser's Back": (page: Page) => page.goBack().then(() => {}),
  "the way back": (page: Page) =>
    page.locator('main [data-look="back"]:visible').tap(),
  Escape: (page: Page) => page.keyboard.press("Escape"),
  "the left edge": edgeSwipe,
};
for (const [name, back] of Object.entries(WAYS))
  for (const start of ["the timer", "a link to the drill", "Practice"])
    test(`each step back through a drilled case is one level: ${name}, from ${start}`, async ({
      browser,
      browserName,
    }) => {
      test.skip(
        back === edgeSwipe && browserName === "webkit",
        "this WebKit builds no Touch by hand; real drags are checked in the simulator",
      );
      const page = await phone(browser, true);
      if (start === "a link to the drill") {
        await page.goto("about:blank");
        await page.goto(`${url}#/train/f2l/learn`);
        const id = await page
          .locator('[data-part="train-case-list"] > li')
          .nth(20)
          .getAttribute("data-case-id");
        await page.goto("about:blank");
        await page.goto(`${url}#/train/f2l/drill/c/${id}`);
      } else {
        if (start === "Practice") {
          await go(page, "#/trainers");
          await page
            .locator('main[data-part="practice-home"] a[href="#/train"]')
            .tap();
          await openSet(page, "f2l");
        } else await go(page, "#/train/f2l/learn");
        await page
          .locator('[data-part="train-case-list"] > li')
          .nth(20)
          .locator("button")
          .first()
          .tap();
        await action(page, "train-drill-case").tap();
      }
      await expect(drilling(page)).toBeVisible();
      await back(page);
      await expect(caseView(page)).toBeVisible();
      const id = await page
        .locator('[data-part="train-case"]')
        .getAttribute("data-case-id");
      await back(page);
      await expect(caseView(page)).toHaveCount(0);
      await expect(cases(page)).toBeVisible();
      await expect(
        page.locator(`[data-part="train-case-list"] > [data-case-id="${id}"]`),
      ).toBeInViewport();
      await back(page);
      await onPractice(page);
      if (start === "a link to the drill" && name === "the browser's Back")
        return;
      await back(page);
      await onTimer(page);
    });

test("a link to a case stands on its list, an exercise on Practice", async ({
  browser,
}) => {
  const page = await phone(browser);
  await page.goto("about:blank");
  await page.goto(`${url}#/train/f2l/learn/scdb/3`);
  await expect(caseView(page)).toBeVisible();
  // A reload adds no steps.
  await page.reload();
  await expect(caseView(page)).toBeVisible();
  await page.goBack();
  await expect(caseView(page)).toHaveCount(0);
  await expect(cases(page)).toBeVisible();
  await page.goBack();
  await onPractice(page);
  await go(page, "#/");
  await onTimer(page);
  await go(page, "#/trainers/slow/practice");
  await expect(page.locator('main [data-look="back"]:visible')).toHaveText(
    "Practice",
  );
  await page.goBack();
  await onPractice(page);
  await page.goBack();
  await onTimer(page);
});

test("Practice opened from Today leads back to Today", async ({ browser }) => {
  const page = await phone(browser);
  await go(page, "#/today");
  await expect(page.locator('main[data-part="today"]')).toBeVisible();
  await go(page, "#/train/pll/learn");
  await expect(cases(page)).toBeVisible();
  await page.goBack();
  await onPractice(page);
  await expect(page.locator('main [data-look="back"]:visible')).toHaveText(
    "Today",
  );
  await page.locator('main [data-look="back"]:visible').click();
  await expect(page).toHaveURL(/#\/today$/);
});

test("tabs of one screen are not steps of the history", async ({ browser }) => {
  const page = await phone(browser);
  await go(page, "#/train/pll/learn");
  await expect(cases(page)).toBeVisible();
  await openSet(page, "oll");
  await expect(page).toHaveURL(/#\/train\/oll\/learn$/);
  await action(page, "train-mode").filter({ hasText: "Drill" }).click();
  await expect(page).toHaveURL(/#\/train\/oll\/drill$/);
  // Back leaves Algorithms in one step, as its way back does.
  await page.goBack();
  await onPractice(page);
  await page.goBack();
  await onTimer(page);
  await go(page, "#/trainers/pll/practice/recognise");
  await chooseExercise(page, "attack");
  await expect(page).toHaveURL(/#\/trainers\/pll\/practice\/attack$/);
  await page.goBack();
  await onPractice(page);
  await page.goBack();
  await expect(page.locator("main[data-trainers]")).toHaveCount(0);
});

test("a nested screen opened from the timer goes back to its parent", async ({
  browser,
}) => {
  const page = await phone(browser);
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
});

test("a swipe from the left edge goes where the way back goes", async ({
  browser,
}) => {
  const page = await phone(browser, true);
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
  // From the list: Practice, and from there the timer.
  await edgeSwipe(page);
  await onPractice(page);
  await edgeSwipe(page);
  await onTimer(page);
  // From Settings › Account: Settings.
  await go(page, "#/settings/account");
  await expect(page.locator('main[data-screen="account"]')).toBeVisible();
  await edgeSwipe(page);
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(page.locator('main[data-part="settings"]')).toBeVisible();
});
