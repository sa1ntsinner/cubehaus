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

test("resizing keeps the drawn trend and picked solve at the new scale before paint", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=progress&bulk=8000&lang=en#/progress");
  const chart = trend(page);
  await expect(chart.locator("svg")).toHaveAttribute("viewBox", /0 0 /);
  await chart.press("End");
  const point = chart.locator('[data-action="progress-point"]');
  await expect(point).toBeVisible();
  const picked = (await point.textContent()) ?? "";
  const frames = await chart.evaluateHandle(async (figure) => {
    await Promise.allSettled(
      figure.getAnimations({ subtree: true }).map((a) => a.finished),
    );
    const faults: string[] = [];
    document.addEventListener("animationstart", (event) => {
      if (event.animationName === "progress-draw") faults.push("redrawn");
    });
    new ResizeObserver(([entry]) => {
      const box = figure.querySelector("svg")?.viewBox.baseVal;
      if (!box || !entry) return;
      if (
        Math.abs(box.width - entry.contentRect.width) > 1 ||
        Math.abs(box.height - entry.contentRect.height) > 1
      )
        faults.push("stretched");
    }).observe(figure);
    return faults;
  });
  for (const [width, height] of [
    [1200, 900],
    [900, 900],
    [1440, 900],
    [768, 1024],
    [1024, 768],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    expect(await frames.jsonValue()).toEqual([]);
    await expect(point).toHaveText(picked);
    await expect(chart).toBeFocused();
  }
});

test("the target line agrees with the field before and after leaving it", async ({
  page,
}) => {
  await page.goto("/?state=progress-day&lang=en#/progress");
  const field = page.locator('[data-action="progress-target"]');
  const label = trend(page).locator('[data-part="progress-goal-label"]');
  await field.fill("14.009");
  await field.press("Enter");
  await expect(field).toHaveValue("14.00");
  await expect(label).toHaveText("target 14.00");
  await field.blur();
  await expect(label).toHaveText("target 14.00");
  await field.clear();
  await field.press("Enter");
  await expect(label).toHaveCount(0);
});

test.describe("on a phone on its side", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("both dates stand above the navigation bar", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto("/?state=progress-day&lang=ru#/progress");
    const dates = trend(page).locator("text[data-day]");
    await expect(dates).toHaveCount(2);
    const bar = page.locator('[data-part="bar"]:visible');
    await expect(bar).toBeVisible();
    const top = await bar.evaluate((node) => node.getBoundingClientRect().top);
    for (const date of await dates.all()) {
      const bottom = await date.evaluate(
        (node) => node.getBoundingClientRect().bottom,
      );
      expect(bottom).toBeLessThan(top);
    }
  });
});

test("a nearby target leaves the best time readable", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?state=progress-day&lang=ru#/progress");
  const field = page.locator('[data-action="progress-target"]');
  await field.fill("13.81");
  await field.press("Enter");
  const chart = trend(page);
  const goal = chart.locator('[data-part="progress-goal-label"]');
  await expect(goal).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const best = chart.locator('[data-part="progress-ring-label"]');
  await expect(best).toBeVisible();
  const a = await goal.evaluate((label) =>
    label.getBoundingClientRect().toJSON(),
  );
  const b = await best.evaluate((label) =>
    label.getBoundingClientRect().toJSON(),
  );
  expect(
    Math.max(
      a.left - b.right,
      b.left - a.right,
      a.top - b.bottom,
      b.top - a.bottom,
    ),
  ).toBeGreaterThan(0);
});

test("Progress returns to the sessions and puzzle last viewed", async ({
  page,
}) => {
  await page.goto("/?seed=2000&history=heavy#/progress");
  const session = (name: string) =>
    page.locator('[data-part="progress-event"]').filter({
      hasText: name,
    });
  const several = page.locator(
    '[data-action="progress-scope"][data-value="selection"]',
  );
  await session("Slow solves").click();
  await several.click();
  await session("One-handed").click();
  await expect(session("One-handed")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator('main[data-part="progress"]')).toHaveCount(0);
  await page.keyboard.press("KeyT");
  await expect(several).toHaveAttribute("aria-checked", "true");
  await expect(session("One-handed")).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(several).toHaveAttribute("aria-checked", "true");
  await expect(session("One-handed")).toHaveAttribute("aria-pressed", "true");
});

