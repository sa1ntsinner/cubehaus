import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  enableAlgorithms,
  inspectionOff,
  keyboardSolve,
  sessionButton,
} from "./helpers";

// The mark "what cost time" on a solve (DESIGN.md section 7, *The mark*): one key right
// after a solve, the same key again takes it off; a row of plates under the time on a
// phone; the same row in the solve's window; the day's and the week's marks in Today; and
// a bad F2L case put in Mine from the timer, as Algorithms puts it.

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
    "Mark: cross",
    "Mark: F2L",
    "Mark: lockup",
    "No mark",
    "F2L case to Mine",
  ])
    await expect(list).toContainText(name);
});

async function phone(context: BrowserContext) {
  await context.addInitScript(() => {
    localStorage.setItem("cubehaus.welcome", "seen");
  });
  return context.newPage();
}

/** A finger on the middle of `target` for as long as a person's tap. */
async function tapFor(page: Page, target: Locator, ms = 120) {
  const box = await target.boundingBox();
  if (!box) throw new Error("no box to tap");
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
  { width: 844, height: 390 },
])
  test(`on a phone at ${viewport.width}×${viewport.height} the mark is a plate in the status row; a long press on it or its list starts nothing`, async ({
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
    // Nothing of the mark under the time: the middle is the timer's.
    await expect(part(page, "time-mark")).toBeHidden();
    const plate = page.locator(
      'footer[data-part="status-line"] [data-action="mark"]',
    );
    // The seed's newest solve is marked F2L: the plate says so.
    await expect(plate).toHaveText("F2L");
    const box = await plate.boundingBox();
    expect(
      box &&
        box.x >= 0 &&
        box.x + box.width <= viewport.width &&
        box.y + box.height <= viewport.height,
    ).toBe(true);
    // A finger held on the plate as long as a hold to start opens its list, nothing else.
    await tapFor(page, plate, 700);
    const list = page.locator('[data-part="choice-list"]');
    await expect(list).toBeVisible();
    await expect(main).toHaveAttribute("data-phase", /^(idle|stopped)$/);
    await expect(
      list.getByRole("option", { name: "Which case?" }),
    ).toBeVisible();
    // A long press on a line chooses it, and the timer stays at rest.
    await tapFor(page, list.getByRole("option", { name: "Cross" }), 700);
    await expect(list).toHaveCount(0);
    await expect(plate).toHaveText("Cross");
    await atRest();
    // `No mark` takes it off; the plate says `Mark`, and there is no case to ask about.
    await tapFor(page, plate);
    await tapFor(page, list.getByRole("option", { name: "No mark" }));
    await expect(plate).toHaveText("Mark");
    await expect(plate).not.toHaveAttribute("data-mark", /.*/);
    await atRest();
    await tapFor(page, plate);
    await expect(list.getByRole("option", { name: "Which case?" })).toHaveCount(
      0,
    );
    await tapFor(page, list.getByRole("option", { name: "F2L" }));
    await expect(plate).toHaveText("F2L");
    // `Which case?` from the list opens the F2L cases.
    await tapFor(page, plate);
    await tapFor(page, list.getByRole("option", { name: "Which case?" }));
    const sheet = page.locator('dialog[data-part="f2l-cases"]');
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    // The very next finger on the time starts as usual (inspection is on by default).
    await atRest();
    await tapFor(page, page.locator('main > output[data-part="time"]'));
    await expect(main).toHaveAttribute("data-inspecting", /.*/);
    await context.close();
  });

test("the mark is changed later in the solve's window, with its row and its keys", async ({
  page,
}) => {
  await page.goto("/?state=goals-marks&now=2026-12-10T18:00");
  await expect(sessionButton(page)).toBeEnabled();
  await page.waitForTimeout(250);
  await page.keyboard.press("Enter");
  const window = page.locator('dialog[data-part="solve-window"]');
  await expect(window).toBeVisible();
  const row = window.locator('[data-part="solve-marks"]');
  await expect(row.locator('[data-action="mark-f2l"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await row.locator('[data-action="mark-oll"]').click();
  await expect(row.locator('[data-action="mark-oll"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Digit6");
  await expect(row.locator('[data-action="mark-lockup"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Digit6");
  await expect(row.locator("[aria-pressed=true]")).toHaveCount(0);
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
  await expect(part(page, "today-list")).toBeVisible();
  await page.waitForTimeout(600);
  await expect(part(page, "today-marks")).toHaveCount(0);
});

test("K opens the F2L cases; the keys pick one into Mine, and the timer is ready for the next solve", async ({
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
  // The seed has F2L 5 and F2L 27 in Mine (front right).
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
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('[data-part="notice"]')).toContainText(
    "F2L 13 is in Mine",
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

test("a tap on a case puts it in Mine and Algorithms shows it there; a case in Mine is taken out", async ({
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
  const third = sheet.locator('[data-action="f2l-case"][data-index="2"]');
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
  await expect(tile).toHaveAttribute("data-learning", "");
  // From the timer again: the case shows in Mine, and a press takes it out.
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
