import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { choose, chooseDataFile, switchSession } from "./helpers";

// The trend tells the truth about scale (DESIGN.md section 14): its height never spans
// less than 2 % of the median drawn, its ticks are no finer than the precision on show,
// its colours run between the same bounds in every range, and Single draws each solve.
// Named to end in `layout.spec.ts`, so WebKit runs it too.

const trend = (page: Page) => page.locator('[data-part="progress-trend"]');
const range = (page: Page) =>
  page.locator('button[data-action="progress-range"]');
const stat = (page: Page, name: string) =>
  page.locator(`[data-action="progress-stat"][data-value="${name}"]`);

/** The y axis's names, in seconds. */
async function axis(page: Page): Promise<string[]> {
  return trend(page)
    .locator(
      'text[data-part="progress-axis"][text-anchor="end"]:not([data-day])',
    )
    .allTextContents();
}

const seconds = (label: string) => {
  const [minutes, rest] = label.includes(":") ? label.split(":") : ["0", label];
  return Number(minutes) * 60 + Number(rest);
};

test("a session whose ao100 moves by a hundredth is not drawn as a mountain, and no tick is finer than a hundredth", async ({
  page,
}) => {
  await page.goto("/?lang=en#/settings/data");
  await chooseDataFile(page, {
    name: "even.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        session1: Array.from({ length: 105 }, (_, i) => [
          [0, 15_000 + (i % 12) * 100],
          "R U",
          "",
          1_760_000_000 + i * 60,
        ]),
        properties: { sessionData: { 1: { name: "Even", scrType: "333" } } },
      }),
    ),
  });
  await expect(
    page.locator('[data-part="data-result"][data-from="import"]'),
  ).toHaveText(/^Added 105 solves/);
  await page.goto("/#/");
  await switchSession(page, "Even");
  await page.goto("/#/progress");
  await expect(stat(page, "ao100")).toHaveAttribute("aria-checked", "true");
  await expect(trend(page)).toHaveAttribute("data-stat", "ao100");
  // The plot is drawn a frame after the stat is set: wait for its ticks.
  await expect.poll(async () => (await axis(page)).length).toBeGreaterThan(1);
  const names = await axis(page);
  for (const name of names)
    expect(name.split(".")[1]?.length ?? 0).toBeLessThanOrEqual(2);
  // The axis spans at least 2 % of a 15.5 s average between its outer ticks' room.
  const values = names.map(seconds);
  const spread = Math.max(...values) - Math.min(...values);
  expect(spread).toBeGreaterThanOrEqual(0.15);
});

test("a time keeps its colour when the range changes; Single draws each solve, thin and unfilled", async ({
  page,
}) => {
  await page.goto("/?state=progress&bulk=8000&lang=en#/progress");
  await expect(range(page)).toHaveAttribute("data-value", "last100");
  const bounds = async () => [
    await trend(page).getAttribute("data-heat-fast"),
    await trend(page).getAttribute("data-heat-slow"),
  ];
  const last100 = await bounds();
  expect(last100[0]).not.toBeNull();
  await choose(range(page), "all");
  await expect(range(page)).toHaveAttribute("data-value", "all");
  await expect.poll(bounds).toEqual(last100);
  // No blurred copy of the line, the one stroke every line of times has.
  await expect(trend(page).locator('[data-part="progress-glow"]')).toHaveCount(
    0,
  );
  const line = trend(page).locator('[data-part="progress-line"]');
  expect(
    await line.evaluate((element) => getComputedStyle(element).strokeWidth),
  ).toBe("2.25px");

  await stat(page, "single").click();
  await expect(stat(page, "single")).toHaveAttribute("aria-checked", "true");
  await expect(trend(page)).toHaveAttribute("data-stat", "single");
  // 8,000 singles are more than the plot has columns: dots, no line, no fill.
  await expect(trend(page).locator('[data-part="progress-dots"]')).toHaveCount(
    1,
  );
  await expect(line).toHaveCount(0);
  await expect(trend(page).locator('[data-part="progress-area"]')).toBeHidden();
  // The singles have bounds of their own, the same again in each range.
  const singles = await bounds();
  expect(singles).not.toEqual(last100);
  await choose(range(page), "last100");
  await expect.poll(bounds).toEqual(singles);
  // The last 100: a thin line, unfilled.
  await expect(line).toHaveCount(1);
  expect(
    await line.evaluate((element) => getComputedStyle(element).strokeWidth),
  ).toBe("1px");
  await expect(trend(page).locator('[data-part="progress-area"]')).toBeHidden();
});