test("the lowest hourly mean stays clear of its neighbours without a best ring", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?state=progress-scopes&bulk=4000&lang=ru#/progress");
  const plot = page.locator('[data-chart="hours"] figure[data-kind="line"]');
  const labels = plot.locator('[data-part="progress-peak"]');
  await expect(labels).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  for (const scale of [1, 1.3]) {
    const gap = await plot.evaluate((node, factor) => {
      const captions = node.querySelectorAll<SVGTextElement>("text");
      for (const label of captions) label.style.fontSize = `${13 * factor}px`;
      const lowest = Math.max(
        ...Array.from(captions, (text) => text.getBoundingClientRect().top),
      );
      const dots = node.querySelectorAll('[data-part="progress-dot"]');
      return (
        lowest -
        Math.max(
          ...Array.from(dots, (dot) => dot.getBoundingClientRect().bottom),
        )
      );
    }, scale);
    expect(gap).toBeGreaterThan(1);
  }
});

const warmPlot = (page: Page) => page.locator('[data-chart="warm"] figure');

test("a slow eighth solve leaves the first warm-up label readable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?lang=ru#/settings/data");
  const session1 = [];
  for (let day = 0; day < 9; day++) {
    for (let i = 0; i < 30; i++) {
      const variation = Math.round(
        550 * Math.sin(7.9 * i + day * 1.2) + 320 * Math.cos(i * 0.82 + day),
      );
      const delay = i === 0 ? 3300 : day === 2 && i === 7 ? 27870 : 0;
      session1.push([
        [0, 14000 + variation + delay],
        "R U",
        "",
        1_760_000_000 + day * 86400 + 35 * i,
      ]);
    }
  }
  await chooseDataFile(page, {
    name: "warm.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        session1,
        properties: {
          sessionData: { 1: { name: "Practice", scrType: "333" } },
        },
      }),
    ),
  });
  await expect(
    page.locator('[data-part="data-result"][data-from="import"]'),
  ).toBeVisible();
  await page.evaluate(() => {
    location.hash = "#/progress";
  });
  const plot = warmPlot(page);
  const labels = plot.locator('[data-part="progress-peak"]:visible');
  await expect(labels.first()).toContainText("+3.40");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [1280, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() =>
        labels.evaluateAll((nodes) => {
          const [first, ...others] = nodes.map((el) =>
            el.getBoundingClientRect(),
          );
          return (
            !!first &&
            others.every(
              (r) =>
                r.left > first.right ||
                r.bottom < first.top ||
                r.top > first.bottom,
            )
          );
        }),
      )
      .toBe(true);
  }
  await plot.press("Home");
  for (let i = 1; i < 8; i++) await page.keyboard.press("ArrowRight");
  await expect(plot.locator('[data-part="progress-tip"]')).toContainText(
    "+3.17",
  );
});

test("warm-up peak labels clear the line at the right edge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?seed=4800&history=heavy&lang=ru#/progress");
  const plot = warmPlot(page);
  const labels = plot.locator('[data-part="progress-peak"]:visible');
  await expect(labels.first()).toContainText("−0.38");
  await expect(labels.filter({ hasText: "+0.72" })).toBeVisible();
  const collisions = await plot.evaluate(async (el) => {
    await document.fonts.ready;
    const path = el.querySelector<SVGPathElement>(
      '[data-part="progress-path"]',
    );
    if (!path) throw Error("Missing warm-up line");
    const labels = Array.from(
      el.querySelectorAll<SVGTextElement>('[data-part="progress-peak"]'),
      (label) => ({
        text: label.textContent,
        box: label.getBoundingClientRect(),
      }),
    );
    const matrix = path.getScreenCTM();
    if (!matrix) throw Error("Missing warm-up coordinates");
    const hits = new Set();
    const length = path.getTotalLength();
    for (let i = 0; i < length; i += 0.5) {
      const { x, y } = path.getPointAtLength(i).matrixTransform(matrix);
      for (const { box, text } of labels) {
        if (
          box.width &&
          x >= box.left - 2 &&
          x <= box.right + 2 &&
          y >= box.top - 2 &&
          y <= box.bottom + 2
        )
          hits.add(text);
      }
    }
    return [...hits];
  });
  expect(collisions).toEqual([]);
});
