import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Where a step back lands, on a phone and by the keyboard (DESIGN.md section 17c): the
// screen that was left, at the place it was left; and the timer's result and scramble on
// an upright phone (section 4).

const phone = { width: 390, height: 844 };
const scrolled = (page: Page) =>
  page.evaluate(() => Math.round(document.scrollingElement?.scrollTop ?? 0));

test.describe("on a phone", () => {
  test.use({ viewport: phone, hasTouch: true });

  test("a list opened further down is there again after a step back", async ({
    page,
  }) => {
    await page.goto("/?state=learn-fast&algorithms=1&lang=en#/train/oll/learn");
    const paste = page.locator('a[href="#/train/paste"]').first();
    await expect(paste).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect.poll(() => scrolled(page)).toBeGreaterThan(200);
    const left = await scrolled(page);
    // The browser tells of a scroll with the next frame, before any finger can follow it.
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    await paste.evaluate((link: HTMLElement) => link.click());
    await expect(page).toHaveURL(/#\/train\/paste/);
    await page.goBack();
    await expect(page).toHaveURL(/#\/train\/oll\/learn$/);
    await expect.poll(() => scrolled(page)).toBe(left);
  });

  // The browser tells of a scroll a frame late: by then the link has changed the address.
  test("a link followed in the frame of the last scroll keeps the place too", async ({
    page,
  }) => {
    // By the address an older build gave the list, which opens it under its own.
    await page.goto("/?state=learn-fast&algorithms=1&lang=en#/train/oll");
    await expect(page).toHaveURL(/#\/train\/oll\/learn$/);
    const paste = page.locator('a[href="#/train/paste"]').first();
    await expect(paste).toBeVisible();
    const left = await paste.evaluate((link: HTMLElement) => {
      window.scrollTo(0, 600);
      const top = Math.round(document.scrollingElement?.scrollTop ?? 0);
      link.click();
      return top;
    });
    expect(left).toBeGreaterThan(200);
    await expect(page).toHaveURL(/#\/train\/paste/);
    await page.goBack();
    await expect(page).toHaveURL(/#\/train\/oll\/learn$/);
    await expect.poll(() => scrolled(page)).toBe(left);
  });

  test("a scramble keeps to the lines its puzzle reserves, in letters that fill them", async ({
    page,
  }) => {
    const reserved: [string, number, number][] = [
      ["555", 7, 17],
      ["777", 12, 15],
      ["clock", 3, 22],
      ["sq1", 5, 18],
      ["333bf", 3, 22],
    ];
    for (const [event, lines, size] of reserved) {
      await page.goto(`/?state=event-${event}&lang=en&test-seed=11`);
      const line = page.locator(
        'main > [data-part="scramble"][data-ready="true"]',
      );
      await expect(line.locator("[data-move]").first()).toBeVisible({
        timeout: 15_000,
      });
      const drawn = await line.evaluate((element) => {
        const tops: number[] = [];
        for (const move of element.querySelectorAll("[data-move]")) {
          const { top } = move.getBoundingClientRect();
          if (!tops.some((known) => Math.abs(known - top) < 8)) tops.push(top);
        }
        return {
          lines: tops.length,
          size: Number.parseFloat(getComputedStyle(element).fontSize),
        };
      });
      expect(drawn.lines, event).toBeLessThanOrEqual(lines);
      expect(drawn.size, event).toBeGreaterThanOrEqual(size);
    }
  });
});

test("Escape on Account leads to Settings", async ({ page }) => {
  await page.goto("/?state=history&lang=en#/settings/account");
  await expect(page.locator("main h1").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/settings(\/timer)?$/);
});

test("Escape on Paste algorithms leads back to the set", async ({ page }) => {
  await page.goto("/?state=history&algorithms=1&lang=en#/train/pll/learn");
  await page.locator('a[href="#/train/paste"]').first().click();
  await expect(page).toHaveURL(/#\/train\/paste/);
  await expect(page.locator("main textarea").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/train\/pll\/learn$/);
});

for (const late of [false, true])
  test(`the result's move to its place is not cut short by letting the key go${late ? " before the next frame" : ""}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/?state=history&lang=en");
    await expect(
      page.locator('[data-part="scramble"][data-ready="true"]'),
    ).toBeVisible();
    // Into inspection, then the start.
    await page.keyboard.press("Space");
    await expect(page.locator("main")).toHaveAttribute(
      "data-phase",
      "inspecting",
    );
    await page.waitForTimeout(500);
    await page.keyboard.down("Space");
    await page.waitForTimeout(700);
    await page.keyboard.up("Space");
    await expect(page.locator("main")).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(400);
    // The move, watched from its first frame until it ends one way or the other; the watch
    // stands before the key is pressed.
    await page.locator('[data-part="time"]').evaluate((time, late) => {
      const frame = requestAnimationFrame.bind(window);
      if (late) {
        // A page short of time draws its next frame only after the key is up.
        window.requestAnimationFrame = (draw) =>
          window.setTimeout(() => frame(draw), 150);
        window.cancelAnimationFrame = (id) => clearTimeout(id);
      }
      Object.assign(window, {
        landed: new Promise<string>((done) => {
          // Noted as it is made too: a page short of time drew no frame while it lasted.
          const moves = ({ effect }: Animation) =>
            effect instanceof KeyframeEffect &&
            effect.getKeyframes().some((frame) => "transform" in frame);
          const follow = (move: Animation) =>
            move.finished.then(
              () => done("landed"),
              () => done("cut short"),
            );
          const animate = Element.prototype.animate;
          Element.prototype.animate = function (...how) {
            const animation = animate.apply(this, how);
            if (time.contains(this) && moves(animation)) follow(animation);
            return animation;
          };
          const look = () => {
            const move = time.getAnimations({ subtree: true }).find(moves);
            if (move) follow(move);
            else frame(look);
          };
          look();
        }),
      });
    }, late);
    await page.keyboard.press("Space");
    expect(
      await page.evaluate(
        () => (window as unknown as { landed: Promise<string> }).landed,
      ),
    ).toBe("landed");
  });

test("the smart cube's screen goes back one level at a time, to where it was opened", async ({
  page,
}) => {
  await page.goto("/?state=history&lang=en#/settings/timer/device");
  await expect(page.locator('main[data-part="settings"]')).toBeVisible();
  const room = page.locator('main[data-part="cube-room"]');
  await page.evaluate(() => {
    location.hash = "#/rooms/practice";
  });
  const back = room.locator('[data-look="back"]');
  await expect(back).toHaveText("This device");
  await room.getByText("Time by hand", { exact: true }).click();
  await expect(room).toHaveAttribute("data-view", "hand");
  await expect(back).toHaveText("Smart cube");
  // The browser's Back, which a swipe from the edge is too.
  await page.goBack();
  await expect(room).toHaveAttribute("data-view", "cube");
  await page.goForward();
  await expect(room).toHaveAttribute("data-view", "hand");
  await page.keyboard.press("Escape");
  await expect(room).toHaveAttribute("data-view", "cube");
  await back.click();
  await expect(page).toHaveURL(/#\/settings\/timer\/device$/);
});

test("a mark moves neither the time nor the averages", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=stopped&lang=en");
  const places = () =>
    page.evaluate(() =>
      ['output[data-part="time"]', '[data-part="stats-now"]'].map((part) =>
        Math.round(
          document.querySelector(`main ${part}`)?.getBoundingClientRect().top ??
            0,
        ),
      ),
    );
  await expect(page.locator('[data-part="stats-now"]')).toBeVisible();
  const before = await places();
  await page.keyboard.press("2");
  await expect(page.locator('main > output[data-part="time"]')).toHaveAttribute(
    "data-penalty",
    "plus2",
  );
  expect(await places()).toEqual(before);
});

test("on a tablet the open history covers neither the time nor the averages", async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto("/?state=history&lang=en");
  await expect(page.locator('[data-part="stats-now"]')).toBeVisible();
  await page.keyboard.press("h");
  const panel = page.locator('[data-part="history-panel"]');
  await expect(panel).toBeVisible();
  const gap = () =>
    page.evaluate(() => {
      const box = (part: string) =>
        document.querySelector(part)?.getBoundingClientRect();
      const list = box('[data-part="history-panel"]')?.left ?? 0;
      return Math.min(
        list - (box('main > output[data-part="time"]')?.right ?? Infinity),
        list - (box('[data-part="stats-now"]')?.right ?? Infinity),
      );
    });
  await expect.poll(gap).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(page.locator('main > output[data-part="time"]')).toHaveCSS(
    "translate",
    /^(none|0px)$/,
  );
});
