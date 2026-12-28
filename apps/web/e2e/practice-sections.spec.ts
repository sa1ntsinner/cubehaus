import { expect, type Page, test } from "@playwright/test";

const at = (state: string, hash = "", lang = "en") =>
  `/?state=${state}&algorithms=1&lang=${lang}&theme=dark${hash}`;
const tab = (page: Page, section: string) =>
  page.locator(`[role="tab"][data-section="${section}"]`);
const chosen = (page: Page) =>
  page.locator('[role="tab"][aria-selected="true"]');

test("Practice opens where it was left, and its sections are no steps back", async ({
  page,
}) => {
  await page.goto(at("learn-fast"));
  await page.locator('[data-action="trainers"]').click();
  await expect(page.locator('[role="tab"]')).toHaveText(["Learn", "Exercises"]);
  await expect(chosen(page)).toHaveText("Learn");
  await tab(page, "exercises").click();
  await expect(page).toHaveURL(/#\/trainers\/exercises$/);
  await page.goBack();
  await expect(page.locator('[data-part="practice"]')).toHaveCount(0);
  await page.locator('[data-action="trainers"]').click();
  await expect(chosen(page)).toHaveText("Exercises");
  await page.reload();
  await expect(chosen(page)).toHaveText("Exercises");
});

test("the arrows walk the sections, and a digit opens its part from both", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(at("learn-fast", "#/trainers/learn"));
  await expect(page.locator('[data-part="practice-puzzles"]')).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(chosen(page)).toHaveText("Exercises");
  await page.keyboard.press("ArrowRight");
  await expect(chosen(page)).toHaveText("Exercises");
  await page.keyboard.press("3");
  await expect(page).toHaveURL(/#\/train\/oll\/learn$/);
});

test("nothing on Practice names a weak case or runs cases of several sets", async ({
  page,
}) => {
  for (const [lang, bad] of [
    ["en", /weak|mistake|worst|review|practise [A-Z][a-z]?,/i],
    ["ru", /слаб|ошибк|худш|повторить|тренировать [A-Z][a-z]?,/i],
  ] as const)
    for (const section of ["learn", "exercises"]) {
      await page.goto(at("learn-fast", `#/trainers/${section}`, lang));
      await expect(page.locator("main li a").first()).toBeVisible();
      expect(
        await page.locator('main[data-part="practice"]').innerText(),
      ).not.toMatch(bad);
      const routes = await page
        .locator('main[data-part="practice"] a')
        .evaluateAll((all) => all.map((each) => each.getAttribute("href")));
      expect(routes).not.toContain("#/weak");
      expect(routes).not.toContain("#/trainers/worst");
    }
});

test("each exercise has a picture of its own", async ({ page }) => {
  await page.goto(at("learn-fast", "#/trainers/exercises"));
  const folded = page.locator(
    '[data-action="practice-fold"][aria-expanded="false"]',
  );
  await expect(folded).toHaveCount(5);
  while (await folded.count()) await folded.first().click();
  const tiles = page.locator("main [data-exercise]");
  const count = await tiles.count();
  expect(count).toBeGreaterThan(17);
  const pictures = await tiles.evaluateAll((all) =>
    all.map((each) =>
      each.querySelector("svg")
        ? (each.querySelector('[data-part="cell-picture"]')?.innerHTML ?? "")
        : "",
    ),
  );
  expect(new Set(pictures).size).toBe(count);
  expect(pictures).not.toContain("");
  await expect(page.locator('main [data-weight="primary"]')).toHaveCount(0);
});

/** Where Practice leads in so many presses; it opens on the section left last. */
const WAYS: [name: string, presses: string[], lands: RegExp][] = [
  [
    "PLL's time attack",
    [
      '[data-solve-part="pll"]',
      '[data-action="part-review"]',
      '[data-exercise="attack"]',
    ],
    /pll\/practice\/attack$/,
  ],
  [
    "the metronome",
    ['[data-section="exercises"]', '[data-exercise="slow"]'],
    /slow\/practice$/,
  ],
  [
    "the X-cross",
    ['[data-section="exercises"]', '[data-exercise="cross-xcross"]'],
    /xcross\/practice$/,
  ],
  [
    "a set of the 2×2",
    [
      '[data-section="learn"][role="tab"]',
      '[data-section="222"] [data-action="practice-fold"]',
      '[data-entry="two-cll"]',
    ],
    /two-cll\/learn$/,
  ],
  [
    "OLL's guide",
    ['[data-solve-part="oll"]', '[data-action="guide-open"]'],
    /oll\/guide$/,
  ],
];
test("each thing to practise has one short way to it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(at("learn-fast"));
  for (const [name, presses, lands] of WAYS) {
    // From its first screen: the place itself opens where it was left (nav/kept.ts).
    await page.goto(at("learn-fast", "#/trainers"));
    for (const press of presses)
      await page.locator(`main ${press}`).first().click();
    await expect(page, name).toHaveURL(lands);
  }
});

