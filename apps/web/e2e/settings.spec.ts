import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, choose, sessionButton } from "./helpers";

// Settings as a sidebar beside the rows on a wide window and as tabs over them on a phone
// (DESIGN.md section 5); the key list's search (section 18).

const panel = (page: Page) => page.locator('[data-part="settings-section"]');
const tab = (page: Page, section: string) =>
  page.locator(`[data-part="settings-sections"] [data-section="${section}"]`);

test("a wide window: the sections stand in a sidebar, walked with the arrows", {
  tag: "@smoke",
}, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/settings/timer");
  await expect(page.locator('main[data-part="settings"]')).toHaveAttribute(
    "data-layout",
    "sidebar",
  );
  await expect(page.locator('[role="tablist"]')).toHaveAttribute(
    "aria-orientation",
    "vertical",
  );
  await expect(panel(page)).toHaveAttribute("data-section", "timer");
  await tab(page, "timer").focus();
  await page.keyboard.press("ArrowDown");
  await expect(tab(page, "look")).toBeFocused();
  await expect(panel(page)).toHaveAttribute("data-section", "look");
  await expect(page).toHaveURL(/#\/settings\/look$/);
  await page.keyboard.press("End");
  await expect(panel(page)).toHaveAttribute("data-section", "keys");
  await page.keyboard.press("ArrowUp");
  await expect(panel(page)).toHaveAttribute("data-section", "data");
  await page.keyboard.press("Home");
  await expect(panel(page)).toHaveAttribute("data-section", "timer");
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

test("the old addresses open, and a page behind a row goes back to its list", async ({
  page,
}) => {
  // Solving and More were sections of their own once; links to them still open.
  await page.goto("/#/settings/session");
  await expect(panel(page)).toHaveAttribute("data-section", "timer");
  await expect(page.locator("#setting-inspection")).toBeVisible();
  // Inspection's calls stand only while there is an inspection.
  await expect(page.locator("#setting-calls")).toBeVisible();
  await page.locator("#setting-inspection").click();
  await expect(page.locator("#setting-calls")).toHaveCount(0);
  await tab(page, "look").click();
  await page.locator('[data-setting="shown"] a').click();
  await expect(page).toHaveURL(/#\/settings\/look\/shown$/);
  await expect(page.locator("h1")).toHaveText("What’s shown");
  await page.locator("body").press("Escape");
  await expect(panel(page)).toHaveAttribute("data-section", "look");
  await page.locator("body").press("Escape");
  await expect(page.locator('[data-part="settings"]')).toHaveCount(0);
});

test("rapid size steps keep every change, including steps on another row", async ({
  page,
}) => {
  await page.goto("/#/settings/look/sizes");
  const time = page.locator('[data-size-control="time"]');
  const picture = page.locator('[data-size-control="picture"]');
  const up = time.locator('[data-step="up"]');
  await expect(up).toBeEnabled();
  // Dispatch both presses before the database can acknowledge the first one.
  await up.evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
    document
      .querySelector<HTMLButtonElement>(
        '[data-size-control="picture"] [data-step="down"]',
      )
      ?.click();
  });
  await expect(time).toHaveAttribute("data-value", "120");
  await expect(picture).toHaveAttribute("data-value", "90");
  await page.reload();
  await expect(time).toHaveAttribute("data-value", "120");
  await expect(picture).toHaveAttribute("data-value", "90");
});

test("a size stepped to its end by the keys keeps the keyboard on its stepper", async ({
  page,
}) => {
  await page.goto("/#/settings/look/sizes");
  const time = page.locator('[data-size-control="time"]');
  const up = time.locator('[data-step="up"]');
  const down = time.locator('[data-step="down"]');
  await expect(up).toBeEnabled();
  await up.focus();
  while (await up.isEnabled()) {
    const before = await time.getAttribute("data-value");
    await page.keyboard.press("Enter");
    await expect(time).not.toHaveAttribute("data-value", before ?? "");
  }
  // The + is off at the end: the keyboard is on the − beside it, not lost.
  await expect(down).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(up).toBeEnabled();
});

test("the questions in Data give the keyboard back to the control that asked", async ({
  page,
}) => {
  await page.goto("/#/settings/data");
  const reset = action(page, "reset-all");
  await expect(reset).toBeEnabled();
  await reset.focus();
  await page.keyboard.press("Enter");
  await action(page, "reset-all-cancel").focus();
  await page.keyboard.press("Enter");
  await expect(action(page, "reset-all-cancel")).toHaveCount(0);
  await expect(reset).toBeFocused();
  await page.keyboard.press("Enter");
  await action(page, "reset-all-confirm").focus();
  await page.keyboard.press("Enter");
  await expect(action(page, "reset-all-undo")).toBeVisible();
  await expect(reset).toBeFocused();

  const record = page.locator("#setting-activity");
  await expect(record).toBeEnabled();
  await record.focus();
  await page.keyboard.press("Space");
  await expect(record).toHaveAttribute("aria-checked", "false");
  const remove = action(page, "activity-delete");
  await expect(remove).toBeEnabled();
  await remove.focus();
  await page.keyboard.press("Enter");
  await action(page, "activity-delete-cancel").focus();
  await page.keyboard.press("Enter");
  await expect(action(page, "activity-delete-cancel")).toHaveCount(0);
  await expect(remove).toBeFocused();
  await page.keyboard.press("Enter");
  await action(page, "activity-delete-confirm").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-from="activity"]')).toBeVisible();
  await expect(remove).toBeFocused();
});

