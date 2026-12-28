import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The sessions sheet's groups: titled blocks on wide screens, expandable cards on phones;
// made, filled, emptied, named and ordered by a drag, by the keys and by the menu.
// And every menu in the app stands by what opened it, whatever moves that.

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const grid = (page: Page) => part(page, "switch-grid");
const card = (page: Page, name: string) =>
  grid(page)
    .locator('li[data-tile="session"]')
    .filter({ has: page.getByText(name, { exact: true }) });
const title = (page: Page, name: string) =>
  grid(page)
    .locator('[data-tile="folder"]')
    .filter({ has: page.getByText(name, { exact: true }) });

const shown = (page: Page) =>
  grid(page).evaluate((all) =>
    [...all.querySelectorAll('[data-tile]:not([data-tile="add"])')].map(
      (tile) => {
        const name =
          tile.querySelector('[data-part="switch-label"]')?.textContent ??
          tile.querySelector("input")?.value ??
          "";
        if (tile.getAttribute("data-tile") === "folder") return `# ${name}`;
        return tile.closest(
          '[data-part="switch-block"], [data-part="switch-band"]',
        )
          ? `  ${name}`
          : name;
      },
    ),
  );
/** Nothing glides, and nothing has set off since: two frames in a row without a motion. */
const still = (page: Page) =>
  page.evaluate(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    for (let calm = 0; calm < 2; calm++) {
      await frame();
      const under = document
        .getAnimations()
        .filter((each) => each.playState === "running");
      if (under.length > 0) calm = -1;
      await Promise.all(under.map((a) => a.finished.catch(() => {})));
    }
  });
const long = "Two algorithms for the same case, by turns";
const start = [
  "Practice",
  "Chill",
  "2×2",
  "4×4",
  "# 3×3 tests",
  "  Second scheme",
  "  PLL time attack",
  "  Yellow cross",
  `  ${long}`,
  "# Side events",
  "  One-Handed",
  "  Blindfolded",
];

async function opened(page: Page) {
  await page.goto("/?state=switch-groups&lang=en&theme=dark");
  if (page.viewportSize()?.width === 390) {
    // One group at a time on the phone. Check both groups before moving a card.
    const open = async (name: string) => {
      const button = title(page, name).locator('[data-action="switch-pick"]');
      await expect(button).toBeVisible();
      await still(page);
      if ((await button.getAttribute("aria-expanded")) !== "true")
        await button.tap();
      await expect(button).toHaveAttribute("aria-expanded", "true");
    };
    await open("Side events");
    await expect
      .poll(() => shown(page))
      .toEqual([
        "Practice",
        "# 3×3 tests",
        "Chill",
        ...start.slice(9),
        "2×2",
        "4×4",
      ]);
    await open("3×3 tests");
    await expect
      .poll(() => shown(page))
      .toEqual([
        "Practice",
        ...start.slice(4, 9),
        "Chill",
        "# Side events",
        "2×2",
        "4×4",
      ]);
  } else await expect.poll(() => shown(page)).toEqual(start);
  await still(page);
}
async function middle(target: Locator, x = 0.5, y = 0.5) {
  await expect(target).toBeVisible();
  const box = await target.boundingBox();
  if (!box) throw new Error("not on screen");
  return [box.x + box.width * x, box.y + box.height * y] as const;
}
async function take(page: Page, target: Locator) {
  await page.mouse.move(...(await middle(target, 0.3)));
  await page.mouse.down();
  await page.mouse.move(...(await middle(target, 0.33, 0.6)), { steps: 3 });
  await expect(part(page, "switch-ghost")).toBeVisible();
}
/** The cards make room as the hand comes: aimed again until it is over the place. */
async function carry(page: Page, target: Locator, x = 0.5, y = 0.5) {
  for (let aim = 0; aim < 3; aim++) {
    await page.mouse.move(...(await middle(target, x, y)), { steps: 4 });
    await still(page);
  }
}

