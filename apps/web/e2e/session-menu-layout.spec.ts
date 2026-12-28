import { expect, test } from "./fixtures";
import { sessionButton } from "./helpers";

// The sessions on a touch screen, in both engines: a card's menu, the plates at the foot,
// and the name of the open session on the timer.

test.use({ hasTouch: true });

/** Seven sessions and more, one with a name no card has the room for. */
const crowd = "/?state=switch-many&lang=ru";

for (const width of [320, 375, 390, 430])
  test(`at ${width} px a session's menu stands by its card, whole on the screen, and no card moves for it`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    for (const address of [crowd, "/?state=switch-groups&lang=ru"]) {
      await page.goto(address);
      // Build 111 opens one group at a time on phones. Reveal its cards
      // before checking their menus alongside the loose sessions.
      if (address !== crowd) {
        const group = page
          .locator('[data-tile="folder"] [data-action="switch-pick"]')
          .filter({ hasText: "3×3 tests" });
        await group.tap();
        await expect(group).toHaveAttribute("aria-expanded", "true");
      }
      const cards = page.locator(
        '[data-part="switch"] li[data-tile="session"]',
      );
      await expect(cards.nth(5)).toBeVisible();
      await cards
        .nth(2)
        .locator('[data-part="switch-label"]')
        .evaluate((name) => {
          name.textContent =
            "Чёрно-белая схема, блоки и предсказание первой пары";
        });
      const menu = page.locator('[data-part="switch-menu"]');
      for (const at of [0, 1, 2, 3, 4, 5]) {
        const card = cards.nth(at);
        const more = card.locator('[data-action="switch-more"]');
        await more.scrollIntoViewIfNeeded();
        const before = await card.boundingBox();
        await more.tap();
        await expect(menu).toBeVisible();
        await menu.evaluate((element) =>
          Promise.all(element.getAnimations().map(({ finished }) => finished)),
        );
        const [now, box] = [await card.boundingBox(), await menu.boundingBox()];
        if (!before || !now || !box) throw new Error("No card or no menu");
        const where = `${address} ${at}`;
        expect(now.x, where).toBeCloseTo(before.x, 0);
        expect(now.width, where).toBeCloseTo(before.width, 0);
        expect(box.x, where).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, where).toBeLessThanOrEqual(width);
        expect(box.y, where).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, where).toBeLessThanOrEqual(844);
        // By its own card, not by a neighbour's.
        const apart = Math.max(
          box.x - (now.x + now.width),
          now.x - (box.x + box.width),
          box.y - (now.y + now.height),
          now.y - (box.y + box.height),
        );
        expect(apart, where).toBeLessThan(12);
        expect(
          await page.evaluate(() => {
            const sheet = document.querySelector('[data-part="switch"]');
            return (sheet?.scrollWidth ?? 0) - (sheet?.clientWidth ?? 0);
          }),
          where,
        ).toBe(0);
        await page.keyboard.press("Escape");
        await expect(menu).toHaveCount(0);
      }
    }
  });

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [820, 1180],
] as const)
  test(`at ${width}×${height} New session stays in sight over forty sessions`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?state=switch-crowd&lang=ru");
    const sheet = page.locator('[data-part="switch"]');
    // Build 111 keeps New session in the phone grid. Its fixed + follows
    // the grid in the sheet only while that card is out of reach.
    const fresh = sheet
      .locator(
        '[data-action="switch-new"], [data-tile="add"] [data-action="switch-pick"], [data-action="switch-new-foot"]',
      )
      .last();
    await expect(fresh).toBeInViewport({ ratio: 1 });
    await expect(fresh).toHaveAccessibleName("Новая сессия");
    await expect
      .poll(() => sheet.evaluate((it) => it.scrollHeight - it.clientHeight))
      .toBeGreaterThan(200);
    for (const to of [300, 100_000]) {
      await sheet.evaluate((it, top) => it.scrollTo({ top }), to);
      // Let the observer choose between the card and its shortcut.
      await sheet.evaluate(async () => {
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      });
      await expect(fresh).toBeInViewport({ ratio: 1 });
      // Nothing lies over it once the scroll is drawn.
      await expect
        .poll(() =>
          fresh.evaluate((it) => {
            const { left, top, width, height } = it.getBoundingClientRect();
            const over = document.elementFromPoint(
              left + width / 2,
              top + height / 2,
            );
            return it.contains(over);
          }),
        )
        .toBe(true);
    }
    if (width < 700) {
      await expect(sheet.locator('[data-tile="add"]')).toBeInViewport({
        ratio: 1,
      });
      await expect(
        sheet.locator('[data-action="switch-new-foot"]'),
      ).toHaveCount(0);
    }
    // The last card can be scrolled clear of the plates.
    await expect
      .poll(() =>
        sheet.evaluate((it) => {
          it.scrollTo({ top: 100_000 });
          const card = [...it.querySelectorAll("li[data-tile]")].at(-1);
          const plate = it.querySelector(
            '[data-action="switch-new"], [data-part="switch-places"] > button',
          );
          return (
            (plate?.getBoundingClientRect().top ?? 0) -
            (card?.getBoundingClientRect().bottom ?? 0)
          );
        }),
      )
      .toBeGreaterThanOrEqual(0);
  });

