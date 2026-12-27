import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { keyboardSolve, sessionButton } from "./helpers";

const solves = (page: Page) =>
  page.locator('[data-part="solves"] [data-solve-id]');

test("moves history between origins and keeps both copies on retry", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("The preview URL is required");
  const current = new URL(baseURL);
  current.hostname = "localhost";

  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await keyboardSolve(page);
  const id = await solves(page).getAttribute("data-solve-id");
  if (!id) throw new Error("The solve was not saved");
  await page.goto("/?test-move=1");

  for (const count of [1, 0]) {
    const opened = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Move my solves" }).click();
    const destination = await opened;
    await expect(destination).toHaveURL(
      new URL("/?test-move=1#/move", current).href,
    );
    // Until the page that takes them is here the timer stands there, with lines of its own.
    await expect(
      destination.locator('main[data-part="settings"]'),
    ).toBeVisible();
    await expect(destination.locator("main")).toHaveCount(1);
    await expect(destination.getByRole("status")).toHaveText(
      count === 1 ? "Moved 1 solve" : "Moved 0 solves",
    );
    await expect(
      page.getByRole("button", { name: "Open cubehaus.app" }),
    ).toBeVisible();
    await expect(solves(page)).toHaveAttribute("data-solve-id", id);
    await page.getByRole("button", { name: "Open cubehaus.app" }).click();
    await expect(page.locator('[data-kind="site-move"]')).toHaveCount(0);

    await expect(solves(destination)).toHaveCount(1);
    await expect(solves(destination)).toHaveAttribute("data-solve-id", id);
    await destination.close();
    if (count === 1) await page.reload();
  }
});
