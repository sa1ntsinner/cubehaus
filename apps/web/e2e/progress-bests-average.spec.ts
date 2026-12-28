import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { openSwitch, sessionButton, switchRow } from "./helpers";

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
    // A WCA time stands clear of its name and ends on the home bests' decimal line.
    const homeEnd = await single
      .locator("data")
      .evaluate((element) => element.getBoundingClientRect().right);
    for (const row of await page
      .locator('[data-part="progress-official"] > div')
      .all()) {
      const { gap, end } = await row.evaluate((element) => {
        const name = element.querySelector("dt")?.getBoundingClientRect();
        const time = element.querySelector("data")?.getBoundingClientRect();
        return {
          gap: (time?.left ?? 0) - (name?.right ?? 0),
          end: time?.right ?? 0,
        };
      });
      expect(gap).toBeGreaterThanOrEqual(12);
      expect(Math.abs(end - homeEnd)).toBeLessThanOrEqual(1);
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

  // With B alone on show the bests are B's own: A's faster single is not among them.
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

test("Progress states the bests of the session on show, the profile the person's", async ({
  page,
}) => {
  // Four sessions of 3×3 (testing/bests-history.ts).
  await page.goto("/?state=progress-bests&lang=en#/progress");
  const pbs = page.locator('[data-part="progress-pbs"] data');
  const session = (name: string) =>
    page
      .locator('[data-part="progress-event"]')
      .filter({ has: page.getByText(name, { exact: true }) });
  for (const [name, figures] of [
    ["Short", ["6.16"]],
    ["Older", ["8.90", "8.97", "9.00"]],
    ["Falling", ["14.00", "16.00"]],
    ["Practice", ["6.31", "8.45", "10.48", "10.86"]],
  ] as const) {
    await session(name).click();
    await expect(session(name)).toHaveAttribute("aria-pressed", "true");
    await expect(pbs).toHaveText(figures);
  }
  // The PB is the line's own lowest point, so nothing says whose best it is.
  await page
    .locator('[data-action="progress-stat"][data-value="ao12"]')
    .click();
  const ring = page.locator('[data-part="progress-ring-label"]').first();
  const fromBest = page.locator(
    '[data-part="progress-deltas"] [data-key="best"] dt',
  );
  await expect(ring).toHaveText("best 10.48");
  await expect(fromBest).toHaveText("from best");
  await expect(page.getByText("session best")).toHaveCount(0);
  await session("Falling").click();
  await page.locator('[data-action="progress-stat"][data-value="ao5"]').click();
  await expect(ring).toHaveText("best 16.00");
  await expect(page.getByText("session best")).toHaveCount(0);

  // Faster singles stand in the other sessions: this one shows its own, with its day, and
  // opens it.
  await expect(best(page, "single").locator("data")).toHaveText("14.00");
  await expect(best(page, "single").locator("time")).toHaveAttribute(
    "datetime",
    "2026-10-14",
  );
  await best(page, "single").click();
  await expect(
    solveWindow(page).locator('[data-part="solve-window-time"]'),
  ).toHaveText("14.00");
  await page.keyboard.press("Escape");
  await expect(solveWindow(page)).toHaveCount(0);

  // An average of an archived session, not the one on the timer, opens over its solves.
  await session("Older").click();
  await expect(best(page, "ao12").locator("data")).toHaveText("9.00");
  await best(page, "ao12").click();
  await expect(
    averageWindow(page).locator('[data-part="solve-window-time"]'),
  ).toHaveText("9.00");
  await expect(lines(page)).toHaveCount(12);
  await page.keyboard.press("Escape");
  await expect(averageWindow(page)).toHaveCount(0);
  await expect(best(page, "ao12")).toBeFocused();
  await expect(sessionButton(page)).toHaveText("Practice");

  // Several: the bests of the chosen ones. Older's better ao12 is outside them, and the
  // figure over the line says so once.
  await session("Practice").click();
  await expect(pbs).toHaveText(["6.31", "8.45", "10.48", "10.86"]);
  await page
    .locator('[data-action="progress-scope"][data-value="selection"]')
    .click();
  for (const [name, on] of [
    ["Practice", true],
    ["Falling", true],
    ["Short", false],
    ["Older", false],
  ] as const) {
    if ((await session(name).getAttribute("aria-pressed")) !== String(on))
      await session(name).click();
    await expect(session(name)).toHaveAttribute("aria-pressed", String(on));
  }
  await expect(pbs).toHaveText(["6.31", "8.45", "10.48", "10.86"]);
  await page
    .locator('[data-action="progress-stat"][data-value="ao12"]')
    .click();
  await expect(fromBest).toHaveText("from the best of these");
  await expect(page.getByText("best of these")).toHaveCount(1);

  await page.evaluate(() => {
    location.hash = "#/profile";
  });
  await expect(
    page.locator('[data-part="profile-bests"] tbody tr').first().locator("td"),
  ).toHaveText(["6.16", "8.45", "9.00", "10.86"]);
});

for (const lang of ["en", "ru"] as const)
  test(`${lang}: a session that does not count for records keeps its bests to itself, and lends them again once it does`, async ({
    page,
  }) => {
    await page.goto(`/?state=progress-bests&lang=${lang}`);
    const word = lang === "en" ? "Counts for records" : "Учитывать в рекордах";
    const pbs = page.locator('[data-part="progress-pbs"] data');
    const counts = async (on: boolean) => {
      await openSwitch(page);
      await switchRow(page, "Short")
        .locator('[data-action="switch-pick"]')
        .click({ button: "right" });
      const choice = page.getByRole("menuitemcheckbox", { name: word });
      await expect(choice).toHaveAttribute("aria-checked", String(!on));
      await choice.click();
      // The menu stays, with the choice as it is now.
      await expect(choice).toHaveAttribute("aria-checked", String(on));
      await page.keyboard.press("Escape");
      await expect(choice).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.locator('[data-part="switch"]')).toHaveCount(0);
    };
    /** The single of Short's own page, of it with the timer's, and of the profile. */
    const singles = async (own: string, both: string) => {
      await page.locator('[data-place="progress"]').click();
      const scope = (value: string) =>
        page.locator(`[data-action="progress-scope"][data-value="${value}"]`);
      const plates = page.locator('[data-part="progress-event"]');
      const short = plates.filter({
        has: page.getByText("Short", { exact: true }),
      });
      await scope("session").click();
      await short.click();
      await expect(pbs.first()).toHaveText(own);
      await scope("selection").click();
      for (const plate of await plates.all())
        if ((await plate.getAttribute("aria-pressed")) !== "true")
          await plate.click();
      await expect(pbs.first()).toHaveText(both);
      await page.evaluate(() => {
        location.hash = "#/profile";
      });
      await expect(
        page
          .locator('[data-part="profile-bests"] tbody tr')
          .first()
          .locator("td")
          .first(),
      ).toHaveText(both);
      await page.goBack();
      await page.goBack();
      await expect(page.locator('main[data-part="progress"]')).toHaveCount(0);
    };
    const [fast, own] = ["6.16", "6.31"];
    await singles(fast, fast);
    await counts(false);
    await singles(fast, own);
    await counts(true);
    await singles(fast, fast);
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
  // Of its own two full solves alone.
  await expect(pbs).toHaveText(["12.50"]);
  await page.evaluate(() => {
    location.hash = "#/profile";
  });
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
