import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { keyboardSolve } from "./helpers";

// The whole session's search (DESIGN.md section 8, *Past solves*): one
// field under the head finds solves by comment, number, date, penalty and mark. A solve
// opened from the matches comes back to its line with the query kept; emptied, the field
// gives the full list back where it was. Comments in the seed: one solve in 97 among the
// 400 made up, so `lucky` is solve 305 alone.
const url = (lang = "en") => `/?state=history&bulk=400&lang=${lang}`;

async function ready(page: Page, lang?: string) {
  await page.goto(url(lang));
  await expect(page.locator("main")).toHaveAttribute(
    "data-phase",
    /idle|stopped/,
  );
  await expect(page.locator('[data-part="stats-now"]')).toBeVisible();
}

const sheet = (page: Page) => page.locator('dialog[data-part="solve-history"]');
const field = (page: Page) =>
  sheet(page).locator('[data-part="history-find"] input');
/** Open all the way: its lines have come to their own places. */
const opened = (page: Page) =>
  expect
    .poll(() =>
      sheet(page).evaluate((element) =>
        (element as HTMLElement).style.getPropertyValue("--p"),
      ),
    )
    .toBe("1");
const scroller = (page: Page) =>
  sheet(page).locator('[data-part="history-scroll"]');

test.describe("a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  for (const [width, lang, averages] of [
    [320, "ru", 1],
    [390, "en", 2],
  ] as const) {
    test(`the figures of a line stand under their names at ${width}px in ${lang}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      await ready(page, lang);
      await page.locator('main > [data-part="file"]').click();
      await opened(page);
      const labels = sheet(page).locator(
        '[data-part="history-labels"] > span:visible',
      );
      await expect(labels).toHaveCount(averages);
      const edges = await labels.evaluateAll((items) =>
        items.map((item) => item.getBoundingClientRect().right),
      );
      const rows = sheet(page).locator('[data-action="history-show"]');
      await expect(rows.first()).toBeVisible();
      const aligned = await rows.evaluateAll(
        (items, cols) =>
          items.every((item) => {
            const right = (part: string) =>
              item
                .querySelector(`[data-part="${part}"]`)
                ?.getBoundingClientRect().right ?? Number.NaN;
            const time = item.querySelector('[data-part="history-time"]');
            return (
              cols.every(
                (col, i) =>
                  Math.abs(right(i ? "history-ao12" : "history-ao5") - col) <
                  1.5,
              ) &&
              right("history-time") <= innerWidth - 16 &&
              (time?.scrollWidth ?? 0) <= (time?.clientWidth ?? 0) + 1
            );
          }),
        edges,
      );
      expect(aligned).toBe(true);
    });
  }

  test("a query finds a solve, which opens and comes back to its line; emptied, the list is back where it was", async ({
    page,
  }) => {
    await ready(page);
    await page.locator('main > [data-part="file"]').click();
    await expect(sheet(page).locator("li").first()).toBeVisible();
    // On a touch screen the sheet takes the focus, not the field: no keys jump up.
    await expect(sheet(page)).toBeFocused();
    // The newest first, and its day on its line.
    const newest = sheet(page)
      .locator('[data-part="history-lines"] > li')
      .first();
    await expect(newest.locator('[data-part="history-no"]')).toHaveText("460");
    await expect(newest.locator('[data-part="history-day"]')).toHaveText(
      /^\d{1,2} \w+/,
    );
    await scroller(page).evaluate((element) => {
      element.scrollTop = 4000;
    });
    await expect
      .poll(() => scroller(page).evaluate((element) => element.scrollTop))
      .toBe(4000);

    await field(page).fill("lucky");
    const lines = sheet(page).locator('[data-part="history-lines"] > li');
    await expect(lines).toHaveCount(1);
    await expect(lines.locator('[data-part="history-no"]')).toHaveText("305");

    // Enter goes to the match; opened and closed, the focus is back on it, the query kept.
    await field(page).press("Enter");
    const line = lines.locator('[data-action="history-show"]');
    await expect(line).toBeFocused();
    await line.press("Enter");
    const solve = page.locator('dialog[data-part="solve-window"]');
    await expect(solve).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(solve).toHaveCount(0);
    await expect(line).toBeFocused();
    await expect(field(page)).toHaveValue("lucky");

    await expect(line).toHaveCSS("outline-style", "solid");
    await line.click();
    await solve.locator('[data-action="dialog-close"]').click();
    await expect(solve).toHaveCount(0);
    await expect(line).toBeFocused();
    await expect(line).toHaveCSS("outline-style", "none");

    // Nothing found says so; the cross empties the field.
    await field(page).fill("zzz");
    await expect(sheet(page).locator('[data-part="history-none"]')).toHaveText(
      "No solves match",
    );
    await sheet(page).locator('[data-action="history-find-clear"]').click();
    await expect(field(page)).toHaveValue("");
    await expect(field(page)).toBeFocused();
    await expect
      .poll(() => scroller(page).evaluate((element) => element.scrollTop))
      .toBe(4000);

    // Escape empties a field with words, and only then closes the sheet.
    await field(page).fill("+2");
    await expect(lines.first()).toHaveAttribute("data-penalty", "plus2");
    await field(page).press("Escape");
    await expect(field(page)).toHaveValue("");
    await expect(sheet(page)).toBeVisible();
    await expect
      .poll(() => scroller(page).evaluate((element) => element.scrollTop))
      .toBe(4000);
    await field(page).press("Escape");
    await expect(sheet(page)).toHaveCount(0);
  });
});

// The on-screen keys lie over the page (input/keyboard-inset.ts sets `--keyboard-inset`
// from the visual viewport): the sheet ends above them, so the newest match stays in view.
for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
])
  test.describe(`a phone at ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test("with the keys up the newest match stands above them", async ({
      page,
    }) => {
      await ready(page, "ru");
      // The menu on the held session name opens it on every phone, the smallest too.
      await page
        .locator('[data-action="session-switch"]')
        .evaluate(async (name) => {
          const box = name.getBoundingClientRect();
          const init = {
            bubbles: true,
            cancelable: true,
            pointerId: 7,
            pointerType: "touch",
            isPrimary: true,
            clientX: box.x + 8,
            clientY: box.y + 8,
          };
          name.dispatchEvent(new PointerEvent("pointerdown", init));
          await new Promise((done) => setTimeout(done, 520));
          name.dispatchEvent(new PointerEvent("pointerup", init));
          name.dispatchEvent(new MouseEvent("click", init));
        });
      await page.locator('[data-action="session-history"]').click();
      // The keys' height as the visual viewport gives it (input/keyboard-inset.ts sets it
      // on the root; set on the sheet here, where no viewport event takes it away).
      await sheet(page).evaluate((element) =>
        element.style.setProperty("--keyboard-inset", "300px"),
      );
      await field(page).fill("+2");
      // The matches take the whole list's place: until then the first line is the old one's.
      await expect(
        sheet(page).locator(
          '[data-part="history-lines"] > li[data-penalty="ok"]',
        ),
      ).toHaveCount(0);
      // The lines are built newest first.
      const newest = sheet(page)
        .locator('[data-part="history-lines"] > li')
        .first();
      await expect(newest).toBeVisible();
      // Measured once the sheet has risen into place.
      await expect
        .poll(async () => {
          const box = await newest.boundingBox();
          return box ? box.y + box.height : Number.POSITIVE_INFINITY;
        })
        .toBeLessThanOrEqual(viewport.height - 300);
      const box = await newest.boundingBox();
      expect(box?.y).toBeGreaterThan(0);
      // Nothing of the field is cut in Russian at this width.
      const cut = await field(page).evaluate(
        (input) => input.scrollWidth > input.clientWidth + 1,
      );
      expect(cut).toBe(false);
    });
  });

