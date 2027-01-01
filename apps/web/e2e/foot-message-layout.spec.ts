import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { choose } from "./helpers";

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

/** What a line lies on, of what is read or pressed and is seen. */
const under = (line: Locator) =>
  line.evaluate((said) => {
    const at = said.getBoundingClientRect();
    const seen = (part: Element) => {
      for (let up: Element | null = part; up; up = up.parentElement)
        if (getComputedStyle(up).opacity === "0") return false;
      return part.checkVisibility({ visibilityProperty: true });
    };
    return [
      ...document.querySelectorAll<HTMLElement>(
        'main > output[data-part="time"], main [data-part="scramble-moves"], main > [data-part="scramble-picture"], main > [data-part="stats"], main > [data-part="last-actions"], main > footer > nav, main li[data-card]',
      ),
    ]
      .filter((part) => {
        const box = part.getBoundingClientRect();
        return (
          box.width > 0 &&
          seen(part) &&
          box.left < at.right &&
          at.left < box.right &&
          box.top < at.bottom &&
          at.top < box.bottom
        );
      })
      .map((part) => part.dataset.part ?? "card");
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

// In ordinary windows the offer of a backup waited unseen for ground that was there: a line
// was measured by the width it may take, not by what it draws.
for (const [name, state, sizes] of [
  [
    "Detailed",
    "event-333&rows=40",
    [
      [400, 560],
      [400, 700],
      [450, 750],
      [600, 560],
      [600, 750],
    ],
  ],
  [
    "Compact",
    "layout-times",
    [
      [400, 560],
      [400, 700],
      [450, 750],
      [600, 560],
      [600, 750],
      [600, 800],
      [650, 600],
    ],
  ],
] as const)
  for (const lang of ["en", "ru"])
    test(`${name}, in ${lang}: the offer of a backup has its room in ordinary windows`, async ({
      page,
    }) => {
      const line = page.locator('main > footer > [data-kind="copy"]');
      for (const [width, height] of sizes)
        await test.step(`${width}×${height}`, async () => {
          await page.setViewportSize({ width, height });
          await page.goto("about:blank");
          await page.goto(
            `/?state=${state}&bulk=200&test-seed=42&lang=${lang}`,
          );
          // Offered once in two weeks: every size is a first visit.
          await page.evaluate(() =>
            localStorage.removeItem("cubehaus.safety.offered"),
          );
          await page.reload();
          await expect(line).toBeVisible({ timeout: 15_000 });
          await expect.poll(() => under(line)).toEqual([]);
        });
    });

test("a line that waits for room makes the timer no longer than its window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto("/?state=event-333&rows=40&bulk=200&test-seed=42&lang=ru");
  const line = page.locator('main > footer > [data-kind="copy"]');
  await expect(line).toBeAttached({ timeout: 15_000 });
  await expect(line).toBeHidden();
  const longer = () =>
    page
      .locator("main")
      .evaluate((main) => main.scrollHeight - main.clientHeight);
  await expect.poll(longer).toBe(0);
});

// What has to be read is said in any window, over the cards where nothing else is free. An
// outside timer that is not connected and a history held by another tab went unsaid there.
for (const [width, height, state] of [
  [320, 480, "event-333"],
  [400, 560, "event-333"],
  [460, 600, "event-minx"],
  [600, 800, "layout-times"],
] as const)
  test.describe(`${state} at ${width}×${height}`, () => {
    test.use({ viewport: { width, height } });
    for (const lang of ["en", "ru"])
      for (const kind of ["hardware", "busy", "wiped"])
        test(`the ${kind} message is always said, in ${lang}`, async ({
          page,
        }) => {
          if (kind === "wiped") {
            // Solves were counted here, and the history opens empty.
            await page.addInitScript(() =>
              localStorage.setItem("cubehaus.safety.count", "120"),
            );
            await page.goto(`/?state=empty&lang=${lang}`);
          } else if (kind === "busy")
            await page.goto(`/?state=db-busy&lang=${lang}`);
          else {
            await page.goto(
              `/?state=${state}&rows=40&lang=${lang}#/settings/timer`,
            );
            await choose(page.locator("#setting-timerInput"), "stackmat");
            await page.locator('[data-place="timer"]').click();
          }
          const line = page.locator(`main > footer > [data-kind="${kind}"]`);
          await expect(line).toBeVisible({ timeout: 15_000 });
          await expect(line).toBeInViewport({ ratio: 1 });
          // On nothing that is read or pressed; the cards give way whole.
          await expect.poll(() => under(line)).toEqual([]);
          // Its plate is as wide as its word needs.
          const plate = line.locator('[data-look="plate"]');
          if (kind === "hardware")
            expect(
              await plate.evaluate((element) => {
                const word = document.createRange();
                word.selectNodeContents(element);
                const { left, right } = word.getBoundingClientRect();
                const box = element.getBoundingClientRect();
                return Math.min(left - box.left, box.right - right);
              }),
            ).toBeGreaterThanOrEqual(8);
        });
  });

// Just over the height where a small window has rules of its own the large time pushed the
// foot out of the window, and no card was left.
test("Compact ends inside its window, with a row of cards", async ({
  page,
}) => {
  for (const height of [742, 750, 770, 800])
    for (const width of [540, 600, 640, 690])
      await test.step(`${width}×${height}`, async () => {
        await page.setViewportSize({ width, height });
        await page.goto("about:blank");
        await page.goto("/?state=layout-times&test-seed=7&lang=en");
        await expect(
          page.locator('main > [data-part="scramble"]'),
        ).toHaveAttribute("data-ready", "true", { timeout: 15_000 });
        await expect(page.locator("main li[data-card]").first()).toBeInViewport(
          { ratio: 1 },
        );
        const foot = await page.locator("main > footer").boundingBox();
        if (!foot) throw Error("missing foot");
        expect(foot.y + foot.height).toBeLessThanOrEqual(height - 8);
      });
});
