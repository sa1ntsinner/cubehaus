import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The last times over ao5 and ao12 on a phone (DESIGN.md section 4; owner, 2026-12-12:
// "only three are visible; it is not even clear one can scroll up"). With more than three
// solves the list shows three whole lines and the lower part of a fourth, fading into the
// ground at its top, and a grabber's strip right over it opens the whole session: a tap,
// or a pull up.

async function phone(
  context: BrowserContext,
  url: string,
): Promise<{ page: Page; main: Locator }> {
  await context.addInitScript(() => {
    localStorage.setItem("cubehaus.welcome", "seen");
  });
  const page = await context.newPage();
  await page.goto(url);
  const main = page.locator("main[data-touch-phone]");
  await expect(main).toHaveAttribute("data-phase", /idle|stopped/);
  await expect(page.locator('[data-part="stats-now"]')).toBeVisible();
  await page.waitForTimeout(300);
  return { page, main };
}

/** A finger down on `x, y`, moved by `dy` in steps, held for `ms` in all, then lifted. */
async function finger(page: Page, x: number, y: number, dy = 0, ms = 120) {
  const cdp = await page.context().newCDPSession(page);
  const at = (step: number) => [{ x, y: y + step, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: at(0),
  });
  const steps = dy === 0 ? 0 : 6;
  for (let step = 1; step <= steps; step++) {
    await page.waitForTimeout(ms / (steps + 1));
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: at((dy * step) / steps),
    });
  }
  await page.waitForTimeout(steps ? ms / (steps + 1) : ms);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

async function centre(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("no box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 393, height: 852 },
  { width: 844, height: 390 },
])
  test.describe(`a phone at ${viewport.width}×${viewport.height}`, () => {
    test.skip(
      ({ browserName }) => browserName !== "chromium",
      "real touches are sent over CDP",
    );
    test.use({ viewport, hasTouch: true, isMobile: true });

    test("more than three solves: a fourth line fades out over three, and the grabber opens the whole session", async ({
      context,
    }) => {
      const { page, main } = await phone(
        context,
        "/?state=event-333&rows=40&lang=en",
      );
      const file = page.locator('main > [data-part="file"]');
      const list = file.locator('[data-part="solves"]');
      const grabber = file.locator('[data-action="solves-history"]');
      await expect(grabber).toBeVisible();
      // Three whole lines and more than a half: the list is taller than three rows and
      // shorter than four, and its top is masked.
      const { height, row, mask } = await list.evaluate((element) => {
        const line = element.querySelector("li[data-solve-id]");
        return {
          height: element.getBoundingClientRect().height,
          row: line?.getBoundingClientRect().height ?? 0,
          mask: getComputedStyle(element).maskImage,
        };
      });
      expect(height).toBeGreaterThan(3.4 * row);
      expect(height).toBeLessThan(3.6 * row);
      expect(mask).toContain("linear-gradient");
      // The grabber is a finger's strip right over the times, as wide as their column.
      const [grab, column] = await Promise.all([
        grabber.boundingBox(),
        list.boundingBox(),
      ]);
      if (!grab || !column) throw new Error("no box");
      expect(Math.abs(grab.y + grab.height - column.y)).toBeLessThanOrEqual(2);
      expect(grab.height).toBeGreaterThanOrEqual(44);
      expect(grab.height).toBeLessThanOrEqual(48);
      expect(Math.abs(grab.x - column.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(grab.width - column.width)).toBeLessThanOrEqual(1);
      // A tap on it opens the whole session; leaving goes back to the timer at rest.
      const at = await centre(grabber);
      await finger(page, at.x, at.y);
      const history = page.locator('dialog[data-part="solve-history"]');
      await expect(history).toBeVisible();
      await expect(main).not.toHaveAttribute("data-inspecting", /.*/);
      await page.keyboard.press("Escape");
      await expect(history).toHaveCount(0);
      await page.waitForTimeout(400);
      // A pull up from it, held as long as a hold to start, opens it too and starts nothing.
      await finger(page, at.x, at.y, -60, 700);
      await expect(history).toBeVisible();
      await expect(main).toHaveAttribute("data-phase", /idle|stopped/);
      await expect(main).not.toHaveAttribute("data-inspecting", /.*/);
      await page.keyboard.press("Escape");
      await expect(history).toHaveCount(0);
      await page.waitForTimeout(400);
      // A tap on a whole line still opens that solve.
      const newest = list.locator("li[data-newest] [data-action='solve-show']");
      const line = await centre(newest);
      await finger(page, line.x, line.y);
      await expect(
        page.locator('dialog[data-part="solve-window"]'),
      ).toBeVisible();
    });

    test("three solves or fewer: no fade and no grabber", async ({
      context,
    }) => {
      const { page } = await phone(context, "/?state=event-333&rows=3&lang=en");
      const file = page.locator('main > [data-part="file"]');
      await expect(file.locator("li[data-solve-id]")).toHaveCount(3);
      await expect(file.locator('[data-action="solves-history"]')).toHaveCount(
        0,
      );
      expect(
        await file
          .locator('[data-part="solves"]')
          .evaluate((element) => getComputedStyle(element).maskImage),
      ).toBe("none");
    });
  });

// A small phone has no room to spare: the half line would take the middle (the timer's)
// under half the screen, so the list keeps its three lines and no grabber. The whole
// session stays in the session's menu.
for (const viewport of [{ width: 320, height: 568 }])
  test(`a phone at ${viewport.width}×${viewport.height}: three lines, no fade, no grabber, the middle kept`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport,
      hasTouch: true,
      isMobile: true,
    });
    const { page } = await phone(context, "/?state=event-333&rows=40&lang=en");
    const file = page.locator('main > [data-part="file"]');
    await expect(file).toHaveAttribute("data-more", "");
    await expect(file).toHaveAttribute("data-tight", "");
    await expect(file.locator('[data-action="solves-history"]')).toBeHidden();
    const { height, row, mask } = await file
      .locator('[data-part="solves"]')
      .evaluate((element) => ({
        height: element.getBoundingClientRect().height,
        row:
          element.querySelector("li[data-solve-id]")?.getBoundingClientRect()
            .height ?? 0,
        mask: getComputedStyle(element).maskImage,
      }));
    expect(Math.abs(height - 3 * row)).toBeLessThan(1);
    expect(mask).toBe("none");
    await context.close();
  });
