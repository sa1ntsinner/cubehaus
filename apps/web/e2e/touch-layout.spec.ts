import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// On a touch phone, in Russian (the longer words), every screen of Settings, the session
// switcher and Progress fit the screen, and a segmented value or a stepper's step is a
// 44 px target though its plate stands 2 px inside the track (DESIGN 17c, touch targets),
// and every picture shown has loaded (an empty disc where a picture should be, 2026-12-08).
test.use({
  hasTouch: true,
  isMobile: ({ browserName }, use) => use(browserName === "chromium"),
});

const sizes = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
];
const screens: [state: string, hash: string][] = [
  ["switch", ""],
  ["settings", "#/settings/session"],
  ["settings", "#/settings/timer"],
  ["settings", "#/settings/look"],
  ["settings", "#/settings/keys"],
  ["settings-data", "#/settings/data"],
  ["settings", "#/settings/more"],
  ["progress", "#/progress"],
];

/** Controls whose hit area is shorter than 44 px at their middle, by hit test. */
function shortTargets(page: Page) {
  return page.evaluate(() => {
    const short: string[] = [];
    const targets = document.querySelectorAll<HTMLElement>(
      '[data-look="segmented"] [data-part="plate-option"], [data-look="stepper"] > [data-step]',
    );
    for (const el of targets) {
      if (el.closest("[hidden],[inert]") || !el.getClientRects().length)
        continue;
      el.scrollIntoView({ block: "center", inline: "nearest" });
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      // Only what a finger can reach: the timer's solve actions under a sheet are not.
      const top = document.elementFromPoint(x, y);
      if (!top || !(top === el || el.contains(top))) continue;
      for (const dy of [-21, 21]) {
        const hit = document.elementFromPoint(x, y + dy);
        if (!hit || !(hit === el || el.contains(hit))) {
          short.push(
            `${el.dataset.value ?? el.dataset.step ?? el.textContent} ${Math.round(r.height)}px`,
          );
          break;
        }
      }
    }
    scrollTo(0, 0);
    return short;
  });
}

/** Pictures on the screen that did not load: none may stand as an empty box. Waits up
 *  to 5 s for those still on their way. */
function unloadedImages(page: Page) {
  return page.evaluate(async () => {
    const shown = () =>
      [...document.images].filter(
        (img) =>
          img.getClientRects().length > 0 &&
          !img.closest("[hidden],[inert]") &&
          // A lazy picture out of view is not asked for yet.
          !(
            img.loading === "lazy" &&
            img.getBoundingClientRect().top > innerHeight
          ),
      );
    const until = performance.now() + 5_000;
    while (shown().some((img) => !img.complete) && performance.now() < until)
      await new Promise((done) => setTimeout(done, 100));
    return shown()
      .filter((img) => !img.complete || img.naturalWidth === 0)
      .map((img) => img.currentSrc || img.alt || img.outerHTML.slice(0, 80));
  });
}

for (const size of sizes) {
  test(`at ${size.width}×${size.height} in Russian, the screens fit and their choices are 44 px to a finger`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(size);
    for (const [state, hash] of screens) {
      await page.goto(`/?state=${state}&lang=ru${hash}`);
      await expect(page.locator("html")).toHaveAttribute("lang", "ru");
      await expect(
        page.locator(hash ? 'main[data-look="page"]' : '[data-part="switch"]'),
      ).toBeVisible();
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      expect(
        wide,
        `${state}${hash} is wider than the screen`,
      ).toBeLessThanOrEqual(1);
      expect(await shortTargets(page), `${state}${hash}`).toEqual([]);
      expect(
        await unloadedImages(page),
        `${state}${hash}: pictures that did not load`,
      ).toEqual([]);
    }
  });
}

test("at 320 px in Russian, each section in view is whole and the row runs on under the screen's edge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const section of ["session", "timer", "look", "data", "more"]) {
    await page.goto(`/?state=settings&lang=ru#/settings/${section}`);
    const row = page.locator('[data-part="settings-sections"]');
    const chosen = row.locator('[role="tab"][aria-selected="true"]');
    await expect(chosen).toHaveAttribute("data-section", section);
    // The row may still be sliding to the chosen word once the fonts are in.
    await expect
      .poll(
        () =>
          chosen.evaluate((tab) => {
            const strip = tab.closest('[data-part="settings-sections"]');
            if (!strip) throw new Error("no row");
            const own = tab.getBoundingClientRect();
            return (
              own.left >= -0.5 &&
              own.right <= innerWidth + 0.5 &&
              // The row is wider than the screen: its strip reaches the edge, so the
              // words that go on pass under it instead of ending in a closed track.
              strip.getBoundingClientRect().right >= innerWidth - 1
            );
          }),
        { message: section },
      )
      .toBe(true);
  }
});