test("the activity switch keeps the keyboard while it saves", async ({
  page,
}) => {
  await page.goto("/#/settings/data");
  const record = page.locator("#setting-activity");
  await expect(record).toBeEnabled();
  await record.focus();
  await page.keyboard.press("Space");
  await expect(record).toHaveAttribute("aria-checked", "false");
  await expect(record).toBeFocused();
  await page.keyboard.press("Space");
  await expect(record).toHaveAttribute("aria-checked", "true");
  await expect(record).toBeFocused();
});

for (const section of ["timer", "look", "keys", "data"])
  test(`the ${section} section: Tab walks its controls in the order they stand`, async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/#/settings/${section}`);
    await expect(panel(page)).toHaveAttribute("data-section", section);
    await expect(tab(page, section)).toHaveAttribute("aria-selected", "true");
    // The rows are off, and Tab passes them by, until the database has opened: slowly
    // on a hosted runner.
    await expect(sessionButton(page)).toBeEnabled();
    await tab(page, section).focus();
    await expect(tab(page, section)).toBeFocused();
    const boxes: { x: number; y: number; w: number }[] = [];
    for (let i = 0; i < 80; i++) {
      // On a Mac WebKit's Tab passes links and buttons by; with Option held it takes them.
      await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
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
  await expect(sessionButton(page)).toBeEnabled();
  await page.keyboard.press("Shift+Slash");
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

test("the key list keeps a Tab stop after hiding the row last reached by arrows", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.keyboard.press("Shift+Slash");
  const help = page.locator('[data-part="keys-help"]');
  const rows = help.locator("li[data-action-id]");
  const stop = rows.and(help.locator('[tabindex="0"]'));
  const more = help.locator('[data-action="keys-all"]');
  await expect(rows.first()).toBeVisible();
  const defaultIds = await rows.evaluateAll((items) =>
    items.map((row) => row.getAttribute("data-action-id")),
  );
  await more.click();
  const firstExtra = await rows.evaluateAll(
    (items, ids) =>
      items.findIndex(
        (row) => !ids.includes(row.getAttribute("data-action-id")),
      ),
    defaultIds,
  );
  expect(firstExtra).toBeGreaterThan(0);
  await stop.focus();
  for (let i = 0; i < firstExtra; i++) await page.keyboard.press("ArrowDown");
  await expect(rows.nth(firstExtra)).toBeFocused();

  await more.click();
  await expect(stop).toHaveCount(1);
  await help.locator('[data-action="commands-open"]').focus();
  await page.keyboard.press("Tab");
  await expect(stop).toBeFocused();
});

test("minimal toolbar keeps Sessions and Settings and can be reversed", async ({
  page,
}) => {
  await page.goto("/#/settings/look/shown");
  const toggle = page.locator("#setting-minimalToolbar");
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await page.goto("/#/");
  await expect(sessionButton(page)).toBeVisible();
  for (const target of ["train", "trainers", "progress", "today", "keys"])
    await expect(action(page, target)).toHaveCount(0);
  // Settings opens where it was left: on this very page.
  await action(page, "settings").click();
  await toggle.click();
  await action(page, "settings-back").click();
  await page.locator('[data-place="timer"]').click();
  for (const target of ["trainers", "progress", "settings"])
    await expect(action(page, target)).toBeVisible();
});
test.describe("small touch toolbar", () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 } });
  test("Today is reachable before setting a goal", async ({ page }) => {
    await page.goto("/?algorithms=1");
    await expect(sessionButton(page)).toBeVisible();
    await expect(action(page, "trainers")).toBeVisible();
    await action(page, "trainers").tap();
    await action(page, "practice-plan").tap();
    await expect(page).toHaveURL(/#\/today$/);
  });
});

