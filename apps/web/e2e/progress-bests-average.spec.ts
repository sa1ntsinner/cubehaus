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

test("a folder's bests and every average of its line are of one session each, and the timer stays on its session", async ({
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
  // The best ao5 is A's own: B's quick solves between them are not in it.
  await expect(best(page, "ao5").locator("data")).toHaveText("13.67");
  await best(page, "ao5").click();
  const win = averageWindow(page);
  await expect(win.locator('[data-part="solve-window-time"]')).toHaveText(
    "13.67",
  );
  await expect(lines(page).locator('[data-part="average-time"]')).toHaveText([
    "15.00",
    "(15.20)",
    "(10.00)",
    "12.00",
    "14.00",
  ]);
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);

  // The line runs over both sessions, each average of its own session's solves: the last
  // point is A's, the same five as its best; the one before it is B's.
  await page.locator('[data-action="progress-stat"][data-value="ao5"]').click();
  await expect(
    page.locator('[data-part="progress-ring-label"]').first(),
  ).toHaveText("best 13.67");
  await page.locator('[data-part="progress-trend"]').focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(win).toBeVisible();
  await expect(win.locator('[data-part="solve-window-time"]')).toHaveText(
    "13.67",
  );
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  await page.locator('[data-part="progress-trend"]').focus();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(win).toBeVisible();
  await expect(win.locator('[data-part="solve-window-time"]')).toHaveText(
    "14.47",
  );
  await expect(lines(page).locator('[data-part="average-time"]')).toHaveText([
    "(16.10)",
    "15.10",
    "15.30",
    "(11.00)",
    "13.00",
  ]);
  // Each line opens its solve: B's open in B for the while, and closing comes back to the
  // line.
  const solveOver = solveWindow(page);
  for (const [index, time] of [
    "16.10",
    "15.10",
    "15.30",
    "11.00",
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

  // With B alone on show the bests are still the person's: the single is A's.
  await scopeWord("session").click();
  await page
    .locator('[data-part="progress-event"]')
    .filter({ has: page.getByText("B", { exact: true }) })
    .click();
  await expect(best(page, "single").locator("data")).toHaveText("10.00");
  await best(page, "single").click();
  const solve = solveWindow(page);
  await expect(solve.locator('[data-part="solve-window-time"]')).toHaveText(
    "10.00",
  );
  await page.keyboard.press("Escape");
  await expect(solve).toHaveCount(0);
  await expect(best(page, "single")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator('main[data-part="progress"]')).toHaveCount(0);
  await expect(sessionButton(page)).toHaveText("A");
});

test("the profile and Progress state the same bests, whichever session is on show", async ({
  page,
}) => {
  // Three sessions of 3×3, a best in each (testing/bests-history.ts).
  const figures = ["6.16", "8.45", "9.00", "10.86"];
  await page.goto("/?state=progress-bests&lang=en#/progress");
  const pbs = page.locator('[data-part="progress-pbs"] data');
  const session = (name: string) =>
    page
      .locator('[data-part="progress-event"]')
      .filter({ has: page.getByText(name, { exact: true }) });
  for (const name of ["Short", "Older", "Practice"]) {
    await session(name).click();
    await expect(session(name)).toHaveAttribute("aria-pressed", "true");
    await expect(pbs).toHaveText(figures);
  }
  // The line on show keeps its own lowest point, named the session's: the PB is another.
  await page
    .locator('[data-action="progress-stat"][data-value="ao12"]')
    .click();
  await expect(
    page.locator('[data-part="progress-ring-label"]').first(),
  ).toHaveText("session best 10.48");
  await expect(pbs).toHaveText(figures);

  // A best of a session that is not on show, an archived one, opens over its solves.
  await best(page, "ao12").click();
  await expect(
    averageWindow(page).locator('[data-part="solve-window-time"]'),
  ).toHaveText("9.00");
  await expect(lines(page)).toHaveCount(12);
  await page.keyboard.press("Escape");
  await expect(averageWindow(page)).toHaveCount(0);
  await expect(best(page, "ao12")).toBeFocused();
  await expect(sessionButton(page)).toHaveText("Practice");

  await page.locator('[data-action="profile"]').click();
  await expect(
    page.locator('[data-part="profile-bests"] tbody tr').first().locator("td"),
  ).toHaveText(figures);
});

test("drill solves are in no best: left out of the line, or a line of their own that names none", async ({
  page,
}) => {
  // PLL cases among full solves, and a session of cases (testing/bests-history.ts).
  await page.goto("/?state=progress-drills&lang=en#/progress");
  const pbs = page.locator('[data-part="progress-pbs"] data');
  const top = page.locator('[data-part="progress-top"]');
  const note = page.locator('[data-part="progress-drills"]');
  await expect(top).toHaveAttribute("data-count", "40");
  await expect(pbs.first()).toHaveText("10.90");
  const figures = await pbs.allTextContents();
  expect(figures).toHaveLength(3);
  await expect(note).toHaveCount(0);
  await page.locator('[data-action="progress-stat"][data-value="ao5"]').click();
  await expect(
    page.locator('[data-part="progress-ring-label"]').first(),
  ).toHaveText(`best ${figures[1]}`);
  // The best ao5 has the cases in its middle: it opens over its five full solves.
  await best(page, "ao5").click();
  await expect(lines(page).locator('[data-part="average-time"]')).toHaveText([
    "(11.60)",
    "(10.90)",
    "11.00",
    "11.10",
    "11.00",
  ]);
  await page.keyboard.press("Escape");
  await expect(averageWindow(page)).toHaveCount(0);

  await page
    .locator('[data-part="progress-event"]')
    .filter({ has: page.getByText("Cases", { exact: true }) })
    .click();
  await expect(top).toHaveAttribute("data-count", "30");
  await expect(note).toHaveText(
    "Solves on practice scrambles. Personal bests leave them out.",
  );
  await expect(page.locator('[data-part="progress-line"]')).toBeAttached();
  await expect(
    page.locator(
      '[data-part="progress-trend"] [data-part="progress-ring-label"]',
    ),
  ).toHaveCount(0);
  await expect(
    page.locator('[data-part="progress-deltas"] [data-key="best"]'),
  ).toHaveCount(0);
  await expect(pbs).toHaveText(figures);
  await page.locator('[data-action="profile"]').click();
  await expect(
    page
      .locator('[data-part="profile-bests"] tbody tr')
      .first()
      .locator("td")
      .nth(1),
  ).toHaveText(figures[1] as string);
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
