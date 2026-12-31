import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { settledSheet, still, tapNewestSolve } from "./helpers";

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

/**
 * Sixty seeded solves, with the page as it settles: the scramble ready and drawn. On a
 * narrow window the file then has room for its first total only (SolveList's fit), so
 * the totals are not what tells that the page is there.
 */
async function openSixty(page: Page, language = "en") {
  await page.goto(`/?state=stat-picker&lang=${language}`);
  await expect(page.locator('main > [data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(page.locator("li[data-solve-id]").first()).toBeVisible();
  await page.locator("main").focus();
}

/** Synthetic solves in a real database, and one average of them in the first slot. */
async function openLong(page: Page, count: number, name: string) {
  await page.goto(`/?seed=${count}`);
  await expect(part(page, "scramble")).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
  // A right click on a slot opens its list of statistics; a plain click, its window.
  await page
    .locator('[data-part="stats-now"] [data-slot]')
    .first()
    .click({ button: "right" });
  await page
    .locator('[data-part="custom-stat"] input')
    .fill(name.replace("ao", ""));
  await page.keyboard.press("Enter");
  const slot = page.locator(`[data-part="stats-now"] [data-slot="${name}"]`);
  await expect(slot.locator("[data-stat]")).toHaveText(/\d/);
  await slot.click();
  await expect(averageWindow(page)).toBeVisible();
}

test("a click on ao5 opens its window; a held press, a right click or Shift+Enter its list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Fifty solves whose newest ao5 is not the session's best.
  await page.goto("/?state=event-333&rows=50&lang=en");
  await expect(total(page, "ao5-best")).toBeVisible();
  const main = page.locator("main[data-arrangement]");
  const slot = page.locator('[data-part="stats-now"] [data-slot="ao5"]');
  const picker = part(page, "stat-picker");
  const win = averageWindow(page);

  // A click: the current ao5 in the average window, its five solves listed.
  await slot.click();
  await expect(win).toBeVisible();
  await expect(win).toHaveAccessibleName(/^ao5, /);
  await expect(lines(page)).toHaveCount(5);
  await expect(picker).toHaveCount(0);
  // Its head switches to the session's best ao5 and back.
  await win.locator('[data-action="average-best"]').click();
  await expect(win).toHaveAccessibleName(/^session best ao5, /);
  await win.locator('[data-action="average-current"]').click();
  await expect(win).toHaveAccessibleName(/^ao5, /);
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);

  // The main button held: the list opens while it is still down, and the release opens
  // nothing else. The timer neither arms nor starts.
  const box = await boxOf(slot);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(picker).toBeVisible();
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expect(win).toHaveCount(0);
  await expect(picker).toBeVisible();
  await expect(main).toHaveAttribute("data-phase", /idle|stopped/);
  // The stat in the slot is the one marked.
  await expect(
    picker.locator('[data-stat-choice][aria-current="true"]'),
  ).toHaveAttribute("data-stat-choice", "ao5");
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);

  // A right click, and Shift+Enter on the focused slot, open the same list.
  await slot.click({ button: "right" });
  await expect(picker).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await slot.focus();
  await page.keyboard.press("Shift+Enter");
  await expect(picker).toBeVisible();
  await expect(win).toHaveCount(0);
});

