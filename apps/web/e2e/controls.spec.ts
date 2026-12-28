import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { choose, enableAlgorithms } from "./helpers";

// The shared controls (DESIGN.md section 17c): the segmented choice walked by the keys as
// a radio group, the way back as a button with a body on every screen, and the trainers'
// practice loops run from the keys alone.

const level = (page: Page, id: string) =>
  page.locator(`[data-action="tr-level"][data-level="${id}"]`);

/** A key on the level row: the value it leads to is chosen and keeps the focus. */
async function press(page: Page, key: string, id: string) {
  await page.keyboard.press(key);
  await expect(level(page, id)).toHaveAttribute("aria-checked", "true");
  await expect(level(page, id)).toBeFocused();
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
  const group = page.locator('[data-part="tr-options"] [role="radiogroup"]');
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

// X-cross and the first pair have their level in a menu; the cross keeps the row.
for (const trainer of ["cross"] as const)
  test(`${trainer}: the level row stays while the task reloads, and keys pressed then are heard`, async ({
    page,
  }) => {
    await enableAlgorithms(page);
    await openTrainer(page, trainer);
    const task = page.locator(
      `[data-part="tr-task"][data-trainer="${trainer}"]`,
    );
    const group = page.locator('[data-part="tr-options"] [role="radiogroup"]');
    const ids = await group
      .locator('[role="radio"]')
      .evaluateAll((all) => all.map((each) => each.getAttribute("data-value")));
    // Whether the row ever leaves the page, watched from the first key on.
    await page.evaluate(() => {
      const w = window as unknown as { gone: boolean };
      w.gone = false;
      new MutationObserver(() => {
        if (!document.querySelector('[data-part="tr-options"]')) w.gone = true;
      }).observe(document.body, { subtree: true, childList: true });
    });
    await group.locator('[tabindex="0"]').focus();
    await page.keyboard.press("Home");
    // Every key at once, with no wait for the task each one asks for.
    for (let step = 1; step < ids.length; step++)
      await page.keyboard.press("ArrowRight");
    const last = ids.at(-1) as string;
    await expect(level(page, last)).toHaveAttribute("aria-checked", "true");
    await expect(level(page, last)).toBeFocused();
    await expect(task).not.toHaveAttribute("data-phase", "loading");
    await expect(task).not.toHaveAttribute("aria-busy", "true");
    expect(
      await page.evaluate(() => (window as unknown as { gone: boolean }).gone),
    ).toBe(false);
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
    page.locator('[data-action="tr-rate"][data-rate="3.5"]'),
  ).toHaveAttribute("aria-checked", "true");
  await expect(page.locator('section[data-trainer="slow"]')).toHaveAttribute(
    "data-rate",
    "3.5",
  );
  await expect(heard).toHaveText(scramble as string);
});

test("the way back is one quiet control at the top left of every screen", async ({
  page,
}) => {
  await enableAlgorithms(page);
  const places: string[] = [];
  for (const [hash, screen] of [
    ["#/today", 'main[data-part="today"]'],
    ["#/settings/look/shown", 'main[data-part="settings"]'],
    ["#/settings/account", 'main[data-screen="account"]'],
    [
      "#/trainers/cross/practice",
      'main:has([data-part="tr-task"][data-trainer="cross"])',
    ],
    [
      "#/train/pll/learn",
      'main[data-part="train"][data-mode="learn"]:has([data-part="train-cases"])',
    ],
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
    // At rest: the pointer away from it.
    await page.mouse.move(700, 700);
    await expect(back, hash).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    // Drawn anew when what the screen reads has come.
    await expect
      .poll(async () => (await back.boundingBox())?.height ?? 0, hash)
      .toBeGreaterThanOrEqual(44);
    const box = await back.boundingBox();
    // Its own kind (DESIGN.md section 17c, *The way back*): no line and no fill at rest,
    // the words in `dim` and the normal weight, never underlined.
    const look = await back.evaluate((element) => {
      const style = getComputedStyle(element);
      const chevron = getComputedStyle(element, "::before");
      return {
        edge: style.boxShadow,
        weight: style.fontWeight,
        line: style.textDecorationLine,
        // The chevron's drawn edge (4.5 px into its box) on the content's line.
        mark:
          element.getBoundingClientRect().left +
          Number.parseFloat(style.paddingLeft) +
          4.5,
        left: element.getBoundingClientRect().left,
        top: element.getBoundingClientRect().top,
        chevron: chevron.width,
      };
    });
    expect(look.edge, hash).toBe("none");
    expect(look.weight, hash).toBe("400");
    expect(look.line, hash).toBe("none");
    expect(look.chevron, hash).toBe("16px");
    // The same place on every screen: the chevron on the page's margin.
    places.push(`${Math.round(look.mark)},${Math.round(look.top)}`);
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
  await page.goto("/#/settings/account");
  const back = page.locator('main [data-look="back"]');
  await expect(back).toBeVisible();
  const box = await back.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect(box?.width).toBeGreaterThanOrEqual(44);
  await context.close();
});

test("x-cross runs from the keys alone: Space starts and shows the answers, Y goes on", async ({
  page,
}) => {
  await enableAlgorithms(page);
  await openTrainer(page, "xcross");
  const section = page.locator('[data-part="tr-task"][data-trainer="xcross"]');
  await expect(section).toHaveAttribute("data-phase", "ready");
  // A level clicked does not keep Space.
  const seven = level(page, "seven");
  if (await seven.isVisible()) await seven.click();
  else await choose(page.locator('[data-action="tr-level"]'), "seven");
  await expect(section).toHaveAttribute("data-phase", "ready");
  const scramble = await page
    .locator('[data-part="tr-scramble"]')
    .textContent();
  await page.keyboard.press("Space");
  await expect(section).toHaveAttribute("data-phase", "plan");
  await page.keyboard.press("Space");
  await expect(section).toHaveAttribute("data-phase", "revealed");
  await expect(page.locator('[data-action="tr-worked"]')).toBeVisible();
  // Space tapped along does not say how it went.
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  await expect(section).toHaveAttribute("data-phase", "revealed");
  await page.keyboard.press("y");
  await expect(section).toHaveAttribute("data-phase", "ready");
  await expect(page.locator('[data-part="tr-scramble"]')).not.toHaveText(
    scramble as string,
  );
  await expect(page.locator('[data-part="tr-progress"]')).toHaveAttribute(
    "data-tries",
    "1",
  );
});

test("in the whole list an exercise's plate keeps its own line and corners under the pointer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?lang=en#/trainers/all");
  // Nothing is listed before something is typed.
  await page.locator('[data-part="everything-field"]').fill("metronome");
  const plate = page
    .locator('main[data-part="everything"] li > a[data-look="plate"]')
    .first();
  await expect(plate).toBeVisible();
  const look = () =>
    plate.evaluate((each) => {
      const { borderTopLeftRadius, boxShadow } = getComputedStyle(each);
      return { borderTopLeftRadius, spread: boxShadow.includes("6px") };
    });
  const rest = await look();
  await plate.hover();
  await page.waitForTimeout(300);
  expect(await look()).toEqual(rest);
  const usual = await plate.evaluate((each) => {
    const other = document.createElement("a");
    other.dataset.look = "plate";
    each.closest("main")?.append(other);
    const { borderTopLeftRadius } = getComputedStyle(other);
    other.remove();
    return borderTopLeftRadius;
  });
  expect(rest.borderTopLeftRadius).toBe(usual);
});
