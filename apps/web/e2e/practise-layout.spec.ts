import type { Locator, Page } from "@playwright/test";
import { attempt } from "./drill-attempt";
import { expect, test } from "./fixtures";
import { letGo, sessionButton, tapNewestSolve } from "./helpers";

// From a mistake to practice (DESIGN.md section 8, *The solve window*): a mark with an
// exercise puts it in the mark's list, under the names; for F2L the case named with
// `Which case?` comes first. The way back (the trainer's own, or the browser's Back)
// is the same solve's window where it stood, and nothing of the exercise is in the solve.
// The seed: the newest solve marked F2L, F2L 5 and F2L 27 being learnt (front right).
const url = "/?state=goals-marks&now=2026-12-10T18:00&algorithms=1";

const solveWindow = (page: Page) =>
  page.locator('dialog[data-part="solve-window"]');
const practise = (page: Page) =>
  solveWindow(page).locator('[data-action="solve-practise"]');
const markPlate = (page: Page) =>
  solveWindow(page).locator('[data-action="solve-mark"]');
/** The mark's list, opened from its plate. */
async function markMenu(page: Page) {
  await markPlate(page).click();
  const menu = solveWindow(page).locator('[data-part="pop-menu"]');
  await expect(menu).toBeVisible();
  return menu;
}
// On a short phone the whole sheet scrolls as one, so the box is what scrolls there.
const body = (page: Page) =>
  solveWindow(page).locator('[data-part="solve-window-box"]');

