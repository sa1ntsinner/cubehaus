import type { Page } from "@playwright/test";
import type { drawScrambles } from "../src/testing/scramble-lines";
import { expect, test } from "./fixtures";

// The box of a scramble keeps one height per event, so nothing under it moves from one
// scramble to the next (DESIGN.md section 4). Scrambles are random and one in hundreds is
// long enough to need a line more: thousands of each long puzzle go through the timer's own
// box here (testing/scramble-lines.tsx), at every phone width.

const EVENTS = [
  "444",
  "444bf",
  "555",
  "555bf",
  "666",
  "777",
  "sq1",
  "minx",
  "clock",
  "fto",
];
const PHONES = [
  [320, 568],
  [360, 740],
  [375, 667],
  [390, 844],
  [393, 852],
  [430, 932],
  [480, 854],
] as const;
const MANY = 2000;

type Host = Window & {
  cubehausDrawScrambles: typeof drawScrambles;
  cubehausLongScrambles: (event: string, count: number) => string[];
};

async function open(page: Page, event: string) {
  await page.goto(`/?state=event-${event}&lang=en&test-lines=1`);
  await expect(
    page.locator(
      `main > [data-part="scramble"][data-ready="true"][data-event="${event}"]`,
    ),
  ).toBeVisible({ timeout: 15_000 });
  await page.waitForFunction(() => "cubehausDrawScrambles" in window);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** The puzzle's own size of letters (`fitted` false), or stepped down as the app does. */
const draw = (
  page: Page,
  event: string,
  { count = MANY, size = 100, fitted = true } = {},
) =>
  page.evaluate(
    ([event, count, size, fitted]) => {
      const host = window as unknown as Host;
      const main = document.querySelector("main") as HTMLElement;
      const had = main.style.getPropertyValue("--size-scramble");
      main.style.setProperty("--size-scramble", String(size / 100));
      try {
        return host.cubehausDrawScrambles(
          event as Parameters<typeof drawScrambles>[0],
          host.cubehausLongScrambles(event, count),
          fitted,
        );
      } finally {
        main.style.setProperty("--size-scramble", had);
      }
    },
    [event, count, size, fitted] as const,
  );

for (const [width, height] of PHONES)
  test.describe(`${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test("no long scramble takes more than its reserved lines", async ({
      page,
      browserName,
    }) => {
      const main = [320, 390, 430].includes(width);
      test.setTimeout(240_000);
      let alone = 0;
      for (const event of EVENTS) {
        await open(page, event);
        // As the browser breaks them, some do end on a move alone: there is something to
        // keep from it.
        alone += (await draw(page, event, { count: 400, fitted: false })).lone;
        for (const size of width === 390 ? [70, 100, 150] : [100]) {
          // WebKit draws them three times slower, and wraps them the same; thousands at
          // the two ends and the middle find the rare long one.
          const count =
            browserName === "webkit" || size !== 100 || !main ? 400 : MANY;
          const { drawn, reserved, most, off, lone, smallest, worst } =
            await draw(page, event, { size, count });
          const where = `${event} at ${size} %: ${worst}`;
          expect(drawn).toBe(count);
          expect(most, where).toBeLessThanOrEqual(reserved);
          expect(off, where).toBeLessThanOrEqual(1);
          expect(smallest, where).toBeGreaterThan(7);
          // No move is left alone on the last line.
          if (size === 100) expect(lone, event).toBe(0);
        }
      }
      expect(alone).toBeGreaterThan(0);
    });
  });

test("on a computer the lines hold at every size of the letters", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const event of EVENTS) {
    await open(page, event);
    for (const size of [70, 90, 100, 120, 150]) {
      const { reserved, most, off, worst } = await draw(page, event, {
        count: 200,
        size,
      });
      const where = `${event} at ${size} %: ${worst}`;
      expect(most, where).toBeLessThanOrEqual(reserved);
      expect(off, where).toBeLessThanOrEqual(1);
    }
  }
});

// WebKit measured a line whose last two moves were kept together a quarter of a pixel too
// short, and broke it in two: the time stood half a line lower for some scrambles.
test("a scramble of one line on a computer stays on one", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const event of ["333", "333oh", "222"]) {
    await open(page, event);
    const { reserved, over, worst } = await draw(page, event, {
      count: 400,
      fitted: false,
    });
    expect(reserved, event).toBe(1);
    expect(over, `${event}: ${worst}`).toBe(0);
  }
});

test.describe("at 390 px", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("the lines hold until the font is there, or without it", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.route(/geistmono/, (route) => route.abort());
    for (const event of EVENTS) {
      await open(page, event);
      const { reserved, most, off, worst } = await draw(page, event, {
        count: 400,
      });
      expect(most, `${event}: ${worst}`).toBeLessThanOrEqual(reserved);
      expect(off, `${event}: ${worst}`).toBeLessThanOrEqual(1);
    }
  });

  test("the lines hold with reduced motion", async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    // Two puzzles are enough: it changes how a scramble comes, not where its lines break.
    for (const event of ["777", "sq1"]) {
      await open(page, event);
      const { reserved, most, off, worst } = await draw(page, event, {
        count: 400,
      });
      expect(most, `${event}: ${worst}`).toBeLessThanOrEqual(reserved);
      expect(off, `${event}: ${worst}`).toBeLessThanOrEqual(1);
    }
  });

  test("the check sees a scramble that outgrows its lines", async ({
    page,
  }) => {
    await open(page, "666");
    const { over, off } = await draw(page, "666", { fitted: false });
    expect(over).toBeGreaterThan(0);
    expect(off).toBeGreaterThan(1);
  });
});
