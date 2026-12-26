import { expect, test } from "./fixtures";
import { choose, inspectionOff } from "./helpers";

// The running time hidden (Settings › Time while solving › Hidden): three dots breathing
// where the time stands, nothing drawn again while the solve runs, the result at once.
test("with the running time hidden three dots stand in its place and the stop shows the result", async ({
  page,
}) => {
  await page.goto("/#/settings/timer", { waitUntil: "domcontentloaded" });
  await choose(page.locator("#setting-running"), "hidden");
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-phase", "idle");
  await inspectionOff(page);
  const time = page.locator('main > output[data-part="time"]');

  // Count the times the figures' box is written to while the solve runs.
  await page.evaluate(() => {
    const host = window as unknown as { writes: number };
    host.writes = 0;
    const output = document.querySelector('main > output[data-part="time"]');
    if (output)
      new MutationObserver((records) => {
        host.writes += records.length;
      }).observe(output, {
        subtree: true,
        childList: true,
        characterData: true,
      });
  });

  await page.keyboard.down("Space");
  await expect(main).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(main).toHaveAttribute("data-phase", "running");
  const dots = time.locator('[data-part="running-dots"]');
  await expect(dots).toBeVisible();
  await expect(dots).toHaveAttribute("aria-hidden", "true");
  await expect(dots.locator("> span")).toHaveCount(3);
  // Nothing of figures shows, and the box keeps still while the clock runs.
  await expect(time).toHaveText("");
  const before = await page.evaluate(
    () => (window as unknown as { writes: number }).writes,
  );
  await page.waitForTimeout(1200);
  expect(
    await page.evaluate(() => (window as unknown as { writes: number }).writes),
  ).toBe(before);

  // The dots breathe in turn: their opacities differ at one moment, and change.
  const opacities = () =>
    dots
      .locator("> span")
      .evaluateAll((items) =>
        items.map((item) => Number(getComputedStyle(item).opacity)),
      );
  const first = await opacities();
  for (const value of first) {
    expect(value).toBeGreaterThanOrEqual(0.34);
    expect(value).toBeLessThanOrEqual(1);
  }
  await page.waitForTimeout(700);
  expect(await opacities()).not.toEqual(first);
  // Smaller than the figures: about a quarter of the time's size.
  const dot = await dots.locator("> span").first().boundingBox();
  const fontSize = await time.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).fontSize),
  );
  expect(dot?.height ?? 0).toBeLessThan(fontSize * 0.25);

  await page.keyboard.down("Space");
  await expect(main).toHaveAttribute("data-phase", "stopped");
  await expect(time).toHaveText(/^\d\.\d\d$/);
  await expect(dots).toHaveCount(0);
  await page.keyboard.up("Space");
});

test("with less motion the three dots stand still", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?state=running&running=hidden");
  const dots = page.locator(
    'main > output[data-part="time"] [data-part="running-dots"] > span',
  );
  await expect(dots).toHaveCount(3);
  expect(
    await dots.evaluateAll((items) =>
      items.map((item) => getComputedStyle(item).animationName),
    ),
  ).toEqual(["none", "none", "none"]);
});
