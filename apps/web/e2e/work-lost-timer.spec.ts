import { expect, test } from "./fixtures";

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

const newest = 'main > [data-part="file"] li[data-newest]';

test("a stylesheet that never comes keeps no other window away", async ({
  page,
}) => {
  await page.route(/\/assets\/SolveHistory-.*\.css$/, (route) => route.abort());
  await page.goto("/?seed=1000&history=heavy");
  await expect(page.locator(newest)).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  // Its own code is fine, and nothing has fetched it yet.
  await page.evaluate(() => {
    location.hash = "#/competition";
  });
  await expect(
    page.locator('[data-part="screen-layer"] main').first(),
  ).toBeVisible();
});

test("a window whose code does not come leaves the timer", async ({ page }) => {
  await page.route(/\/assets\/SolveHistory-.*\.js$/, (route) => route.abort());
  await page.goto("/?seed=1000&history=heavy");
  await expect(page.locator(newest)).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await page.locator(newest).tap({ position: { x: 30, y: 10 } });
  await page.waitForTimeout(1000);
  const timer = page.locator("main[data-timer-surface]");
  await expect(timer).toBeVisible();
  // At rest and free: no window stands open over it, and it times.
  await expect(timer).not.toHaveAttribute("data-modal");
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer).toHaveAttribute("data-phase", "running");
});

test("a screen whose code does not come leaves the timer", async ({ page }) => {
  await page.route(/\/assets\/Competition-.*\.js$/, (route) => route.abort());
  await page.goto("/");
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.evaluate(() => {
    location.hash = "#/competition";
  });
  await page.locator('[data-action="unloaded-close"]').click();
  await expect(page.locator("main[data-timer-surface]")).toBeVisible();
});

test("the list caught on its way out and pulled up again still finds solves", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Only Chromium makes touches by hand.");
  await page.goto("/?seed=1000&history=heavy");
  await expect(page.locator(newest)).toBeVisible({ timeout: 30_000 });
  await page.locator(newest).tap({ position: { x: 30, y: 10 } });
  const field = page.locator('[data-part="history-find"] input');
  await expect(
    page.locator('dialog[data-part="solve-history"][data-open]'),
  ).toBeVisible();
  await page.waitForTimeout(800);
  await field.tap();
  // The veil closes it; a finger holds the surface on its way and throws it back up.
  await page.evaluate(async () => {
    const dialog = document.querySelector<HTMLElement>(
      'dialog[data-part="solve-history"]',
    );
    const panel = dialog?.querySelector<HTMLElement>("h1");
    if (!dialog || !panel) throw new Error("No list");
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    const touch = (type: string, y: number) => {
      const at = new Touch({
        identifier: 7,
        target: panel,
        clientX: 200,
        clientY: y,
      });
      panel.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches: type === "touchend" ? [] : [at],
          changedTouches: [at],
        }),
      );
    };
    dialog.querySelector<HTMLElement>('[data-part="history-veil"]')?.click();
    for (let i = 0; i < 4; i++) await frame();
    touch("touchstart", 600);
    for (let y = 580; y >= 200; y -= 40) {
      touch("touchmove", y);
      await frame();
    }
    touch("touchend", 200);
  });
  await expect(
    page.locator('dialog[data-part="solve-history"][data-open]'),
  ).toBeVisible();
  await page.waitForTimeout(800);
  const lines = page.locator('[data-part="history-lines"]');
  const whole = await lines.evaluate(
    (each) => each.getBoundingClientRect().height,
  );
  await field.fill("9.");
  await expect
    .poll(() => lines.evaluate((each) => each.getBoundingClientRect().height))
    .toBeLessThan(whole * 0.8);
});

test("on a page kept for offline use the sheets the keys open are there before the scramble", async ({
  page,
}) => {
  await page.goto("/?test-offline=1");
  await expect(page.locator('html[data-offline="ready"]')).toBeAttached({
    timeout: 30_000,
  });
  // The scrambles do not come.
  await page.addInitScript(() => {
    localStorage.removeItem("cubehaus.scrambles-ahead");
    const Real = Worker;
    window.Worker = class extends Real {
      #late: boolean;
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.#late = /search-worker/.test(String(url));
      }
      postMessage(
        message: unknown,
        options?: StructuredSerializeOptions | Transferable[],
      ) {
        if (!this.#late)
          super.postMessage(message, options as StructuredSerializeOptions);
      }
    } as typeof Worker;
  });
  await page.goto("/?test-offline=1");
  await expect
    .poll(() =>
      page.evaluate(() =>
        ["SessionGrid", "SessionSwitch", "Palette", "Help"].filter((name) =>
          performance
            .getEntriesByType("resource")
            .some((entry) => entry.name.includes(`/assets/${name}-`)),
        ),
      ),
    )
    .toEqual(["SessionGrid", "SessionSwitch", "Palette", "Help"]);
  await expect(page.locator('[data-part="scramble"] [data-move]')).toHaveCount(
    0,
  );
});
