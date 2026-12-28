import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  enableAlgorithms,
  inspectionOff,
  keyboardSolve,
  sessionButton,
  tapNewestSolve,
} from "./helpers";

// The mark "what cost time" on a solve (DESIGN.md section 7, *The mark*): one key right
// after a solve, the same key again takes it off; one plate in the solve's window,
// its only place on every platform; a quiet word under the time; the day's and the week's
// marks in Today; and a bad F2L case said to be Learning from the timer, as its page says it.

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const timeMark = (page: Page) => part(page, "time-mark");

test("a mark is set by its key after a solve, replaced by another, taken off by the same, and kept", async ({
  page,
}) => {
  await page.goto("/");
  await inspectionOff(page);
  await keyboardSolve(page);
  // Keys are ignored for a moment after a stop.
  await page.waitForTimeout(250);
  await page.keyboard.press("Digit3");
  await expect(timeMark(page)).toHaveAttribute("data-mark", "f2l");
  await expect(timeMark(page)).toContainText("F2L");
  await page.keyboard.press("Digit5");
  await expect(timeMark(page)).toHaveAttribute("data-mark", "pll");
  await page.keyboard.press("Digit5");
  await expect(timeMark(page)).toHaveCount(0);
  await page.keyboard.press("Digit1");
  await expect(timeMark(page)).toHaveAttribute("data-mark", "cross");
  // A comment beside it is the person's words alone, and keeps the mark.
  await page.keyboard.press("KeyC");
  const field = page.locator('[data-part="time-comment-input"]');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await field.fill("planned too long");
  await page.keyboard.press("Enter");
  await expect(part(page, "time-comment")).toHaveText("// planned too long");
  await expect(timeMark(page)).toHaveAttribute("data-mark", "cross");
  await page.reload();
  await expect(sessionButton(page)).toBeEnabled();
  await expect(timeMark(page)).toHaveAttribute("data-mark", "cross");
  await expect(part(page, "time-comment")).toHaveText("// planned too long");
  // Space starts the next solve at once, the mark in place or not.
  await page.waitForTimeout(250);
  await page.keyboard.press("Digit0");
  await expect(timeMark(page)).toHaveCount(0);
  await keyboardSolve(page);
});

test("the marks are in the key list", async ({ page }) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.keyboard.press("Shift+Slash");
  const list = page.locator('dialog[data-part="keys-help"]');
  await expect(list).toBeVisible();
  for (const name of [
    "Mistake: cross",
    "Mistake: F2L",
    "Mistake: lockup",
    "No mistake",
    "Choose an F2L case",
  ])
    await expect(list).toContainText(name);
});

async function phone(context: BrowserContext) {
  await context.addInitScript(() => {
    localStorage.setItem("cubehaus.welcome", "seen");
  });
  return context.newPage();
}

/**
 * A finger on the middle of `target` for as long as a person's tap, once what is around
 * it has settled: a solve's advice still working above the plates, and the target where
 * it stands for two frames running. On the slow Linux runner (build 80) the advice's lines
 * came in during the touch and moved the plate 96 px from under the finger.
 */
