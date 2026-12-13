import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { sessionButton } from "./helpers";

// From a mistake to practice (DESIGN.md section 8, *The solve window*): a mark with an
// exercise puts a quiet plate beside Solve again that opens it; for F2L the case named
// with `Which case?` comes first. The way back (the trainer's own, or the browser's Back)
// is the same solve's window where it stood, and nothing of the exercise is in the solve.
// The seed: the newest solve marked F2L, F2L 5 and F2L 27 in Mine (front right).
const url = "/?state=goals-marks&now=2026-12-10T18:00&algorithms=1";

const solveWindow = (page: Page) =>
  page.locator('dialog[data-part="solve-window"]');
const practise = (page: Page) =>
  solveWindow(page).locator('[data-action="solve-practise"]');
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
  await page
    .locator(
      'main > [data-part="file"] li[data-newest] [data-action="solve-show"]',
    )
    .click();
  await expect(solveWindow(page)).toBeVisible();
  await settled(solveWindow(page));
}

test.describe("a computer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a marked step opens its exercise beside Solve again; Back is the same window, the solve untouched", async ({
    page,
  }) => {
    await openNewest(page);
    const window = solveWindow(page);
    const label = await window.getAttribute("aria-label");
    const row = window.locator('[data-part="solve-marks"]');
    await expect(practise(page)).toHaveText("Practise F2L");
    // Beside Solve again, as quiet as it: no second primary in the window.
    await expect(
      window.locator(
        '[data-action="solve-repeat"] + [data-action="solve-practise"]',
      ),
    ).toHaveCount(1);
    // A compact plate, as Copy: Solve again stays the one full plate.
    await expect(practise(page)).toHaveAttribute("data-size", "compact");
    await expect(window.locator('[data-look="primary"]')).toHaveCount(0);
    // A lockup has no exercise of its own.
    await row.locator('[data-action="mark-lockup"]').click();
    await expect(practise(page)).toHaveCount(0);
    await row.locator('[data-action="mark-cross"]').click();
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
    await expect(row.locator('[data-action="mark-cross"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(
      window.locator('[data-part="solve-window-comment"] textarea'),
    ).toHaveValue("");
    // Escape still closes it to the timer, once.
    await page.keyboard.press("Escape");
    await expect(window).toHaveCount(0);
    await expect(page).not.toHaveURL(/#\/trainers/);
  });

  test("Escape from the exercise is the window again; going on to another screen forgets the solve", async ({
    page,
  }) => {
    await openNewest(page);
    const window = solveWindow(page);
    const label = await window.getAttribute("aria-label");
    await practise(page).click();
    await expect(page).toHaveURL(/#\/trainers\/f2l\/practice$/);
    await page.locator("h1").click();
    await page.keyboard.press("Escape");
    await expect(window).toBeVisible();
    await expect(window).toHaveAttribute("aria-label", label ?? "");
    // On to another trainer: its way back is the timer's, and the timer comes back alone.
    await practise(page).click();
    await expect(page).toHaveURL(/#\/trainers\/f2l\/practice$/);
    await page
      .locator('[data-part="trainer-tabs"] a', { hasText: "PLL" })
      .click();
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
      .click();
    await settled(window);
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

  test("the case named with Which case? comes first, and the way back is the window where it stood", async ({
    page,
  }) => {
    await openNewest(page);
    const window = solveWindow(page);
    const label = await window.getAttribute("aria-label");
    // Solve again and the exercise share the first line of the actions in halves.
    const again = await window
      .locator('[data-action="solve-repeat"]')
      .boundingBox();
    const plate = await practise(page).boundingBox();
    expect(
      again &&
        plate &&
        Math.abs(again.y + again.height / 2 - (plate.y + plate.height / 2)),
    ).toBeLessThan(1);
    expect(again && plate && Math.abs(again.width - plate.width)).toBeLessThan(
      2,
    );
    await body(page).evaluate((element) => {
      element.scrollTop = 60;
    });
    const at = await body(page).evaluate((element) => element.scrollTop);
    expect(at).toBeGreaterThan(0);
    await window.locator('[data-action="mark-case"]').click();
    const cases = page.locator('dialog[data-part="f2l-cases"]');
    await expect(cases).toBeVisible();
    await expect(cases.locator('[data-action="dialog-close"]')).toHaveText(
      (label ?? "").split(",")[0] ?? "",
    );
    await cases
      .locator('[data-part="f2l-cases-slot"] [data-value="fl"]')
      .click();
    const third = cases.locator('[data-action="f2l-case"][data-index="2"]');
    const caseId = await third.evaluate(
      (button) => button.closest("li")?.getAttribute("data-case-id") ?? "",
    );
    await third.click();
    await expect(cases).toHaveCount(0);
    await expect(window).toHaveAttribute("aria-label", label ?? "");
    await expect
      .poll(() => body(page).evaluate((element) => element.scrollTop))
      .toBe(at);
    await expect(practise(page)).toHaveText("Practise F2L 3");
    // A press where it stands: the driver's own click would scroll the sheet first.
    await practise(page).evaluate((button: HTMLElement) => button.click());
    await expect(page).toHaveURL(/#\/trainers\/f2l-left\/practice$/);
    await expect(page.locator('[data-part="train-drill"]')).toHaveAttribute(
      "data-case-id",
      caseId,
    );
    await page.locator('[data-action="train-close"]').click();
    await expect(window).toBeVisible();
    await expect(window).toHaveAttribute("aria-label", label ?? "");
    await expect
      .poll(() => body(page).evaluate((element) => element.scrollTop))
      .toBe(at);
    // Back on the timer, the address is the timer's: the trainer was a step back.
    await expect(page).not.toHaveURL(/#\/trainers/);
  });
});
