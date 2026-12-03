import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const averageWindow = (page: Page) =>
  page.locator('dialog[data-part="average-window"]');
const solveWindow = (page: Page) =>
  page.locator('dialog[data-part="solve-window"]');
const total = (page: Page, name: string) =>
  page.locator(`[data-part="stats-totals"] > [data-total="${name}"]`);
const lines = (page: Page) =>
  averageWindow(page).locator('[data-part="average-window-lines"] > li');

/** The left edge, the middle and the right edge of a box, a pixel inside it. */
function points(box: { x: number; y: number; width: number; height: number }) {
  const y = box.y + box.height / 2;
  return [
    { x: box.x + 1, y },
    { x: box.x + box.width / 2, y },
    { x: box.x + box.width - 1, y },
  ];
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("no box");
  return box;
}

/** Sixty seeded solves with the file and its totals on a wide window. */
async function openSixty(page: Page, language = "en") {
  await page.goto(`/?state=stat-picker&lang=${language}`);
  await expect(total(page, "ao12-best")).toBeVisible();
  await page.locator("main").focus();
}

/** Synthetic solves in a real database, and one average of them in the first slot. */
async function openLong(page: Page, count: number, name: string) {
  await page.goto(`/?seed=${count}`);
  await expect(part(page, "scramble")).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
  await page.locator('[data-part="stats-now"] [data-slot]').first().click();
  await page
    .locator('[data-part="custom-stat"] input')
    .fill(name.replace("ao", ""));
  await page.keyboard.press("Enter");
  const slot = page.locator(`[data-part="stats-now"] [data-slot="${name}"]`);
  await expect(slot.locator("[data-stat]")).toHaveText(/\d/);
  await slot.click();
  await page.locator('[data-action="average-inspect"]').click();
  await expect(averageWindow(page)).toBeVisible();
}