async function tapFor(page: Page, target: Locator, ms = 120) {
  await expect(
    page.locator(
      'dialog[open] [data-part="solve-advice"][data-state="working"]',
    ),
  ).toHaveCount(0, { timeout: 15_000 });
  await target.scrollIntoViewIfNeeded();
  const box = await target.evaluate(async (element) => {
    const frame = () =>
      new Promise((done) => {
        requestAnimationFrame(done);
        setTimeout(done, 250);
      });
    const read = () => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    let last = read();
    for (let i = 0; i < 60; i++) {
      await frame();
      await frame();
      const now = read();
      if (now.x === last.x && now.y === last.y) return now;
      last = now;
    }
    return last;
  });
  if (!box.width) throw new Error("no box to tap");
  const cdp = await page.context().newCDPSession(page);
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 };
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [point],
  });
  await page.waitForTimeout(ms);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
])
  test(`on a phone at ${viewport.width}×${viewport.height} the mark is set in the solve's window and shows as a word under the time that takes no touch`, async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "real touches are sent over CDP");
    const context = await browser.newContext({
      hasTouch: true,
      isMobile: true,
      viewport,
      locale: "en-US",
    });
    const page = await phone(context);
    await page.goto("/?state=goals-marks&now=2026-12-10T18:00");
    await expect(sessionButton(page)).toBeEnabled();
    const main = page.locator("main");
    const atRest = async () => {
      await page.waitForTimeout(400);
      await expect(main).toHaveAttribute("data-phase", /^(idle|stopped)$/);
      await expect(main).not.toHaveAttribute("data-inspecting", /.*/);
    };
    // No plate at the foot: the session plate has its puzzle and its chevron again.
    await expect(page.locator('[data-action="mark"]')).toHaveCount(0);
    // On a narrow phone the name takes the chevron's room (design/status.css).
    if (viewport.width >= 400)
      await expect(
        sessionButton(page).locator('[data-part="session-chevron"]'),
      ).toBeVisible();
    // The seed's newest solve is marked F2L: one quiet word under the time, no control.
    const word = timeMark(page);
    await expect(word).toBeVisible();
    await expect(word).toHaveText("F2L");
    await expect(word.locator("button")).toHaveCount(0);
    expect(
      await word.evaluate((element) => getComputedStyle(element).pointerEvents),
    ).toBe("none");
    // The newest of the past solves opens its window, with the mark's plate.
    await tapNewestSolve(page);
    const window = page.locator('dialog[data-part="solve-window"]');
    await expect(window).toBeVisible();
    // Grown into place, so a finger lands where the plates stand.
    await window.evaluate((element) =>
      Promise.all(
        element
          .getAnimations({ subtree: true })
          .map((animation) => animation.finished.catch(() => undefined)),
      ),
    );
    // One plate names the mark and opens the five names; F2L is ticked.
    const plate = window.locator('[data-action="solve-mark"]');
    await expect(plate).toHaveText("F2L");
    const menu = window.locator('[data-part="pop-menu"]');
    await tapFor(page, plate);
    await expect(menu.locator('[data-action="mark-f2l"]')).toHaveAttribute(
      "aria-checked",
      "true",
    );
    // `Which case?` under an F2L mark.
    await expect(menu.locator('[data-action="mark-case"]')).toBeVisible();
    // A press as long as a hold to start sets the mark, and starts nothing.
    await tapFor(page, menu.locator('[data-action="mark-cross"]'), 700);
    await expect(menu).toHaveCount(0);
    await expect(plate).toHaveText("Cross");
    await tapFor(page, plate);
    await expect(menu.locator('[data-action="mark-case"]')).toHaveCount(0);
    // The same again takes it off: the plate asks.
    await tapFor(page, menu.locator('[data-action="mark-cross"]'), 700);
    await expect(plate).toHaveText("Mistake");
    await tapFor(page, plate);
    await tapFor(page, menu.locator('[data-action="mark-f2l"]'));
    await expect(plate).toHaveText("F2L");
    await tapFor(page, plate);
    await tapFor(page, menu.locator('[data-action="mark-case"]'));
    const sheet = page.locator('dialog[data-part="f2l-cases"]');
    await expect(sheet).toBeVisible();
    // The sheet has the keys from its first frame, before its cases arrive: Esc is its.
    expect(
      await sheet.evaluate((element) =>
        element.contains(document.activeElement),
      ),
    ).toBe(true);
    // Opened from the solve's window, the cases go back to it.
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(window).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(window).toHaveCount(0);
    await atRest();
    await expect(word).toHaveText("F2L");
    // The word lets a finger through: a tap on it is the timer's (inspection is on).
    await tapFor(page, word);
    await expect(main).toHaveAttribute("data-inspecting", /.*/);
    await context.close();
  });

test("the mark is changed later in the solve's window, with its plate and its keys", async ({
  page,
}) => {
  await page.goto("/?state=goals-marks&now=2026-12-10T18:00");
  await expect(sessionButton(page)).toBeEnabled();
  await page.waitForTimeout(250);
  await page.keyboard.press("Enter");
  const window = page.locator('dialog[data-part="solve-window"]');
  await expect(window).toBeVisible();
  const plate = window.locator('[data-action="solve-mark"]');
  await expect(plate).toHaveText("F2L");
  // The plate opens the names; the keys walk them and Enter sets one.
  await plate.focus();
  await page.keyboard.press("Enter");
  const menu = window.locator('[data-part="pop-menu"]');
  await expect(menu.locator('[data-action="mark-cross"]')).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(menu.locator('[data-action="mark-oll"]')).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
  await expect(plate).toHaveText("OLL");
  await expect(plate).toBeFocused();
  // The window's own keys set it too.
  await page.keyboard.press("Digit6");
  await expect(plate).toHaveText("Lockup");
  await page.keyboard.press("Digit6");
  await expect(plate).toHaveText("Mistake");
  await page.keyboard.press("Escape");
  await expect(window).toHaveCount(0);
  await expect(timeMark(page)).toHaveCount(0);
});

