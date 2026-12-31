import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, expectCardResult, keyboardSolve } from "./helpers";

const timer = (page: Page) => page.locator("main[data-timer-surface]");
/** The timer takes no key for 700 ms after a stop: a hand still coming down is no edit. */
const handsOff = (page: Page) => page.waitForTimeout(800);
const rows = (page: Page) => action(page, "solve-show");

async function expectPlusTwo(page: Page, original: string) {
  const sum = (Number(original) + 2).toFixed(2);
  await expectCardResult(rows(page).last(), sum, "+2", `${sum}, +2`);
}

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

test("two quick Backs with a card's menu open close the menu and the sessions, not the page", async ({
  page,
}) => {
  await page.goto("/?lang=en");
  await expect(timer(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await action(page, "session-switch").click();
  const card = page.locator('[data-part="switch"] li[data-current]');
  await card.hover();
  await card.locator('[data-action="switch-more"]').click();
  await expect(page.locator('[data-part="switch-menu"]')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () => (history.state as Record<string, number> | null)?.cubehausWindows,
      ),
    )
    .toBeGreaterThan(0);
  const address = page.url();
  await page.evaluate(async () => {
    const gone = () =>
      new Promise((done) =>
        window.addEventListener("popstate", done, { once: true }),
      );
    for (let back = 0; back < 2; back++) {
      const past = gone();
      history.back();
      await past;
      await new Promise((next) => setTimeout(next, 40));
    }
  });
  await expect(page.locator('[data-part="switch"]')).toHaveCount(0);
  expect(page.url()).toBe(address);
  await expect(timer(page)).toBeVisible();
});

for (const over of ["a new session", "a find", "a pick"])
  test(`two quick Backs from ${over} in the sessions never leave the page`, async ({
    page,
  }) => {
    await page.goto("/?state=switch-groups&lang=en");
    await expect(timer(page)).toBeVisible();
    await page.waitForLoadState("networkidle");
    // This state opens with the sessions up.
    await expect(page.locator('[data-part="switch"]')).toBeVisible();
    const sheet = page.locator('[data-part="switch"]');
    if (over === "a new session") {
      await action(page, "switch-new").click();
      await expect(sheet).toHaveAttribute("data-view", "new");
    } else if (over === "a find") {
      await page.keyboard.type("e");
      await expect(page.locator('[data-part="switch-query"]')).toHaveValue("e");
    } else {
      await sheet
        .locator('li[data-tile="session"] [data-action="switch-pick"]')
        .last()
        .click({ modifiers: ["ControlOrMeta"] });
      await expect(sheet.locator("li[data-picked]")).toHaveCount(1);
    }
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (history.state as Record<string, number> | null)?.cubehausWindows,
        ),
      )
      .toBe(1);
    const address = page.url();
    await page.evaluate(async () => {
      for (let back = 0; back < 2; back++) {
        const past = new Promise((done) =>
          window.addEventListener("popstate", done, { once: true }),
        );
        history.back();
        await past;
        await new Promise((next) => setTimeout(next, 40));
      }
    });
    await expect(page.locator('[data-part="switch"]')).toHaveCount(0);
    expect(page.url()).toBe(address);
    await expect(timer(page)).toBeVisible();
  });

test("a place pressed the moment a window closes opens", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=session&lang=en");
  await expect(timer(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await action(page, "session-switch").click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (history.state as Record<string, number> | null)?.cubehausWindows,
      ),
    )
    .toBe(1);
  await page.evaluate(() => {
    const go = history.go.bind(history);
    history.go = (steps) => {
      history.go = go;
      go(steps);
      document
        .querySelector<HTMLElement>('[data-part="rail"] [data-place="compete"]')
        ?.click();
    };
  });
  await page.keyboard.press("Escape");
  await expect
    .poll(() => page.evaluate(() => location.hash))
    .toMatch(/^#\/competition/);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => location.hash)).toMatch(/^#\/competition/);
  await page.goBack();
  await expect(timer(page)).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => location.hash))
    .toMatch(/^(#\/)?$/);
});

test("a place opened the moment a window closes stays open", async ({
  page,
}) => {
  await page.goto("/?lang=en");
  await expect(timer(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await action(page, "session-switch").click();
  await expect(page.locator('[data-part="switch"]')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () => (history.state as Record<string, number> | null)?.cubehausWindows,
      ),
    )
    .toBe(1);
  // The press comes between the step back being asked for and its landing.
  await page.evaluate(() => {
    const go = history.go.bind(history);
    history.go = (steps) => {
      history.go = go;
      location.hash = "#/settings";
      setTimeout(() => go(steps), 20);
    };
  });
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-part="switch"]')).toHaveCount(0);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => location.hash)).toMatch(/^#\/settings/);
  await expect(page.locator("main h1").last()).toHaveText("Settings");
  await page.goBack();
  await expect(page).not.toHaveURL(/settings/);
  await expect(timer(page)).toBeVisible();
});

test("undo brings back a solve let go by Escape, and leaves the one before it alone", async ({
  page,
}) => {
  await page.goto("/");
  await keyboardSolve(page);
  await handsOff(page);
  const original = (await rows(page).textContent()) ?? "";
  await page.keyboard.press("Digit2");
  await expectPlusTwo(page, original);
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
  await expectPlusTwo(page, original);
  // The next undo is the edit before it.
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(rows(page).last()).toHaveText(original);
  await expect(rows(page).last()).toHaveAccessibleName(original);
  await expect(rows(page)).toHaveCount(2);
});

test("an edit made after a solve was let go is undone first, and the solve still comes back", async ({
  page,
}) => {
  await page.goto("/");
  await keyboardSolve(page);
  await handsOff(page);
  const original = (await rows(page).textContent()) ?? "";
  await page.keyboard.press("Digit2");
  await expectPlusTwo(page, original);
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
  await expectPlusTwo(page, original);
});

test("+2 on a DNF makes it a +2, for all to see", async ({ page }) => {
  await page.goto("/");
  await keyboardSolve(page);
  await handsOff(page);
  const original = (await rows(page).textContent()) ?? "";
  await page.keyboard.press("KeyD");
  await expect(rows(page)).toContainText("DNF");
  await page.keyboard.press("Digit2");
  await expect(rows(page)).not.toContainText("DNF");
  await expectPlusTwo(page, original);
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
  await page.locator("main").focus();
  await page.keyboard.press("Shift+Slash");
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
