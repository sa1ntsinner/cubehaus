import { expect, test } from "./fixtures";
import { action } from "./helpers";

// The page of weak spots an older build had, and the worst cases of every set before it,
// are gone: nothing names a weakness without its numbers (learn/slow.ts). Their addresses
// are Practice's first screen.
for (const old of ["#/weak", "#/trainers/worst", "#/trainers/mistakes"])
  test(`${old} is Practice's first screen`, async ({ page }) => {
    await page.goto(`/?state=weak-full&algorithms=1&lang=en${old}`);
    await expect(page).toHaveURL(/#\/trainers$/);
    await expect(page.locator('main[data-part="practice"]')).toBeVisible();
    await expect(page.locator('main[data-part="weak"]')).toHaveCount(0);
  });

test("nothing leads to weak spots: not Today, not Find, not the list of commands", async ({
  page,
}) => {
  await page.goto(
    "/?state=goals-marks&now=2026-12-13T18:00&algorithms=1#/today",
  );
  await expect(page.locator('[data-part="today"]').first()).toBeVisible();
  await expect(page.locator('a[href*="weak"]')).toHaveCount(0);
  await page.goto("/?state=weak-full&algorithms=1&lang=en#/trainers/all");
  const field = page.locator(
    'input[data-part="everything-field"], [data-part="everything-field"] input',
  );
  for (const word of ["weak", "worst"]) {
    await field.fill(word);
    await expect(page.locator('main[data-part="everything"]')).toContainText(
      "Nothing by that name",
    );
  }
  await page.goto("/?state=weak-full&algorithms=1&lang=en#/");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(
    action(page, "palette-input").or(page.locator("dialog[open] input")),
  ).toBeVisible();
  await page.keyboard.type("weak");
  await expect(page.locator("dialog[open]")).not.toContainText(/weak spots/i);
});
