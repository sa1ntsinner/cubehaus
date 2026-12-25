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
  // The key the button names itself: with a slot already solved its key does nothing.
  const key = await open.first().getAttribute("aria-keyshortcuts");
  await page.keyboard.press(key ?? "");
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
  await expect(page.locator('[data-action="tr-exercise"]')).toHaveAttribute(
    "data-exercise",
    "xcross",
  );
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
  const search = sheet.getByRole("searchbox");
  const count = sheet.locator('[data-part="case-picker-count"]');
  const previous = await count.textContent();
  await search.fill("F2L 12");
  await expect(sheet.locator('[data-part="pair-row"]')).toHaveCount(1);
  await expect(
    sheet.locator('[data-part="pair-row"] [data-action="pick-case"]'),
  ).toHaveCount(4);
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(count).toHaveText(previous ?? "");
  const wv = sheet.locator('[data-action="pick-group"][data-group="wv"]');
  await expect(wv).toHaveAttribute("aria-pressed", "false");
  await wv.click();
  await expect(wv).toHaveAttribute("aria-pressed", "true");
  const basic = sheet.locator('[data-action="pick-group"][data-group="basic"]');
  await expect(basic).toHaveText("F2L");
  await sheet.locator('[data-action="pick-show"][data-group="basic"]').click();
  const rows = sheet.locator('[data-part="pair-row"]');
  await expect(rows).toHaveCount(41);
  const row = rows.nth(12);
  await expect(row.locator('[data-action="pick-case"]')).toHaveText([
    "FL",
    "FR",
    "BL",
    "BR",
  ]);
  await row.locator('[data-action="pick-pair"]').click();
  await expect(basic).toHaveAttribute("aria-pressed", "mixed");
  await row.locator('[data-action="pick-case"]').first().click();
  await expect(row.locator('[aria-pressed="true"]')).toHaveCount(1);
  await expect(row.locator('[data-action="pick-pair"]')).toHaveAttribute(
    "aria-pressed",
    "mixed",
  );
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(plate).toBeFocused();
  await expect(plate).toContainText(/· \d+$/);
  // Kept: a reload opens the same choice.
  await page.reload();
  await expect(page.locator('[data-action="tr-cases"]')).toContainText(
    /· \d+$/,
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
  const setup = page.locator('[data-action="tr-setup"]');
  const hand = page.locator('[data-action="tr-hand"]');
  await expect(setup).toBeVisible({ timeout: 20_000 });
  await setup.click();
  await expect(hand).toHaveAttribute("data-hand", "two");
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
  await setup.click();
  await expect(hand).toHaveAttribute("data-hand", "oh-right");
});

test("clear starts empty, and Only this case saves just its four cards", async ({
  page,
}) => {
  await page.goto("/#/trainers/f2l/practice/cases");
  const plate = page.locator('[data-action="tr-cases"]');
  const dialog = page.locator('[data-part="case-picker"]');
  const expand = dialog.locator(
    '[data-action="pick-show"][data-group="basic"]',
  );
  await plate.click();
  await expand.click();
  await dialog.locator('[data-action="pick-none"]').click();
  await expect(
    dialog.locator('[data-action="pick-case"][aria-pressed="true"]'),
  ).toHaveCount(0);
  const number = dialog.locator('[data-part="pair-row"]').nth(22);
  await number.locator('[data-action="pick-case"]').last().click();
  await expect(
    dialog.locator('[data-action="pick-case"][aria-pressed="true"]'),
  ).toHaveCount(1);
  await number.locator('[data-action="pick-only"]').click();
  await expect(dialog).toHaveCount(0);
  await expect(plate).toHaveText(/^Cases · 4$/);
  await page.reload();
  await plate.click();
  await expand.click();
  await expect(
    number.locator('[data-action="pick-case"][aria-pressed="true"]'),
  ).toHaveCount(4);
  await dialog.locator('[data-action="pick-none"]').click();
  await page.keyboard.press("Escape");
  await expect(plate).toHaveText(/^Cases · 4$/);
});
