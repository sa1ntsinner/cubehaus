import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { tourSeen } from "./helpers";

// One level up, whatever the way back (DESIGN.md section 17c): an average to its solve, the
// solve to the list of past solves, the list to the timer. Named `-ios` so WebKit runs it.

const windows = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("dialog[open]")]
      .map((dialog) => (dialog as HTMLElement).dataset.part)
      .join(" > "),
  );

async function openAll(page: Page, touch: boolean) {
  await page.goto("/?state=stat-picker");
  await expect(
    page.locator('main > [data-part="file"] [data-solve-id]').first(),
  ).toBeVisible();
  if (touch) await page.locator('main > [data-part="file"]').tap();
  else await page.keyboard.press("KeyH");
  const list = page.locator('dialog[data-part="solve-history"]');
  await expect(list).toBeVisible();
  const line = list.locator('li[data-index="0"] [data-action="history-show"]');
  await line.click();
  const solve = page.locator('dialog[data-part="solve-window"]');
  await expect(solve).toBeVisible();
  await solve
    .locator('[data-action="solve-average"][data-slot="ao12"]')
    .click();
  await expect(
    page.locator('dialog[data-part="average-window"]'),
  ).toBeVisible();
  // Each window has its entry by the time a person can go back.
  await expect
    .poll(() => page.evaluate(() => history.state?.cubehausWindows))
    .toBe(3);
}

async function edgeSwipe(page: Page) {
  await page.evaluate(async () => {
    const target = document.elementFromPoint(6, 420) as Element;
    const fire = (type: string, x: number) => {
      const at = new Touch({ identifier: 3, target, clientX: x, clientY: 420 });
      target.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches: type === "touchend" ? [] : [at],
          changedTouches: [at],
        }),
      );
    };
    fire("touchstart", 6);
    for (let x = 20; x <= 160; x += 20) {
      await new Promise((done) => setTimeout(done, 12));
      fire("touchmove", x);
    }
    fire("touchend", 160);
  });
}

const levels = ["solve-history > solve-window", "solve-history", ""];

for (const [name, viewport, touch] of [
  ["a phone", { width: 393, height: 852 }, true],
  ["a desktop", { width: 1440, height: 900 }, false],
] as const)
  test.describe(`on ${name}`, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch });
    test.beforeEach(({ context }) => tourSeen(context));

    for (const way of ["Escape", "the browser's Back"] as const)
      test(`${way} goes one level up at a time`, async ({ page }) => {
        await openAll(page, touch);
        for (const level of levels) {
          if (way === "Escape") await page.keyboard.press("Escape");
          else await page.evaluate(() => history.back());
          await expect.poll(() => windows(page)).toBe(level);
          await page.waitForTimeout(250);
        }
        // Nothing is left behind: no entry stands for a window that is gone.
        await expect
          .poll(() => page.evaluate(() => history.state?.cubehausWindows ?? 0))
          .toBe(0);
        await expect(page.locator("main[data-timer-surface]")).toBeVisible();
      });

    // The analysis turns the solve's plate over: a level of the window's own, and two
    // quick steps back never take the window under it as well.
    test("Back turns the analysis over first, then closes the solve", async ({
      page,
    }) => {
      await page.goto("/?state=solve-window");
      const analysis = page.locator('[data-part="solve-plate"][data-turned]');
      await page.locator('[data-action="advice-open"]').click();
      await expect(analysis).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => history.state?.cubehausWindows))
        .toBe(2);
      await page.evaluate(() => history.back());
      await expect(analysis).toHaveCount(0);
      expect(await windows(page)).toBe("solve-window");
      await page.evaluate(() => history.back());
      await expect.poll(() => windows(page)).toBe("");
      await expect(page.locator("main[data-timer-surface]")).toBeVisible();
    });
  });

test.describe("a page that owns its left edge", () => {
  test.use({
    viewport: { width: 393, height: 852 },
    hasTouch: true,
    isMobile: true,
  });

  test("a finger from the edge goes one level up at a time", async ({
    context,
    page,
  }) => {
    await tourSeen(context);
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "standalone", { value: true }),
    );
    await openAll(page, true);
    test.skip(
      !(await page.evaluate(() => {
        try {
          return Boolean(new Touch({ identifier: 1, target: document.body }));
        } catch {
          return false;
        }
      })),
      "no touch events to send in this browser",
    );
    for (const level of levels) {
      await edgeSwipe(page);
      await expect.poll(() => windows(page)).toBe(level);
      await page.waitForTimeout(250);
    }
  });

  test("a finger from the edge turns the analysis over and stays on its solve", async ({
    context,
    page,
  }) => {
    await tourSeen(context);
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "standalone", { value: true }),
    );
    await page.goto("/?state=solve-window");
    test.skip(
      !(await page.evaluate(() => {
        try {
          return Boolean(new Touch({ identifier: 1, target: document.body }));
        } catch {
          return false;
        }
      })),
      "no touch events to send in this browser",
    );
    const analysis = page.locator('[data-part="solve-plate"][data-turned]');
    const no = page.locator('dialog [data-part="solve-window-no"]');
    const before = await no.textContent();
    await page.locator('[data-action="advice-open"]').tap();
    await expect(analysis).toBeVisible();
    await page.waitForTimeout(300);
    await edgeSwipe(page);
    await expect(analysis).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await windows(page)).toBe("solve-window");
    await expect(no).toHaveText(before ?? "");
  });
});