test("every total that leads somewhere is one button over its whole line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSixty(page);
  // A wide window has room for every total.
  await expect(total(page, "ao12-best")).toBeVisible();

  // The totals are lines of a table (2026-12-21): each pressable one answers at every point
  // of its own line, its edges and the inside of its corners, and nowhere is another's.
  const dead = await page.evaluate(() => {
    const out: string[] = [];
    for (const row of document.querySelectorAll<HTMLElement>(
      '[data-part="stats-totals"] > li',
    )) {
      const button = row.querySelector("button");
      if (!button) continue;
      const box = button.getBoundingClientRect();
      const tile = row.getBoundingClientRect();
      if (
        Math.abs(box.left - tile.left) > 0.5 ||
        Math.abs(box.top - tile.top) > 0.5 ||
        Math.abs(box.width - tile.width) > 0.5 ||
        Math.abs(box.height - tile.height) > 0.5
      )
        out.push(`${row.dataset.total} is smaller than its line`);
      const { width: w, height: h } = box;
      // A point just inside each rounded corner's arc.
      const r = Number.parseFloat(getComputedStyle(button).borderTopLeftRadius);
      const c = r * (1 - Math.SQRT1_2) + 1;
      const points: [number, number][] = [
        [w / 2, h / 2],
        [0.5, h / 2],
        [w - 0.5, h / 2],
        // Neighbouring lines share an edge, which can stand between two pixels.
        [w / 2, 1],
        [w / 2, h - 1],
        [c, c],
        [w - c, c],
        [c, h - c],
        [w - c, h - c],
      ];
      for (const [x, y] of points) {
        const hit = document
          .elementFromPoint(box.left + x, box.top + y)
          ?.closest("button");
        if (hit !== button || getComputedStyle(button).cursor !== "pointer")
          out.push(`${row.dataset.total} at ${x.toFixed(1)}, ${y.toFixed(1)}`);
      }
    }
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
  // The time and the day only: no solve numbers in this window (owner, 2026-12-06).
  await expect(win.locator('[data-fact="span"]')).toHaveCount(0);
  await expect(win.locator('[data-part="average-no"]')).toHaveCount(0);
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
  await expect(win.locator('[data-fact="span"]')).toHaveCount(0);
  expect(await lines(page).count()).toBeLessThan(60);
  await expect(part(page, "average-window-facts")).toBeVisible();
  // A thousand bars would each be thinner than a pixel: no strip.
  await expect(part(page, "average-window-strip")).toHaveCount(0);
  await expect(lines(page).first()).toHaveAttribute("aria-posinset", "1");

  await scroll.evaluate((element) => {
    element.scrollTop = 20_000;
  });
  // The 560th of solves 2001-3000.
  const line = averageWindow(page).locator(
    '[data-part="average-window-lines"] > li[aria-posinset="560"]',
  );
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
  await expect(lines(page).last()).toHaveAttribute("aria-posinset", "1000");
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
  // Each bar in the colour of its time: the fastest green, the slowest coral.
  const fills = await part(page, "average-window-strip")
    .locator('rect:not([data-bar="dnf"])')
    .evaluateAll((bars) => bars.map((bar) => (bar as SVGElement).style.fill));
  expect(fills.every((fill) => fill.includes("--heat-"))).toBe(true);
  expect(fills).toContain("var(--heat-1)");
  expect(fills).toContain("var(--heat-5)");
  // The bar under the pointer says its time, and the time goes with the pointer.
  const said = part(page, "average-window-strip-time");
  await expect(said).toHaveCount(0);
  await part(page, "average-window-strip").locator("svg").hover();
  await expect(said).toHaveText(/\d\.\d\d/);
  await page.mouse.move(2, 2);
  await expect(said).toHaveCount(0);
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
    // Each line of a short average is pressed whole (AverageLine.tsx).
    for (const line of await lines(page).all())
      expect((await boxOf(line)).height).toBeGreaterThanOrEqual(44);
    for (const name of ['[data-action="dialog-close"]', "[data-hand]"]) {
      const target = await boxOf(win.locator(name));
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
    // Measured once it has opened: under its opening scale a 44 px target reads 43.99998.
    await solve.evaluate((element) =>
      Promise.all(element.getAnimations().map(({ finished }) => finished)),
    );
    for (const name of ["solve-earlier", "solve-later", "dialog-close"]) {
      const target = await boxOf(solve.locator(`[data-action="${name}"]`));
      expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
    }
    await solve.locator('[data-action="dialog-close"]').tap();
    await expect(solve).toHaveCount(0);
    await expect(win).toBeVisible();
    await expect(win).not.toHaveAttribute("data-under");
    await expect(lines(page).nth(3).locator("button")).toBeFocused();
    await expect(lines(page).nth(3)).toHaveCSS("outline-style", "none");
    await win.locator('[data-action="dialog-close"]').tap();
    await expect(win).toHaveCount(0);
  });
});

/**
 * How much of each window and of the veil is seen, every frame from now: a window counts
 * by its opacity and the share of it inside the viewport.
 */
