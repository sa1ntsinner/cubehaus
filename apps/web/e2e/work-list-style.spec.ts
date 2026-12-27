import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** How the timer's own parts are set, as the page has them. */
const own = (page: Page) =>
  page.evaluate(() =>
    ['output[data-part="time"]', '[data-part="stats"]'].map((part) => {
      const element = document.querySelector(`main > ${part}`);
      const { translate, transition } = getComputedStyle(element as Element);
      return { part, translate, transition };
    }),
  );

test("the list of all solves, once loaded, leaves the timer's own styles as they were", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(/\/assets\/SolveHistory-[^/]*\.css$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/?state=stopped");
  await expect(page.locator('main > [data-part="stats"]')).toBeVisible();
  await page.waitForTimeout(500);
  const before = await own(page);
  release();
  await page.locator('[data-action="solves-history"]').first().press("Enter");
  const list = page.locator('dialog[data-part="solve-history"]');
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await page.waitForTimeout(700);
  expect(await own(page)).toEqual(before);
});
