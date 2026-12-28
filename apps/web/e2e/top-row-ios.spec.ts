import { expect, test } from "@playwright/test";

/** Long pages of Practice: the row with the way back leaves and returns (TopRow.tsx). */
const PAGES = [
  "#/train/oll/learn",
  "#/trainers/oll/guide",
  "#/train/f2l/learn",
] as const;

for (const route of PAGES)
  test(`the top row of ${route} leaves on the way down and is back on the first way up`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 500 });
    await page.goto(`/?state=learn-fast&lang=en${route}`);
    const row = page.locator('[data-look="top-row"]');
    const back = row.locator('[data-look="back"]');
    await expect(back).toBeInViewport({ ratio: 1 });
    await page.waitForFunction(
      () => document.documentElement.scrollHeight > innerHeight + 400,
    );
    const title = page.locator("main h1").first();
    const by = async (dy: number) => {
      const from = await page.evaluate(() => scrollY);
      // A hand, then the page: WebKit on a phone has no wheel to drive.
      await page.evaluate((to) => {
        window.dispatchEvent(new Event("touchstart"));
        window.scrollTo({ top: to, behavior: "instant" });
      }, from + dy);
      await page.waitForTimeout(260);
    };
    const place = () =>
      title.evaluate((el) => el.getBoundingClientRect().top + scrollY);
    const was = await place();
    await by(2000);
    await expect(back).not.toBeInViewport();
    await by(-40);
    await expect(back).toBeInViewport({ ratio: 1 });
    // Pressable: nothing lies over it.
    expect(
      await back.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(box.left + 12, box.top + box.height / 2),
        );
      }),
    ).toBe(true);
    // Its coming and going moved nothing in the page.
    expect(await place()).toBe(was);
    await by(80);
    await expect(back).not.toBeInViewport();
    // The keyboard reaches it all the same.
    await back.focus();
    await page.keyboard.press("Shift");
    await expect(back).toBeInViewport({ ratio: 1 });
  });

test("a control the keyboard comes to is never under the row", async ({
  page,
  browserName,
}) => {
  test.skip(browserName === "webkit", "Tab passes links by in WebKit");
  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto("/?state=learn-fast&lang=en#/train/oll/learn");
  const last = page.locator('[data-part="train-case-list"] button').last();
  await last.focus();
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Shift+Tab");
    await page.waitForTimeout(30);
    const covered = await page.evaluate(() => {
      const on = document.activeElement as HTMLElement;
      const row = document.querySelector('[data-look="top-row"]');
      if (!row || row.contains(on)) return false;
      const box = on.getBoundingClientRect();
      const top = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + 2,
      );
      return top !== null && row.contains(top);
    });
    expect(covered, `stop ${i}`).toBe(false);
  }
});