function watchFrames(page: Page) {
  return page.evaluate(() => {
    const frames: { solve: number; average: number; veil: number }[] = [];
    const seen = (selector: string) => {
      const dialog = document.querySelector<HTMLDialogElement>(selector);
      if (!dialog?.open) return 0;
      const box = dialog.getBoundingClientRect();
      const inside =
        Math.max(0, Math.min(box.bottom, innerHeight) - Math.max(box.top, 0)) /
        Math.max(1, box.height);
      return Number(getComputedStyle(dialog).opacity) * inside;
    };
    const sample = () => {
      const veils = Array.from(
        document.querySelectorAll('[data-part="sheet-scrim"]'),
        (veil) => Number(getComputedStyle(veil).opacity),
      );
      frames.push({
        solve: seen('dialog[data-part="solve-window"]'),
        average: seen('dialog[data-part="average-window"]'),
        veil: Math.max(0, ...veils),
      });
      if (frames.length < 90) requestAnimationFrame(sample);
    };
    (window as unknown as { swapFrames: typeof frames }).swapFrames = frames;
    requestAnimationFrame(sample);
  });
}

type SwapFrame = { solve: number; average: number; veil: number };

/** The frames `watchFrames` took, once it has them all. */
async function watchedFrames(page: Page) {
  const handle = await page.waitForFunction(() => {
    const all = (window as unknown as { swapFrames: SwapFrame[] }).swapFrames;
    return all.length >= 90 ? all : null;
  });
  return (await handle.jsonValue()) as SwapFrame[];
}

for (const [name, viewport, touch] of [
  ["a desktop", { width: 1440, height: 900 }, false],
  ["a narrow window", { width: 600, height: 800 }, false],
  ["a phone", { width: 393, height: 852 }, true],
] as const)
  test.describe(`on ${name}`, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch });

    test("an average pressed in a solve's window opens as the solve leaves, with no empty frame", async ({
      page,
    }) => {
      if (touch) {
        await page.goto("/?state=stat-picker");
        await tapNewestSolve(page);
      } else {
        await openSixty(page);
        await page.keyboard.press("Enter");
      }
      const solve = solveWindow(page);
      await expect(solve).toBeVisible();
      await solve.evaluate((element) =>
        Promise.all(element.getAnimations().map(({ finished }) => finished)),
      );
      await watchFrames(page);
      const ao12 = solve.locator(
        '[data-action="solve-average"][data-slot="ao12"]',
      );
      if (touch) await ao12.tap();
      else await ao12.click();
      await expect(averageWindow(page)).toBeVisible();
      // On a phone the list of past solves stays under it, with that solve open.
      if (!touch) await expect(solve).toHaveCount(0);
      // The keys stayed with the windows: the faded one gave none back to the page.
      expect(
        await averageWindow(page).evaluate((dialog) =>
          dialog.contains(document.activeElement),
        ),
      ).toBe(true);
      const frames = await watchedFrames(page);
      // One window or the other is always there, and the veil never lifts.
      const emptiest = Math.min(
        ...frames.map(({ solve, average }) => Math.max(solve, average)),
      );
      expect(emptiest).toBeGreaterThanOrEqual(0.5);
      expect(Math.min(...frames.map(({ veil }) => veil))).toBeGreaterThan(0.95);
      expect(frames.at(-1)?.average).toBeCloseTo(1, 2);
      // Esc goes back to the solve the same way: the solve opens as the average leaves.
      await averageWindow(page).evaluate((element) =>
        Promise.all(element.getAnimations().map(({ finished }) => finished)),
      );
      await watchFrames(page);
      await page.keyboard.press("Escape");
      await expect(solve).toBeVisible();
      await expect(averageWindow(page)).toHaveCount(0);
      expect(
        await solve.evaluate((dialog) =>
          dialog.contains(document.activeElement),
        ),
      ).toBe(true);
      const back = await watchedFrames(page);
      expect(
        Math.min(...back.map(({ solve, average }) => Math.max(solve, average))),
      ).toBeGreaterThanOrEqual(0.5);
      expect(Math.min(...back.map(({ veil }) => veil))).toBeGreaterThan(0.95);
      expect(back.at(-1)?.solve).toBeCloseTo(1, 2);
      // Esc again closes the solve: the page is bare.
      await page.keyboard.press("Escape");
      await expect(solve).toHaveCount(0);
    });

    test("two Escapes from an average opened in a solve's window close both", async ({
      page,
    }) => {
      if (touch) {
        await page.goto("/?state=stat-picker");
        await tapNewestSolve(page);
      } else {
        await openSixty(page);
        await page.keyboard.press("Enter");
      }
      const solve = solveWindow(page);
      const ao12 = solve.locator(
        '[data-action="solve-average"][data-slot="ao12"]',
      );
      if (touch) await ao12.tap();
      else await ao12.click();
      await expect(averageWindow(page)).toBeVisible();
      await page.keyboard.press("Escape");
      // Over the list each window is a level of its own, left one at a time.
      if (touch) await expect(averageWindow(page)).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(solve).toHaveCount(0);
      await expect(averageWindow(page)).toHaveCount(0);
      // The list it all opened from is the level under them.
      if (touch) await page.keyboard.press("Escape");
      await expect(page.locator("dialog[open]")).toHaveCount(0);
    });
  });

