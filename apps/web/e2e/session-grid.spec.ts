import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { choose, openSwitch, sessionButton } from "./helpers";

// The session grid as someone new meets it (DESIGN.md section 10, the grid): pictures in
// the colours they hold, a held tile that stays under the hand, a group that forms
// under it, the open session's name as its field, and a phone's grid that keeps still.

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const tiles = (page: Page) =>
  part(page, "switch-grid").locator('li[data-tile="session"]');
const sheetScroll = (page: Page) =>
  part(page, "switch").evaluate((sheet) => sheet.scrollTop);

async function seeded(page: Page, state: string) {
  await page.goto(`/?state=${state}&lang=en&theme=dark`);
  await expect(tiles(page).first()).toBeVisible();
  await page.evaluate(() =>
    Promise.all(
      document.getAnimations().map((a) => a.finished.catch(() => {})),
    ),
  );
}

test("Enter activates the close button instead of opening the highlighted session", {
  tag: "@smoke",
}, async ({ page }) => {
  await seeded(page, "switch-many");
  const sheet = part(page, "switch");
  const current = tiles(page).locator('[data-action="switch-pick"]').first();
  await current.focus();
  await page.keyboard.press("ArrowRight");
  await expect(sheet.locator("li[data-selected][data-current]")).toHaveCount(0);

  const close = sheet.locator('[data-action="dialog-close"]');
  await close.focus();
  await page.keyboard.press("Enter");
  await expect(sheet).not.toBeVisible();

  await openSwitch(page);
  await expect(tiles(page).first()).toHaveAttribute("data-current", "true");
});

test("committing composed text keeps the session rename field open", async ({
  page,
}) => {
  await page.goto("/");
  await openSwitch(page);
  const current = part(page, "switch-grid").locator(
    'li[data-tile="session"][data-current]',
  );
  await current.locator('[data-action="switch-pick"]').focus();
  await page.keyboard.press("F2");
  const field = part(page, "switch-rename");
  await expect(field).toBeFocused();
  await field.fill("れんしゅう");
  await field.dispatchEvent("keydown", {
    key: "Enter",
    code: "Enter",
    isComposing: true,
    cancelable: true,
    bubbles: true,
  });
  await expect(field).toBeFocused();
  await field.fill("練習");
  await field.press("Enter");
  await expect(current.locator('[data-part="switch-label"]')).toHaveText(
    "練習",
  );
});

test("holding Escape dismisses only the session card menu", async ({
  page,
}) => {
  await page.setViewportSize({ width: 690, height: 900 });
  await page.goto("/");
  await openSwitch(page);
  const sheet = part(page, "switch");
  const current = sheet.locator("li[data-current]");
  const card = current.locator('[data-action="switch-pick"]');
  await card.click({ button: "right" });
  const menu = part(page, "switch-menu");
  await menu.getByRole("menuitem").first().press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(card).toBeFocused();
  await card.dispatchEvent("keydown", {
    key: "Escape",
    code: "Escape",
    repeat: true,
    cancelable: true,
    bubbles: true,
  });
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).not.toBeVisible();
});

test("a stationary press still picks a card while the session popover grows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/?state=progress");
  await expect(sessionButton(page)).toBeEnabled();
  // Hold the opening animation just after it starts so the press lands while it moves.
  await sessionButton(page).evaluate((opener) => {
    const watch = new MutationObserver(() => {
      const sheet = document.querySelector('dialog[data-part="switch"][open]');
      const opening = sheet
        ?.getAnimations()
        .find((animation) =>
          (animation.effect as KeyframeEffect | null)
            ?.getKeyframes()
            .some((frame) => "transform" in frame),
        );
      if (!opening) return;
      opening.playbackRate = 0;
      opening.currentTime = 24;
      // The cards' own moves are over, so only the sheet moves and the press lands
      // where it was aimed.
      for (const animation of sheet?.getAnimations({ subtree: true }) ?? []) {
        const end = animation.effect?.getComputedTiming().endTime;
        if (animation !== opening && typeof end === "number" && end < 5000)
          animation.currentTime = end;
      }
      watch.disconnect();
    });
    watch.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
    });
    (opener as HTMLButtonElement).click();
  });
  const sheet = part(page, "switch");
  const card = sheet.locator('li[data-current] [data-action="switch-pick"]');
  await expect(card).toBeVisible();
  let edge = { x: 0, y: 0 };
  await expect
    .poll(async () => {
      const point = await card.evaluate((button) => {
        const rect = button.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.bottom - 2;
        return button.contains(document.elementFromPoint(x, y))
          ? { x, y }
          : null;
      });
      if (point) edge = point;
      return point !== null;
    })
    .toBe(true);
  await page.mouse.move(edge.x, edge.y);
  await page.mouse.down();
  await sheet.evaluate((dialog) => {
    const opening = dialog
      .getAnimations()
      .find((animation) =>
        (animation.effect as KeyframeEffect | null)
          ?.getKeyframes()
          .some((frame) => "transform" in frame),
      );
    const end = opening?.effect?.getComputedTiming().endTime;
    if (opening && end !== undefined) {
      opening.playbackRate = 1;
      opening.currentTime = end;
    }
  });
  await expect
    .poll(() =>
      card.evaluate((button) => button.getBoundingClientRect().bottom),
    )
    .toBeLessThan(edge.y);
  await page.mouse.up();
  await expect(sheet).not.toBeVisible();
});

