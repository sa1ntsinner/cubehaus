import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { inspectionOff, sessionButton } from "./helpers";

// What a press has kept stands after a page that closed in the same turn.
const solves = (page: Page) =>
  page.locator('[data-part="solves"] [data-solve-id]');
const expectPersistent = (page: Page) =>
  expect(sessionButton(page)).toBeEnabled({ timeout: 15_000 });

// The page goes in the very turn of the key that stops the timer: before the database is
// asked to write anything, and before the result is drawn.
test("a solve survives a page that closes as the timer stops", async ({
  page,
}) => {
  await page.goto("/");
  await expectPersistent(page);
  await inspectionOff(page);
  const timer = page.locator("main");
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(100);
  await page.evaluate(() => {
    sessionStorage.setItem("closed-at", "");
    window.addEventListener(
      "keydown",
      () => {
        sessionStorage.setItem("closed-at", "stop");
        location.reload();
      },
      { once: true },
    );
  });
  const reloaded = page.waitForEvent("domcontentloaded");
  await page.keyboard.down("Space");
  await reloaded;
  await page.keyboard.up("Space");
  await expectPersistent(page);
  expect(await page.evaluate(() => sessionStorage.getItem("closed-at"))).toBe(
    "stop",
  );
  await expect(solves(page)).toHaveCount(1);
});

// Use loads what checks the line before it writes: here that never comes.
test("one's own algorithm survives a page that closes right after Use", async ({
  page,
}) => {
  await page.goto("/?algorithms=1&lang=en#/train/f2l/learn/c/f2l-0210");
  const lit = page.locator('[data-action="train-alg"][aria-checked="true"]');
  const first = await lit.getAttribute("data-value");
  await page.locator('[data-action="own-alg"]').fill("y U F U' F'");
  await expect(page.locator('[data-action="own-alg-use"]')).toBeVisible();
  await page.route("**/assets/*.js", (route) => route.abort());
  await page.evaluate(() => {
    // Heard after the page's own press, in the same turn.
    window.addEventListener("click", () => location.reload(), { once: true });
  });
  const reloaded = page.waitForEvent("domcontentloaded");
  const left = page.waitForEvent("framenavigated");
  await page.locator('[data-action="own-alg-use"]').click();
  await left;
  await page.unroute("**/assets/*.js");
  await reloaded;
  await page.goto("/?algorithms=1&lang=en#/train/f2l/learn/c/f2l-0210");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-action="case-try"]')).toBeVisible();
  // Kept, and the one in use; another one chosen, it can be taken away.
  await expect(lit).not.toHaveAttribute("data-value", first as string);
  await page
    .locator(`[data-action="train-alg"][data-value="${first}"]`)
    .click();
  await expect(page.locator('[data-action="train-own-remove"]')).toHaveCount(1);
});

test("entries nobody can read do not keep the history from opening", async ({
  page,
}) => {
  await page.goto("/?lang=en");
  await expectPersistent(page);
  await page.evaluate(() => {
    for (const [i, text] of ["{", "null", "7", ""].entries())
      localStorage.setItem(`cubehaus.pending-own.trainer.personal.${i}`, text);
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expectPersistent(page);
  await expect(page.locator('[data-part="db-state"]')).toHaveCount(0);
});