// A busy machine commits the window coming some frames after the press that asked for it:
// the one going stands whole until then, and the veil with it.
test("a window drawn late takes the other's place with no empty frame", async ({
  page,
}) => {
  await page.setViewportSize({ width: 600, height: 800 });
  // Ordinary renders are scheduled by a message: each one arrives 100 ms late on request.
  await page.addInitScript(() => {
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...sent) {
      const send = () => Reflect.apply(post, this, sent);
      if (document.documentElement.hasAttribute("data-late"))
        setTimeout(send, 100);
      else send();
    };
  });
  await openSixty(page);
  await page.keyboard.press("Enter");
  const solve = solveWindow(page);
  await expect(solve).toBeVisible();
  await solve.evaluate((element) =>
    Promise.all(element.getAnimations().map(({ finished }) => finished)),
  );
  await page.evaluate(() =>
    document.documentElement.setAttribute("data-late", ""),
  );
  await watchFrames(page);
  await solve
    .locator('[data-action="solve-average"][data-slot="ao12"]')
    .click();
  await expect(averageWindow(page)).toBeVisible();
  const frames = await watchedFrames(page);
  expect(
    Math.min(...frames.map(({ solve, average }) => Math.max(solve, average))),
  ).toBeGreaterThanOrEqual(0.5);
  expect(Math.min(...frames.map(({ veil }) => veil))).toBeGreaterThan(0.95);
  expect(frames.at(-1)?.average).toBeCloseTo(1, 2);
});

// An average asked for with its key opens once its solves are read. A press on the page
// in that gap met no window: the window then came up over the press, which did nothing,
// neither the DNF pressed nor a close (monkey seed 1001 step 291, Chromium, 2026-12-06).
// A press before the window is there says no to it, and does what it pressed.
test("a press made while an average's solves are read keeps the window from coming up over it", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (
      this: Worker,
      ...args: Parameters<Worker["postMessage"]>
    ) {
      if ((window as unknown as { slowDb?: boolean }).slowDb)
        setTimeout(() => send.apply(this, args), 400);
      else send.apply(this, args);
    } as Worker["postMessage"];
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSixty(page);
  const dnf = page.locator('[data-action="penalty-dnf"]');
  await expect(dnf).toBeVisible();
  // The key alone opens it.
  await page.keyboard.press("a");
  await expect(averageWindow(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.evaluate(() => {
    (window as unknown as { slowDb?: boolean }).slowDb = true;
  });
  await page.keyboard.press("a");
  const box = await boxOf(dnf);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(1500);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator('main [data-part="time"]')).toHaveAttribute(
    "data-penalty",
    "dnf",
  );
});

// The window shrank and faded away, then stood whole again for one frame before it was
// taken out: its leaving animation let go of its last frame (owner, 2026-12-06, a press
// beside the window). Frame by frame, once it has started to go it never comes back.
test("a window that leaves never stands whole again on its way out", async ({
  page,
}) => {
  for (const size of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await openSixty(page);
    await page.keyboard.press("KeyA");
    const win = averageWindow(page);
    await expect(win).toBeVisible();
    await still(page);
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { seen: string[] }).seen = seen;
      const start = performance.now();
      const tick = () => {
        const dialog = document.querySelector<HTMLElement>(
          'dialog[data-part="average-window"]',
        );
        if (dialog) {
          const style = getComputedStyle(dialog);
          seen.push(
            `${style.opacity === "1" && style.transform === "none" && style.translate === "none" ? "whole" : "moving"}`,
          );
        }
        if (performance.now() - start < 700) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    // A press beside the window, on the page behind it.
    await page.mouse.click(size.width / 2, 12);
    await expect(win).toHaveCount(0);
    await page.waitForTimeout(400);
    const seen = await page.evaluate(
      () => (window as unknown as { seen: string[] }).seen,
    );
    const going = seen.indexOf("moving");
    expect(going).toBeGreaterThan(-1);
    expect(seen.slice(going)).not.toContain("whole");
  }
});

