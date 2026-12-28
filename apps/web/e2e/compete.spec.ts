import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * Compete is a place of its own (DESIGN.md section 17h): a round, a room, the results and
 * the people one follows are its four sections, one press apart, and nowhere else.
 */
const at = (state: string, hash: string, language = "en") =>
  `/?state=${state}&lang=${language}&theme=dark${hash}`;
const section = (page: Page, name: string) =>
  page.locator(`main[data-compete] [role="tab"][data-section="${name}"]`);
const here = (page: Page) => page.evaluate(() => location.hash);

test("a round, a room, the results and the people are one press apart, and Back leads to the timer from each", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(at("session", "#/"));
  await page.locator('[data-place="compete"]').click();
  await expect(page.locator("main[data-compete] h1")).toHaveText("Compete");
  for (const [name, hash, content] of [
    ["room", "#/rooms", '[data-part="room"] form'],
    ["results", "#/competition/results", '[data-part="results-empty"]'],
    ["people", "#/people", '[data-view="people"] [data-part]'],
    ["round", "#/competition", '[data-action="competition-start"]'],
  ] as const) {
    await section(page, name).click();
    await expect.poll(() => here(page)).toBe(hash);
    await expect(section(page, name)).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(content).first()).toBeVisible();
    await expect(page.locator("main[data-compete] h1")).toHaveText("Compete");
    await expect(page.locator('[data-place="compete"]')).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page).toHaveTitle("Compete · cubehaus");
  }
  await section(page, "people").click();
  await expect.poll(() => here(page)).toBe("#/people");
  await page.keyboard.press("Escape");
  await expect.poll(() => here(page)).toBe("#/");
});

test("an open room and a person step back to their own section", async ({
  page,
}) => {
  await page.goto(at("session", `#/rooms/${"a".repeat(32)}`));
  const back = page.locator('main [data-look="back"]').last();
  await expect(back).toContainText("Compete");
  await back.click();
  await expect.poll(() => here(page)).toBe("#/rooms");
  // A page of its own, not one step further on the same way.
  await page.goto("about:blank");
  await page.goto(at("session", "#/u/someone"));
  await expect(back).toContainText("Compete");
  await back.click();
  await expect.poll(() => here(page)).toBe("#/people");
});

test("Progress is the sessions' alone: a finished round is in Compete's results", async ({
  page,
}) => {
  await page.goto(at("competition-rounds", "#/progress"));
  await expect(page.locator('main[data-part="progress"] h1')).toBeVisible();
  await expect(
    page.locator('[data-action="progress-competition"]'),
  ).toHaveCount(0);
  await page.locator('[data-place="compete"]').click();
  await section(page, "results").click();
  await expect(
    page.locator('[data-part="progress-comp-runs"] > li'),
  ).toHaveCount(7);
});

test("the sections fit a phone in both languages", async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 640 });
    for (const language of ["en", "ru"])
      for (const hash of [
        "#/competition",
        "#/rooms",
        "#/competition/results",
        "#/people",
      ]) {
        await page.goto(at("competition-rounds", hash, language));
        await expect(
          page.locator('main[data-compete] [role="tab"]'),
        ).toHaveCount(4);
        const wide = await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
        expect(wide, `${hash} ${language} ${width}`).toBeLessThanOrEqual(0);
      }
  }
});

for (const [width, height] of [
  [1440, 900],
  [390, 844],
] as const)
  test(`every section of Compete has the same tabs and room for what it holds at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const looks: string[] = [];
    for (const route of [
      "competition",
      "rooms",
      "competition/results",
      "people",
    ]) {
      await page.goto("about:blank");
      await page.goto(`/?state=session&lang=en#/${route}`);
      const panel = page.locator('[data-part="compete-section"]');
      await expect(panel).toBeVisible();
      const box = await panel.boundingBox();
      expect(box?.width, route).toBeGreaterThan(width === 390 ? 340 : 600);
      // The one that is not open: no plate round it in one section and none in another.
      looks.push(
        await page
          .locator('[data-section]:not([aria-selected="true"])')
          .first()
          .evaluate((tab) => {
            const own = getComputedStyle(tab);
            return [
              own.boxShadow,
              own.backgroundColor,
              own.font,
              Math.round(tab.getBoundingClientRect().height),
            ].join(" | ");
          }),
      );
    }
    expect(new Set(looks).size).toBe(1);
    await page.goto("about:blank");
    await page.goto("/?state=session&lang=en#/rooms");
    const form = await page
      .locator('main[data-part="room"] form')
      .boundingBox();
    expect(form?.width).toBeGreaterThan(width === 390 ? 340 : 480);
  });

test("on a phone on its side a round starts without scrolling, and the results begin with their line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(at("session", "#/competition"));
  const start = page.locator('[data-action="competition-start"]');
  await expect(start).toBeVisible();
  const [foot, bar] = [
    await start.boundingBox(),
    await page.locator('[data-part="bar"]').boundingBox(),
  ];
  expect((foot?.y ?? 999) + (foot?.height ?? 0)).toBeLessThanOrEqual(
    bar?.y ?? 0,
  );
  await page.goto("about:blank");
  await page.goto(at("competition-rounds", "#/competition/results"));
  const figure = page
    .locator('[data-part="progress-competition-chart"]')
    .first();
  await expect(figure).toBeVisible();
  const tabs = await page.locator('[data-part="settings-nav"]').boundingBox();
  const drawn = await figure.boundingBox();
  expect((drawn?.y ?? 999) - (tabs?.y ?? 0) - (tabs?.height ?? 0)).toBeLessThan(
    40,
  );
});