test.describe("with a pointer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a session is dragged into a group, out of it, and onto another to make one", async ({
    page,
  }) => {
    await opened(page);
    // Onto a group's title: first in it. The group keeps the sheet's place meanwhile.
    await take(page, card(page, "Chill"));
    const foot = await part(page, "switch").boundingBox();
    await carry(page, title(page, "Side events"));
    await expect(
      grid(page).locator('[data-part="switch-block"][data-taking]'),
    ).toHaveCount(1);
    expect(await part(page, "switch").boundingBox()).toEqual(foot);
    await page.mouse.up();
    await expect
      .poll(() => shown(page))
      .toEqual([
        "Practice",
        "2×2",
        "4×4",
        ...start.slice(4, 10),
        "  Chill",
        "  One-Handed",
        "  Blindfolded",
      ]);
    // Out of it again: over the ground above the groups.
    await still(page);
    await take(page, card(page, "Chill"));
    const [x] = await middle(card(page, "4×4"));
    const above = await title(page, "3×3 tests").boundingBox();
    await page.mouse.move(x, (above?.y ?? 0) - 6, { steps: 6 });
    await page.mouse.up();
    await expect
      .poll(() => shown(page))
      .toEqual(["Practice", "2×2", "4×4", "Chill", ...start.slice(4)]);

    // Onto another session outside the groups: a new one, its name ready to type over.
    await still(page);
    await take(page, card(page, "2×2"));
    await carry(page, card(page, "4×4"), 0.3);
    await page.mouse.up();
    const name = part(page, "switch-rename");
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("Group");
    await name.fill("Small and big");
    await name.press("Enter");
    await expect
      .poll(async () => (await shown(page)).filter((row) => row !== ""))
      .toEqual(expect.arrayContaining(["# Small and big", "  4×4", "  2×2"]));
    // Its last session gone from it, a group goes; with one left it stays as it is.
    await title(page, "Small and big").hover();
    await title(page, "Small and big")
      .locator('[data-action="switch-more"]')
      .click();
    await page.getByRole("menuitem", { name: "Ungroup" }).click();
    await expect(title(page, "Small and big")).toHaveCount(0);
    await expect
      .poll(async () => (await shown(page)).slice(0, 4))
      .toEqual(["Practice", "Chill", "4×4", "2×2"]);
  });

  test("a group is carried by its title among the others, and a press on the title is its name", async ({
    page,
  }) => {
    await opened(page);
    await take(page, title(page, "Side events"));
    await page.mouse.move(...(await middle(card(page, "Second scheme"))), {
      steps: 8,
    });
    await page.mouse.up();
    const turned = [
      ...start.slice(0, 4),
      ...start.slice(9),
      ...start.slice(4, 9),
    ];
    await expect.poll(() => shown(page)).toEqual(turned);
    await still(page);
    // And back down, by the tall one, once its title passes the short one's middle.
    await take(page, title(page, "Side events"));
    await page.mouse.move(...(await middle(card(page, long))), { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => shown(page)).toEqual(start);
    await still(page);

    await title(page, "Side events")
      .locator('[data-action="switch-pick"]')
      .click();
    const name = part(page, "switch-rename");
    await expect(name).toBeFocused();
    await name.fill("With one hand and none");
    await name.press("Enter");
    await expect(title(page, "With one hand and none")).toBeVisible();
    await expect(part(page, "switch")).toBeVisible();
  });

  test("a card called back on its way stops at its place, and nothing changes its ground under a drag", async ({
    page,
  }) => {
    await opened(page);
    const next = card(page, "2×2");
    /** Where the cards are seen, to the pixel; the one in the hand left out. */
    const places = () =>
      grid(page).evaluate((all) =>
        [...all.querySelectorAll("li:not([data-lifted])")]
          .filter((each) => !each.textContent?.startsWith("Chill"))
          .map((each) => {
            const box = each.getBoundingClientRect();
            return [Math.round(box.x / 4), Math.round(box.y / 4)];
          }),
      );
    await still(page);
    const rest = await places();
    const ground = () =>
      next
        .locator('[data-action="switch-pick"]')
        .evaluate((each) => getComputedStyle(each).backgroundColor);
    const before = await ground();
    await take(page, card(page, "Chill"));
    expect(await ground()).toBe(before);
    // Every glide from here on is held at its first frame.
    await page.evaluate(() => {
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...how) {
        const motion = animate.apply(this, how);
        motion.pause();
        return motion;
      };
    });
    // Into a group: 2×2 sets off for the place left open.
    await page.mouse.move(...(await middle(title(page, "3×3 tests"))));
    await expect(
      grid(page).locator('[data-part="switch-block"][data-taking]'),
    ).toHaveCount(1);
    // Back above the groups, before 2×2: all are where they were, and stay there.
    const home = await middle(card(page, "Practice"), 0.95);
    await page.mouse.move(...home);
    await expect(
      grid(page).locator('[data-part="switch-block"][data-taking]'),
    ).toHaveCount(0);
    await expect.poll(places).toEqual(rest);
    await page.mouse.up();
  });

  test("a drop where the card was, or outside the sheet, changes nothing, and only the band that says Trash deletes", async ({
    page,
  }) => {
    await opened(page);
    const from = await middle(card(page, "Chill"), 0.3);
    const wander = async () => {
      await take(page, card(page, "Chill"));
      await carry(page, card(page, "One-Handed"));
      await expect(
        grid(page).locator('[data-part="switch-block"][data-taking]'),
      ).toHaveCount(1);
    };
    // Back over the room it left, where 2×2 has moved in meanwhile.
    await wander();
    await page.mouse.move(...from, { steps: 4 });
    // The sheet scrolled down with the card; the hand near its top brings it back.
    await expect
      .poll(() => part(page, "switch").evaluate((sheet) => sheet.scrollTop))
      .toBe(0);
    await still(page);
    await page.mouse.up();
    await still(page);
    expect(await shown(page)).toEqual(start);
    await expect(part(page, "switch-rename")).toHaveCount(0);
    // Out over the timer.
    await wander();
    await page.mouse.move(1300, 200, { steps: 4 });
    await still(page);
    await page.mouse.up();
    await still(page);
    expect(await shown(page)).toEqual(start);
    // At the sheet's own foot, just over the trash.
    await wander();
    const sheet = await part(page, "switch").boundingBox();
    const foot = (sheet?.y ?? 0) + (sheet?.height ?? 0) - 4;
    await page.mouse.move(from[0], foot, { steps: 4 });
    await expect(part(page, "switch-drop-trash")).not.toHaveAttribute(
      "data-over",
    );
    await page.mouse.up();
    await still(page);
    expect((await shown(page)).join()).toContain("Chill");
  });

  test("a group only passed over opens no row under the hand", async ({
    page,
  }) => {
    await opened(page);
    const goal = await middle(title(page, "Side events"));
    await take(page, card(page, "Chill"));
    // Straight to the second group's title, over the whole of the first, and let go there.
    await page.mouse.move(...goal, { steps: 8 });
    await page.mouse.up();
    await expect
      .poll(async () => {
        const rows = await shown(page);
        return rows[rows.indexOf("# Side events") + 1];
      })
      .toBe("  Chill");
  });

  test("what is done to one of the picked sessions is done to all of them", async ({
    page,
  }) => {
    await opened(page);
    const pick = async () => {
      await card(page, "Chill").locator('[data-action="switch-pick"]').focus();
      await page.keyboard.press("Shift+ArrowRight");
      await expect(grid(page).locator("li[data-picked]")).toHaveCount(2);
    };
    await pick();
    await take(page, card(page, "2×2"));
    await expect(part(page, "switch-ghost")).toContainText("2 sessions");
    await carry(page, title(page, "Side events"));
    await page.mouse.up();
    await expect
      .poll(async () => (await shown(page)).slice(7))
      .toEqual([
        "# Side events",
        "  Chill",
        "  2×2",
        "  One-Handed",
        "  Blindfolded",
      ]);
    await page.locator('[data-action="switch-undo"]').click();
    await expect.poll(() => shown(page)).toEqual(start);
    await pick();
    await page.keyboard.press("ControlOrMeta+Backspace");
    await expect
      .poll(async () => (await shown(page)).slice(0, 3))
      .toEqual(["Practice", "4×4", "# 3×3 tests"]);
    // The keys go to the next card, not to the other end of the list.
    await expect(
      card(page, "4×4").locator('[data-action="switch-pick"]'),
    ).toBeFocused();
  });

  test("a new group stands first of the groups, wherever its session was", async ({
    page,
  }) => {
    await opened(page);
    await card(page, "Chill").locator('[data-action="switch-pick"]').focus();
    await page.keyboard.press("Alt+KeyG");
    await part(page, "switch-rename").press("Enter");
    await expect
      .poll(async () => (await shown(page)).slice(0, 6))
      .toEqual(["Practice", "2×2", "4×4", "# Group", "  Chill", "# 3×3 tests"]);
  });

  test("a group's name starts where its cards do, level with its menu", async ({
    page,
  }) => {
    await opened(page);
    const head = await title(page, "3×3 tests").elementHandle();
    const tile = await card(page, "Second scheme").elementHandle();
    // Read in one moment: the sheet may still be growing out of its plate.
    const [name, more, first] = await page.evaluate(
      ([head, tile]) =>
        [
          head?.querySelector('[data-part="switch-label"]'),
          head?.querySelector('[data-action="switch-more"]'),
          tile?.querySelector('[data-part="tile-picture"]'),
        ].map((each) => {
          if (!each) return null;
          const { x, y, height } = each.getBoundingClientRect();
          return { x, y, height };
        }),
      [head, tile] as const,
    );
    expect(Math.abs((name?.x ?? 0) - (first?.x ?? 99))).toBeLessThanOrEqual(1);
    const mid = (box: typeof more) => (box ? box.y + box.height / 2 : -99);
    expect(Math.abs(mid(name) - mid(more))).toBeLessThanOrEqual(1);
  });

  test("the keys do all of it: a group's title is a row, Alt carries across groups, a pick is grouped", async ({
    page,
  }) => {
    await opened(page);
    const at = (target: Locator) =>
      expect(target.locator('[data-action="switch-pick"]')).toBeFocused();
    await card(page, "2×2").locator('[data-action="switch-pick"]').focus();
    await page.keyboard.press("ArrowDown");
    await at(title(page, "3×3 tests"));
    await page.keyboard.press("ArrowDown");
    await at(card(page, "Second scheme"));
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Alt+ArrowDown");
    await expect.poll(async () => (await shown(page))[4]).toBe("# Side events");
    await at(title(page, "3×3 tests"));
    await page.keyboard.press("Alt+ArrowUp");
    await expect.poll(() => shown(page)).toEqual(start);

    await card(page, "2×2").locator('[data-action="switch-pick"]').focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect
      .poll(async () => (await shown(page)).slice(3, 6))
      .toEqual(["# 3×3 tests", "  2×2", "  Second scheme"]);
    await at(card(page, "2×2"));
    await page.keyboard.press("Alt+ArrowUp");
    await expect
      .poll(async () => (await shown(page)).slice(0, 5))
      .toEqual(["Practice", "Chill", "2×2", "4×4", "# 3×3 tests"]);

    await card(page, "2×2").locator('[data-action="switch-pick"]').focus();
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Shift+F10");
    await page.locator('[data-action="switch-move"]').click();
    await page.locator('[data-action="switch-group"]').click();
    await part(page, "switch-rename").press("Enter");
    await expect
      .poll(() => shown(page))
      .toEqual(expect.arrayContaining(["# Group", "  2×2", "  4×4"]));
  });
});

