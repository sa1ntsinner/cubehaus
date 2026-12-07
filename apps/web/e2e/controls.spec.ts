import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { enableAlgorithms } from "./helpers";

// The shared controls (DESIGN.md section 17c): the segmented choice walked by the keys as
// a radio group, the way back as a button with a body on every screen, and the trainers'
// practice loops run from the keys alone.

const level = (page: Page, id: string) =>
  page.locator(`[data-action="tr-level"][data-level="${id}"]`);

/**
 * A new level reloads the task; the row is away for that moment and takes no key. The
 * key is pressed until the row, back with the focus, hears it.
 */
async function press(page: Page, key: string, id: string) {
  await expect(async () => {
    await page.keyboard.press(key);
    await expect(level(page, id)).toHaveAttribute("aria-checked", "true", {
      timeout: 400,
    });
    await expect(level(page, id)).toBeFocused({ timeout: 400 });
  }).toPass({ timeout: 10_000 });
}

async function openTrainer(page: Page, trainer: string) {
  await page.evaluate((hash) => {
    location.hash = hash;
  }, `#/trainers/${trainer}/practice`);
  await expect(
    page.locator(`[data-part="tr-task"][data-trainer="${trainer}"]`),
  ).not.toHaveAttribute("data-phase", "loading");
  await expect(
    page.locator('[data-part="screen-layer"][data-moving]'),
  ).toHaveCount(0);
}

test("a segmented choice is one Tab stop, walked and chosen by the arrows", async ({
  page,
}) => {
  await enableAlgorithms(page);
  await openTrainer(page, "cross");
  const group = page.locator('[data-part="train-show"] [role="radiogroup"]');
  await expect(group.locator('[role="radio"]')).toHaveCount(5);
  // One Tab stop: the value in use.
  await expect(group.locator('[tabindex="0"]')).toHaveCount(1);
  await expect(level(page, "seven")).toHaveAttribute("tabindex", "0");
  await level(page, "seven").focus();
  await page.keyboard.press("ArrowRight");
  await expect(level(page, "eight")).toHaveAttribute("aria-checked", "true");
  await expect(level(page, "eight")).toBeFocused();
  await expect(level(page, "seven")).toHaveAttribute("aria-checked", "false");
  await press(page, "End", "any");
  // The ends stop the walk.
  await page.keyboard.press("ArrowRight");
  await expect(level(page, "any")).toBeFocused();
  await press(page, "Home", "five");
  await page.keyboard.press("ArrowLeft");
  await expect(level(page, "five")).toHaveAttribute("aria-checked", "true");
  // The bright plate stands under the value in use, and only there.
  await expect(group.locator("[data-on]")).toHaveCount(1);
  await expect(group).toHaveAttribute("data-placed", "");
});

test("the rate's plates keep their arrows: the scramble stays while they walk", async ({
  page,
}) => {
  await enableAlgorithms(page);
  await openTrainer(page, "slow");
  const heard = page.locator(
    '[data-trainer="slow"] [data-part="scramble-heard"]',
  );
  const scramble = await heard.textContent();
  const three = page.locator('[data-action="tr-rate"][data-rate="3"]');
  await three.click();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(three).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.locator('[data-action="tr-rate"][data-rate="4"]'),
  ).toHaveAttribute("aria-checked", "true");
  await expect(page.locator('section[data-trainer="slow"]')).toHaveAttribute(
    "data-rate",
    "4",
  );
  await expect(heard).toHaveText(scramble as string);
});

test("the way back is a button with a body at the top left of every screen", async ({
  page,
}) => {
  await enableAlgorithms(page);
  const places: string[] = [];
  for (const [hash, screen] of [
    ["#/progress", 'main[data-part="progress"]'],
    ["#/settings", 'main[data-part="settings"]:not([data-screen])'],
    ["#/settings/account", 'main[data-screen="account"]'],
    [
      "#/trainers/cross/practice",
      'main:has([data-part="tr-task"][data-trainer="cross"])',
    ],
    ["#/train/pll/learn", 'main[data-part="train"][data-mode="learn"]'],
  ] as const) {
    await page.evaluate((to) => {
      location.hash = to;
    }, hash);
    await expect(page.locator(screen)).toBeVisible();
    await expect(
      page.locator('[data-part="screen-layer"][data-moving]'),
    ).toHaveCount(0);
    const back = page.locator(`${screen} [data-look="back"]`).first();
    await expect(back, hash).toBeVisible();
    const box = await back.boundingBox();
    expect(box?.height, hash).toBeGreaterThanOrEqual(40);
    // A body: a fill of its own, no line under it.
    const look = await back.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        fill: style.backgroundColor,
        line: style.textDecorationLine,
        left: element.getBoundingClientRect().left,
        top: element.getBoundingClientRect().top,
      };
    });
    expect(look.fill, hash).not.toBe("rgba(0, 0, 0, 0)");
    expect(look.line, hash).toBe("none");
    // The same place on every screen: the page's margins.
    places.push(`${Math.round(look.left)},${Math.round(look.top)}`);
  }
  expect(new Set(places).size, places.join(" ")).toBe(1);
  // Escape still goes back to the timer from a screen.
  await page.evaluate(() => {
    location.hash = "#/progress";
  });
  await expect(page.locator('main[data-part="progress"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator('main[data-part="progress"]')).toHaveCount(0);
});

test("the way back is a finger's target on touch", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await page.addInitScript(() =>
    localStorage.setItem("cubehaus.welcome", "seen"),
  );
  await page.goto("/#/progress");
  const back = page.locator('main [data-look="back"]');
  await expect(back).toBeVisible();
  const box = await back.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect(box?.width).toBeGreaterThanOrEqual(44);
  await context.close();
});

test("x-cross runs from the keys alone: Space shows the answers, Y and Space go on", async ({
  page,
}) => {
  await enableAlgorithms(page);
  await openTrainer(page, "xcross");
  const section = page.locator('[data-part="tr-task"][data-trainer="xcross"]');
  await expect(section).toHaveAttribute("data-phase", "plan");
  // A level clicked does not keep Space.
  await level(page, "seven").click();
  await expect(section).toHaveAttribute("data-phase", "plan");
  const scramble = await page
    .locator('[data-part="tr-scramble"]')
    .textContent();
  await page.keyboard.press("Space");
  await expect(section).toHaveAttribute("data-phase", "revealed");
  await expect(page.locator('[data-action="tr-worked"]')).toBeVisible();
  await page.keyboard.press("y");
  await expect(section).toHaveAttribute("data-phase", "plan");
  await expect(page.locator('[data-part="tr-scramble"]')).not.toHaveText(
    scramble as string,
  );
  await expect(page.locator('[data-part="tr-progress"]')).toContainText(
    "solved",
  );
});
