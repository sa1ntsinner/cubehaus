import { expect, test } from "./fixtures";

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

test("the first letter of a search reads nothing: the solves were read at the press on the field", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const host = window as unknown as { asked: number };
    host.asked = 0;
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, ...args: [unknown]) {
      host.asked++;
      post.apply(this, args);
    };
  });
  await page.goto("/?seed=1000&history=heavy");
  const newest = page.locator('main > [data-part="file"] li[data-newest]');
  await expect(newest).toBeVisible({ timeout: 30_000 });
  await newest.tap({ position: { x: 30, y: 10 } });
  const lines = page.locator('[data-part="history-lines"]');
  await expect(lines.locator("li").first()).toBeVisible();
  const field = page.locator('dialog[data-part="solve-history"] input');
  await field.tap();
  await page.waitForTimeout(1500);
  const whole = await lines.evaluate((list) => list.style.height);
  const asked = () =>
    page.evaluate(() => (window as unknown as { asked: number }).asked);
  const before = await asked();
  await field.pressSequentially("9");
  await expect
    .poll(() => lines.evaluate((list) => list.style.height))
    .not.toBe(whole);
  expect((await asked()) - before).toBe(0);
  // Emptied and asked again, it still finds.
  await field.fill("");
  await expect
    .poll(() => lines.evaluate((list) => list.style.height))
    .toBe(whole);
  await field.pressSequentially("9");
  await expect
    .poll(() => lines.evaluate((list) => list.style.height))
    .not.toBe(whole);
});
