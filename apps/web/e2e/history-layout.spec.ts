import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { keyboardSolve, still } from "./helpers";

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

  test("a query finds a solve, which opens and comes back to its line; emptied, the list is back where it was", async ({
    page,
  }) => {
    await ready(page);
    await page.locator('main > [data-part="file"]').click();
    await expect(sheet(page).locator("li").first()).toBeVisible();
    // On a touch screen the sheet takes the focus, not the field: no keys jump up.
    await expect(sheet(page)).toBeFocused();
    // The newest first, under its day.
    await expect(
      sheet(page).locator('[data-part="history-day"]').first(),
    ).toHaveText(/^\d{1,2} \w+/);
    await expect(
      sheet(page).locator("li[data-solve-id]").first(),
    ).toHaveAttribute("aria-posinset", "1");
    await opened(page);
    const head = sheet(page).locator('[data-part="history-head"]');
    const before = await head.boundingBox();
    await scroller(page).evaluate((element) => {
      element.scrollTop = 4000;
    });
    await expect
      .poll(() => scroller(page).evaluate((element) => element.scrollTop))
      .toBe(4000);
    expect(await head.boundingBox()).toEqual(before);
    await expect(field(page)).toBeInViewport({ ratio: 1 });
    await expect(head).toHaveCSS("background-image", "none");
    await expect(head).toHaveCSS(
      "background-color",
      await sheet(page)
        .locator('[data-part="history-veil"]')
        .evaluate((veil) => getComputedStyle(veil).backgroundColor),
    );
    await field(page).fill("lucky");
    const lines = sheet(page).locator("li[data-solve-id]");
    await expect(lines).toHaveCount(1);
    // The matches stand in one run, with no dates over them.
    await expect(sheet(page).locator('[data-part="history-day"]')).toHaveCount(
      0,
    );

    // Enter goes to the match; opened and closed, the focus is back on it, the query kept.
    await field(page).press("Enter");
    const line = lines.locator('[data-action="history-show"]');
    await expect(line).toBeFocused();
    await line.press("Enter");
    const solve = page.locator('dialog[data-part="solve-window"]');
    await expect(solve).toBeVisible();
    // Its number and the averages it closed are in its window, once.
    await expect(solve.locator('[data-part="solve-window-no"]')).toContainText(
      "305",
    );
    for (const stat of ["ao5", "ao12"])
      await expect(solve.locator(`[data-stat="${stat}"]`)).toHaveText(/^\d/);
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
    await expect(lines.nth(20)).toBeAttached();
    await expect
      .poll(() => scroller(page).evaluate((element) => element.scrollTop))
      .toBe(4000);

    // Escape empties a field with words, and only then closes the sheet.
    await field(page).fill("+2");
    await expect(lines.first()).toHaveAttribute("data-penalty", "plus2");
    await field(page).press("Escape");
    await expect(field(page)).toHaveValue("");
    await expect(sheet(page)).toBeVisible();
    await expect(lines.nth(20)).toBeAttached();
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
        sheet(page).locator('li[data-solve-id][data-penalty="ok"]'),
      ).toHaveCount(0);
      // The cards are built newest first.
      const newest = sheet(page).locator("li[data-solve-id]").first();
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

  test("the list comes out over the times, clear of the time, by the arrow beside the times, H or the session's menu", async ({
    page,
  }) => {
    await ready(page);
    const file = page.locator('main > [data-part="file"]');
    const figure = page.locator('main > [data-part="time"]');
    const large = await figure.boundingBox();
    if (!large) throw new Error("no box");
    const arrow = file.locator('[data-action="solves-history"]');
    await arrow.click();
    await opened(page);
    // Cards of the same size as on a phone, the newest first, and the time in the clear.
    const first = await sheet(page).locator('li[data-index="0"]').boundingBox();
    expect(first?.width ?? 0).toBeGreaterThanOrEqual(107);
    expect(first?.height).toBe(60);
    await expect(sheet(page).locator('li[data-index="0"]')).toBeInViewport();
    const panel = await sheet(page)
      .locator('[data-part="history-panel"]')
      .boundingBox();
    expect(panel?.x ?? 0).toBeGreaterThan(large.x + large.width);
    expect(await figure.boundingBox()).toEqual(large);
    // A press on the timer beside it folds it back.
    await page.mouse.click(200, 300);
    await expect(sheet(page)).toHaveCount(0);

    // Scrolled back into the past, it opens on the same solves.
    await file.locator('[data-part="solves"]').evaluate((list) => {
      // The same +4 solve (30th newest), now on a 44 px card with a 4 px gap.
      list.scrollTop = 8 * 48;
    });
    const seen = file.locator('li[data-card]:has-text("18.19")');
    await expect(seen.locator('[data-part="card-note"]')).toHaveText("+4");
    await expect(seen).toBeInViewport({ ratio: 1 });
    await arrow.click();
    await opened(page);
    await expect(
      sheet(page).locator('li[data-card]:has-text("18.19")').first(),
    ).toBeInViewport({ ratio: 1 });
    await page.mouse.click(200, 300);
    await expect(sheet(page)).toHaveCount(0);

    // H, there at once; the arrows walk along a row and from row to row.
    await page.locator("main").focus();
    await page.keyboard.press("KeyH");
    await expect(field(page)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    const line = (index: number) =>
      sheet(page).locator(`li[data-index="${index}"] > button`);
    await expect(line(0)).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(line(1)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    const below = await sheet(page)
      .locator("li:has(> button:focus)")
      .boundingBox();
    const above = await line(1).boundingBox();
    expect(below?.x).toBe(above?.x);
    expect(below?.y ?? 0).toBeGreaterThan(above?.y ?? 0);
    await page.keyboard.press("ArrowUp");
    await expect(line(1)).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(line(0)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);

    const name = page.locator('[data-action="session-switch"]');
    await name.click({ button: "right" });
    await page.locator('[data-action="session-history"]').click();
    await expect(sheet(page)).toBeVisible();
    // With a pointer and no on-screen keys the field takes the keyboard at once, and stays
    // over the cards: the words gone, the list is where it was.
    await expect(field(page)).toBeFocused();
    await scroller(page).evaluate((element) => {
      element.scrollTop = 1500;
    });
    await expect(field(page)).toBeInViewport({ ratio: 1 });
    await page.keyboard.type("lucky");
    await expect(sheet(page).locator("li[data-solve-id]")).toHaveCount(1);
    // Escape twice: the words, then the window; the focus goes back to the name.
    await page.keyboard.press("Escape");
    await expect
      .poll(() => scroller(page).evaluate((element) => element.scrollTop))
      .toBe(1500);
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
    // The newest solve leads the list.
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

// A solve marked or commented on from the open list gets its line under the time only then.
// The time had stepped aside for the list, and the line stood where the time had been.
for (const [width, height] of [
  [1440, 900],
  [1024, 768],
  [768, 1024],
] as const)
  test(`the words under the time step aside for the open list with it, ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?state=stopped&bulk=60&lang=en");
    const list = page.locator('dialog[data-part="solve-history"]');
    await page.locator('[data-action="solves-history"]').first().press("Enter");
    await list.locator('[data-action="history-show"]').first().click();
    const solve = page.locator('dialog[data-part="solve-window"]');
    const comment = solve.locator('textarea[name="solve-comment"]');
    await comment.fill("Lost the second pair and looked for it a long time");
    await comment.press("Enter");
    await solve
      .locator('[data-part="plate-row"] [data-action="penalty-dnf"]')
      .click();
    await solve.locator('[data-action="dialog-close"]').click();
    await expect(solve).toHaveCount(0);
    const words = page.locator('main > [data-part="time-under"]');
    await expect(words.locator('[data-part="time-comment"]')).toBeVisible();
    const middle = (part: string) =>
      page.locator(`main > [data-part="${part}"]`).evaluate((each) => {
        const box = each.getBoundingClientRect();
        return (box.left + box.right) / 2;
      });
    await expect
      .poll(async () =>
        Math.abs((await middle("time")) - (await middle("time-under"))),
      )
      .toBeLessThan(2);
    // And none of them lies under the list.
    const right = await words.evaluate(
      (each) => each.getBoundingClientRect().right,
    );
    const left = await list
      .locator('[data-part="history-panel"]')
      .evaluate((each) => each.getBoundingClientRect().left);
    expect(right).toBeLessThanOrEqual(left);
  });

// Seven lines of ten turns and a U, as the scramble is read: in half of an upright tablet's
// window every line broke in two.
for (const [width, height] of [
  [700, 900],
  [768, 1024],
  [820, 1180],
  [1024, 768],
] as const)
  test(`a megaminx scramble keeps its seven lines in the solve's window, ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?state=event-minx&lang=en");
    await expect(
      page.locator('[data-part="scramble"][data-ready="true"]'),
    ).toBeVisible({ timeout: 25_000 });
    await keyboardSolve(page);
    await page.locator('[data-action="solves-history"]').first().press("Enter");
    const list = page.locator('dialog[data-part="solve-history"]');
    await list.locator('[data-action="history-show"]').first().click();
    // The window grows out of the card: its lines are read at their own size.
    await expect(
      page.locator('[data-part="solve-window-scramble"]'),
    ).toBeVisible();
    await still(page);
    const lines = await page
      .locator('[data-part="solve-window-scramble"] [data-move]')
      .evaluateAll((moves) => {
        const tops: number[] = [];
        for (const move of moves) {
          const { top } = move.getBoundingClientRect();
          if (!tops.some((each) => Math.abs(each - top) < 4)) tops.push(top);
        }
        return tops.length;
      });
    expect(lines).toBe(7);
  });
