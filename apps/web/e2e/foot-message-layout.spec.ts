import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// A message in the foot of a narrow window or a tablet took a line of its own: the time
// moved up as it came, down as it went, and the cards gave up a row for it.

type Frame = { line: string; at: string };

/** Where the time, the averages and the cards stand, and what is said, on every frame. */
const film = (page: Page) =>
  page.addInitScript(() => {
    const frames: Frame[] = [];
    Object.assign(window, { frames });
    const look = () => {
      const main = document.querySelector("main");
      const parts = [
        ':scope > output[data-part="time"]',
        ':scope > [data-part="stats"]',
        '[data-part="solves"]',
        "li[data-card]",
      ].map((part) => main?.querySelector<HTMLElement>(part));
      if (
        main &&
        parts.every(Boolean) &&
        document.fonts.status === "loaded" &&
        main.querySelector('[data-part="scramble"][data-ready="true"]')
      )
        frames.push({
          line: [
            ...main.querySelectorAll<HTMLElement>(
              '[data-part="notice"], [data-part="db-state"]',
            ),
          ]
            .filter((line) => getComputedStyle(line).visibility === "visible")
            .map((line) => line.textContent)
            .join(),
          at: parts
            .map((part) => {
              const box = part?.getBoundingClientRect();
              return box && [box.top, box.height].map(Math.round).join("+");
            })
            .join(" "),
        });
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });

/** The parts' places in the 12 frames before and after each change of what is said. */
const around = (page: Page) =>
  page.evaluate(() => {
    const { frames } = window as unknown as { frames: Frame[] };
    return frames.flatMap(({ line }, i) =>
      i > 0 && line !== frames[i - 1]?.line
        ? [
            {
              line,
              places: [
                ...new Set(
                  frames.slice(Math.max(0, i - 12), i + 13).map(({ at }) => at),
                ),
              ],
            },
          ]
        : [],
    );
  });

for (const [width, height, touch] of [
  [460, 600, false],
  [600, 800, false],
  [768, 1024, true],
  [820, 1180, true],
  [1024, 768, true],
] as const)
  test.describe(`at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch });
    for (const lang of ["en", "ru"])
      test(`the foot's messages move nothing as they come and go, in ${lang}`, async ({
        page,
      }) => {
        await film(page);
        await page.goto(`/?state=event-333&rows=40&bulk=200&lang=${lang}`);
        const kept = page.locator('[data-part="db-state"][data-kind="copy"]');
        await expect(kept).toBeVisible({ timeout: 15_000 });
        // Whole, and on nothing that is read or pressed.
        const box = await kept.boundingBox();
        if (!box) throw Error("missing line");
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        const under = await page.evaluate(
          ({ x, y, width, height }) =>
            [
              ...document.querySelectorAll<HTMLElement>(
                'main > :is(output[data-part="time"], [data-part="scramble"], [data-part="scramble-picture"], [data-part="stats"]), main li[data-card], main > footer > nav',
              ),
            ]
              .filter((part) => {
                const box = part.getBoundingClientRect();
                return (
                  box.width > 0 &&
                  box.left < x + width &&
                  x < box.right &&
                  box.top < y + height &&
                  y < box.bottom
                );
              })
              .map((part) => part.dataset.part ?? part.dataset.action),
          box,
        );
        expect(under).toEqual([]);
        await page.locator("main").focus();
        await page.keyboard.press("i");
        const notice = page.locator('[data-part="notice"]');
        await expect(notice).toBeVisible();
        await expect(notice).toHaveCount(0, { timeout: 8000 });
        await expect(kept).toBeVisible();
        await page.waitForTimeout(300);
        const changes = await around(page);
        expect(changes.length).toBeGreaterThanOrEqual(3);
        for (const { line, places } of changes)
          expect(places, `as “${line}” came`).toHaveLength(1);
      });
  });

test("with no free ground what happened is said over the cards, which step back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 460, height: 600 });
  await page.goto("/?state=event-minx&rows=40&lang=ru");
  const cards = page.locator('main > [data-part="file"]');
  await expect(cards.locator("li[data-card]").first()).toBeVisible();
  await page.locator("main").focus();
  await page.keyboard.press("i");
  await expect(page.locator('[data-part="notice"]')).toBeInViewport({
    ratio: 1,
  });
  await expect(cards).toHaveCSS("opacity", "0");
  await expect(page.locator('[data-part="notice"]')).toHaveCount(0, {
    timeout: 8000,
  });
  await expect(cards).toHaveCSS("opacity", "1");
});