test("Backspace deletes the highlighted session only from a card, not from Close, the foot or the find line", async ({
  page,
}) => {
  await seeded(page, "switch-many");
  const sheet = part(page, "switch");
  const count = await tiles(page).count();
  await tiles(page).nth(2).locator('[data-action="switch-pick"]').focus();
  await expect(tiles(page).nth(2)).toHaveAttribute("data-selected", /.*/);
  const undo = part(page, "switch-undo");
  const controls = [
    sheet.locator('[data-action="dialog-close"]'),
    sheet.locator('[data-part="switch-places"] button').first(),
  ];
  for (const control of controls) {
    await control.focus();
    for (const key of ["Backspace", "Delete"]) await page.keyboard.press(key);
    await expect(sheet).toBeVisible();
    await expect(undo).toHaveCount(0);
    await expect(tiles(page)).toHaveCount(count);
  }
  // The find line takes Backspace as a field does.
  await tiles(page).nth(2).locator('[data-action="switch-pick"]').focus();
  await page.keyboard.type("P");
  const query = sheet.locator('[data-part="switch-query"]');
  await expect(query).toBeFocused();
  await page.keyboard.press("Backspace");
  await expect(undo).toHaveCount(0);
  await expect(query).toHaveCount(0);
  await expect(tiles(page)).toHaveCount(count);
  // A card's menu keeps its keys.
  await tiles(page).nth(2).locator('[data-action="switch-pick"]').focus();
  await page.keyboard.press("Shift+F10");
  const menu = part(page, "switch-menu");
  await expect(menu).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Backspace");
  await expect(undo).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(tiles(page)).toHaveCount(count);

  // On a card it deletes, with undo.
  const third = tiles(page).nth(2);
  const name = await third.locator('[data-part="switch-label"]').textContent();
  await third.locator('[data-action="switch-pick"]').focus();
  await page.keyboard.press("Backspace");
  await expect(undo).toContainText("In the trash for 30 days.");
  await expect(tiles(page)).toHaveCount(count - 1);
  await expect(
    tiles(page).locator('[data-part="switch-label"]', { hasText: name ?? "" }),
  ).toHaveCount(0);
});

/** The top face's colour of a tile's picture: the face letter it is painted as. */
const topColour = (page: Page) =>
  part(page, "switch-grid")
    .locator('li[data-tile="session"][data-current] [data-glyph]')
    .and(page.locator(':not([data-glyph="core"])'))
    .first()
    .getAttribute("data-glyph");

test("the pictures take the colours held: yellow on top by default, white once chosen", async ({
  page,
}) => {
  await page.goto("/");
  await openSwitch(page);
  // Yellow on top and green in front, as most people hold the cube: the right is orange.
  await expect.poll(() => topColour(page)).toBe("D");
  const fill = await part(page, "switch-grid")
    .locator('li[data-current] [data-glyph="D"]')
    .first()
    .evaluate((path) => getComputedStyle(path).fill);
  expect(fill).toBe("rgb(255, 224, 0)");
  await page.keyboard.press("Escape");

  await page.evaluate(() => {
    location.hash = "#/settings/look";
  });
  await choose(
    page.locator('[data-setting="holdingTop"] [data-part="choice"]'),
    "U",
  );
  await page.evaluate(() => {
    location.hash = "";
  });
  await openSwitch(page);
  await expect.poll(() => topColour(page)).toBe("U");
});

