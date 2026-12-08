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