test("at 320 px the grouped list keeps New session in the grid and the other actions in one row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?state=switch-groups&lang=ru");
  const foot = page.locator('[data-part="switch-places"]');
  const views = foot.locator('[data-action="switch-view"]');
  // The seed has a session in each.
  await expect(views).toHaveCount(2);
  await expect(views.first()).toHaveAccessibleName("Архив");
  await expect(views.last()).toHaveAccessibleName("Корзина");
  const tops = await foot
    .locator("button:visible")
    .evaluateAll((all) =>
      all.map((each) => Math.round(each.getBoundingClientRect().top)),
    );
  await expect(foot.locator('[data-action="switch-cube"]')).toHaveCount(0);
  expect(tops).toHaveLength(2);
  expect(new Set(tops).size).toBe(1);
  // Build 111 lets the actions scroll with the groups. New session has
  // a card of its own, with a + at the foot when the card is away.
  const add = page.locator('[data-tile="add"] [data-action="switch-pick"]');
  await expect(add).toHaveAccessibleName("Новая сессия");
  await expect(foot.locator('[data-action="switch-new"]')).toHaveCount(0);
  const [wide, small] = [
    await add.boundingBox(),
    await views.last().boundingBox(),
  ];
  expect(wide?.width ?? 0).toBeGreaterThan((small?.width ?? 0) * 1.5);
  expect(small?.width ?? 0).toBeGreaterThanOrEqual(44);
  // Find scrolls with the other actions while the shortcut stays in reach.
  await page.goto("/?state=switch-crowd&lang=ru");
  await expect(foot.locator('[data-action="switch-find"]')).toBeVisible();
  const shortcut = page.locator('[data-action="switch-new-foot"]');
  await expect(shortcut).toBeInViewport({ ratio: 1 });
  await expect(shortcut).toHaveAccessibleName("Новая сессия");
  // Without groups the original single row and its icon sizes still apply.
  await page.goto(crowd);
  await page.locator('[data-tile="folder"] [data-action="switch-more"]').tap();
  await page.locator('[data-action="switch-ungroup"]').press("Enter");
  // The six-second Undo notice takes the row's place after ungrouping.
  await expect(page.locator('[data-part="switch-undo"]')).toBeVisible();
  await expect(page.locator('[data-part="switch-undo"]')).toHaveCount(0, {
    timeout: 8000,
  });
  await expect(foot.locator('[data-action="switch-find"]')).toBeVisible();
  const plate = foot.locator('[data-action="switch-new"]');
  await expect(plate).toBeVisible();
  const row = await foot
    .locator("button:visible")
    .evaluateAll((all) =>
      all.map((each) => Math.round(each.getBoundingClientRect().top)),
    );
  expect(row.length).toBeGreaterThanOrEqual(3);
  expect(new Set(row).size).toBe(1);
  expect((await plate.boundingBox())?.width ?? 0).toBeGreaterThan(
    (small?.width ?? 0) * 1.5,
  );
  const plus = await foot
    .locator('[data-action="switch-new"] > svg')
    .boundingBox();
  expect(plus?.width).toBe(18);
});