test.describe("dragging with a mouse", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the held tile stays under the pointer anywhere on the screen; a group's square forms over a picture; Esc puts it back", async ({
    page,
  }) => {
    await seeded(page, "switch-many");
    const names = await tiles(page)
      .locator('[data-part="switch-label"]')
      .allTextContents();
    const picture = tiles(page).nth(0).locator('[data-part="tile-picture"]');
    const from = await picture.boundingBox();
    if (!from) throw new Error("No tile");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    // Far from where it was taken, the picture is still where the pointer holds it.
    for (const [x, y] of [
      [700, 400],
      [1300, 600],
      [120, 500],
    ] as const) {
      await page.mouse.move(x, y, { steps: 4 });
      const held = await part(page, "switch-ghost")
        .locator('[data-part="tile-picture"]')
        .boundingBox();
      if (!held) throw new Error("Nothing held");
      expect(Math.abs(held.x + held.width / 2 - x)).toBeLessThan(6);
      expect(Math.abs(held.y + held.height / 2 - y)).toBeLessThan(8);
    }
    // The trash is a band across the whole foot.
    const band = await part(page, "switch-drop-trash").boundingBox();
    expect(band?.width).toBe(1440);

    // Over another session's picture: it reacts, and a group's square forms behind it.
    const id = await tiles(page).nth(6).getAttribute("data-id");
    const target = part(page, "switch-grid").locator(`li[data-id="${id}"]`);
    // The tiles make room as the pointer passes them: aim again once they have settled.
    for (let aim = 0; aim < 3; aim++) {
      await page.evaluate(() =>
        Promise.all(
          document.getAnimations().map((a) => a.finished.catch(() => {})),
        ),
      );
      const over = await target
        .locator('[data-part="tile-picture"]')
        .boundingBox();
      if (!over) throw new Error("No target");
      await page.mouse.move(over.x + over.width / 2, over.y + over.height / 3, {
        steps: 3,
      });
    }
    await expect(target).toHaveAttribute("data-drop", "on");
    await expect(part(page, "switch")).toHaveAttribute("data-onto", "true");
    await expect
      .poll(() =>
        target
          .locator('[data-part="tile-picture"]')
          .evaluate((element) => getComputedStyle(element, "::before").opacity),
      )
      .toBe("1");

    // Esc lets go of it where it came from; nothing changed.
    await page.keyboard.press("Escape");
    await expect(part(page, "switch-ghost")).toHaveCount(0);
    await page.mouse.up();
    await expect(part(page, "switch")).toBeVisible();
    await expect(tiles(page).locator('[data-part="switch-label"]')).toHaveText(
      names,
    );
  });

  test("held just above the trash, the grid scrolls on its own while the hand stays still", async ({
    page,
  }) => {
    await seeded(page, "switch-many");
    const from = await tiles(page)
      .nth(0)
      .locator('[data-part="tile-picture"]')
      .boundingBox();
    if (!from) throw new Error("No tile");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(720, 790, { steps: 6 });
    const start = await sheetScroll(page);
    await expect.poll(() => sheetScroll(page)).toBeGreaterThan(start + 100);
    // Over the trash itself it stops: that is where a drop deletes.
    await page.mouse.move(720, 870, { steps: 2 });
    await expect(part(page, "switch-drop-trash")).toHaveAttribute("data-over");
    const there = await sheetScroll(page);
    await page.waitForTimeout(300);
    expect(await sheetScroll(page)).toBe(there);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(part(page, "switch-undo")).toHaveCount(0);
  });

  test("a click anywhere on the open session's card goes back; F2 renames it", async ({
    page,
  }) => {
    await page.goto("/");
    await openSwitch(page);
    const current = part(page, "switch-grid").locator(
      'li[data-tile="session"][data-current]',
    );
    await current.locator('[data-part="switch-label"]').click();
    await expect(part(page, "switch")).toHaveCount(0);
    await openSwitch(page);
    await current.locator('[data-action="switch-pick"]').focus();
    await page.keyboard.press("F2");
    const field = part(page, "switch-rename");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("3×3");
    await field.fill("Main");
    await field.press("Enter");
    await expect(current.locator('[data-part="switch-label"]')).toHaveText(
      "Main",
    );
    await current.locator('[data-part="tile-picture"]').click();
    await expect(part(page, "switch")).toHaveCount(0);
    await expect(sessionButton(page)).toHaveText("Main");
  });

  test("Backspace and Undo give the selection back to the tile that came back", async ({
    page,
  }) => {
    await seeded(page, "switch-many");
    const fourth = tiles(page).nth(3);
    const name = await fourth
      .locator('[data-part="switch-label"]')
      .textContent();
    await fourth.locator('[data-action="switch-pick"]').focus();
    await page.keyboard.press("Backspace");
    await expect(part(page, "switch-undo")).toContainText(
      "In the trash for 30 days.",
    );
    await page.locator('[data-action="switch-undo"]').click();
    await expect(
      part(page, "switch-grid").locator("li[data-selected]"),
    ).toContainText(name ?? "");
  });
});

