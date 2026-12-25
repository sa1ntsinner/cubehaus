import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, keyboardSolve } from "./helpers";

const timer = (page: Page) => page.locator("main[data-timer-surface]");
/** The timer takes no key for 700 ms after a stop: a hand still coming down is no edit. */
const handsOff = (page: Page) => page.waitForTimeout(800);
const rows = (page: Page) => page.locator('[data-part="solve-time"]');

// One level up, whatever the way (DESIGN.md section 17c): the browser's Back closes what
// lies over the timer before it leaves the page.
for (const [name, key, part] of [
  ["the key list", "Shift+Slash", "keys-help"],
  ["the commands", "ControlOrMeta+KeyK", "palette"],
  ["the scrambles", "KeyL", "training"],
  ["the F2L cases", "KeyK", "f2l-cases"],
  ["the enlarged picture", "KeyF", "picture-zoom"],
] as const)
  test(`Back closes ${name} and stays on the timer`, async ({ page }) => {
    await page.goto("/?state=session");
    await expect(timer(page)).toBeVisible();
    await page.waitForLoadState("networkidle");
    const address = page.url();
    const open = page.locator(`[data-part="${part}"]`);
    for (let round = 0; round < 2; round++) {
      const before = await page.evaluate(() => history.length);
      await page.keyboard.press(key);
      await expect(open).toBeVisible();
      if (round === 0)
        await expect
          .poll(() => page.evaluate(() => history.length))
          .toBe(before + 1);
      else
        await expect
          .poll(() =>
            page.evaluate(
              () =>
                (history.state as Record<string, number> | null)
                  ?.cubehausWindows,
            ),
          )
          .toBe(1);
      await page.goBack();
      await expect(open).toHaveCount(0);
      expect(page.url()).toBe(address);
      await expect(timer(page)).toBeVisible();
    }
    // Closed by its own key, it leaves no entry behind.
    await page.keyboard.press(key);
    await expect(open).toBeVisible();
    await page.waitForTimeout(150);
    await page.keyboard.press("Escape");
    await expect(open).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (history.state as Record<string, number> | null)?.cubehausWindows ??
            0,
        ),
      )
      .toBe(0);
  });

test("Back while a session is renamed leaves the name, and the next one the page", async ({
  page,
}) => {
  await page.goto("/?state=session");
  await expect(timer(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("F2");
  const field = page.locator('input[data-part="switch-rename"]');
  await expect(field).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(
        () => (history.state as Record<string, number> | null)?.cubehausWindows,
      ),
    )
    .toBe(2);
  await page.goBack();
  await expect(field).toHaveCount(0);
  await expect(page).toHaveURL(/state=session$/);
  await expect(timer(page)).toBeVisible();
});

test("undo brings back a solve let go by Escape, and leaves the one before it alone", async ({
  page,
}) => {
  await page.goto("/");
  await keyboardSolve(page);
  await handsOff(page);
  await page.keyboard.press("Digit2");
  await expect(rows(page).last()).toContainText("+");
  const before = await rows(page).last().textContent();
  await page.keyboard.press("Space");
  await page.keyboard.down("Space");
  await expect(timer(page)).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer(page)).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(200);
  await page.keyboard.press("Escape");
  await expect(action(page, "undo-discard")).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  // Past the message's six seconds it is still the last thing done.
  await expect(action(page, "undo-discard")).toHaveCount(0, { timeout: 9000 });
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).last()).toHaveText(before ?? "");
  // The next undo is the edit before it.
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(rows(page).last()).not.toContainText("+");
  await expect(rows(page)).toHaveCount(2);
});