// Copy is always one press; Share stands beside it where there is a sheet to open (a touch
// screen with Web Share, or the phone app).
test("a desktop browser keeps Copy alone", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSixty(page);
  await page.locator('[data-part="stats-now"] [data-slot="ao5"]').click();
  await expect(averageWindow(page)).toBeVisible();
  await expect(
    averageWindow(page).locator('[data-action="average-copy"]'),
  ).toBeVisible();
  await expect(
    averageWindow(page).locator('[data-action="share"]'),
  ).toHaveCount(0);
});

test.describe("on a phone with a share sheet", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  test("Share stands beside Copy and sends its text, in the average's and the solve's window", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const sent: unknown[] = [];
      Object.assign(window, { sent });
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: async (data: unknown) => {
          sent.push(data);
        },
      });
    });
    await page.goto("/?state=stat-picker");
    await page.locator('[data-part="stats-now"] [data-slot="ao5"]').tap();
    const win = averageWindow(page);
    await expect(win).toBeVisible();
    await expect(win.locator('[data-action="average-copy"]')).toBeVisible();
    await win.locator('[data-action="share"]').tap();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { sent: { text: string }[] }).sent,
        ),
      )
      .toEqual([
        { text: expect.stringMatching(/^ao5: 12\.73\n\n1\. \(19\.06\)/) },
      ]);
    await win.locator('[data-action="average-solve"]').first().tap();
    await solveWindow(page).locator('[data-action="solve-more"]').tap();
    await expect(
      solveWindow(page).locator('[data-action="share"]'),
    ).toBeVisible();
  });
});

// Under the pointer a stat's slot lights up whole, on a rounded plate round its words,
// with no underline (owner, 2026-12-06).
test("a pointed slot stands on the hover plate, not on an underline", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSixty(page);
  const slot = page.locator('[data-part="stats-now"] [data-slot="ao12"]');
  const plate = () =>
    slot.evaluate((element) => {
      const after = getComputedStyle(element, "::after");
      const name = element.querySelector('[data-part="slot-name"]');
      return {
        opacity: after.opacity,
        radius: after.borderTopLeftRadius,
        underline: name
          ? getComputedStyle(name).textDecorationLine.includes("underline")
          : false,
      };
    });
  expect(await plate()).toMatchObject({ opacity: "0", underline: false });
  const before = await boxOf(slot);
  await slot.hover();
  await expect
    .poll(plate)
    .toEqual({ opacity: "1", radius: "8px", underline: false });
  expect(await boxOf(slot)).toEqual(before);
});

// Typed as the field first stands there, before the page has settled: what it read or put
// in the field a moment later took the place of the words typed.
for (const [name, before] of [
  ["with none kept", undefined],
  ["over the one kept", "9.5"],
] as const)
  test(`a target typed the moment Progress appears is kept, ${name}`, async ({
    page,
  }) => {
    await page.goto("/?state=event-333&rows=50&lang=en#/progress");
    const field = page.locator('[data-action="progress-target"]');
    if (before) {
      await field.fill(before);
      await field.press("Enter");
      await expect(field).toHaveValue("9.50");
    }
    const leave = () =>
      page.evaluate(() => {
        location.hash = "#/";
      });
    await leave();
    await expect(field).toHaveCount(0);
    await page.evaluate(() => {
      const type = () => {
        const field = document.querySelector<HTMLInputElement>(
          '[data-action="progress-target"]',
        );
        if (!field) return;
        come.disconnect();
        field.focus();
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set?.call(field, "12");
        field.dispatchEvent(new InputEvent("input", { bubbles: true }));
      };
      const come = new MutationObserver(type);
      come.observe(document, { childList: true, subtree: true });
      location.hash = "#/progress";
    });
    await expect(field).toBeFocused();
    // Past the read of the target that was kept.
    await page.waitForTimeout(300);
    await expect(field).toHaveValue("12");
    await field.press("Enter");
    await expect(field).toHaveValue("12.00");
    await leave();
    await expect(field).toHaveCount(0);
    await page.evaluate(() => {
      location.hash = "#/progress";
    });
    await expect(field).toHaveValue("12.00");
  });

