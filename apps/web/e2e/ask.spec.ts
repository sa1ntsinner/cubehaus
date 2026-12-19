import { expect, test } from "./fixtures";

test("Progress shows local patterns without provider controls", async ({
  page,
}) => {
  await page.goto("/?state=progress-coach#/progress");
  await page.locator('[data-action="progress-details"]').click();
  await expect(page.locator('[data-part="progress-coach"]')).toBeVisible();
  await expect(
    page.locator(
      '[data-part="progress-ask"], [data-action="ask-setup"], [data-part="ask-fields"]',
    ),
  ).toHaveCount(0);
});
