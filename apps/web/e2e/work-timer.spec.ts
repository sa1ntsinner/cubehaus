import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { sessionButton } from "./helpers";

// How much work the timer's own moments take, counted and never timed: a count is the same
// on a fast machine and a busy one.
test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

const newest = '[data-part="file"] li[data-newest]';

async function open(page: Page) {
  await page.goto("/?seed=1000&history=heavy");
  await expect(page.locator(newest)).toBeVisible({ timeout: 30_000 });
  await expect(sessionButton(page)).toBeEnabled();
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  // The scramble after this one is made ahead.
  await page.waitForTimeout(1500);
}

async function run(page: Page) {
  // No attempt starts without a scramble on screen.
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.keyboard.down("Space");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(300);
}

test("the next scramble stands there with the result: the line and the picture never go and come back", async ({
  page,
}) => {
  await open(page);
  await run(page);
  await page.evaluate(() => {
    const main = document.querySelector("main") as HTMLElement;
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver((records) => {
      for (const { removedNodes } of records)
        for (const node of removedNodes)
          if (node instanceof HTMLElement && node.dataset.part !== "cue")
            seen.push(node.dataset.part ?? node.tagName);
      if (main.querySelector('[data-part="scramble"][data-ready="false"]'))
        seen.push("no scramble");
    }).observe(main, { childList: true, attributes: true, subtree: false });
  });
  const before = await page
    .locator('[data-part="scramble-moves"]')
    .textContent();
  await page.keyboard.down("Space");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "stopped");
  await expect(page.locator('[data-part="scramble-moves"]')).not.toHaveText(
    before ?? "",
  );
  await page.waitForTimeout(300);
  expect(
    await page.evaluate(() => (window as unknown as { seen: string[] }).seen),
  ).toEqual([]);
  await page.keyboard.up("Space");
});

test("a stop measures the phone's page once for each thing that changed, not once for every part", async ({
  page,
}) => {
  // The phone's layout reads the page's own style once each time it measures it.
  await page.addInitScript(() => {
    const own = window.getComputedStyle;
    const host = window as unknown as { measured: number };
    host.measured = 0;
    window.getComputedStyle = (element, pseudo) => {
      if (element.matches("main[data-timer-surface]")) host.measured++;
      return own.call(window, element, pseudo);
    };
  });
  await open(page);
  const measured = () =>
    page.evaluate(() => (window as unknown as { measured: number }).measured);
  const counts: number[] = [];
  for (let solve = 0; solve < 3; solve++) {
    await run(page);
    const before = await measured();
    await page.keyboard.down("Space");
    await expect(page.locator("main")).toHaveAttribute("data-phase", "stopped");
    await page.waitForTimeout(400);
    counts.push((await measured()) - before);
    await page.keyboard.up("Space");
    await page.waitForTimeout(300);
  }
  // The solve as it stopped, and its row a moment later.
  expect(Math.max(...counts), String(counts)).toBeLessThanOrEqual(2);
});
