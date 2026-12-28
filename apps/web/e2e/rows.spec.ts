import { expect, type Locator, type Page, test } from "@playwright/test";

/**
 * One light for what is pressed (DESIGN.md section 17a, *One light*): a row that acts lights
 * up inside its column with the plates' corners, its hairlines step aside, nothing moves,
 * and what deletes says so only when it is pressed.
 */

/** The ground a control shows, its own or the one drawn under it, against its column. */
const light = (row: Locator, column: string) =>
  row.evaluate((element, column) => {
    const box = element.getBoundingClientRect();
    const shown = (pseudo?: string) => {
      const style = getComputedStyle(element, pseudo);
      return (
        style.backgroundColor !== "rgba(0, 0, 0, 0)" &&
        Number(style.opacity) > 0 &&
        (pseudo === undefined || style.content !== "none")
      );
    };
    const pseudo = shown() ? undefined : ["::after", "::before"].find(shown);
    const lit = shown() || pseudo !== undefined;
    const style = getComputedStyle(element, pseudo);
    const holder =
      pseudo === undefined
        ? box
        : ((element as HTMLElement).offsetParent === null ||
          getComputedStyle(element).position !== "static"
            ? element
            : ((element as HTMLElement).offsetParent as HTMLElement)
          ).getBoundingClientRect();
    const inset = (side: "left" | "right") =>
      pseudo === undefined ? 0 : Number.parseFloat(style[side]) || 0;
    const frame = element.closest(column)?.getBoundingClientRect();
    if (!frame) throw new Error(`no ${column}`);
    return {
      lit,
      past: Math.max(
        frame.left - (holder.left + inset("left")),
        holder.right - inset("right") - frame.right,
      ),
      radius: Number.parseFloat(style.borderTopLeftRadius),
      hue: (style.backgroundColor.match(/[\d.]+/g) ?? [])
        .slice(0, 3)
        .map(Number),
      at: [box.x, box.y, box.width, box.height],
      colour: getComputedStyle(element).color,
    };
  }, column);

const plateRadius = 12;

async function lights(page: Page, row: Locator, column: string) {
  await row.scrollIntoViewIfNeeded();
  await page.mouse.move(1, 1);
  const rest = await light(row, column);
  expect(rest.lit).toBe(false);
  await row.hover();
  await expect.poll(async () => (await light(row, column)).lit).toBe(true);
  await page.evaluate(() =>
    Promise.all(
      document.getAnimations().map((a) => a.finished.catch(() => {})),
    ),
  );
  const over = await light(row, column);
  expect(over.at).toEqual(rest.at);
  expect(over.past).toBeLessThanOrEqual(0.5);
  expect(over.radius).toBeGreaterThanOrEqual(plateRadius - 3);
  return { rest, over };
}

test.describe("with a pointer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the account's rows light up inside their column, and Delete account stays quiet until pressed", async ({
    page,
  }) => {
    await page.goto("/?account-fixture=rich#/settings/account");
    // The column is what the group's heading and hairlines keep to: the page's own block.
    const column = '[data-part="settings-group"]';
    for (const name of [
      "account-download",
      "account-logout",
      "account-delete",
    ]) {
      const row = page.locator(`[data-action="${name}"]`);
      await lights(page, row, column);
      // The hairlines over and under it are out of its way.
      await expect
        .poll(() =>
          row.evaluate((element) => {
            const li = element.closest("li") as HTMLElement;
            return [li, li.nextElementSibling]
              .filter((each) => each !== null)
              .map((each) => getComputedStyle(each, "::before").opacity);
          }),
        )
        .toEqual(expect.not.arrayContaining(["1"]));
    }
    const leave = page.locator('[data-action="account-delete"]');
    const red = await page.evaluate(() => {
      const probe = document.createElement("i");
      probe.style.color = "var(--error)";
      document.body.append(probe);
      const { color } = getComputedStyle(probe);
      probe.remove();
      return color;
    });
    await leave.hover();
    await expect(leave).not.toHaveCSS("color", red);
    await page.mouse.down();
    await expect(leave).toHaveCSS("color", red);
    // Let go beside it: nothing is asked.
    await page.mouse.move(1, 1);
    await page.mouse.up();
    await expect(leave).toBeVisible();
  });

  for (const [what, address, selector, column] of [
    [
      "Settings' way to a page",
      "/?state=settings-timer&lang=en#/settings/timer",
      '[data-row="link"] > :is(a, button)',
      '[data-part="settings-group"]',
    ],
    [
      "a goal of today",
      "/?state=goals-mid&now=2026-12-10T18:00&lang=en#/today",
      '[data-action="goal-open"]',
      '[data-part="today-list"]',
    ],
    [
      "the other ways to time a smart cube",
      "/?state=session&lang=en#/rooms/practice",
      'button[data-part="cube-way"]',
      '[data-part="cube-ways"]',
    ],
    [
      "a best on Progress",
      "/?state=progress-bests&lang=en#/progress",
      '[data-action="progress-best"]',
      '[data-part="progress-pbs"]',
    ],
    [
      "a cell of the solve's window",
      "/?state=recon&lang=en",
      '[data-part="solve-plate"] button[data-cell]',
      '[data-part="solve-plate"]',
    ],
  ] as const)
    test(`${what} lights up inside its column`, async ({ page }) => {
      await page.goto(address);
      const { over } = await lights(
        page,
        // A cell between others, not one in the plate's round corner.
        page.locator(selector).nth(selector.includes("data-cell") ? 1 : 0),
        column,
      );
      // The ink laid thin, never a colour.
      const [r = 0, g = 0, b = 0] = over.hue;
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(
        Math.max(r, g, b) > 1 ? 6 : 0.03,
      );
    });
});

test.describe("under a finger", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("no light stays where a finger has been", async ({ page }) => {
    await page.goto("/?state=settings-timer&lang=en#/settings/timer");
    const row = page.locator('[data-row="link"] > :is(a, button)').last();
    await row.scrollIntoViewIfNeeded();
    // A tap that leaves the page as it is: the pointer rests where it came down.
    await row.evaluate((element) =>
      element.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
      }),
    );
    await row.tap();
    await page.waitForTimeout(300);
    expect((await light(row, '[data-part="settings-group"]')).lit).toBe(false);
  });
});
