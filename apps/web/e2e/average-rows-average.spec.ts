import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * A short average lists each solve whole (screens/AverageLine.tsx, DESIGN.md section 8,
 * *The average window*): its scramble, the picture of it and the reconstruction's totals.
 */
const averageWindow = (page: Page) =>
  page.locator('dialog[data-part="average-window"]');
const solveWindow = (page: Page) =>
  page.locator('dialog[data-part="solve-window"]');
const lines = (page: Page) =>
  averageWindow(page).locator('[data-part="average-window-lines"] > li');

async function openAverage(
  page: Page,
  name: "ao5" | "ao12",
  { state = "average-full", lang = "en", theme = "dark" } = {},
) {
  await page.goto(`/?state=${state}&lang=${lang}&theme=${theme}`);
  await expect(page.locator('main > [data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
    // The first 4×4 scramble also initializes the puzzle's solver.
    state === "average-four" ? { timeout: 15_000 } : {},
  );
  const slot = page.locator(`[data-part="stats-now"] [data-slot="${name}"]`);
  await expect(slot.locator("[data-stat]")).toHaveText(/\d/);
  await slot.click();
  await expect(averageWindow(page)).toBeVisible();
  // The sheet rises into place: measure it where it stands.
  await averageWindow(page).evaluate((element) =>
    Promise.all(
      element
        .getAnimations({ subtree: true })
        .filter(
          (animation) => animation.effect?.getTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}

const shots = process.env.AW36_SHOTS;

test.describe("full lines", () => {
  test.skip(Boolean(shots), "shots only");

  test("an ao5 lists each solve whole: scramble, picture, reconstruction", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAverage(page, "ao5");
    await expect(lines(page)).toHaveCount(5);
    for (const line of await lines(page).all()) {
      await expect(line).toHaveAttribute("data-full", "");
      // The picture is drawn once the line comes into view.
      await line.scrollIntoViewIfNeeded();
      await expect(
        line.locator('[data-part="average-line-scramble"] [data-move]').first(),
      ).toBeVisible();
      await expect(
        line.locator('[data-part="average-line-picture"] svg'),
      ).toBeVisible();
    }
    // Only the reconstructed solve has the line of its totals.
    await expect(
      averageWindow(page).locator('[data-part="average-line-recon"]'),
    ).toHaveCount(1);
    await expect(
      averageWindow(page).locator('[data-part="average-line-recon"]'),
    ).toContainText("Solved");
    // The marks stay: a +2, a DNF in brackets (dropped as the worst), a comment.
    await expect(
      averageWindow(page).locator('li[data-penalty="plus2"]'),
    ).toHaveCount(1);
    await expect(
      averageWindow(page).locator(
        'li[data-penalty="dnf"] [data-part="average-time"]',
      ),
    ).toHaveText("(DNF)");
    await expect(
      averageWindow(page).locator('[data-part="average-line-comment"]').last(),
    ).toContainText("Lost the last pair");

    // No numbers in this window (owner, 2026-12-06).
    await expect(
      averageWindow(page).locator('[data-part="average-no"]'),
    ).toHaveCount(0);
    // At 1280 × 800 the window grows to its five lines: nothing to scroll.
    await lines(page).first().scrollIntoViewIfNeeded();
    expect(
      await averageWindow(page)
        .locator('[data-part="average-window-scroll"]')
        .evaluate((list) => list.scrollHeight <= list.clientHeight + 1),
    ).toBe(true);
    // The picture and time share an axis, even with multi-line notes.
    const first = lines(page).first();
    const head = await first
      .locator('[data-part="average-time"]')
      .boundingBox();
    const scramble = await first
      .locator('[data-part="average-line-scramble"]')
      .boundingBox();
    const picture = await first
      .locator('[data-part="average-line-picture"]')
      .boundingBox();
    if (!head || !scramble || !picture) throw new Error("no box");
    expect(scramble.x).toBeGreaterThan(head.x + head.width);
    expect(picture.x).toBeGreaterThanOrEqual(scramble.x + scramble.width);
    expect(
      Math.abs(picture.y + picture.height / 2 - head.y - head.height / 2),
    ).toBeLessThan(2);
    const starts = await lines(page)
      .locator('[data-part="average-line-scramble"]')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().left));
    expect(Math.max(...starts) - Math.min(...starts)).toBeLessThan(1);
  });

  test("a drag over a scramble selects it; a press opens the solve; the keys walk", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAverage(page, "ao5");
    const scramble = lines(page)
      .nth(1)
      .locator('[data-part="average-line-scramble"]');
    const box = await scramble.boundingBox();
    if (!box) throw new Error("no box");
    await page.mouse.move(box.x + 2, box.y + 6);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + 6, { steps: 8 });
    await page.mouse.up();
    expect(
      await page.evaluate(() => window.getSelection()?.toString() ?? ""),
    ).toMatch(/[RUFLDB]/);
    await page.waitForTimeout(200);
    await expect(solveWindow(page)).toHaveCount(0);

    // A plain press on the scramble opens the solve, as the head does.
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await scramble.click();
    await expect(solveWindow(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(solveWindow(page)).toHaveCount(0);
    await expect(
      lines(page).nth(1).locator('[data-action="average-solve"]'),
    ).toBeFocused();

    // ↓ walks to the next line, Enter opens it.
    await page.keyboard.press("ArrowDown");
    await expect(
      lines(page).nth(2).locator('[data-action="average-solve"]'),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(solveWindow(page)).toBeVisible();
  });

  for (const size of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
  ]) {
    test(`a phone ${size.width}×${size.height}: picture beside the time, scramble under, the list scrolls inside`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      for (const name of ["ao5", "ao12"] as const) {
        await openAverage(page, name);
        await expect(lines(page)).toHaveCount(name === "ao5" ? 5 : 12);
        const first = lines(page).first();
        const time = await first
          .locator('[data-part="average-time"]')
          .boundingBox();
        const scramble = await first
          .locator('[data-part="average-line-scramble"]')
          .boundingBox();
        const picture = await first
          .locator('[data-part="average-line-picture"]')
          .boundingBox();
        if (!time || !scramble || !picture) throw new Error("no box");
        // Under the time (the time's box runs past its line in WebKit: its middle).
        expect(scramble.y).toBeGreaterThan(time.y + time.height / 2);
        expect(picture.x).toBeGreaterThan(time.x + time.width);
        expect(scramble.x + scramble.width).toBeLessThan(picture.x);
        expect(Math.abs(time.x - scramble.x)).toBeLessThan(1);
        const aligned = await lines(page).evaluateAll((rows) =>
          rows.every((row) => {
            const box = row.getBoundingClientRect();
            const cube = row
              .querySelector('[data-part="average-line-picture"]')
              ?.getBoundingClientRect();
            return (
              cube &&
              Math.abs(box.top + box.height / 2 - cube.top - cube.height / 2) <
                2 &&
              row.scrollWidth <= row.clientWidth + 1
            );
          }),
        );
        expect(aligned).toBe(true);
        // A short phone still shows three whole lines' heads.
        if (name === "ao5")
          for (const index of [0, 1, 2])
            await expect(
              lines(page).nth(index).locator('[data-part="average-time"]'),
            ).toBeInViewport({ ratio: 1 });
        // The actions stay in the window, under the list.
        await expect(
          averageWindow(page).locator('[data-action="average-copy"]'),
        ).toBeInViewport();
        await page.keyboard.press("Escape");
        await expect(averageWindow(page)).toHaveCount(0);
      }
    });
  }

  test("a 4×4 ao5 draws its own picture", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openAverage(page, "ao5", { state: "average-four" });
    await expect(lines(page)).toHaveCount(5);
    await expect(
      lines(page).first().locator('[data-part="average-line-picture"] svg'),
    ).toBeVisible();
  });
});

test.describe("shots", () => {
  test.skip(!shots, "AW36_SHOTS names the folder and the prefix");
  const views = [
    { width: 390, height: 844, lang: "en", theme: "dark" },
    { width: 320, height: 568, lang: "ru", theme: "light" },
    { width: 1280, height: 800, lang: "en", theme: "dark" },
  ];
  for (const view of views)
    for (const [name, state] of [
      ["ao5", "average-full"],
      ["ao12", "average-full"],
      ["ao5", "average-four"],
    ] as const)
      test(`${state} ${name} ${view.width} ${view.theme} ${view.lang}`, async ({
        page,
      }) => {
        await page.setViewportSize(view);
        await openAverage(page, name, { state, ...view });
        await page.waitForTimeout(600);
        const tag = state === "average-four" ? "444-ao5" : name;
        await page.screenshot({
          path: `${shots}-${tag}-${view.width}-${view.theme}-${view.lang}.png`,
        });
      });
});