test("New session is on screen however far the cards scroll", async ({
  page,
}) => {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1024, height: 640 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/?state=switch-crowd&lang=en");
    await expect(title(page, "Group 12")).toBeAttached();
    const fresh = page.locator('[data-action="switch-new"]');
    await expect(fresh).toBeInViewport({ ratio: 1 });
    await title(page, "Group 12").scrollIntoViewIfNeeded();
    await expect(fresh).toBeInViewport({ ratio: 1 });
    // Every title and card keeps inside the sheet.
    const out = await part(page, "switch").evaluate((sheet) => {
      const frame = sheet.getBoundingClientRect();
      return [...sheet.querySelectorAll("[data-tile]")].filter((tile) => {
        const at = tile.getBoundingClientRect();
        return at.left < frame.left || at.right > frame.right;
      }).length;
    });
    expect(out).toBe(0);
  }
});

// ---- menus ----

/** How far a menu is from what it hangs from: 0 when they touch, null once it closed. */
const gapOf = (page: Page, menu: string, from: string) =>
  page.evaluate(
    ([menu, from]) => {
      const a = document.querySelector(menu as string)?.getBoundingClientRect();
      const b = document.querySelector(from as string)?.getBoundingClientRect();
      if (!a || !a.width) return null;
      if (!b?.width) return Infinity;
      return Math.hypot(
        Math.max(0, a.left - b.right, b.left - a.right),
        Math.max(0, a.top - b.bottom, b.top - a.bottom),
      );
    },
    [menu, from],
  );

