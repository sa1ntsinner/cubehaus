import { test as base, expect } from "./fixtures";
import { enableAlgorithms, sessionButton } from "./helpers";

// The F2L trainer's own parts on the algorithm base (DESIGN.md section 14c), one way
// through each, from the keyboard alone.
const test = base.extend({
  page: async ({ page }, use) => {
    await enableAlgorithms(page);
    await use(page);
  },
});

test("Order: a key picks an open pair, the base's order and a verdict follow", async ({
  page,
}) => {
  await expect(sessionButton(page)).toBeEnabled();
  await page.evaluate(() => {
    location.hash = "#/trainers/f2l/practice/first";
  });
  const open = page.locator(
    '[data-part="f2l-slots-map"] > [data-open]:not(:disabled)',
  );
  await expect(open.first()).toBeVisible();
  const slot = await open.first().getAttribute("data-slot");
  const key = String(["FR", "FL", "BR", "BL"].indexOf(slot ?? "") + 1);
  await page.keyboard.press(key);
  await expect(page.locator('[data-part="f2l-verdict"]')).toHaveAttribute(
    "data-verdict",
    /best|near|worse/,
  );
  const rows = page.locator('[data-part="f2l-order"] > li');
  expect(await rows.count()).toBeGreaterThanOrEqual(2);
  await page.keyboard.press("Space");
  await expect(page.locator('[data-part="f2l-verdict"]')).toHaveCount(0);
});

test("Free slots and Keyhole: Space shows the answer and the saving", async ({
  page,
}) => {
  await expect(sessionButton(page)).toBeEnabled();
  for (const part of ["free", "keyhole"]) {
    await page.evaluate((to) => {
      location.hash = to;
    }, `#/trainers/f2l/practice/${part}`);
    await expect(page.locator('[data-action="f2l-show"]')).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.locator('[data-part="f2l-saves"]')).toBeVisible();
    if (part === "keyhole")
      await expect(page.locator('[data-part="f2l-side-by-side"]')).toHaveCount(
        2,
      );
  }
});

test("the tabs are the stages, and the old addresses open their parts", async ({
  page,
}) => {
  await expect(sessionButton(page)).toBeEnabled();
  await page.evaluate(() => {
    location.hash = "#/trainers/xcross/practice";
  });
  await expect(
    page.locator('[data-part="trainer-tabs"] [aria-selected="true"]'),
  ).toHaveAttribute("data-trainer", "cross");
  await expect(
    page.locator('[data-part="tr-stages"] [data-stage="xcross"]'),
  ).toHaveAttribute("aria-checked", "true");
  await page.evaluate(() => {
    location.hash = "#/trainers/f2l-left/practice";
  });
  await expect(
    page.locator('[data-part="trainer-tabs"] [aria-selected="true"]'),
  ).toHaveAttribute("data-trainer", "f2l");
});

test("Cases: slots and last slot sets mixed by the picker, shown and graded from the keys", async ({
  page,
}) => {
  await expect(sessionButton(page)).toBeEnabled();
  await page.evaluate(() => {
    location.hash = "#/trainers/f2l/practice/cases";
  });
  const show = page.locator('[data-action="f2l-show"]');
  await expect(show).toBeVisible({ timeout: 20_000 });
  // The four slots are the first choice; WV joins them in the picker.
  const plate = page.locator('[data-action="tr-cases"]');
  await plate.click();
  const sheet = page.locator('dialog[data-part="case-picker"]');
  await expect(sheet).toBeVisible();
  const wv = sheet.locator('[data-action="pick-group"][data-group="wv"]');
  await expect(wv).toHaveAttribute("aria-pressed", "false");
  await wv.click();
  await expect(wv).toHaveAttribute("aria-pressed", "true");
  await expect(
    sheet.locator('[data-action="pick-group"][data-group="BL"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(plate).toBeFocused();
  await expect(plate).toContainText(/\d+\/\d+/);
  // Kept: a reload opens the same choice.
  await page.reload();
  await expect(page.locator('[data-action="tr-cases"]')).toContainText(
    /\d+\/\d+/,
    { timeout: 20_000 },
  );
  const scramble = page.locator('[data-part="f2l-scramble"]');
  const first = await scramble.textContent();
  await page.locator("body").press("Space");
  await expect(
    page.locator('[data-part="f2l-order"] > li').first(),
  ).toBeVisible();
  await page.keyboard.press("1");
  await expect(page.locator('[data-action="f2l-show"]')).toBeVisible();
  await expect(scramble).not.toHaveText(first ?? "");
});

test("PLL's hand: one hand is its own set, and its old address keeps the hand", async ({
  page,
}) => {
  await expect(sessionButton(page)).toBeEnabled();
  await page.evaluate(() => {
    location.hash = "#/trainers/pll/practice/cube";
  });
  const hand = page.locator('[data-action="tr-hand"]');
  await expect(hand).toHaveAttribute("data-hand", "two", { timeout: 20_000 });
  await hand.click();
  await page
    .locator('[data-part="choice-list"] [role="option"][data-value="oh-left"]')
    .click();
  await expect(page).toHaveURL(/#\/trainers\/oh-pll\/practice$/);
  await expect(
    page.locator('[data-part="trainer-tabs"] [aria-selected="true"]'),
  ).toHaveAttribute("data-trainer", "pll");
  await page.evaluate(() => {
    location.hash = "#/trainers/oh-oll-right/practice";
  });
  await expect(page.locator('[data-action="tr-hand"]')).toHaveAttribute(
    "data-hand",
    "oh-right",
  );
});