for (const viewport of [{ width: 390, height: 844 }]) {
  test.describe(`a touch screen ${viewport.width}×${viewport.height}`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport });

    test("the switcher's Timer button stays above the phone keyboard", async ({
      page,
    }) => {
      await page.goto("/");
      await openSwitch(page);
      const sheet = part(page, "switch");
      const close = sheet.locator('[data-action="dialog-close"]');
      await expect(close).toBeVisible();
      const inset = 300;
      await page.evaluate((px) => {
        document.documentElement.style.setProperty(
          "--keyboard-inset",
          `${px}px`,
        );
      }, inset);
      const box = await close.boundingBox();
      if (!box) throw new Error("Missing Timer button");
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height - inset);
    });

    test("a long press lifts a tile without the grid moving under the finger, and selects no text", async ({
      page,
    }) => {
      await seeded(page, "switch-few");
      const pick = tiles(page).nth(1).locator('[data-action="switch-pick"]');
      const before = await pick.boundingBox();
      if (!before) throw new Error("No tile");
      const after = await pick.evaluate(async (element, box) => {
        const x = box.x + box.width / 2;
        const y = box.y + 30;
        const send = (type: string) =>
          element.dispatchEvent(
            new PointerEvent(type, {
              pointerId: 9,
              pointerType: "touch",
              isPrimary: true,
              button: 0,
              clientX: x,
              clientY: y,
              bubbles: true,
              cancelable: true,
            }),
          );
        send("pointerdown");
        await new Promise((done) => setTimeout(done, 600));
        await new Promise((done) => requestAnimationFrame(done));
        // Lifted: a moving finger drags the tile, the sheet does not scroll under it.
        const move = new TouchEvent("touchmove", {
          bubbles: true,
          cancelable: true,
        });
        element.dispatchEvent(move);
        const top = element.getBoundingClientRect().top;
        const lifted = !!document.querySelector('[data-part="switch-ghost"]');
        const text = getSelection()?.toString() ?? "";
        element.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        );
        send("pointerup");
        return { top, lifted, prevented: move.defaultPrevented, text };
      }, before);
      expect(after.lifted).toBe(true);
      expect(after.prevented).toBe(true);
      expect(after.text).toBe("");
      expect(Math.abs(after.top - before.y)).toBeLessThan(1);
      const style = await pick.evaluate((element) => {
        const css = getComputedStyle(element);
        return css.userSelect || css.webkitUserSelect;
      });
      expect(style).toBe("none");
    });
  });
}

test("a new session's puzzles say each name once, to sight and to a screen reader", async ({
  page,
}) => {
  await page.goto("/");
  await openSwitch(page);
  await page.locator('[data-action="switch-new"]').click();
  await expect(part(page, "switch")).toHaveAttribute("data-view", "new");
  // The picture says the event with a thing, not with letters: a pencil, a covered
  // layer, a band; never a hand or a face.
  for (const [event, name, thing] of [
    ["333fm", "FMC", "pencil"],
    ["333oh", "OH", "mask"],
    ["333bf", "3BLD", "mask"],
  ] as const) {
    const tile = part(page, "switch-grid").locator(
      `li[data-tile="event"][data-event="${event}"]`,
    );
    await expect(tile.locator("svg text")).toHaveCount(0);
    await expect(
      tile.locator(`[data-glyph="${thing}"]`).first(),
    ).toBeAttached();
    await expect(tile.locator('[data-part="switch-label"]')).toHaveText(name);
    await expect(tile.getByRole("button")).toHaveAccessibleName(
      new RegExp(`^${name}, `),
    );
  }
});

