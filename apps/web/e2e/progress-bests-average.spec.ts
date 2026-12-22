import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { sessionButton } from "./helpers";

// The bests on Progress open as they do on the timer: a single in the solve window, an
// average in the average window over its own solves; the WCA's go to the WCA site.
// Named to end in `average.spec.ts`, so WebKit runs it too (playwright.config.ts).

const best = (page: Page, name: string) =>
  page.locator(
    `[data-part="progress-pbs"] [data-name="${name}"] [data-action="progress-best"]`,
  );
const solveWindow = (page: Page) =>
  page.locator('dialog[data-part="solve-window"]');
const averageWindow = (page: Page) =>
  page.locator('dialog[data-part="average-window"]');
const lines = (page: Page) =>
  averageWindow(page).locator('[data-part="average-window-lines"] > li');

/** Waits for a window's opening move to end, so what is measured is where it rests. */
const settled = (window: Locator) =>
  window.evaluate((element) =>
    Promise.all(element.getAnimations().map(({ finished }) => finished)),
  );

/** A linked WCA ID with its records kept for the day (account/wca-records.ts). */
async function linkWca(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "cubehaus.account.v1",
      JSON.stringify({ methods: [{ provider: "wca", wcaId: "2016TEST01" }] }),
    );
    localStorage.setItem(
      "cubehaus.wca.v1",
      JSON.stringify({
        wcaId: "2016TEST01",
        at: Date.now(),
        records: { "333": { single: 812, average: 1034 } },
      }),
    );
  });
}

for (const lang of ["en", "ru"] as const) {
  test(`${lang}: a best opens from the keyboard in its window, and closing comes back to it`, async ({
    page,
  }) => {
    await linkWca(page);
    await page.goto(`/?state=progress&lang=${lang}#/progress`);
    const single = best(page, "single");
    await expect(single).toBeVisible();
    const value = await single.locator("data").textContent();

    await single.focus();
    await page.keyboard.press("Enter");
    const solve = solveWindow(page);
    await expect(solve).toBeVisible();
    await expect(solve.locator('[data-part="solve-window-time"]')).toHaveText(
      value ?? "",
    );
    await page.keyboard.press("Escape");
    await expect(solve).toHaveCount(0);
    // Esc was the window's: Progress stays, the keys on the row.
    await expect(page.locator('main[data-part="progress"]')).toBeVisible();
    await expect(single).toBeFocused();

    const ao5 = best(page, "ao5");
    const average = await ao5.locator("data").textContent();
    await ao5.focus();
    await page.keyboard.press("Space");
    const win = averageWindow(page);
    await expect(win).toBeVisible();
    await expect(win.locator('[data-part="solve-window-time"]')).toHaveText(
      average ?? "",
    );
    await expect(lines(page)).toHaveCount(5);
    await expect(
      win.locator('[data-part="average-window-lines"] > li[data-dropped]'),
    ).toHaveCount(2);
    // A line opens its solve, as in the timer's own average window.
    await lines(page).first().locator("button").click();
    await expect(solve).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(solve).toHaveCount(0);
    await expect(win).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(win).toHaveCount(0);
    await expect(ao5).toBeFocused();

    // The WCA's records go to the person's page on the WCA site, outside the app.
    const wca = page.locator(
      '[data-part="progress-official"] [data-action="progress-wca"]',
    );
    await expect(wca).toHaveCount(2);
    for (const link of await wca.all()) {
      await expect(link).toHaveAttribute(
        "href",
        "https://www.worldcubeassociation.org/persons/2016TEST01?event=333",
      );
      await expect(link).toHaveAttribute("target", "_blank");
    }
    // The rows keep their look: no line under a figure.
    for (const row of [single, ao5, ...(await wca.all())])
      expect(
        await row.evaluate(
          (element) => getComputedStyle(element).textDecorationLine,
        ),
      ).toBe("none");
  });
}