test.describe("a menu stands by what opened it", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const menu = '[data-part="switch-menu"]';
  const its = '[data-menu] > [data-action="switch-more"]';

  test("a session's: rows gone from above it carry it along, and with its card folded away it closes", async ({
    page,
  }) => {
    await page.goto("/?state=switch-groups&lang=en");
    const chill = card(page, "4×4");
    await expect(chill).toBeVisible();
    await still(page);
    await chill.hover();
    await chill.locator('[data-action="switch-more"]').click();
    await expect(page.locator(menu)).toBeVisible();
    await still(page);
    const near = (await gapOf(page, menu, its)) ?? 0;
    // What a change from another device does: two rows fewer over the card.
    await card(page, "Practice").evaluate((li) => {
      li.style.display = "none";
    });
    await card(page, "Chill").evaluate((li) => {
      li.style.display = "none";
    });
    await expect
      .poll(async () => ((await gapOf(page, menu, its)) ?? 0) <= near + 12)
      .toBe(true);
    await chill.evaluate((li) => {
      li.style.display = "none";
    });
    await expect(page.locator(menu)).toHaveCount(0);
  });

  test("the way back's levels go with it; a choice's list goes with its control", async ({
    page,
  }) => {
    await page.goto("/?state=progress&lang=en#/settings/look/shown");
    const push = (px: number) =>
      page.locator('main[data-part="settings"]').evaluate((main, px) => {
        main.style.translate = `0 ${px}px`;
      }, px);
    const back = page.locator("[data-back]").first();
    await expect(back).toBeVisible();
    await back.click({ button: "right" });
    const levels = '[data-menu="levels"]';
    await expect(page.locator(levels)).toBeVisible();
    await push(120);
    await expect
      .poll(async () => ((await gapOf(page, levels, "[data-back]")) ?? 99) < 12)
      .toBe(true);
    await push(-2000);
    await expect(page.locator(levels)).toHaveCount(0);
    await push(0);
  });
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
])
  test.describe(`by touch at ${viewport.width}×${viewport.height}`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport });

    test("a finger carries a session into a group and out of it", async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== "chromium", "The touches are Chromium's own.");
      await opened(page);
      const touches = await page.context().newCDPSession(page);
      const send = (type: string, at?: readonly [number, number]) =>
        touches.send("Input.dispatchTouchEvent", {
          type: type as "touchStart",
          touchPoints: at ? [{ x: at[0], y: at[1] }] : [],
        });
      const drag = async (what: Locator, onto: Locator, x: number) => {
        await onto.scrollIntoViewIfNeeded();
        await what.scrollIntoViewIfNeeded();
        await still(page);
        const from = await middle(what, 0.5, 0.4);
        await send("touchStart", from);
        await expect(part(page, "switch-ghost")).toBeVisible();
        let last = from;
        // Aimed again as the cards make room, as a hand that sees them does.
        for (let aim = 0; aim < 4; aim++) {
          const to = await middle(onto, x);
          for (let step = 1; step <= 8; step++) {
            await send("touchMove", [
              last[0] + ((to[0] - last[0]) * step) / 8,
              last[1] + ((to[1] - last[1]) * step) / 8,
            ]);
            await page.evaluate(() => new Promise(requestAnimationFrame));
          }
          last = to;
          await still(page);
        }
        await expect(part(page, "switch-ghost")).toBeVisible();
        await send("touchEnd");
        await expect(part(page, "switch-ghost")).toHaveCount(0);
      };
      await drag(card(page, "Chill"), card(page, "PLL time attack"), 0.1);
      const groupAt = viewport.width === 390 ? 1 : 3;
      await expect
        .poll(async () => (await shown(page)).slice(groupAt, groupAt + 4))
        .toEqual([
          "# 3×3 tests",
          "  Second scheme",
          "  Chill",
          "  PLL time attack",
        ]);
      await drag(card(page, "Chill"), card(page, "2×2"), 0.95);
      await expect
        .poll(async () => (await shown(page)).indexOf("Chill"))
        .toBeGreaterThan(0);
    });

    test("a group's menu stands at its title's end", async ({ page }) => {
      await opened(page);
      const more = title(page, "3×3 tests").locator(
        '[data-action="switch-more"]',
      );
      await more.tap();
      const menu = part(page, "switch-menu");
      await expect(menu).toBeVisible();
      const [button, box] = [
        await more.boundingBox(),
        await menu.boundingBox(),
      ];
      expect(
        Math.abs(
          (box?.x ?? 0) +
            (box?.width ?? 0) -
            ((button?.x ?? 0) + (button?.width ?? 0)),
        ),
      ).toBeLessThanOrEqual(12);
    });
  });

