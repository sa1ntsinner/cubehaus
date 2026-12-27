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
  await expect(page.locator('[data-part="practice-parts"]')).toBeVisible();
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
  const tiles = page.locator("main [data-exercise]");
  await expect(tiles).toHaveCount(9);
  const pictures = await tiles.evaluateAll((all) =>
    all.map((each) => each.querySelector("svg")?.outerHTML ?? ""),
  );
  expect(new Set(pictures).size).toBe(9);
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
      '[data-section="learn"]',
      '[data-action="practice-sets"]',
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
    await page.goto(at("learn-fast"));
    await page.locator('[data-action="trainers"]').click();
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
  // From the other sets too, and from there to the door that led to them.
  const door = page.locator('[data-action="practice-sets"]');
  await door.press("Enter");
  const set = page.locator('[data-part="sets"] li a[data-set]').nth(1);
  const href = await set.getAttribute("href");
  await set.press("Enter");
  await expect(page.locator('[data-part="sets"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(
    page.locator(`[data-part="sets"] a[href="${href}"]`),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(door).toBeFocused();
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