test("every puzzle in New session is drawn as a solid in its own colours", async ({
  page,
}) => {
  await page.goto("/");
  await openSwitch(page);
  await page.locator('[data-action="switch-new"]').click();
  await expect(part(page, "switch")).toHaveAttribute("data-view", "new");
  const events = part(page, "switch-grid").locator('li[data-tile="event"]');
  const ids = await events.evaluateAll((items) =>
    items.map((item) => item.getAttribute("data-event")),
  );
  expect(ids).toEqual(
    expect.arrayContaining([
      "333",
      "clock",
      "minx",
      "pyram",
      "skewb",
      "sq1",
      "fto",
    ]),
  );
  for (const id of ids) {
    const picture = events
      .and(page.locator(`[data-event="${id}"]`))
      .locator('svg[data-part="glyph"][data-depth="3d"]');
    await expect(picture, `${id}`).toHaveCount(1);
    // A body and its stickers, painted and seen.
    expect(
      await picture
        .locator('[data-glyph]:not([data-glyph="core"], [data-glyph="rim"])')
        .count(),
      `${id}`,
    ).toBeGreaterThan(8);
    const box = await picture.boundingBox();
    expect(box?.width ?? 0, `${id}`).toBeGreaterThan(30);
  }
  // Megaminx in its own scheme: green in front, white over it, red and purple at its
  // sides, cream and light blue under it.
  const minx = part(page, "switch-grid").locator('li[data-event="minx"] svg');
  for (const colour of ["F", "U", "R", "purple", "cream", "sky"])
    await expect(
      minx.locator(`[data-glyph="${colour}"]`).first(),
    ).toBeAttached();
  expect(
    await minx
      .locator('[data-glyph="cream"]')
      .first()
      .evaluate((path) => getComputedStyle(path).fill),
  ).not.toBe("rgb(0, 0, 0)");
});