test("a menu closes once the head row of the sheet covers its card", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=switch-crowd&lang=en&theme=dark");
  const one = card(page, "Practice 1");
  await one.hover();
  await one.locator('[data-action="switch-more"]').click();
  await expect(part(page, "switch-menu")).toBeVisible();
  // Until it lies whole behind the row, still inside the sheet.
  await part(page, "switch").evaluate((sheet) => {
    const card = sheet.querySelector("li[data-menu]") as HTMLElement;
    const head = sheet.querySelector(
      '[data-part="switch-places"]',
    ) as HTMLElement;
    sheet.scrollTop +=
      card.getBoundingClientRect().bottom -
      head.getBoundingClientRect().bottom +
      4;
  });
  await expect(part(page, "switch-menu")).toHaveCount(0);
});

const settle = (sheet: Locator) =>
  sheet.evaluate(async (dialog) => {
    await new Promise(requestAnimationFrame);
    await Promise.all(
      dialog
        .getAnimations({ subtree: true })
        .map((a) => a.finished.catch(() => {})),
    );
    await new Promise(requestAnimationFrame);
  });

for (const viewport of [
  { width: 393, height: 852 },
  { width: 320, height: 568 },
]) {
  test(`the open folder scrolls with the next row at ${viewport.width}px`, async ({
    browser,
  }) => {
    const page = await browser.newPage({
      viewport,
      hasTouch: true,
      isMobile: true,
    });
    await page.goto("/?state=switch-group&lang=en&theme=dark");
    const sheet = page.locator('dialog[data-part="switch"]');
    const folder = sheet.locator(
      '[data-tile="folder"] [data-action="switch-pick"]',
    );
    const band = sheet.locator('[data-part="switch-band"]');
    const plus = sheet.locator('[data-action="switch-new-foot"]');
    await expect(folder).toBeVisible();
    await settle(sheet);
    const top = () =>
      folder.evaluate((button) => button.getBoundingClientRect().top);
    const start = await top();
    // Tap one point repeatedly. Locator.tap may scroll a button before pressing it.
    const tap = () => page.touchscreen.tap(viewport.width / 4, start + 56);
    await tap();
    await expect(band.locator('[data-tile="session"]')).toHaveCount(7);
    await expect(plus).toBeVisible();
    await settle(sheet);
    await expect.poll(top).toBeCloseTo(start, 0);
    await tap();
    await expect(band).toHaveCount(0);
    await settle(sheet);
    await expect.poll(top).toBeCloseTo(start, 0);
    await tap();
    await expect(plus).toBeVisible();
    await settle(sheet);
    await expect.poll(top).toBeCloseTo(start, 0);
    await expect(
      sheet.locator('[data-part="switch-band"] + li'),
    ).toBeInViewport();
    // A painted strip with pointer-events:none passes a hit test even when opaque.
    expect(
      await sheet.evaluate((s) => getComputedStyle(s, "::after").content),
    ).toBe("none");
    const position = () =>
      plus.evaluate((button) => button.getBoundingClientRect().top);
    const before = await position();
    await sheet.evaluate((s) => {
      s.scrollTop += 64;
    });
    expect(await position()).toBeCloseTo(before - 64, 0);
    await page.touchscreen.tap(viewport.width / 4, start);
    await expect(band).toHaveCount(0);
    await settle(sheet);
    await expect.poll(top).toBeCloseTo(start - 64, 0);
    await page.touchscreen.tap(viewport.width / 4, start);
    await expect(plus).toBeVisible();
    await settle(sheet);
    await expect.poll(top).toBeCloseTo(start - 64, 0);
    // A selection change while scrolled must not send the foot across the cards.
    const drift = await sheet.evaluate(async (s) => {
      const places = s.querySelector('[data-part="switch-places"]');
      const card = s.querySelector<HTMLElement>(
        '[data-part="switch-band"] [data-action="switch-pick"]',
      );
      if (!places || !card) throw new Error("Missing card or footer");
      const y = () => places.getBoundingClientRect().top + s.scrollTop;
      const initial = y();
      s.scrollTop = s.scrollHeight;
      card.focus({ preventScroll: true });
      await new Promise(requestAnimationFrame);
      return Math.abs(y() - initial);
    });
    expect(drift).toBeLessThan(1);
    await plus.tap();
    await expect(sheet).toHaveAttribute("data-view", "new");
    await page.close();
  });

  test(`closing a scrolled folder holds the card only until the list fits at ${viewport.width}px`, async ({
    browser,
  }) => {
    const page = await browser.newPage({
      viewport,
      hasTouch: true,
      isMobile: true,
    });
    await page.goto("/?state=switch-group&lang=en&theme=dark");
    const sheet = page.locator('dialog[data-part="switch"]');
    const folder = sheet.locator(
      '[data-tile="folder"] [data-action="switch-pick"]',
    );
    const band = sheet.locator('[data-part="switch-band"]');
    const scroll = (to: number) =>
      sheet.evaluate(async (s, to) => {
        s.scrollTop = to;
        await new Promise(requestAnimationFrame);
        return s.scrollTop;
      }, to);
    const bottom = () =>
      sheet.evaluate((s) => {
        const foot = s.querySelector('[data-part="switch-places"]');
        if (!foot) throw new Error("Missing footer");
        return {
          end: s.scrollHeight - s.clientHeight,
          gap:
            s.getBoundingClientRect().bottom -
            foot.getBoundingClientRect().bottom,
          margin: getComputedStyle(foot).marginBottom,
        };
      });
    await expect(folder).toBeVisible();
    await settle(sheet);
    await scroll(10000);
    const normal = await bottom();
    await scroll(0);
    await folder.tap();
    await expect(band).toBeVisible();
    await settle(sheet);
    expect(await scroll(150)).toBe(150);
    const box = () =>
      folder.evaluate((button) => button.getBoundingClientRect().top);
    // The plate scales while it is pressed, so its top is read only once
    // two readings a frame apart agree.
    const steady = async () => {
      let last = await box();
      await expect
        .poll(async () => {
          await page.evaluate(() => new Promise(requestAnimationFrame));
          const now = await box();
          const same = Math.abs(now - last) < 0.05;
          last = now;
          return same;
        })
        .toBe(true);
      return last;
    };
    const before = await steady();
    await page.touchscreen.tap(viewport.width / 4, Math.max(12, before + 56));
    await expect(band).toHaveCount(0);
    await settle(sheet);
    expect(await steady()).toBeCloseTo(before, 0);
    expect(await sheet.evaluate((s) => s.scrollTop)).toBe(150);
    // The shorter phone has a natural scroll range. The room must go
    // while still away from the top, as soon as that range suffices.
    if (viewport.width === 320) expect(normal.end).toBeGreaterThan(0);
    expect(await scroll(normal.end)).toBe(normal.end);
    await expect.poll(bottom).toEqual(normal);
    await scroll(0);
    expect(await scroll(10000)).toBe(normal.end);
    expect(await bottom()).toEqual(normal);
    await page.close();
  });
}
