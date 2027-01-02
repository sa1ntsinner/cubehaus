import { expect, test } from "./fixtures";

// DESIGN.md section 8, *The solve window*, Motion: the window is solid all the way, so its
// time is never read through the timer's.
for (const [width, height, touch] of [
  [1440, 900, false],
  [1024, 768, true],
] as const)
  test.describe(`at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch });
    test("a solve's window hides what it passes over, opening and closing", async ({
      page,
    }) => {
      await page.goto("/?state=event-333&rows=40");
      const card = page.locator("main li[data-card] button").nth(7);
      await expect(card).toBeVisible();
      await page.evaluate(() => {
        const clear: number[] = [];
        Object.assign(window, { clear });
        const look = () => {
          const dialog = document.querySelector(
            'dialog[data-part="solve-window"][open]',
          );
          if (dialog) {
            const { opacity, backgroundColor } = getComputedStyle(dialog);
            clear.push(Number(opacity));
            if (/, 0\)$/.test(backgroundColor)) clear.push(0);
          } else if (clear.length) return;
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      await card.click();
      const dialog = page.locator('dialog[data-part="solve-window"]');
      await expect(dialog).toBeVisible();
      await page.waitForTimeout(500);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      const seen = await page.evaluate(
        () => (window as unknown as { clear: number[] }).clear,
      );
      expect(seen.length).toBeGreaterThan(5);
      expect(Math.min(...seen)).toBe(1);
    });
  });