for (const width of [320, 360, 375, 390, 414, 430])
  test(`at ${width} px the open session's name is whole on the timer`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/?state=session&lang=ru");
    await expect(sessionButton(page)).toBeEnabled();
    const name = sessionButton(page).locator('[data-part="session-name"]');
    for (const said of ["Practice", "Тренировка"])
      expect(
        await name.evaluate((it, words) => {
          it.setAttribute("data-mark", "3×3");
          it.textContent = words;
          return it.scrollWidth - it.clientWidth;
        }, said),
        said,
      ).toBeLessThanOrEqual(0);
  });

test("the arrows never leave the chosen session under New session's band", async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto("/?state=switch-crowd&lang=en");
  const sheet = page.locator('[data-part="switch"]');
  await expect(sheet.locator("li[data-tile]").nth(12)).toBeVisible();
  for (let step = 0; step < 14; step++) {
    await page.keyboard.press("ArrowDown");
    // A group's title is a line of its own.
    await expect
      .poll(
        () =>
          sheet.evaluate((it) => {
            const chosen = it.querySelector("[data-selected]");
            const band = it.querySelector('[data-action="switch-new"]');
            return (
              (band?.getBoundingClientRect().top ?? 0) -
              (chosen?.getBoundingClientRect().bottom ?? Infinity)
            );
          }),
        `${step}`,
      )
      .toBeGreaterThanOrEqual(0);
  }
});

test("what a menu says it acts on is what it acts on, a search in between, and Esc clears the search first", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=switch-groups&lang=en");
  const pick = (name: string) =>
    page
      .locator('[data-part="switch"] li[data-tile="session"]')
      .filter({ hasText: name })
      .locator('[data-action="switch-pick"]');
  for (const name of ["Chill", "Second scheme", "Yellow cross"])
    await pick(name).click({ modifiers: ["ControlOrMeta"] });
  await page.keyboard.type("chill");
  await expect(pick("Yellow cross")).toHaveCount(0);
  await page.keyboard.press("Shift+F10");
  await expect(page.locator('[data-action="switch-archive"]')).toHaveText(
    "Archive 3",
  );
  await expect(page.locator('[data-action="switch-move"]')).toHaveText(
    "Move 3 to…",
  );
  const all = page.locator('[data-action="switch-delete"]');
  await expect(all).toHaveText("Delete 3");
  await page.keyboard.press("Escape");
  await expect(all).toHaveCount(0);
  // The search first, the picks stay; then the picks.
  await page.keyboard.press("Escape");
  await expect(pick("Yellow cross")).toBeVisible();
  await expect(page.locator("li[data-picked]")).toHaveCount(3);
  await pick("Chill").click({ button: "right" });
  await all.click();
  for (const name of ["Chill", "Second scheme", "Yellow cross"])
    await expect(pick(name)).toHaveCount(0);
});

test("a menu goes with its card into another group", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto("/?state=switch-groups&lang=en");
  const card = page
    .locator('[data-part="switch"] li[data-tile="session"]')
    .filter({ hasText: "4×4" });
  await card.locator('[data-action="switch-more"]').click();
  const menu = page.locator('[data-part="switch-menu"]');
  await expect(menu).toBeVisible();
  await page.keyboard.press("Alt+ArrowDown");
  await expect
    .poll(async () => {
      const [at, own] = [await menu.boundingBox(), await card.boundingBox()];
      if (!at || !own) return "closed";
      const near =
        Math.abs(at.x + at.width - own.x - own.width) < 40 &&
        Math.abs(at.y - own.y - own.height) < 12;
      return near ? "by its card" : `${at.x},${at.y} ${own.x},${own.y}`;
    })
    .toMatch(/by its card|closed/);
});