test("an edit made after a solve was let go is undone first, and the solve still comes back", async ({
  page,
}) => {
  await page.goto("/");
  await keyboardSolve(page);
  await handsOff(page);
  await page.keyboard.press("Digit2");
  await expect(rows(page)).toContainText("+");
  await page.keyboard.press("Space");
  await page.keyboard.down("Space");
  await expect(timer(page)).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer(page)).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(200);
  await page.keyboard.press("Escape");
  await expect(action(page, "undo-discard")).toBeVisible();
  await handsOff(page);
  // DNF on the solve before is the newest thing done.
  await page.keyboard.press("KeyD");
  await expect(rows(page)).toContainText("DNF");
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(rows(page)).not.toContainText("DNF");
  await expect(rows(page)).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).last()).toContainText("+");
});

test("+2 on a DNF makes it a +2, for all to see", async ({ page }) => {
  await page.goto("/");
  await keyboardSolve(page);
  await handsOff(page);
  await page.keyboard.press("KeyD");
  await expect(rows(page)).toContainText("DNF");
  await page.keyboard.press("Digit2");
  await expect(rows(page)).not.toContainText("DNF");
  await expect(rows(page)).toContainText("+");
});

test("with typed times, undo works from the empty field, and the key list has no key the field takes", async ({
  page,
}) => {
  await page.goto("/#/settings/timer");
  await page.locator("#setting-entry").click();
  await page.getByRole("option", { name: "Typing" }).click();
  await page.keyboard.press("Escape");
  const field = page.locator('[data-part="entry-input"]');
  await expect(field).toBeFocused();
  for (const time of ["1034", "1121"]) {
    await field.fill(time);
    await page.keyboard.press("Enter");
    await expect(field).toHaveValue("");
  }
  await expect(rows(page)).toHaveCount(2);
  await page
    .locator('[data-part="last-actions"] [data-action="solve-delete"]')
    .click();
  await expect(rows(page)).toHaveCount(1);
  await field.focus();
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(rows(page)).toHaveCount(2);
  await page.locator('main [data-action="keys"]').click();
  const list = page.locator('[data-part="keys-help"]');
  await expect(list).toContainText("Undo");
  await expect(list).not.toContainText("DNF");
  await expect(list).not.toContainText("Delete solve");
});

test("the line that a solve was moved goes when the move is undone", async ({
  page,
}) => {
  await page.goto("/");
  await keyboardSolve(page);
  await handsOff(page);
  await page.keyboard.press("KeyM");
  const query = page.locator('[data-part="switch-query"]');
  await expect(query).toBeFocused();
  await query.fill("Second");
  await query.press("Enter");
  const notice = page.locator('[data-part="notice"]', { hasText: "Moved to" });
  await expect(notice).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(rows(page)).toHaveCount(1);
  // Well before its own time is up.
  await expect(notice).toHaveCount(0, { timeout: 1500 });
});

test("a mistake set after a solve was let go is what undo takes back", async ({
  page,
}) => {
  await page.goto("/");
  await keyboardSolve(page);
  await handsOff(page);
  await page.keyboard.press("Space");
  await page.keyboard.down("Space");
  await expect(timer(page)).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer(page)).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(200);
  await page.keyboard.press("Escape");
  await expect(action(page, "undo-discard")).toBeVisible();
  await handsOff(page);
  await page.keyboard.press("Digit1");
  await page.waitForTimeout(300);
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await page.waitForTimeout(500);
  await expect(rows(page)).toHaveCount(1);
});

test("a solve let go on a repeated scramble does not come back as a new one once it is left", async ({
  page,
}) => {
  await page.goto("/");
  await keyboardSolve(page);
  await handsOff(page);
  await page.keyboard.press("KeyR");
  await page.waitForTimeout(400);
  await page.keyboard.press("Space");
  await page.keyboard.down("Space");
  await expect(timer(page)).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer(page)).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(200);
  await page.keyboard.press("Escape");
  await expect(action(page, "undo-discard")).toBeVisible();
  await handsOff(page);
  await page.keyboard.press("ArrowRight");
  // Its Undo leaves with the scramble it was for.
  await expect(action(page, "undo-discard")).toHaveCount(0, { timeout: 3000 });
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await page.waitForTimeout(500);
  await expect(rows(page)).toHaveCount(1);
});