test("a target in Progress adds no forecast to the current or best ao5", async ({
  page,
}) => {
  await page.goto("/?state=event-333&rows=50&lang=en#/progress");
  const field = page.locator('[data-action="progress-target"]');
  await field.fill("12");
  await field.press("Enter");
  await expect(
    page
      .locator('[data-part="progress-target-answer"]')
      .filter({ visible: true }),
  ).toHaveCount(1);
  // Back to the timer in the same page: the seeded state is not read again.
  await page.evaluate(() => {
    location.hash = "#/";
  });
  await page.locator('[data-part="stats-now"] [data-slot="ao5"]').click();
  const window = averageWindow(page);
  await expect(window).toBeVisible();
  await expect(lines(page)).toHaveCount(5);
  await expect(window.locator("[data-possible]")).toHaveCount(0);
  await window.locator('[data-action="average-best"]').click();
  await expect(window.locator('[data-action="average-best"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(window.locator("[data-possible]")).toHaveCount(0);
});

test("returning to best ao5 shows the focus ring only for keyboard navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=event-333&rows=50&lang=en");
  await total(page, "ao5-best").locator("button").click();
  const row = lines(page).last();
  const button = row.locator('[data-action="average-solve"]');
  await button.click();
  await solveWindow(page).locator('[data-action="dialog-close"]').click();
  await expect(solveWindow(page)).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(row).toHaveCSS("outline-style", "none");
  await page.keyboard.press("ArrowUp");
  const above = lines(page).nth(3);
  await expect(above.locator("button")).toBeFocused();
  await expect(above).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Enter");
  await expect(solveWindow(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(above.locator("button")).toBeFocused();
  await expect(above).toHaveCSS("outline-style", "solid");
});

test("pointer menus keep keyboard navigation without outlining the initial item", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=event-333&rows=50&lang=en");
  const slot = page.locator('[data-part="stats-now"] [data-slot="ao5"]');
  await slot.click({ button: "right" });
  const selected = page.locator("[data-stat-choice][aria-current=true]");
  await expect(selected).toBeFocused();
  await expect.soft(selected).toHaveCSS("outline-style", "none");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("[data-stat-choice]:focus")).toHaveCSS(
    "outline-style",
    "solid",
  );
  await page.keyboard.press("Escape");
  await total(page, "ao5-best").locator("button").click();
  await lines(page).last().locator("button").click();
  await solveWindow(page).locator('[data-action="solve-more"]').click();
  const first = part(page, "pop-menu").locator("[role=menuitem]").first();
  await expect(first).toBeFocused();
  await expect(first).toHaveCSS("outline-style", "none");
  await page.keyboard.press("ArrowDown");
  await expect(part(page, "pop-menu").locator("button:focus")).toHaveCSS(
    "outline-style",
    "solid",
  );
});

test("short averages align the scramble with its time and the head with its edges", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=event-333&rows=50&lang=en");
  await total(page, "ao5-best").locator("button").click();
  const row = lines(page).last();
  await expect(row).toBeVisible();
  await averageWindow(page).evaluate((el) =>
    Promise.all(el.getAnimations().map((anim) => anim.finished)),
  );
  const time = await boxOf(row.locator('[data-part="average-time"]'));
  const scramble = await boxOf(
    row.locator('[data-part="average-line-scramble"]'),
  );
  expect
    .soft(Math.abs(time.y + time.height / 2 - scramble.y - scramble.height / 2))
    .toBeLessThan(2);
  // The one icon stands as far from its edge as the way out does from the other.
  const win = averageWindow(page);
  const frame = await boxOf(win);
  const left = await boxOf(win.locator("[data-hand]"));
  const right = await boxOf(win.locator('[data-action="dialog-close"]'));
  expect(
    Math.abs(
      left.x - frame.x - (frame.x + frame.width - right.x - right.width),
    ),
  ).toBeLessThan(2);
});