test("on a touch phone the device's own input is called Screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?state=settings&lang=ru#/settings/timer");
  await expect(page.locator("#setting-timerInput")).toHaveText("Экран");
});

// Progress on a phone on its side (DESIGN.md section 14): the controls in a column at the
// left, the plot at the right from the top to the screen's foot, the rest under both.
// Upright it is one column as before.
for (const { width, height } of [
  { width: 844, height: 390 },
  { width: 667, height: 375 },
  { width: 390, height: 844 },
]) {
  test(`Progress at ${width}×${height}: ${width > height ? "the plot beside the controls, the whole height" : "one column, the plot under the average"}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?state=progress-day&lang=ru#/progress");
    const trend = page.locator('[data-part="progress-trend"]');
    await expect(trend).toBeVisible({ timeout: 20_000 });
    const touch = await page.evaluate(
      () => matchMedia("(hover: none) and (pointer: coarse)").matches,
    );
    test.skip(!touch, "this browser does not report a touch screen");
    const box = async (part: string) => {
      const found = await page.locator(`[data-part="${part}"]`).boundingBox();
      if (!found) throw new Error(`no ${part}`);
      return found;
    };
    // Its size settles once the chart has measured itself.
    await expect
      .poll(async () => (await box("progress-trend")).height)
      .toBeGreaterThan(200);
    const plot = await box("progress-trend");
    const now = await box("progress-now");
    const range = await box("progress-range");
    const bests = await box("progress-bests");
    if (width > height) {
      expect(plot.x).toBeGreaterThanOrEqual(now.x + now.width);
      expect(plot.y).toBeLessThan(now.y);
      expect(plot.height).toBeGreaterThan(height * 0.85);
      expect(plot.y + plot.height).toBeLessThanOrEqual(height);
      // Every control of the column is on the first screen.
      expect(range.y + range.height).toBeLessThanOrEqual(height);
      expect(bests.y).toBeGreaterThanOrEqual(plot.y + plot.height);
    } else {
      expect(plot.y).toBeGreaterThan(now.y + now.height);
      expect(plot.x).toBeLessThan(now.x + now.width);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}

// Under 400 px the trainers stand three to a line (trainers.css, 2026-12-16): none runs
// under the screen's edge, so every one is in sight and whole, the chosen one too.
test("at 320 px in Russian, every trainer in the row is in sight and whole, the chosen one too", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  // The first pair is a stage of F2L: its tab is F2L's.
  for (const [route, trainer] of [
    ["cross", "cross"],
    ["pair", "f2l"],
    ["pll", "pll"],
    ["slow", "slow"],
  ] as const) {
    await page.goto(`/?state=train-learn&lang=ru#/trainers/${route}/practice`);
    const row = page.locator('[data-part="trainer-tabs"]');
    const chosen = row.locator('[role="tab"][aria-selected="true"]');
    await expect(chosen).toHaveAttribute("data-trainer", trainer);
    await expect
      .poll(
        () =>
          row.evaluate((strip) => {
            const tabs = [...strip.querySelectorAll('[role="tab"]')];
            const whole = (tab: Element) => {
              const own = tab.getBoundingClientRect();
              return (
                own.width > 0 &&
                own.left >= -0.5 &&
                own.right <= innerWidth + 0.5 &&
                tab.scrollWidth <= tab.clientWidth + 1
              );
            };
            // Nothing to scroll to: no part of the row scrolls sideways with more in it.
            const scrolls = [strip, ...strip.querySelectorAll("*")].some(
              (part) =>
                ["auto", "scroll"].includes(getComputedStyle(part).overflowX) &&
                part.scrollWidth > part.clientWidth + 1,
            );
            return {
              tabs: tabs.length,
              whole: tabs.filter(whole).length,
              scrolls,
              page: document.documentElement.scrollWidth > innerWidth,
            };
          }),
        { message: trainer },
      )
      .toEqual({ tabs: 6, whole: 6, scrolls: false, page: false });
    await expect(chosen).toBeInViewport({ ratio: 1 });
  }
});