// The popover over the dock (DESIGN.md section 10): a card's `…` menu near the panel's
// foot stays inside the window and the panel, beside its card rather than over the
// panel's edge; scrolling the panel carries it with its card.
for (const [width, height, state] of [
  [1440, 900, "switch"],
  [1000, 700, "switch-many"],
  [760, 560, "switch-many"],
] as const)
  test(`a card's menu stays inside the window and the panel at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await seeded(page, state);
    const sheet = page.locator(
      'dialog[open][data-part="switch"][data-anchored]',
    );
    await expect(sheet).toBeVisible();
    const box = (selector: string) =>
      page.evaluate((selector) => {
        const element = document.querySelector(selector);
        const at = element?.getBoundingClientRect();
        return at
          ? { top: at.top, bottom: at.bottom, left: at.left, right: at.right }
          : null;
      }, selector);
    // The lowest card wholly in view.
    const lowest = await sheet.evaluate((dialog) => {
      const frame = dialog.getBoundingClientRect();
      const all = [
        ...dialog.querySelectorAll('li:has(> [data-action="switch-more"])'),
      ];
      return all.findLastIndex((card) => {
        const at = card.getBoundingClientRect();
        return at.top >= frame.top && at.bottom <= frame.bottom;
      });
    });
    const card = sheet
      .locator('li:has(> [data-action="switch-more"])')
      .nth(lowest);
    await card.hover();
    await card.locator('[data-action="switch-more"]').click();
    await expect(part(page, "switch-menu")).toBeVisible();
    // Compare settled positions. The entrance scales around the menu's centre,
    // so measuring during it would count the growing edge as a scroll.
    await part(page, "switch-menu").evaluate((element) =>
      Promise.all(
        element.getAnimations().map((animation) => animation.finished),
      ),
    );
    const menu = await box('[data-part="switch-menu"]');
    const frame = await box('dialog[open][data-part="switch"]');
    const own = await card.evaluate((li) => {
      const at = li.getBoundingClientRect();
      return { top: at.top, bottom: at.bottom, left: at.left, right: at.right };
    });
    if (!menu || !frame) throw new Error("no menu or panel");
    expect(menu.top).toBeGreaterThanOrEqual(frame.top);
    expect(menu.bottom).toBeLessThanOrEqual(frame.bottom);
    expect(menu.left).toBeGreaterThanOrEqual(frame.left);
    expect(menu.right).toBeLessThanOrEqual(frame.right);
    expect(menu.bottom).toBeLessThanOrEqual(height);
    // Its card's name stays in view: the menu is under, over or beside the card.
    const overlaps =
      menu.left < own.right &&
      menu.right > own.left &&
      menu.top < own.bottom &&
      menu.bottom > own.top;
    expect(overlaps).toBe(false);
    // Keep the four-pixel gap after the menu grows to its full size.
    const gap = Math.max(
      menu.top - own.bottom,
      own.top - menu.bottom,
      menu.left - own.right,
      own.left - menu.right,
    );
    expect(gap).toBeGreaterThanOrEqual(3.5);
    if (state !== "switch-many") return;
    // A scroll of the panel carries the menu with its card, or closes it.
    const scrollDelta = await sheet.evaluate((dialog) => {
      const before = dialog.scrollTop;
      dialog.scrollTop += before >= 40 ? -40 : 40;
      return dialog.scrollTop - before;
    });
    expect(Math.abs(scrollDelta)).toBeGreaterThan(0);
    await expect
      .poll(async () => {
        const now = await box('[data-part="switch-menu"]');
        const at = await card.evaluate((li) => li.getBoundingClientRect().top);
        return (
          now === null || Math.abs(now.top - menu.top - (at - own.top)) < 2
        );
      })
      .toBe(true);
  });

// Owner, 2026-12-12: "why is that ao5 there? ... where one card stands two would fit".
// A card says its name and its count, nothing else, and a phone upright holds two a row.
for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
])
  test(`a phone at ${viewport.width}×${viewport.height}: session cards two a row, each its name and its count of solves, no average`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      hasTouch: true,
      isMobile: true,
      viewport,
      locale: "en-US",
    });
    const page = await context.newPage();
    await page.goto("/?state=switch-many&bulk=40&lang=en&theme=dark");
    // The page writes some forty thousand made-up solves first: only this check's own data.
    // What the app then takes to show the cards is held to the usual five seconds.
    await expect(sessionButton(page)).toBeEnabled({ timeout: 20_000 });
    const cards = part(page, "switch-grid").locator('li[data-tile="session"]');
    await expect(cards.first()).toBeVisible();
    await expect(
      cards.first().locator('[data-part="switch-figures"]'),
    ).toHaveText(/^\d+ solves$/);
    await page.evaluate(() =>
      Promise.all(
        document.getAnimations().map((a) => a.finished.catch(() => {})),
      ),
    );
    // Nothing on any card names or shows an average.
    const words = (await part(page, "switch-grid").textContent()) ?? "";
    expect(words).not.toMatch(/\bao\d|\bmo3/);
    expect(
      await part(page, "switch-grid")
        .locator('[data-action="switch-pick"]')
        .evaluateAll((picks) =>
          picks.map((pick) => pick.getAttribute("aria-label") ?? ""),
        ),
    ).not.toContainEqual(expect.stringMatching(/\bao\d|\bmo3/));
    // Two a row, the same size, inside the screen.
    const [one, two, three] = await Promise.all(
      [0, 1, 2].map((index) => cards.nth(index).boundingBox()),
    );
    if (!one || !two || !three) throw new Error("no cards");
    expect(Math.abs(one.y - two.y)).toBeLessThan(1);
    expect(two.x).toBeGreaterThan(one.x + one.width);
    expect(three.y).toBeGreaterThan(one.y + one.height - 1);
    expect(Math.abs(one.width - two.width)).toBeLessThan(1);
    expect(two.x + two.width).toBeLessThanOrEqual(viewport.width);
    // A name too long for its card keeps one line, cut with an ellipsis.
    const label = cards.first().locator('[data-part="switch-label"]');
    await label.evaluate((element) => {
      element.textContent = "Saturday evening practice at the club";
    });
    const line = await label.evaluate((element) => ({
      lines: Math.round(
        element.getBoundingClientRect().height /
          Number.parseFloat(getComputedStyle(element).lineHeight),
      ),
      cut: element.scrollWidth > element.clientWidth,
      overflow: getComputedStyle(element).textOverflow,
    }));
    expect(line).toEqual({ lines: 1, cut: true, overflow: "ellipsis" });
    await context.close();
  });

test("Option-Tab stays in the session sheet in both directions", async ({
  page,
}) => {
  await page.goto("/");
  await openSwitch(page);
  const sheet = part(page, "switch");
  const first = sheet.locator('[data-action="dialog-close"]');
  const last = sheet.locator('[data-action="switch-new"]');
  await last.press("Alt+Tab");
  await expect(first).toBeFocused();
  await first.press("Alt+Shift+Tab");
  await expect(last).toBeFocused();
});
