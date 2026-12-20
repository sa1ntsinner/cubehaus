import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The whole session's search (DESIGN.md section 8, *The whole session on a phone*): one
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
const scroller = (page: Page) =>
  sheet(page).locator('[data-part="history-scroll"]');

test.describe("a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  for (const [width, lang] of [
    [320, "ru"],
    [390, "en"],
  ] as const) {
    test(`history aligns with its labels at ${width}px in ${lang}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      await ready(page, lang);
      await page.locator('[data-action="solves-history"]').click();
      const labels = sheet(page).locator('[data-part="history-labels"] > span');
      await expect(labels).toHaveCount(4);
      const edges = await labels.evaluateAll((items) =>
        items.map((item, i) =>
          i === 0
            ? item.getBoundingClientRect().left
            : item.getBoundingClientRect().right,
        ),
      );
      const rows = sheet(page).locator('[data-action="history-show"]');
      await expect(rows.first()).toBeVisible();
      const aligned = await rows.evaluateAll(
        (items, cols) =>
          items.every((item) => {
            const cells = Array.from(item.children).slice(0, 4);
            return (
              cells.length === 4 &&
              cells.every((cell, i) => {
                const box = cell.getBoundingClientRect();
                return (
                  Math.abs(
                    (i === 0 ? box.left : box.right) - (cols[i] ?? Number.NaN),
                  ) < 1.5 && cell.scrollWidth <= cell.clientWidth + 1
                );
              })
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
    await page.locator('[data-action="solves-history"]').click();
    await expect(sheet(page).locator("li").first()).toBeVisible();
    // On a touch screen the sheet takes the focus, not the field: no keys jump up.
    await expect(sheet(page)).toBeFocused();
    // A narrow line's day in figures, day first in English too (the long form, hidden,
    // says the day): only the shown form is text.
    const days = await sheet(page)
      .locator('[data-part="history-day"]')
      .evaluateAll((spans) =>
        spans.map((span) => ({
          // biome-ignore lint/performance/useDomNodeTextContent: the rendered text is what a copy takes
          text: (span as HTMLElement).innerText,
          long: span.querySelector('[data-form="long"]')?.textContent ?? "",
        })),
      );
    expect(days.length).toBeGreaterThan(0);
    for (const { text, long } of days) {
      expect(text).toMatch(/^\d{2}\.\d{2}(\.\d{2})?$/);
      expect(Number(text.slice(0, 2))).toBe(Number.parseInt(long, 10));
    }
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

  test("the session name's menu opens the same sheet as a window of a column's width", async ({
    page,
  }) => {
    await ready(page);
    const name = page.locator('[data-action="session-switch"]');
    await name.click({ button: "right" });
    await page.locator('[data-action="session-history"]').click();
    await expect(sheet(page)).toBeVisible();
    // With a pointer and no on-screen keys the field takes the keyboard at once.
    await expect(field(page)).toBeFocused();
    const box = await sheet(page).boundingBox();
    if (!box) throw new Error("no box");
    expect(box.width).toBeLessThanOrEqual(560);
    expect(Math.abs(box.x + box.width / 2 - 720)).toBeLessThan(2);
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