test("hidden 3×3 sets stay hidden after reload and remain available by link", async ({
  page,
}) => {
  await page.goto("/#/train/pll/learn");
  await expect(action(page, "train-close")).toBeVisible();
  await page.goto("/#/settings/look/shown");
  for (const id of ["pll", "oll"]) {
    const control = page.locator(`#setting-menu-${id}`);
    await control.click();
    await expect(control).toHaveAttribute("aria-checked", "false");
  }
  await page.goto("/#/");
  await page.reload();
  await expect(sessionButton(page)).toBeEnabled();
  // Practice opens where it was left, on the set; pressed again, on its first screen.
  await action(page, "trainers").click();
  await expect(page).toHaveURL(/#\/train\/pll\/learn$/);
  // Until the set is in view the name stays pressed, and pressed again it asks for the same.
  await expect(page.locator('[data-place="practice"][data-held]')).toHaveCount(
    0,
  );
  await action(page, "trainers").click();
  const parts = page.locator("[data-solve-part]");
  await expect(parts).toHaveCount(2);
  await expect(page.locator('[data-solve-part="pll"]')).toHaveCount(0);
  await expect(page.locator('[data-entry="coll"]')).toBeVisible();
  for (const section of ["pll", "oll"])
    await expect(page.locator(`[data-section="${section}"]`)).toHaveCount(0);
  await page.goto("/#/train/oll/learn");
  await expect(page.locator('[data-part="part-title"] h1')).toHaveText("OLL");
  await page.goto("/#/settings/look/shown");
  await page.locator("#setting-menu-pll").click();
  await expect(page.locator("#setting-menu-pll")).toHaveAttribute(
    "aria-checked",
    "true",
  );
});

test("the command search opens a setting's list or page with the keyboard on its row", async ({
  page,
}) => {
  await page.goto("/#/settings/find/precision");
  await expect(page.locator('[data-setting="precision"]')).toBeFocused();
  await expect(page).toHaveURL(/#\/settings\/timer$/);
  await page.goto("/#/settings/find/size-time");
  await expect(page.locator('[data-setting="size-time"]')).toBeFocused();
  await expect(page).toHaveURL(/#\/settings\/look\/sizes$/);
});

test("the palette opens hidden OLL once and a separate result focuses its switch", async ({
  page,
}) => {
  await page.goto("/?algorithms=1#/settings/look/shown");
  const toggle = page.locator("#setting-menu-oll");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await page.evaluate(() => {
    location.hash = "#/";
  });
  const search = async () => {
    // The timer is already enabled while the outgoing page is still mounted.
    await expect(page.locator("main")).toHaveCount(1);
    await expect(sessionButton(page)).toBeEnabled();
    await page.locator("main[data-timer-surface]").focus();
    await page.keyboard.press("ControlOrMeta+KeyK");
    await page.locator('[data-part="palette-query"]').fill("OLL");
  };
  await search();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/train\/oll\/learn$/);
  // Opened from the timer, the set goes back to the timer.
  await action(page, "train-close").click();
  await expect(page).toHaveURL(/#\/$/);
  await search();
  await page.locator('[data-action-id="setting.menu-oll"] button').click();
  await expect(page).toHaveURL(/#\/settings\/look\/shown$/);
  await expect(page.locator('[data-setting="menu-oll"]')).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await page.evaluate(() => {
    location.hash = "#/";
  });
  await expect(sessionButton(page)).toBeEnabled();
});

test("one press removes a split while its name is being edited", async ({
  page,
}) => {
  await page.goto("/#/settings/timer");
  await choose(page.locator("#setting-splits"), "custom");
  const rows = page.locator('[data-setting="split-name"]');
  await expect(rows).toHaveCount(3);
  await rows.first().locator("input").fill("Edited");
  await rows.first().locator("button").click();
  await expect(rows).toHaveCount(2);
  await page.reload();
  await expect(rows).toHaveCount(2);
  await expect(rows.first().locator("input")).not.toHaveValue("Edited");
});

test("rapid changes to switches and cross colours keep every press", async ({
  page,
}) => {
  await page.goto("/#/settings/timer");
  await choose(page.locator("#setting-cross"), "assigned");
  const inspection = page.locator("#setting-inspection");
  const colours = page.locator('[data-action="cross-colour"]');
  await expect(colours).toHaveCount(6);
  await inspection.evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
    const off = document.querySelectorAll<HTMLButtonElement>(
      '[data-action="cross-colour"][aria-pressed="false"]',
    );
    off[0]?.click();
    off[1]?.click();
  });
  await choose(page.locator("#setting-precision"), "3");
  await expect(inspection).toBeChecked();
  await expect(
    page.locator('[data-action="cross-colour"][aria-pressed="true"]'),
  ).toHaveCount(4);
  await page.reload();
  await expect(inspection).toBeChecked();
  await expect(
    page.locator('[data-action="cross-colour"][aria-pressed="true"]'),
  ).toHaveCount(4);
});

test("double presses leave the same items shown", async ({ page }) => {
  await page.goto("/#/settings/look/shown");
  const today = page.locator("#setting-today");
  const oll = page.locator("#setting-menu-oll");
  await expect(today).toBeEnabled();
  await expect(oll).toBeChecked();
  await page.evaluate(() => {
    for (const id of ["setting-today", "setting-menu-oll"]) {
      const button = document.getElementById(id);
      button?.click();
      button?.click();
    }
  });
  // The last switch is written after the double presses.
  await choose(page.locator("#setting-recordCue"), "off");
  await expect(today).not.toBeChecked();
  await expect(oll).toBeChecked();
});

test("resetting sizes keeps the keyboard on the size controls", async ({
  page,
}) => {
  await page.goto("/#/settings/look/sizes");
  await choose(page.locator('[data-size-control="time"]'), "110");
  await action(page, "reset-sizes").press("Enter");
  await expect(action(page, "reset-sizes")).toHaveCount(0);
  await expect(page.locator("[data-step]:focus")).toBeVisible();
});

test("Escape from a matching shortcut clears the search before closing", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.keyboard.press("Shift+Slash");
  const search = page.locator('[data-part="keys-search"] input');
  await search.fill("dnf");
  await page
    .locator('[data-part="keys-help"] [data-action-id="solve.dnf"]')
    .press("Escape");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search).toHaveCount(0);
});

