import type { Locator } from "@playwright/test";
import { expect, test } from "./fixtures";

const settle = (sheet: Locator) =>
  sheet.evaluate(async (dialog) => {
    await new Promise(requestAnimationFrame);
    await Promise.all(
      dialog
        .getAnimations({ subtree: true })
        .map((a) => a.finished.catch(() => {})),
    );
    await new Promise(requestAnimationFrame);
  });

for (const viewport of [
  { width: 393, height: 852 },
  { width: 320, height: 568 },
]) {
  test(`the open folder scrolls with the next row at ${viewport.width}px`, async ({
    browser,
  }) => {
    const page = await browser.newPage({
      viewport,
      hasTouch: true,
      isMobile: true,
    });
    await page.goto("/?state=switch-group&lang=en&theme=dark");
    const sheet = page.locator('dialog[data-part="switch"]');
    const folder = sheet.locator(
      '[data-tile="folder"] [data-action="switch-pick"]',
    );
    const band = sheet.locator('[data-part="switch-band"]');
    const plus = sheet.locator('[data-action="switch-new-foot"]');
    await expect(folder).toBeVisible();
    await settle(sheet);
    const top = () =>
      folder.evaluate((button) => button.getBoundingClientRect().top);
    const start = await top();
    // Tap one point repeatedly. Locator.tap may scroll a button before pressing it.
    const tap = () => page.touchscreen.tap(viewport.width / 4, start + 56);
    await tap();
    await expect(band.locator('[data-tile="session"]')).toHaveCount(7);
    await expect(plus).toBeVisible();
    await settle(sheet);
    await expect.poll(top).toBeCloseTo(start, 0);
    await tap();
    await expect(band).toHaveCount(0);
    await settle(sheet);
    await expect.poll(top).toBeCloseTo(start, 0);
    await tap();
    await expect(plus).toBeVisible();
    await settle(sheet);
    await expect.poll(top).toBeCloseTo(start, 0);
    await expect(
      sheet.locator('[data-part="switch-band"] + li'),
    ).toBeInViewport();
    // A painted strip with pointer-events:none passes a hit test even when opaque.
    expect(
      await sheet.evaluate((s) => getComputedStyle(s, "::after").content),
    ).toBe("none");
    const position = () =>
      plus.evaluate((button) => button.getBoundingClientRect().top);
    const before = await position();
    await sheet.evaluate((s) => {
      s.scrollTop += 64;
    });
    expect(await position()).toBeCloseTo(before - 64, 0);
    await page.touchscreen.tap(viewport.width / 4, start);
    await expect(band).toHaveCount(0);
    await settle(sheet);
    await expect.poll(top).toBeCloseTo(start - 64, 0);
    await page.touchscreen.tap(viewport.width / 4, start);
    await expect(plus).toBeVisible();
    await settle(sheet);
    await expect.poll(top).toBeCloseTo(start - 64, 0);
    // A selection change while scrolled must not send the foot across the cards.
    const drift = await sheet.evaluate(async (s) => {
      const places = s.querySelector('[data-part="switch-places"]');
      const card = s.querySelector<HTMLElement>(
        '[data-part="switch-band"] [data-action="switch-pick"]',
      );
      if (!places || !card) throw new Error("Missing card or footer");
      const y = () => places.getBoundingClientRect().top + s.scrollTop;
      const initial = y();
      s.scrollTop = s.scrollHeight;
      card.focus({ preventScroll: true });
      await new Promise(requestAnimationFrame);
      return Math.abs(y() - initial);
    });
    expect(drift).toBeLessThan(1);
    await plus.tap();
    await expect(sheet).toHaveAttribute("data-view", "new");
    await page.close();
  });

  test(`closing a scrolled folder holds the card only until the list fits at ${viewport.width}px`, async ({
    browser,
  }) => {
    const page = await browser.newPage({
      viewport,
      hasTouch: true,
      isMobile: true,
    });
    await page.goto("/?state=switch-group&lang=en&theme=dark");
    const sheet = page.locator('dialog[data-part="switch"]');
    const folder = sheet.locator(
      '[data-tile="folder"] [data-action="switch-pick"]',
    );
    const band = sheet.locator('[data-part="switch-band"]');
    const scroll = (to: number) =>
      sheet.evaluate(async (s, to) => {
        s.scrollTop = to;
        await new Promise(requestAnimationFrame);
        return s.scrollTop;
      }, to);
    const bottom = () =>
      sheet.evaluate((s) => {
        const foot = s.querySelector('[data-part="switch-places"]');
        if (!foot) throw new Error("Missing footer");
        return {
          end: s.scrollHeight - s.clientHeight,
          gap:
            s.getBoundingClientRect().bottom -
            foot.getBoundingClientRect().bottom,
          margin: getComputedStyle(foot).marginBottom,
        };
      });
    await expect(folder).toBeVisible();
    await settle(sheet);
    await scroll(10000);
    const normal = await bottom();
    await scroll(0);
    await folder.tap();
    await expect(band).toBeVisible();
    await settle(sheet);
    expect(await scroll(150)).toBe(150);
    const box = () =>
      folder.evaluate((button) => button.getBoundingClientRect().top);
    // The plate scales while it is pressed, so its top is read only once
    // two readings a frame apart agree.
    const steady = async () => {
      let last = await box();
      await expect
        .poll(async () => {
          await page.evaluate(() => new Promise(requestAnimationFrame));
          const now = await box();
          const same = Math.abs(now - last) < 0.05;
          last = now;
          return same;
        })
        .toBe(true);
      return last;
    };
    const before = await steady();
    await page.touchscreen.tap(viewport.width / 4, Math.max(12, before + 56));
    await expect(band).toHaveCount(0);
    await settle(sheet);
    expect(await steady()).toBeCloseTo(before, 0);
    expect(await sheet.evaluate((s) => s.scrollTop)).toBe(150);
    // The shorter phone has a natural scroll range. The room must go
    // while still away from the top, as soon as that range suffices.
    if (viewport.width === 320) expect(normal.end).toBeGreaterThan(0);
    expect(await scroll(normal.end)).toBe(normal.end);
    await expect.poll(bottom).toEqual(normal);
    await scroll(0);
    expect(await scroll(10000)).toBe(normal.end);
    expect(await bottom()).toEqual(normal);
    await page.close();
  });
}