test("Escape from a set gives the keyboard back to the row that opened it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(at("learn-fast", "#/trainers/learn"));
  const row = page.locator('[data-solve-part="oll"]');
  for (const open of [
    () => row.press("Enter"),
    () => row.click(),
    () => page.keyboard.press("3"),
  ]) {
    await expect(row).toBeVisible();
    await open();
    await expect(page).toHaveURL(/#\/train\/oll\/learn$/);
    await expect(page.locator('[data-part="practice"]')).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/#\/trainers\/learn$/);
    await expect(row).toBeFocused();
  }
  // From a set of another puzzle too, whose group was opened for it: it is still open.
  const heading = page.locator(
    '[data-section="222"] [data-action="practice-fold"]',
  );
  await heading.press("Enter");
  await expect(heading).toHaveAttribute("aria-expanded", "true");
  const set = page.locator('[data-section="222"] li a[data-set]').nth(1);
  await set.press("Enter");
  await expect(page.locator('[data-part="practice"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(set).toBeFocused();
});

test("the ring of Practice's tabs is whole inside their row", async ({
  page,
}) => {
  await page.goto(at("learn-fast", "#/trainers/learn"));
  await expect(page.locator('[data-part="practice"]')).toHaveAttribute(
    "data-for",
    /./,
  );
  await chosen(page).focus();
  await page.keyboard.press("ArrowRight");
  await expect(chosen(page)).toBeFocused();
  const past = await chosen(page).evaluate((tab) => {
    const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(tab);
    const reach =
      Number.parseFloat(outlineWidth) + Number.parseFloat(outlineOffset);
    const row = tab.closest("[data-tabs]")?.getBoundingClientRect();
    const box = tab.getBoundingClientRect();
    return {
      drawn: outlineStyle,
      over: Math.max(
        (row?.top ?? 0) - (box.top - reach),
        box.bottom + reach - (row?.bottom ?? 0),
      ),
    };
  });
  expect(past.drawn).toBe("solid");
  expect(past.over).toBeLessThanOrEqual(0);
});

for (const tab of ["learn", "exercises"])
  test(`${tab} names stay between the edges of their group, including open OH`, async ({
    page,
  }) => {
    for (const lang of ["en", "ru"]) {
      await page.goto(at("learn-fast", `#/trainers/${tab}`, lang));
      const folded = page.locator(
        '[data-action="practice-fold"][aria-expanded="false"]',
      );
      await expect(folded.first()).toBeVisible();
      while (await folded.count()) await folded.first().click();
      await page.evaluate(() => document.fonts.ready);
      for (const width of [390, 320, 359, 360, 375, 414, 430]) {
        await page.setViewportSize({ width, height: 844 });
        const outside = await page
          .locator('main[data-part="practice"] [data-part="cell-word"]')
          .evaluateAll((labels) =>
            labels
              .filter((label) => {
                const group = label
                  .closest("section")
                  ?.querySelector("h2")
                  ?.getBoundingClientRect();
                const range = document.createRange();
                range.selectNodeContents(label);
                const text = range.getBoundingClientRect();
                return (
                  !group ||
                  text.left < group.left - 0.5 ||
                  text.right > group.right + 0.5
                );
              })
              .map((label) => label.textContent),
          );
        expect(outside, lang + " " + width).toEqual([]);
      }
    }
  });