test.describe("a desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the file opens to the left where it stands, by a press on the times, H or the session's menu", async ({
    page,
  }) => {
    await ready(page);
    const time = (from: Page | ReturnType<typeof sheet>, part: string) =>
      from
        .locator(`li[data-solve-id] [data-part="${part}"]`)
        .filter({ hasText: "8.28" })
        .first();
    const file = page.locator('main > [data-part="file"]');
    const before = await time(page, "solve-time").boundingBox();
    const figure = page.locator('main > [data-part="time"]');
    const large = await figure.boundingBox();
    if (!before || !large) throw new Error("no box");
    await file.locator("li[data-solve-id]").nth(4).click();
    await opened(page);
    // The same time on the same pixels, and the time on the timer in the clear.
    const after = await time(sheet(page), "history-time").boundingBox();
    if (!after) throw new Error("no box");
    expect(
      Math.abs(after.x + after.width - before.x - before.width),
    ).toBeLessThan(1.5);
    expect(
      Math.abs(after.y + after.height / 2 - before.y - before.height / 2),
    ).toBeLessThan(1.5);
    const panel = await sheet(page)
      .locator('[data-part="history-panel"]')
      .boundingBox();
    expect(panel?.x ?? 0).toBeGreaterThan(large.x + large.width);
    expect(await figure.boundingBox()).toEqual(large);
    // A press on the timer beside it folds it back.
    await page.mouse.click(200, 300);
    await expect(sheet(page)).toHaveCount(0);

    // Scrolled back into the past, it opens on the same solves in the same place.
    await file.locator('[data-part="solves"]').evaluate((list) => {
      list.scrollTop = -400;
    });
    const seen = file.locator('li[data-solve-id]:has-text("18.19")');
    const old = await seen.boundingBox();
    if (!old) throw new Error("no box");
    await seen.click();
    await opened(page);
    const there = await sheet(page)
      .locator('li:has-text("18.19") [data-part="history-time"]')
      .boundingBox();
    expect(
      Math.abs(
        (there?.y ?? 0) + (there?.height ?? 0) / 2 - old.y - old.height / 2,
      ),
    ).toBeLessThan(2);
    await page.mouse.click(200, 300);
    await expect(sheet(page)).toHaveCount(0);

    // H, there at once; ↑ from the newest line walks into the past.
    await page.locator("main").focus();
    await page.keyboard.press("KeyH");
    await expect(field(page)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    const line = (index: number) =>
      sheet(page).locator(`li[data-index="${index}"] > button`);
    await expect(line(0)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(line(1)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);

    const name = page.locator('[data-action="session-switch"]');
    await name.click({ button: "right" });
    await page.locator('[data-action="session-history"]').click();
    await expect(sheet(page)).toBeVisible();
    // With a pointer and no on-screen keys the field takes the keyboard at once.
    await expect(field(page)).toBeFocused();
    await page.keyboard.type("lucky");
    await expect(
      sheet(page).locator('[data-part="history-lines"] > li'),
    ).toHaveCount(1);
    // Escape twice: the words, then the window; the focus goes back to the name.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(name).toBeFocused();
    // The menu key's other chord, from the keyboard alone.
    await name.press("Shift+F10");
    const items = page.getByRole("menuitem");
    await expect(items.first()).toBeFocused();
    await page.keyboard.press("End");
    await expect(items.last()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator('[data-action="session-history"]')).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(name).toBeFocused();
  });
});

