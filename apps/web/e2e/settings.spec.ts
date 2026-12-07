import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action } from "./helpers";

// Settings as a sidebar beside the rows on a wide window and as tabs over them on a phone
// (DESIGN.md section 5); the key list's search (section 18).

const panel = (page: Page) => page.locator('[data-part="settings-section"]');
const tab = (page: Page, section: string) =>
  page.locator(`[data-part="settings-sections"] [data-section="${section}"]`);

test("a wide window: the sections stand in a sidebar, walked with the arrows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/settings/session");
  await expect(page.locator('main[data-part="settings"]')).toHaveAttribute(
    "data-layout",
    "sidebar",
  );
  await expect(page.locator('[role="tablist"]')).toHaveAttribute(
    "aria-orientation",
    "vertical",
  );
  await expect(panel(page)).toHaveAttribute("data-section", "session");
  await tab(page, "session").focus();
  await page.keyboard.press("ArrowDown");
  await expect(tab(page, "timer")).toBeFocused();
  await expect(panel(page)).toHaveAttribute("data-section", "timer");
  await expect(page).toHaveURL(/#\/settings\/timer$/);
  await page.keyboard.press("End");
  await expect(panel(page)).toHaveAttribute("data-section", "data");
  await page.keyboard.press("ArrowUp");
  await expect(panel(page)).toHaveAttribute("data-section", "keys");
  await page.keyboard.press("Home");
  await expect(panel(page)).toHaveAttribute("data-section", "session");
  // The sidebar stands beside the rows, not over them.
  const nav = await page.locator('[data-part="settings-nav"]').boundingBox();
  const rows = await panel(page).boundingBox();
  if (!nav || !rows) throw new Error("no boxes");
  expect(nav.x + nav.width).toBeLessThanOrEqual(rows.x);
});

test("a phone: the sections are the row of tabs over the rows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/settings/look");
  await expect(page.locator('main[data-part="settings"]')).toHaveAttribute(
    "data-layout",
    "tabs",
  );
  await expect(panel(page)).toHaveAttribute("data-section", "look");
  const tabs = await page
    .locator('[data-part="settings-sections"]')
    .boundingBox();
  const rows = await panel(page).boundingBox();
  if (!tabs || !rows) throw new Error("no boxes");
  expect(tabs.y + tabs.height).toBeLessThanOrEqual(rows.y);
});

for (const section of ["session", "timer", "look", "keys", "data"])
  test(`the ${section} section: Tab walks its controls in the order they stand`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/#/settings/${section}`);
    await expect(panel(page)).toHaveAttribute("data-section", section);
    await expect(tab(page, section)).toHaveAttribute("aria-selected", "true");
    await tab(page, section).focus();
    await expect(tab(page, section)).toBeFocused();
    const boxes: { x: number; y: number; w: number }[] = [];
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press("Tab");
      const box = await page.evaluate(() => {
        const at = document.activeElement;
        if (!at?.closest('[data-part="settings-section"]')) return null;
        const r = at.getBoundingClientRect();
        return { x: r.x + scrollX, y: r.y + scrollY, w: r.width };
      });
      if (!box) break;
      boxes.push(box);
    }
    expect(boxes.length).toBeGreaterThan(1);
    // Each next control is lower, on the same line further right, or at the top of the
    // next column.
    for (let i = 1; i < boxes.length; i++) {
      const [a, b] = [boxes[i - 1], boxes[i]] as [
        (typeof boxes)[0],
        (typeof boxes)[0],
      ];
      const lower = b.y > a.y - 2;
      const nextColumn = b.x > a.x + a.w / 2 || b.x > a.x + 200;
      expect(lower || nextColumn, `control ${i} of ${section}`).toBe(true);
    }
  });

test("a deep link opens its section; Escape goes back to the timer", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("main[data-phase]")).toBeVisible();
  await page.evaluate(() => {
    location.hash = "#/settings/keys";
  });
  await expect(panel(page)).toHaveAttribute("data-section", "keys");
  await expect(tab(page, "keys")).toHaveAttribute("aria-selected", "true");
  await page.evaluate(() => {
    location.hash = "#/settings/data";
  });
  await expect(panel(page)).toHaveAttribute("data-section", "data");
  await page.locator("body").press("Escape");
  await expect(page.locator("main[data-phase]")).toBeVisible();
  await expect(page.locator('[data-part="settings"]')).toHaveCount(0);
});

test("the key list: the search keeps the rows that match, says when none does, and Escape clears it first", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await action(page, "keys").click();
  const help = page.locator('[data-part="keys-help"]');
  await expect(help).toBeVisible();
  const search = help.locator('[data-part="keys-search"] input');
  const rows = help.locator("li[data-action-id]");
  await expect(rows.first()).toBeVisible();
  const all = await rows.count();
  await search.fill("dnf");
  await expect(help.locator('[data-action-id="solve.dnf"]')).toBeVisible();
  expect(await rows.count()).toBeLessThan(all);
  // A row's keys light on the drawn keyboard when the row is pointed at.
  await help.locator('[data-action-id="solve.dnf"]').hover();
  await expect(
    help.locator('[data-part="keys-board"] [data-key="KeyD"]'),
  ).toHaveAttribute("data-state", "hot");
  await search.fill("zzqx");
  await expect(rows).toHaveCount(0);
  await expect(help.locator('[data-part="keys-empty"]')).toHaveText(
    "No shortcut for “zzqx”",
  );
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(help).toBeVisible();
  await expect(rows.first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help).toHaveCount(0);
});
