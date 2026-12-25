import { expect, test } from "./fixtures";

// The tour's first step is done, not only read (DESIGN.md section 18d).
const tour = '[data-part="tour"]';
test.use({ welcome: true });

test.describe("on a small phone", () => {
  test.use({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
    isMobile: true,
    locale: "ru-RU",
  });

  test("a finger held on the card's words starts the inspection too", async ({
    page,
  }) => {
    await page.goto("/");
    const words = page.locator('[data-part="tour-said"]');
    await expect(words).toBeVisible();
    const box = await words.boundingBox();
    if (!box) throw new Error("no words");
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator(tour)).toHaveCount(0);
    await expect(page.locator("main[data-timer-surface]")).toHaveAttribute(
      "data-phase",
      "inspecting",
    );
  });
});

test("a mouse beside the card starts nothing; on the time it does", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator(tour)).toBeVisible();
  await page.mouse.click(40, 500);
  await page.waitForTimeout(400);
  await expect(page.locator(tour)).toBeVisible();
  const time = await page.locator('main [data-part="time"]').boundingBox();
  if (!time) throw new Error("no time");
  await page.mouse.click(time.x + time.width / 2, time.y + time.height / 2);
  await expect(page.locator(tour)).toHaveCount(0);
});