async function settled(window: Locator) {
  await window.evaluate((element) =>
    Promise.all(
      element
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}

async function openNewest(page: Page) {
  await page.goto(url);
  await expect(sessionButton(page)).toBeEnabled();
  if (await page.locator("main[data-touch-phone]").count())
    await tapNewestSolve(page);
  else
    await page
      .locator(
        'main > [data-part="file"] li[data-newest] [data-action="solve-show"]',
      )
      .press("Enter");
  await expect(solveWindow(page)).toBeVisible();
  await settled(solveWindow(page));
}

test.describe("a computer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a marked step opens its exercise from the mark's list; Back is the same window, the solve untouched", async ({
    page,
  }) => {
    await openNewest(page);
    const window = solveWindow(page);
    const label = await window.getAttribute("aria-label");
    let menu = await markMenu(page);
    await expect(practise(page)).toHaveText("Practise F2L");
    // Under the names, after a hairline; nothing primary in the window.
    await expect(
      menu.locator(
        '[data-part="pop-menu-rule"] ~ [data-action="solve-practise"]',
      ),
    ).toHaveCount(1);
    await expect(window.locator('[data-look="primary"]')).toHaveCount(0);
    // A lockup has no exercise of its own.
    await menu.locator('[data-action="mark-lockup"]').click();
    menu = await markMenu(page);
    await expect(practise(page)).toHaveCount(0);
    await menu.locator('[data-action="mark-cross"]').click();
    menu = await markMenu(page);
    await expect(practise(page)).toHaveText("Practise cross");
    await practise(page).click();
    await expect(page).toHaveURL(/#\/trainers\/cross\/practice/);
    await expect(window).toHaveCount(0);
    // Its way back names the solve it came from.
    await expect(page.locator('[data-action="train-close"]')).toHaveText(
      (label ?? "").split(",")[0] ?? "",
    );
    await page.goBack();
    await expect(window).toBeVisible();
    await expect(window).toHaveAttribute("aria-label", label ?? "");
    await expect(markPlate(page)).toHaveText("Cross");
    await expect(
      window.locator('[data-part="solve-window-comment"] textarea'),
    ).toHaveValue("");
    // Escape still closes it to the timer, once.
    await page.keyboard.press("Escape");
    await expect(window).toHaveCount(0);
    await expect(page).not.toHaveURL(/#\/trainers/);
  });

  // The window's own entry is stepped off the history a moment after it closes, and a busy
  // phone takes that step late: what was opened meanwhile went with it.
  test("what is opened while a closed window's step back is on its way stays open", async ({
    page,
  }) => {
    // Every step waits until the check lets it go.
    await page.addInitScript(() => {
      const go = History.prototype.go;
      const steps: (() => void)[] = [];
      Object.assign(window, { steps });
      History.prototype.go = function (this: History, by?: number) {
        steps.push(() => go.call(this, by));
      };
    });
    const asked = () =>
      page.evaluate(
        () => (window as unknown as { steps: unknown[] }).steps.length,
      );
    /** The one step on its way lands. */
    const land = () =>
      page.evaluate(
        () =>
          new Promise<void>((done) => {
            addEventListener("popstate", () => done(), { once: true });
            (window as unknown as { steps: (() => void)[] }).steps.shift()?.();
          }),
      );
    await openNewest(page);
    const window = solveWindow(page);
    const exercise = page.locator('[data-action="train-close"]');
    const back = async () => {
      await page.goBack();
      await expect(exercise).toHaveCount(0);
      await expect(page).not.toHaveURL(/#\/t/);
    };
    // The exercise of the solve in the window, once the window has its own entry.
    await expect
      .poll(() => page.evaluate(() => history.state?.cubehausWindows))
      .toBe(1);
    await markMenu(page);
    await practise(page).click();
    // Opened sooner than the window's entry is stepped off, the exercise leaves that entry
    // under it and there is nothing to land; a step asked for all the same would show by
    // the time the window's entries have settled.
    await expect
      .poll(async () => (await asked()) === 1 || (await exercise.isVisible()))
      .toBe(true);
    await page.waitForTimeout(200);
    if ((await asked()) > 0) await land();
    await expect(exercise).toBeVisible();
    await expect(page).toHaveURL(/#\/trainers\/f2l\/practice$/);
    await back();
    await expect(window).toBeVisible();
    await settled(window);
    // A link of the timer, and a key that opens a screen, as soon as the window has gone.
    for (const [open, to] of [
      [() => page.locator('[data-action="trainers"]').click(), /#\/trainers$/],
      [() => page.keyboard.press("t"), /#\/progress$/],
    ] as const) {
      await expect
        .poll(() => page.evaluate(() => history.state?.cubehausWindows))
        .toBe(1);
      await page.keyboard.press("Escape");
      await expect(window).toHaveCount(0);
      await expect.poll(asked).toBe(1);
      await open();
      await land();
      await expect(page).toHaveURL(to);
      await page.goBack();
      await expect(page).not.toHaveURL(/#\/(trainers|progress)/);
      // Seen again, not only there: a line still covered takes no key.
      await expect(sessionButton(page)).toBeVisible();
      await expect(page.locator("main[data-phase] > h1")).toHaveCount(1);
      await page
        .locator(
          'main > [data-part="file"] li[data-newest] [data-action="solve-show"]',
        )
        .press("Enter");
      await expect(window).toBeVisible();
      await settled(window);
    }
  });

  test("Escape from the exercise is the window again; going on to another screen forgets the solve", async ({
    page,
  }) => {
    await openNewest(page);
    const window = solveWindow(page);
    const label = await window.getAttribute("aria-label");
    await markMenu(page);
    await practise(page).click();
    await expect(page).toHaveURL(/#\/trainers\/f2l\/practice$/);
    await expect(page.locator('[data-action="train-close"]')).toBeVisible();
    await letGo(page);
    await page.keyboard.press("Escape");
    await expect(window).toBeVisible();
    await expect(window).toHaveAttribute("aria-label", label ?? "");
    // On to another trainer: its way back is the timer's, and the timer comes back alone.
    await markMenu(page);
    await practise(page).click();
    await expect(page).toHaveURL(/#\/trainers\/f2l\/practice$/);
    await page.evaluate(() => {
      location.hash = "#/trainers/pll/practice/attack";
    });
    await expect(page).toHaveURL(/#\/trainers\/pll\//);
    const close = page.locator('[data-action="train-close"]');
    await expect(close).toHaveText("Timer");
    await close.click();
    await expect(page).not.toHaveURL(/#\/trainers/);
    await expect(sessionButton(page)).toBeEnabled();
    await expect(window).toHaveCount(0);
    // On to Settings and back to the timer from there: no window either.
    await page
      .locator(
        'main > [data-part="file"] li[data-newest] [data-action="solve-show"]',
      )
      .press("Enter");
    await settled(window);
    await markMenu(page);
    await practise(page).click();
    await expect(page).toHaveURL(/#\/trainers\/f2l\/practice$/);
    await page.evaluate(() => {
      location.hash = "#/settings";
    });
    await expect(page).toHaveURL(/#\/settings/);
    await page.goBack();
    await page.goBack();
    await expect(page).not.toHaveURL(/#\/(trainers|settings)/);
    await expect(sessionButton(page)).toBeEnabled();
    await expect(window).toHaveCount(0);
  });
});

test.describe("a phone", () => {
  test.use({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
    isMobile: true,
  });

  test("five repeats of the marked case return to the same solve and scroll position", async ({
    page,
  }) => {
    await openNewest(page);
    const window = solveWindow(page);
    const label = await window.getAttribute("aria-label");
    await body(page).evaluate((element) => {
      element.scrollTop = 60;
    });
    await markMenu(page);
    // Wherever it stands as it is left (the slimmer window may not scroll at all), it
    // comes back there. Read once the menu is open: the click on the mark's plate scrolls
    // the plate into view first, and with the solve's advice above it (aw-46) the plate
    // stands below the fold at 60.
    const at = await body(page).evaluate((element) => element.scrollTop);
    await window.locator('[data-action="mark-case"]').click();
    const cases = page.locator('dialog[data-part="f2l-cases"]');
    await expect(cases).toBeVisible();
    await expect(cases.locator('[data-action="dialog-close"]')).toHaveText(
      (label ?? "").split(",")[0] ?? "",
    );
    await cases
      .locator('[data-part="f2l-cases-slot"] [data-value="fl"]')
      .click();
    const third = cases
      .locator('[data-action="f2l-case"]')
      .filter({ hasText: /^F2L 3$/ });
    const caseId = await third.evaluate(
      (button) => button.closest("li")?.getAttribute("data-case-id") ?? "",
    );
    await third.click();
    await expect(cases).toHaveCount(0);
    await expect(window).toHaveAttribute("aria-label", label ?? "");
    await expect
      .poll(() => body(page).evaluate((element) => element.scrollTop))
      .toBe(at);
    await markMenu(page);
    await expect(practise(page)).toHaveText("Practise F2L 3");
    await practise(page).click();
    await expect(page).toHaveURL(/#\/trainers\/f2l-left\/practice$/);
    await expect(page.locator('[data-part="train-drill"]')).toHaveAttribute(
      "data-case-id",
      caseId,
    );
    for (let i = 1; i <= 5; i++) {
      await expect(page.locator('[data-part="train-drill"]')).toHaveAttribute(
        "data-case-id",
        caseId,
      );
      await attempt(page);
      await expect(page.locator('[data-part="train-only"]')).toContainText(
        `${i} / 5`,
      );
      await page.locator('[data-action="train-next"]').click();
    }

    await expect(window).toBeVisible();
    await expect(window).toHaveAttribute("aria-label", label ?? "");
    await expect
      .poll(() => body(page).evaluate((element) => element.scrollTop))
      .toBe(at);
    // Back on the timer, the address is the timer's: the trainer was a step back.
    await expect(page).not.toHaveURL(/#\/trainers/);
  });
});
