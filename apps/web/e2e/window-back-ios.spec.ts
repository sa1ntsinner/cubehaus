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
      const point = { identifier: 3, target, clientX: x, clientY: 420 };
      const options = { bubbles: true, cancelable: true };
      let event: Event;
      try {
        const at = new Touch(point);
        event = new TouchEvent(type, {
          ...options,
          touches: type === "touchend" ? [] : [at],
          changedTouches: [at],
        });
      } catch {
        // Desktop WebKit exposes Touch but rejects its constructor.
        event = Object.assign(new Event(type, options), {
          touches: type === "touchend" ? [] : [point],
          changedTouches: [point],
        });
      }
      target.dispatchEvent(event);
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

async function backspace(page: Page) {
  const press = await page.evaluateHandle(() => {
    const keys: KeyboardEvent[] = [];
    window.addEventListener("keydown", (event) => keys.push(event), {
      capture: true,
      once: true,
    });
    return keys;
  });
  await page.keyboard.press("Backspace");
  expect(await press.evaluate((keys) => keys[0]?.defaultPrevented)).toBe(true);
}

test("Backspace stays in the inline import preview and Escape cancels it", async ({
  page,
}) => {
  await page.goto("/?state=session&lang=en#/settings/data");
  const input = page.locator('[data-action="import-file"] input');
  await expect(input).toBeEnabled();
  await input.setInputFiles({
    name: "times.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      JSON.stringify({
        session1: [[[0, 12000], "R U", "", 1734000000]],
        properties: {
          sessionData: JSON.stringify({
            1: { name: "Test", opt: {}, rank: 1 },
          }),
        },
      }),
    ),
  });
  const confirm = page.locator('[data-action="import-confirm"]');
  await expect(confirm).toBeFocused();
  await backspace(page);
  await expect(confirm).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(page.locator("#settings-tab-data")).toBeVisible();
});

test("Backspace preserves the selected read-only average", async ({ page }) => {
  await page.goto("/?state=average-window&lang=en");
  await expect(page.locator('[data-part="solve-no"]').first()).toHaveText("6");
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: () =>
          Promise.reject(new DOMException("Denied", "NotAllowedError")),
      },
    }),
  );
  await page.keyboard.press("KeyA");
  await expect.poll(() => windows(page)).toBe("average-window");
  await page.keyboard.press("ControlOrMeta+KeyC");
  const field = page.locator('[data-part="average-copy-text"]');
  await expect(field).toBeFocused();
  await backspace(page);
  await expect(field).toBeFocused();
  expect(
    await field.evaluate(
      (el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart,
    ),
  ).toBeGreaterThan(0);
});

test.describe("the gestures guide in Settings", () => {
  test.use({
    viewport: { width: 390, height: 800 },
    hasTouch: true,
    isMobile: true,
  });
  for (const way of ["Back", "edge swipe"])
    test(`${way} closes the gestures guide and keeps Settings`, async ({
      page,
    }) => {
      await page.addInitScript(() =>
        Object.defineProperty(navigator, "standalone", { value: true }),
      );
      await page.goto("/?state=learn-fast&lang=en");
      await page.locator('[data-action="settings"]:visible').first().tap();
      const opener = page.locator('[data-action="settings-gestures"]');
      await opener.tap();
      await expect.poll(() => windows(page)).toBe("welcome");
      await expect
        .poll(() => page.evaluate(() => history.state?.cubehausWindows))
        .toBe(1);
      if (way === "Back") await page.evaluate(() => history.back());
      else await edgeSwipe(page);
      await expect.poll(() => windows(page)).toBe("");
      await expect(opener).toBeFocused();
      await expect
        .poll(() => page.evaluate(() => history.state?.cubehausWindows ?? 0))
        .toBe(0);
    });
});