test.describe("small phone averages", () => {
  test.use({ hasTouch: true });
  for (const lang of ["en", "ru"])
    test(`compact picker and ao5 keep the last action in view in ${lang}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(`/?state=event-333&rows=50&lang=${lang}`);
      const slot = page.locator('[data-part="stats-now"] [data-slot="ao5"]');
      await expect(slot.locator("[data-stat]")).toHaveText(/\d/);
      await slot.focus();
      await page.keyboard.press("Shift+Enter");
      await expect(part(page, "stat-picker")).toBeVisible();
      await part(page, "stat-picker").evaluate((el) =>
        Promise.all(el.getAnimations().map((anim) => anim.finished)),
      );
      await page.evaluate(() => document.fonts.ready);
      const custom = part(page, "custom-stat");
      const field = await boxOf(custom.locator("input"));
      const submit = await boxOf(custom.locator("button"));
      expect(
        Math.abs(field.y + field.height / 2 - submit.y - submit.height / 2),
      ).toBeLessThan(2);
      await expect(custom.locator("button")).toBeInViewport({
        ratio: 0.99,
        timeout: 1400,
      });
      await page.keyboard.press("Escape");
      await slot.tap();
      await expect(lines(page)).toHaveCount(5);
      await expect(lines(page).last()).toBeInViewport({
        ratio: 0.99,
        timeout: 1400,
      });
    });
});

const headWidths = [320, 344, 360, 375, 390, 430];
for (const shares of [false, true])
  test.describe(`the head on a phone${shares ? " with a share sheet" : ""}`, () => {
    test.use({
      viewport: { width: 320, height: 640 },
      hasTouch: true,
      isMobile: true,
    });
    test("keeps its words clear of the icons at both ends", async ({
      page,
    }) => {
      // Some browsers have a share sheet of their own: each run says which it means.
      await page.addInitScript((shares) => {
        Object.defineProperty(navigator, "share", {
          configurable: true,
          value: shares ? async () => {} : undefined,
        });
      }, shares);
      await page.goto("/?state=average-full&lang=ru");
      await page.locator('[data-part="stats-now"] [data-slot="ao12"]').tap();
      const win = averageWindow(page);
      await expect(win.locator('[data-action="average-best"]')).toBeVisible();
      await expect(win.locator('[data-action="share"]')).toHaveCount(
        shares ? 1 : 0,
      );
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      for (const width of headWidths) {
        await page.setViewportSize({ width, height: 640 });
        await settledSheet(page, win);
        const words = await boxOf(part(page, "average-window-switch"));
        const hands = await boxOf(part(page, "average-hands"));
        const close = await boxOf(win.locator('[data-action="dialog-close"]'));
        const at = `${width} px`;
        expect(words.x, at).toBeGreaterThanOrEqual(hands.x + hands.width);
        expect(words.x + words.width, at).toBeLessThanOrEqual(close.x);
      }
    });

    // From a solve the way back stands at the start, Copy and Share at the end.
    test("keeps them clear of the way back to a solve too", async ({
      page,
    }) => {
      // Some browsers have a share sheet of their own: each run says which it means.
      await page.addInitScript((shares) => {
        Object.defineProperty(navigator, "share", {
          configurable: true,
          value: shares ? async () => {} : undefined,
        });
      }, shares);
      await page.goto("/?state=average-full&lang=ru");
      await tapNewestSolve(page);
      await solveWindow(page)
        .locator('[data-action="solve-average"][data-slot="ao12"]')
        .tap();
      const win = averageWindow(page);
      await expect(win.locator('[data-action="average-best"]')).toBeVisible();
      await expect(win.locator('[data-action="share"]')).toHaveCount(
        shares ? 1 : 0,
      );
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const back = win.locator('[data-look="back"]');
      await expect(back).toHaveAccessibleName("Сборка");
      for (const width of headWidths) {
        await page.setViewportSize({ width, height: 640 });
        await settledSheet(page, win);
        const at = `${width} px`;
        const words = await boxOf(part(page, "average-window-switch"));
        const hands = await boxOf(part(page, "average-hands"));
        // The chevron ends 11 px into its 16; a word, where there is one, ends the button.
        const backEnd = await back.evaluate((element) => {
          const word = element.querySelector('[data-part="back-word"]');
          const box = element.getBoundingClientRect();
          const seen = (word?.getBoundingClientRect().width ?? 0) > 1;
          return seen ? box.right : box.left + 10 + 11;
        });
        expect(words.x, at).toBeGreaterThanOrEqual(backEnd);
        expect(words.x + words.width, at).toBeLessThanOrEqual(hands.x);
        // The first of them takes a press on its very edge.
        expect(
          await win
            .locator('[data-action="average-current"]')
            .evaluate((element) => {
              const box = element.getBoundingClientRect();
              const hit = document.elementFromPoint(
                box.left + 3,
                box.top + box.height / 2,
              );
              return hit?.closest("button") === element;
            }),
          at,
        ).toBe(true);
      }
    });
  });
