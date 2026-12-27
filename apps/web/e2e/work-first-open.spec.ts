import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

/** The code of the windows asked for from now on. */
function code(page: Page) {
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (/\/assets\/(\w+(Window|History|Facts|Recon\w*))-.*\.js$/.test(pathname))
      asked.push(pathname);
  });
  return asked;
}

test("an average and the list of all solves open the first time without fetching their code", async ({
  page,
}) => {
  await page.goto("/?seed=1000&history=heavy");
  await expect(page.locator('[data-part="file"] li[data-newest]')).toBeVisible({
    timeout: 30_000,
  });
  // Fetched by the page itself once it has nothing else to do.
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          ["AverageWindow", "SolveHistory"].filter((name) =>
            performance
              .getEntriesByType("resource")
              .some((entry) => entry.name.includes(`/assets/${name}-`)),
          ),
        ),
      { timeout: 15_000 },
    )
    .toEqual(["AverageWindow", "SolveHistory"]);
  await page.waitForLoadState("networkidle");
  const asked = code(page);
  await page
    .locator('[data-part="stats-now"] [data-stat="ao12"]')
    .first()
    .tap();
  await expect(
    page.locator('dialog[data-part="average-window"] li').first(),
  ).toBeVisible();
  expect(asked).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.locator('dialog[data-part="average-window"]')).toHaveCount(
    0,
  );
  await page
    .locator('main > [data-part="file"] li[data-newest]')
    .tap({ position: { x: 30, y: 10 } });
  await expect(
    page.locator('[data-part="history-scroll"] li').first(),
  ).toBeVisible();
  expect(asked).toEqual([]);
});
