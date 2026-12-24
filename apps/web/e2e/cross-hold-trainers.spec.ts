import { turnsFor } from "@cubehaus/algs/cross";
import type { Page } from "@playwright/test";
import { test as base, expect } from "./fixtures";
import { choose, enableAlgorithms } from "./helpers";

// Typed moves from the front the person started from (DESIGN.md section 14c, *From which
// front*): the app reads them from each front with the cross colour at the bottom and takes
// the one that makes the cross; the square at the field's left says which, and fixes one.
const test = base.extend({
  page: async ({ page }, use) => {
    await enableAlgorithms(page);
    await use(page);
  },
});

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const action = (page: Page, name: string) =>
  page.locator(`[data-action="${name}"]`);
const task = (page: Page, trainer: string) =>
  page.locator(`[data-part="tr-task"][data-trainer="${trainer}"]`);
const square = (page: Page) => action(page, "tr-front-pick");

// The default holding: yellow on top, green in front, the white cross at the bottom. The
// shortest cross the test build names is written from green; from orange it is `DL`.
const HOLDING = "DF";

async function open(page: Page, trainer: string) {
  await page.evaluate((hash) => {
    location.hash = hash;
  }, `#/trainers/${trainer}/practice`);
  await expect(
    page.locator('[data-part="screen-layer"][data-moving]'),
  ).toHaveCount(0);
}

/** The cross trainer at the person's answer, with the shortest cross written from green. */
async function crossAnswer(page: Page): Promise<string[]> {
  await open(page, "cross");
  const section = task(page, "cross");
  await expect(section).toHaveAttribute("data-phase", "ready");
  const shortest = (
    (await section.getAttribute("data-test-cross")) as string
  ).split(" ");
  for (const phase of ["inspect", "execute", "answer"]) {
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", phase);
  }
  // The keys are the page's again, not the plate's.
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  return shortest;
}

async function pick(page: Page, value: string) {
  await square(page).click();
  await page.locator(`[role="option"][data-value="${value}"]`).click();
  await expect(square(page)).toHaveAttribute("data-value", value);
}

test.describe("on a desktop", () => {
  test("a cross typed from orange in front is taken, and the square says orange", async ({
    page,
  }) => {
    const shortest = await crossAnswer(page);
    const section = task(page, "cross");
    await page.keyboard.press("m");
    await expect(part(page, "tr-field")).toBeFocused();
    // Nothing chosen: the four fronts' colours in one square.
    await expect(square(page)).toHaveAttribute("data-front", "any");
    await part(page, "tr-field").fill(
      turnsFor(shortest, HOLDING, "DL").join(" "),
    );
    await page.keyboard.press("Enter");
    await expect(section).toHaveAttribute("data-own", String(shortest.length));
    // Opened again, the moves stand with the front they were read from.
    await page.keyboard.press("m");
    await expect(square(page)).toHaveAttribute("data-front", "L");
    await expect(square(page)).toHaveAccessibleName(/orange in front/i);
    // Changed, they are not yet read: the square shows the choice again.
    await part(page, "tr-field").press("End");
    await part(page, "tr-field").pressSequentially(" U");
    await expect(square(page)).toHaveAttribute("data-front", "any");
  });

  test("a leading y is one of the moves", async ({ page }) => {
    const shortest = await crossAnswer(page);
    await page.keyboard.press("m");
    // From green, y brings red to the front: the moves are then red's.
    await part(page, "tr-field").fill(
      `y ${turnsFor(shortest, HOLDING, "DR").join(" ")}`,
    );
    await page.keyboard.press("Enter");
    await expect(task(page, "cross")).toHaveAttribute(
      "data-own",
      String(shortest.length),
    );
  });

  test("a fixed front reads the moves from it alone, is kept, and the keys stay the trainer's", async ({
    page,
    browserName,
  }) => {
    const shortest = await crossAnswer(page);
    const section = task(page, "cross");
    await page.keyboard.press("m");
    await pick(page, "F");
    await expect(square(page)).toHaveAttribute("data-front", "F");
    // Orange's moves with green fixed: refused in the words there were.
    await part(page, "tr-field").fill(
      turnsFor(shortest, HOLDING, "DL").join(" "),
    );
    await part(page, "tr-field").press("Enter");
    await expect(part(page, "tr-said")).toHaveText(
      /of 4 cross edges are in place|four edges are together/,
    );
    await expect(part(page, "tr-said")).not.toContainText(/green|front/i);
    await expect(section).not.toHaveAttribute("data-own", /./);

    // From the keys: Shift+Tab to the square, the arrows in its list, Escape closes it.
    // Safari's Tab skips buttons unless the person asks it to (Option+Tab).
    await part(page, "tr-field").press(
      browserName === "webkit" ? "Alt+Shift+Tab" : "Shift+Tab",
    );
    await expect(square(page)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(square(page)).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(square(page)).toHaveAttribute("aria-expanded", "false");
    await expect(part(page, "tr-field")).toHaveCount(1);
    await expect(section).toHaveAttribute("data-phase", "answer");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(square(page)).not.toHaveAttribute("data-value", "F");
    await pick(page, "L");
    await part(page, "tr-field").click();
    await part(page, "tr-field").press("Enter");
    await expect(section).toHaveAttribute("data-own", String(shortest.length));
    // On the square, the digits still give the count.
    await page.keyboard.press("m");
    await square(page).focus();
    await page.keyboard.press("7");
    await expect(section).toHaveAttribute("data-own", "7");

    // Kept: the next visit starts from orange.
    await page.reload();
    await crossAnswer(page);
    await page.keyboard.press("m");
    await expect(square(page)).toHaveAttribute("data-value", "L");
    await expect(square(page)).toHaveAttribute("data-front", "L");
  });

  test("x-cross: a solution typed from another front is read from it", async ({
    page,
  }) => {
    await open(page, "xcross");
    const section = task(page, "xcross");
    await expect(section).toHaveAttribute("data-phase", "ready");
    await action(page, "tr-primary").click();
    await expect(part(page, "tr-scramble")).not.toBeEmpty();
    const best = ((await section.getAttribute("data-test-best")) as string)
      .split(" ")
      .filter(Boolean);
    await action(page, "tr-enter").click();
    await expect(square(page)).toHaveAttribute("data-front", "any");
    await part(page, "tr-field").fill(turnsFor(best, HOLDING, "DR").join(" "));
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "revealed");
    await expect(part(page, "tr-verdict")).toContainText(/^Cross and the/);
    await expect(part(page, "tr-verdict")).toContainText(String(best.length));
  });
});