test("every total that leads somewhere is one button over its whole row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSixty(page);

  // The rows stand edge to edge, and each pressable one answers at every point.
  const dead = await page.evaluate(() => {
    const out: string[] = [];
    const rows = [
      ...document.querySelectorAll<HTMLElement>(
        '[data-part="stats-totals"] > li',
      ),
    ];
    rows.forEach((row, at) => {
      const box = row.getBoundingClientRect();
      const next = rows[at + 1]?.getBoundingClientRect();
      if (next && Math.abs(next.top - box.bottom) > 0.5)
        out.push(`a gap under ${row.dataset.total}`);
      const button = row.querySelector("button");
      if (!button) return;
      for (const x of [0.5, box.width / 2, box.width - 0.5])
        for (const y of [0.5, box.height / 2, box.height - 0.5]) {
          const hit = document
            .elementFromPoint(box.left + x, box.top + y)
            ?.closest("button");
          // On the line between two rows the press is one row's or the other's.
          const own =
            y === box.height / 2
              ? hit === button
              : hit?.matches('[data-action="total-open"]');
          if (!own || getComputedStyle(button).cursor !== "pointer")
            out.push(`${row.dataset.total} at ${x}, ${y}`);
        }
    });
    return out;
  });
  expect(dead).toEqual([]);

  // best: the session's best single, in the solve window.
  const best = total(page, "best");
  const bestValue = await best.locator("[data-stat]").textContent();
  for (const point of points(await boxOf(best))) {
    await page.mouse.click(point.x, point.y);
    await expect(
      solveWindow(page).locator('[data-part="solve-window-time"]'),
    ).toHaveText(bestValue ?? "");
    await page.keyboard.press("Escape");
    await expect(solveWindow(page)).toHaveCount(0);
  }
  // Opened with a press, the keys are the timer's again.
  await expect(page.locator("main")).toBeFocused();

  // best ao5, best ao12: that average, in its window.
  for (const name of ["ao5", "ao12"]) {
    const row = total(page, `${name}-best`);
    const value = await row.locator("[data-stat]").textContent();
    for (const point of points(await boxOf(row))) {
      await page.mouse.click(point.x, point.y);
      const win = averageWindow(page);
      await expect(win.locator("h1")).toContainText(`best ${name}`);
      await expect(win.locator('[data-part="solve-window-time"]')).toHaveText(
        value ?? "",
      );
      await expect(lines(page)).toHaveCount(Number(name.slice(2)));
      await page.keyboard.press("Escape");
      await expect(win).toHaveCount(0);
    }
  }

  // The mean leads nowhere and does not look as if it did.
  const mean = total(page, "mean");
  await expect(mean.locator("button")).toHaveCount(0);
  expect(
    await mean.evaluate(
      (row) => getComputedStyle(row.firstElementChild as Element).cursor,
    ),
  ).not.toBe("pointer");
  const meanBox = await boxOf(mean);
  await page.mouse.click(meanBox.x + meanBox.width / 2, meanBox.y + 4);
  await expect(page.locator("dialog[open]")).toHaveCount(0);

  // With a key, focus comes back to the row that opened the window. (A row the keyboard
  // walked to takes Enter; one a pointer pressed leaves it to the timer.)
  const button = total(page, "ao5-best").locator("button");
  await page.keyboard.press("Tab");
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(averageWindow(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(averageWindow(page)).toHaveCount(0);
  await expect(button).toBeFocused();
  const bestButton = best.locator("button");
  await page.keyboard.press("Tab");
  await bestButton.focus();
  await page.keyboard.press("Enter");
  await expect(solveWindow(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(solveWindow(page)).toHaveCount(0);
  await expect(bestButton).toBeFocused();
});

test("the average's window lists exactly its solves, the dropped ones in brackets", async ({
  page,
}) => {
  await page.goto("/?state=average-window");
  await expect(part(page, "solve-no").first()).toHaveText("6");
  await page.locator("main").focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("main[data-phase]")).toHaveAttribute(
    "data-shown-no",
    "5",
  );
  const phase = await page
    .locator("main[data-phase]")
    .getAttribute("data-phase");
  await page.keyboard.press("KeyA");
  const win = averageWindow(page);
  await expect(win).toBeVisible();
  await expect(win).toHaveAccessibleName("ao5, 12.00");
  await expect(win.locator('[data-part="solve-window-time"]')).toHaveText(
    "12.00",
  );
  await expect(win.locator('[data-fact="span"]')).toHaveText("Solves 1–5");
  expect(
    await lines(page).evaluateAll((items) =>
      items.map((item) => [
        item.getAttribute("data-solve-id"),
        item.querySelector('[data-part="average-time"]')?.textContent,
      ]),
    ),
  ).toEqual([
    ["average-1", "(10.00)"],
    ["average-2", "11.00"],
    ["average-3", "12.00"],
    ["average-4", "13.00+"],
    ["average-5", "(DNF)"],
  ]);
  // What the brackets mean is said, not left to the punctuation.
  await expect(lines(page).nth(0).locator("button")).toHaveAccessibleName(
    "Solve 1 (10.00) best, not counted",
  );
  await expect(lines(page).nth(4).locator("button")).toHaveAccessibleName(
    "Solve 5 (DNF) worst, not counted",
  );
  await expect(
    win.getByRole("list", { name: "Solves of the average" }),
  ).toBeVisible();
  // Five numbers say it all: no facts, no strip.
  await expect(part(page, "average-window-facts")).toHaveCount(0);
  await expect(part(page, "average-window-strip")).toHaveCount(0);

  // Space starts nothing under the window, on the window or on a line.
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await expect(lines(page).nth(0).locator("button")).toBeFocused();
  await expect(page.locator("main[data-phase]")).toHaveAttribute(
    "data-phase",
    phase ?? "",
  );

  // ↓ ↑ walk the lines, Enter opens one, Esc comes back to it.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await expect(lines(page).nth(1).locator("button")).toBeFocused();
  await page.keyboard.press("Enter");
  const solve = solveWindow(page);
  await expect(solve.locator('[data-part="solve-window-time"]')).toHaveText(
    "11.00",
  );
  await expect(solve.locator('[data-part="solve-window-no"]')).toHaveText("2");
  await expect(solve.locator('[data-part="solve-window-count"]')).toHaveText(
    "of 6",
  );
  // A DNF set there shows here: two DNFs in five make the average a DNF, said plainly.
  await page.keyboard.press("KeyD");
  await page.keyboard.press("Escape");
  await expect(solve).toHaveCount(0);
  await expect(win).toBeVisible();
  await expect(lines(page).nth(1).locator("button")).toBeFocused();
  await expect(win.locator('[data-part="solve-window-time"]')).toHaveText(
    "DNF",
  );
  await expect(win.locator('[data-part="solve-window-time"]')).toHaveAttribute(
    "data-penalty",
    "dnf",
  );
  // The timer behind is on what it showed before.
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  await expect(page.locator("main[data-phase]")).toHaveAttribute(
    "data-shown-no",
    "5",
  );
  await expect(page.locator("main[data-phase]")).toHaveAttribute(
    "data-phase",
    phase ?? "",
  );
});

test("a long average builds only the lines in view, and a solve opened from it comes back to the same place", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLong(page, 3000, "ao1000");
  const win = averageWindow(page);
  const scroll = part(page, "average-window-scroll");
  await expect(win.locator('[data-fact="span"]')).toHaveText(
    "Solves 2001–3000",
  );
  expect(await lines(page).count()).toBeLessThan(60);
  await expect(part(page, "average-window-facts")).toBeVisible();
  // A thousand bars would each be thinner than a pixel: no strip.
  await expect(part(page, "average-window-strip")).toHaveCount(0);
  await expect(
    lines(page).first().locator('[data-part="average-no"]'),
  ).toHaveText("2001");

  await scroll.evaluate((element) => {
    element.scrollTop = 20_000;
  });
  const line = lines(page).filter({
    has: page.locator('[data-part="average-no"]:text-is("2560")'),
  });
  await expect(line).toBeVisible();
  await line.locator("button").click();
  const solve = solveWindow(page);
  await expect(solve.locator('[data-part="solve-window-no"]')).toHaveText(
    "2560",
  );
  // Where the list stands with the solve open over it. Read here and not before the
  // click: a click that has to be tried again (the line was still being drawn) brings
  // its line to the middle of the list first, and that is the place to come back to.
  const at = await scroll.evaluate((element) => element.scrollTop);
  // Over the average's window, a solve's own averages are not a way further in.
  await expect(solve.locator('[data-action="solve-average"]')).toHaveCount(0);
  await solve.locator('[data-action="dialog-close"]').click();
  await expect(solve).toHaveCount(0);
  await expect(win).toBeVisible();
  await expect(win).not.toHaveAttribute("data-under");
  expect(await scroll.evaluate((element) => element.scrollTop)).toBe(at);
  await expect(line.locator("button")).toBeFocused();

  // End and Home reach the ends at once.
  await page.keyboard.press("End");
  await expect(
    lines(page).last().locator('[data-part="average-no"]'),
  ).toHaveText("3000");
  await expect(lines(page).last().locator("button")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(lines(page).first().locator("button")).toBeFocused();
});

test("an average of a hundred has its facts and its strip, the dropped five at each end", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLong(page, 300, "ao100");
  await expect(part(page, "average-window-strip").locator("rect")).toHaveCount(
    100,
  );
  await expect(
    part(page, "average-window-strip").locator(
      'rect[data-bar="dropped"], rect[data-bar="dnf"]',
    ),
  ).toHaveCount(10);
  await expect(
    part(page, "average-window-facts").locator("[data-fact]"),
  ).toHaveCount(4);
});

test("an average pressed in a solve's window opens it, and closing comes back to the solve", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSixty(page);
  await page.keyboard.press("Enter");
  const solve = solveWindow(page);
  await expect(solve).toBeVisible();
  const value = await solve.locator('[data-stat="ao12"]').textContent();
  await solve
    .locator('[data-action="solve-average"][data-slot="ao12"]')
    .click();
  const win = averageWindow(page);
  await expect(win.locator("h1")).toContainText("ao12");
  await expect(win.locator('[data-part="solve-window-time"]')).toHaveText(
    value ?? "",
  );
  await expect(solve).toHaveCount(0);
  await expect(lines(page)).toHaveCount(12);
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  await expect(solve.locator('[data-part="solve-window-no"]')).toHaveText("60");
  await page.keyboard.press("Escape");
  await expect(solve).toHaveCount(0);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("the solve window's head keeps its width while the steps walk", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?seed=12");
  await expect(part(page, "solve-no").first()).toHaveText("12", {
    timeout: 30_000,
  });
  await page.locator("main").focus();
  await page.keyboard.press("Enter");
  const win = solveWindow(page);
  const meta = win.locator('[data-part="solve-window-meta"]');
  const no = win.locator('[data-part="solve-window-no"]');
  await expect(no).toHaveText("12");
  await expect(meta).toContainText("Solve 12 of 12");
  // Measured once the window stands still.
  await win.evaluate((element) =>
    Promise.all(element.getAnimations().map(({ finished }) => finished)),
  );
  const later = win.locator('[data-action="solve-later"]');
  await expect(later).toHaveAttribute("aria-disabled", "true");
  const wide = await boxOf(meta);
  const left = await boxOf(win.locator('[data-action="solve-earlier"]'));
  for (const expected of ["11", "10", "9"]) {
    await page.keyboard.press("ArrowLeft");
    await expect(no).toHaveText(expected);
  }
  // Within a twentieth of a pixel: nothing a person could see move.
  expect((await boxOf(meta)).width).toBeCloseTo(wide.width, 1);
  expect(
    (await boxOf(win.locator('[data-action="solve-earlier"]'))).x,
  ).toBeCloseTo(left.x, 1);
});

test.describe("on a phone", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 393, height: 852 },
  });

  test("the average is a sheet of finger-sized lines; a solve opens over it and closes back to it", async ({
    page,
  }) => {
    await page.goto("/?state=stat-picker");
    await page.locator('[data-part="stats-now"] [data-slot="ao12"]').tap();
    await page.locator('[data-action="average-inspect"]').tap();
    const win = averageWindow(page);
    await expect(win).toBeVisible();
    await expect(lines(page)).toHaveCount(12);
    // Measured once the sheet has risen.
    await win.evaluate((element) =>
      Promise.all(element.getAnimations().map(({ finished }) => finished)),
    );
    const box = await boxOf(win);
    expect(box.x).toBe(0);
    expect(box.width).toBe(393);
    expect(Math.round(box.y + box.height)).toBe(852);
    for (const line of await lines(page).locator("button").all())
      expect((await boxOf(line)).height).toBeGreaterThanOrEqual(44);
    for (const name of ["dialog-close", "average-copy"]) {
      const target = await boxOf(win.locator(`[data-action="${name}"]`));
      expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
    }
    // Nothing runs past the sheet's edge.
    expect(
      await win.evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth),
    ).toBe(true);

    await lines(page).nth(3).locator("button").tap();
    const solve = solveWindow(page);
    await expect(solve.locator('[data-part="solve-window-no"]')).toHaveText(
      "52",
    );
    for (const name of ["solve-earlier", "solve-later", "dialog-close"]) {
      const target = await boxOf(solve.locator(`[data-action="${name}"]`));
      expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
    }
    await solve.locator('[data-action="dialog-close"]').tap();
    await expect(solve).toHaveCount(0);
    await expect(win).toBeVisible();
    await expect(win).not.toHaveAttribute("data-under");
    await win.locator('[data-action="dialog-close"]').tap();
    await expect(win).toHaveCount(0);
  });
});