test("with reduced motion the list opens over the times and on the newest, as without it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const place = async (reducedMotion: "reduce" | "no-preference") => {
    await page.emulateMedia({ reducedMotion });
    await page.goto("about:blank");
    await ready(page);
    await page.locator("main[data-timer-surface]").focus();
    await page.keyboard.press("KeyH");
    await opened(page);
    // The newest solve stands on the list's foot.
    await expect(
      sheet(page).locator('li[data-index="0"] button'),
    ).toBeInViewport({ ratio: 1 });
    return sheet(page)
      .locator('[data-part="history-panel"]')
      .evaluate((panel) => {
        const { top, bottom, left, right } = panel.getBoundingClientRect();
        return [top, bottom, left, right].map(Math.round);
      });
  };
  expect(await place("reduce")).toEqual(await place("no-preference"));
});

test("with a pointer, Deleted and Undo lie over no line of a short list", async ({
  page,
}) => {
  await page.goto("/");
  for (let i = 0; i < 3; i++) await keyboardSolve(page);
  // No key counts for 700 ms after a stop.
  await page.waitForTimeout(800);
  await page.keyboard.press("KeyH");
  await opened(page);
  await sheet(page).locator('[data-action="history-show"]').last().click();
  await page.locator('[data-action="solve-more"]').click();
  await page.locator('dialog [data-action="solve-delete"]').click();
  const strip = page.locator('[data-part="history-undo"]');
  await expect(strip).toBeVisible();
  const lines = sheet(page).locator('[data-action="history-show"]');
  await expect(lines).toHaveCount(2);
  const box = await strip.boundingBox();
  const over = await lines.evaluateAll(
    (all, { top, bottom }) =>
      all.filter((line) => {
        const at = line.getBoundingClientRect();
        return at.top < bottom && at.bottom > top;
      }).length,
    { top: box?.y ?? 0, bottom: (box?.y ?? 0) + (box?.height ?? 0) },
  );
  expect(over).toBe(0);
});