test.describe("a phone", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("the square, the field and Use stand on one row", async ({ page }) => {
    await crossAnswer(page);
    await page.keyboard.press("m");
    const boxes = await Promise.all(
      [square(page), part(page, "tr-field"), action(page, "tr-own-use")].map(
        (each) => each.boundingBox(),
      ),
    );
    const [first, ...rest] = boxes;
    for (const box of rest)
      expect(
        Math.abs(
          (box?.y ?? 0) +
            (box?.height ?? 0) / 2 -
            ((first?.y ?? 0) + (first?.height ?? 0) / 2),
        ),
      ).toBeLessThan(2);
    for (const box of boxes)
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(320);
  });
});

// Shots (HOLD_SHOTS=folder/prefix), at device scale 2: the field empty, a cross taken
// from orange, the list open, a refused one.
const shots = process.env.HOLD_SHOTS;
test.describe("shots", () => {
  test.skip(!shots, "HOLD_SHOTS names the folder and the prefix");
  for (const view of [
    { width: 390, height: 844, lang: "en", theme: "dark" },
    { width: 320, height: 568, lang: "ru", theme: "light" },
    { width: 1280, height: 800, lang: "en", theme: "dark" },
  ] as const) {
    const tag = `${view.width}-${view.theme}-${view.lang}`;
    test(`cross field ${tag}`, async ({ browser }) => {
      test.setTimeout(120_000);
      const context = await browser.newContext({
        viewport: { width: view.width, height: view.height },
        deviceScaleFactor: 2,
      });
      const page = await context.newPage();
      await enableAlgorithms(page);
      await page.evaluate(() => {
        location.hash = "#/settings/look";
      });
      await choose(page.locator("#setting-language"), view.lang);
      await choose(page.locator("#setting-theme"), view.theme);
      const shoot = async (name: string) => {
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${shots}-${name}-${tag}.png` });
      };
      const shortest = await crossAnswer(page);
      await page.keyboard.press("m");
      await shoot("empty");
      await part(page, "tr-field").fill(
        turnsFor(shortest, HOLDING, "DL").join(" "),
      );
      await page.keyboard.press("Enter");
      await page.keyboard.press("m");
      await expect(square(page)).toHaveAttribute("data-front", "L");
      await shoot("taken-orange");
      await square(page).click();
      await expect(square(page)).toHaveAttribute("aria-expanded", "true");
      await shoot("list");
      await page.locator('[role="option"][data-value="F"]').click();
      await part(page, "tr-field").click();
      await part(page, "tr-field").press("Enter");
      await expect(part(page, "tr-said")).not.toBeEmpty();
      await shoot("refused");
      await context.close();
    });
  }
});