test("a best of several sessions opens over its own solves, and the timer stays on its session", async ({
  page,
}) => {
  await page.goto("/?state=progress-scopes#/progress");
  const scopeWord = (name: string) =>
    page.locator(`[data-action="progress-scope"][data-value="${name}"]`);
  await scopeWord("folder").click();
  await expect(page.locator('[data-part="progress-top"]')).toHaveAttribute(
    "data-count",
    "105",
  );
  // The folder's best ao5 takes both sessions' solves, two of them started the same
  // minute (seed.ts, progress-scopes): the first 12.00, ending on B's 13.00.
  await expect(best(page, "ao5").locator("data")).toHaveText("12.00");
  await best(page, "ao5").click();
  const win = averageWindow(page);
  await expect(win).toBeVisible();
  await expect(win.locator('[data-part="solve-window-time"]')).toHaveText(
    "12.00",
  );
  await expect(lines(page).locator('[data-part="average-time"]')).toHaveText([
    "(15.30)",
    "(10.00)",
    "11.00",
    "12.00",
    "13.00",
  ]);
  // Each line opens its solve, A's as B's: a solve of the other session opens in its own
  // session for the while, and closing comes back to the line.
  const solveOver = solveWindow(page);
  for (const [index, time] of [
    "15.30",
    "10.00",
    "11.00",
    "12.00",
    "13.00",
  ].entries()) {
    const line = lines(page)
      .nth(index)
      .locator('[data-action="average-solve"]');
    await expect(line).not.toHaveAttribute("aria-disabled");
    await line.click();
    await expect(
      solveOver.locator('[data-part="solve-window-time"]'),
    ).toHaveText(time);
    await page.keyboard.press("Escape");
    await expect(solveOver).toHaveCount(0);
    await expect(line).toBeFocused();
  }
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);

  // B's own best, from the session word: B opens on the timer for the while.
  await scopeWord("session").click();
  await page
    .locator('[data-part="progress-event"]')
    .filter({ has: page.getByText("B", { exact: true }) })
    .click();
  await expect(best(page, "single").locator("data")).toHaveText("11.00");
  await best(page, "single").click();
  const solve = solveWindow(page);
  await expect(solve.locator('[data-part="solve-window-time"]')).toHaveText(
    "11.00",
  );
  await page.keyboard.press("Escape");
  await expect(solve).toHaveCount(0);
  await expect(best(page, "single")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator('main[data-part="progress"]')).toHaveCount(0);
  await expect(sessionButton(page)).toHaveText("A");
});

test.describe("on a phone", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  for (const lang of ["en", "ru"] as const)
    test(`${lang}: each best is a finger-sized row that opens with a tap`, async ({
      page,
    }) => {
      await linkWca(page);
      await page.goto(`/?state=progress&lang=${lang}#/progress`);
      const rows = page.locator(
        '[data-part="progress-bests"] :is([data-action="progress-best"], [data-action="progress-wca"])',
      );
      await expect(rows).toHaveCount(5);
      for (const row of await rows.all()) {
        // The press reaches past the figures: the row's plate (progress.css).
        const target = await row.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const plate = getComputedStyle(element, "::after");
          return {
            height: Math.max(
              box.height + 2 * Number.parseFloat(plate.top) * -1,
              Number.parseFloat(plate.minHeight),
            ),
          };
        });
        expect(target.height).toBeGreaterThanOrEqual(44);
      }
      for (const name of ["single", "ao12"]) {
        const row = best(page, name);
        await row.scrollIntoViewIfNeeded();
        await row.tap();
        const win = name === "single" ? solveWindow(page) : averageWindow(page);
        await expect(win).toBeVisible();
        await settled(win);
        if (name === "ao12") await expect(lines(page)).toHaveCount(12);
        await win.locator('[data-action="dialog-close"]').tap();
        await expect(win).toHaveCount(0);
      }
      await expect(page.locator('main[data-part="progress"]')).toBeVisible();
    });
});

test("returning from a personal best by pointer keeps the row without the keyboard outline", async ({
  page,
}) => {
  await page.goto("/?state=progress&lang=en#/progress");
  const single = best(page, "single");
  await single.click();
  await solveWindow(page).locator('[data-action="dialog-close"]').click();
  await expect(solveWindow(page)).toHaveCount(0);
  await expect(single).toBeFocused();
  const ring = () =>
    single.evaluate((el) => getComputedStyle(el, "::after").outlineStyle);
  await expect.poll(ring).toBe("none");
  await page.keyboard.press("Enter");
  await expect(solveWindow(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(single).toBeFocused();
  await expect.poll(ring).toBe("solid");
});
