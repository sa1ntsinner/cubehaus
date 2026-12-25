import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** From here on no file of the app comes, as on a network that has just gone. */
async function cut(page: Page) {
  let off = true;
  await page.route("**/assets/**", (route) =>
    off ? route.abort() : route.continue(),
  );
  return () => {
    off = false;
  };
}

// A service worker would answer from its copy of the app.
test.use({ serviceWorkers: "block" });

for (const [name, hash] of [
  ["Competition", "#/competition"],
  ["rooms", "#/rooms"],
  ["Weak spots", "#/weak"],
] as const)
  test(`${name} that does not load says so, and the timer is still there`, async ({
    page,
  }) => {
    await page.goto("/?state=session");
    const timer = page.locator("main[data-timer-surface]");
    await expect(timer).toBeVisible();
    const back = await cut(page);
    await page.evaluate((to) => {
      location.hash = to;
    }, hash);
    // The timer may have an alert of its own: with no files there is no next scramble.
    const line = page.locator('[data-part="unloaded"] [role="alert"]');
    await expect(line).toHaveText("Could not open this. Check the connection.");
    // Back to the timer, by the key every screen leaves by.
    await page.keyboard.press("Escape");
    await expect(line).toHaveCount(0);
    await expect(timer).toBeVisible();
    // With the network back, one more try opens it.
    await page.evaluate((to) => {
      location.hash = to;
    }, hash);
    await expect(line).toBeVisible();
    // Opened again in place: nothing on the page is lost to it.
    await page.evaluate(() => {
      (window as unknown as { kept: boolean }).kept = true;
      document.documentElement.setAttribute("data-protect-reload", "");
    });
    back();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator("main h1")).toBeVisible();
    await expect(line).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as unknown as { kept?: boolean }).kept),
    ).toBe(true);
    // With its own look: no style sheet it waits for is missing.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            [
              ...document.querySelectorAll<HTMLLinkElement>(
                'link[rel="stylesheet"]',
              ),
            ].filter((link) => !link.sheet).length,
        ),
      )
      .toBe(0);
  });

test("a window that does not load leaves the timer as it was", async ({
  page,
}) => {
  await page.goto("/?state=session");
  const timer = page.locator("main[data-timer-surface]");
  await expect(timer).toBeVisible();
  // The timer itself has all it needs: the network goes later.
  await page.waitForLoadState("networkidle");
  await cut(page);
  await page.keyboard.press("l");
  const line = page.getByText("Could not open this. Check the connection.");
  await expect(line).toBeVisible();
  // Long enough to be read, unlike the short word over the time.
  await page.waitForTimeout(1500);
  await expect(line).toBeVisible();
  await expect(timer).toBeVisible();
  // The keys are the timer's: Space starts as ever.
  await page.keyboard.press("Space");
  await expect(timer).toHaveAttribute("data-phase", "inspecting");
});

test("a window that did not load opens once the network is back", async ({
  page,
}) => {
  await page.goto("/?state=session");
  await expect(page.locator("main[data-timer-surface]")).toBeVisible();
  await page.waitForLoadState("networkidle");
  const back = await cut(page);
  const line = page.getByText("Could not open this. Check the connection.");
  await page.keyboard.press("l");
  await expect(line).toBeVisible();
  back();
  await page.keyboard.press("l");
  await expect(page.locator('[data-part="training"]')).toBeVisible();
});