test("Today sums the marks of the day and of the week", async ({ page }) => {
  await page.goto("/?state=goals-marks&now=2026-12-10T18:00#/today");
  const marks = part(page, "today-marks");
  await expect(marks).toBeVisible();
  const day = marks.locator('[data-span="day"] [data-part="marks-line"]');
  const week = marks.locator('[data-span="week"] [data-part="marks-line"]');
  // 120 solves today, every third marked and the newest F2L; 40 a day on Mon–Wed.
  await expect(day).toHaveText("F2L 21 · Cross 8 · OLL 4 · PLL 4 · Lockup 4");
  await expect(week).toHaveText("F2L 48 · Cross 14 · OLL 7 · PLL 7 · Lockup 7");
});

test("Today shows no marks line where no solve is marked", async ({ page }) => {
  await page.goto("/?state=goals-mid&now=2026-12-10T18:00#/today");
  await expect(part(page, "today-list").first()).toBeVisible();
  await page.waitForTimeout(600);
  await expect(part(page, "today-marks")).toHaveCount(0);
});

test("K opens the F2L cases; the keys pick one to learn, and the timer is ready for the next solve", async ({
  page,
}) => {
  await page.goto("/?state=goals-marks&now=2026-12-10T18:00&algorithms=1");
  await expect(sessionButton(page)).toBeEnabled();
  await page.waitForTimeout(250);
  await page.keyboard.press("KeyK");
  const sheet = page.locator('dialog[data-part="f2l-cases"]');
  await expect(sheet).toBeVisible();
  const first = sheet.locator('[data-action="f2l-case"][data-index="0"]');
  await expect(first).toBeFocused();
  // The seed is learning F2L 5 and F2L 27 (front right).
  await expect(
    sheet.locator('[data-action="f2l-case"][data-mine]'),
  ).toHaveCount(2);
  // A typed number goes to that case; the arrows walk on; Enter adds it and closes.
  await page.keyboard.type("12");
  await expect(sheet.locator('[data-action="f2l-case"]:focus span')).toHaveText(
    "F2L 12",
  );
  await page.keyboard.press("ArrowRight");
  await expect(sheet.locator('[data-action="f2l-case"]:focus span')).toHaveText(
    "F2L 13",
  );
  const positions = sheet.locator('[data-action="f2l-slot"]');
  await expect(positions).toHaveText(["FL", "FR", "BL", "BR"]);
  for (const slot of ["BL", "FR"]) {
    await positions.filter({ hasText: slot }).click();
    await expect(positions.filter({ hasText: slot })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(
      sheet.locator('[data-action="f2l-case"]:focus span'),
    ).toHaveText("F2L 13");
  }
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('[data-part="notice"]')).toContainText(
    "Learning F2L 13",
  );
  // Back on the timer, Space starts the next solve.
  await keyboardSolve(page);
  await page.waitForTimeout(250);
  await page.keyboard.press("KeyK");
  await expect(sheet).toBeVisible();
  await expect(
    sheet.locator('[data-action="f2l-case"][data-mine]'),
  ).toHaveCount(3);
});

test("a tap on a case says Learning, and its set shows it so; a case being learnt is New again", async ({
  page,
}) => {
  await enableAlgorithms(page);
  await inspectionOff(page);
  await keyboardSolve(page);
  await page.waitForTimeout(250);
  await page.keyboard.press("Digit3");
  await page.locator('[data-action="time-f2l-case"]').click();
  const sheet = page.locator('dialog[data-part="f2l-cases"]');
  await expect(sheet).toBeVisible();
  // The front left slot.
  await sheet.locator('[data-part="f2l-cases-slot"] [data-value="fl"]').click();
  const third = sheet
    .locator('[data-action="f2l-case"]')
    .filter({ hasText: /^F2L 3$/ });
  await expect(third).toBeVisible();
  const caseId = await third.evaluate(
    (button) => button.closest("li")?.getAttribute("data-case-id") ?? "",
  );
  await third.click();
  await expect(sheet).toHaveCount(0);
  await page.goto("/#/train/f2l-left/learn");
  const tile = page.locator(
    `[data-part="train-case-list"] li[data-case-id="${caseId}"]`,
  );
  await expect(tile.locator("button")).toHaveAccessibleName("F2L 3, Learning");
  // From the timer again: the case shows as being learnt, and a press ends that.
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.waitForTimeout(250);
  await page.keyboard.press("KeyK");
  await sheet.locator('[data-part="f2l-cases-slot"] [data-value="fl"]').click();
  const again = sheet.locator(`li[data-case-id="${caseId}"] button`);
  await expect(again).toHaveAttribute("data-mine", "");
  await again.click();
  await expect(again).not.toHaveAttribute("data-mine", /.*/);
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await page.goto("/#/train/f2l-left/learn");
  await expect(tile).not.toHaveAttribute("data-learning", /.*/);
});