test("undoing the reset of settings returns focus to Reset", async ({
  page,
}) => {
  await page.goto("/#/settings/data");
  const reset = action(page, "reset-all");
  await expect(reset).toBeEnabled();
  await reset.press("Enter");
  await action(page, "reset-all-confirm").press("Enter");
  await action(page, "reset-all-undo").press("Enter");
  await expect(reset).toBeFocused();
});

test("undoing the reset of shortcuts returns focus to Reset", async ({
  page,
}) => {
  await page.goto("/#/settings/keys");
  const binding = page.locator('[data-binding="solve.dnf"]');
  await expect(binding.locator('[data-action="binding-remove"]')).toBeEnabled();
  await binding.locator('[data-action="binding-remove"]').press("Enter");
  await expect(
    binding.locator('[data-action="binding-change"]'),
  ).toHaveAttribute("data-unbound", "true");
  const reset = action(page, "keyboard-reset");
  await reset.press("Enter");
  await action(page, "keyboard-reset-undo").press("Enter");
  await expect(reset).toBeFocused();
  await expect(
    binding.locator('[data-action="binding-change"]'),
  ).toHaveAttribute("data-unbound", "true");
});

test("finding inspection alerts while off leads to the switch that reveals them", async ({
  page,
}) => {
  await page.goto("/#/settings/timer");
  await choose(page.locator("#setting-inspection"), "off");
  await action(page, "settings-search").click();
  await page.locator('[data-part="palette-query"]').fill("voice");
  await page.locator('[data-action-id="setting.calls"] button').press("Enter");
  await expect(page.locator('[data-setting="inspection"]')).toBeFocused();
  await expect(page.locator("#setting-inspection")).not.toBeChecked();
  await expect(page.locator("#setting-calls")).toHaveCount(0);
});
