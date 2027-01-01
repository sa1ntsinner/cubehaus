import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { inspectionOff, keyboardSolve, sessionButton } from "./helpers";

// Today's advice on the timer (DESIGN.md section 14d): a ceiling of timed solves says,
// once a local day each, that it is reached, that it is past midnight, or that two ao12
// in a row are over its threshold. One line in the status row, closed with one press,
// never in the way of Space.

const advice = (page: Page, kind?: string) =>
  page.locator(
    `[data-part="db-state"][data-kind="advice"]${kind ? `[data-advice="${kind}"]` : ""}`,
  );

/** A ceiling of `target` solves added from Today's keys; back on the timer after. */
async function addCeiling(page: Page, target: string) {
  await expect(sessionButton(page)).toBeEnabled();
  await page.keyboard.press("KeyG");
  await expect(page).toHaveURL(/#\/today$/);
  const kind = page.locator('[data-part="goal-kind"][data-value="solves-max"]');
  // An empty day shows its start first: the kinds open from "Choose an exercise".
  const choose = page.locator('[data-action="today-choose"]');
  await expect(choose.or(kind).first()).toBeVisible();
  if (await choose.isVisible()) await choose.click();
  await kind.click();
  await page.keyboard.type(target);
  await page.keyboard.press("Enter");
  await expect(kind).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator('main[data-part="today"]')).toHaveCount(0);
  await expect(page.locator("[data-timer-surface]")).toBeVisible();
  await expect(sessionButton(page)).toBeEnabled();
}

test("the ceiling's advice comes once, Space still starts while it stands, one press closes it for the day", async ({
  page,
}) => {
  // An afternoon, so the night's advice cannot come first.
  await page.goto("/?now=2026-12-10T15:00");
  await inspectionOff(page);
  await addCeiling(page, "2");
  await keyboardSolve(page);
  // The day's counts are read a moment after the solve is written; nothing yet.
  await page.waitForTimeout(1800);
  await expect(advice(page)).toHaveCount(0);
  await keyboardSolve(page);
  const line = advice(page, "ceiling");
  await expect(line).toBeVisible({ timeout: 5000 });
  await expect(line).toHaveText(/2 solves today, your limit/);
  await expect(line).not.toHaveText(/!/);
  await expect(line.locator('[data-action="advice-trainers"]')).toHaveText(
    "Practice",
  );

  // It stands while Space times another solve, hidden during it, back at rest.
  await keyboardSolve(page);
  await expect(line).toBeVisible();

  // One press closes it; the next solves and a reload do not bring it back.
  await line.locator('[data-action="advice-close"]').click();
  await expect(advice(page)).toHaveCount(0);
  // The pressed plate is gone; Space is the timer's.
  await keyboardSolve(page);
  await page.waitForTimeout(2000);
  await expect(advice(page)).toHaveCount(0);
  await page.reload();
  await expect(sessionButton(page)).toBeEnabled();
  await keyboardSolve(page);
  await page.waitForTimeout(2000);
  await expect(advice(page)).toHaveCount(0);
});

test("advice a small window has no room for is not counted as said", async ({
  page,
}) => {
  await page.goto("/?now=2026-12-10T15:00");
  await inspectionOff(page);
  await addCeiling(page, "2");
  await keyboardSolve(page);
  await page.setViewportSize({ width: 320, height: 480 });
  await keyboardSolve(page);
  const line = advice(page, "ceiling");
  await expect(line).toBeAttached({ timeout: 5000 });
  await expect(line).toBeHidden();
  await page.waitForTimeout(500);
  await expect(line).toBeHidden();
  // Another visit, with room: it is said now, and only now for the day.
  await page.reload();
  await expect(sessionButton(page)).toBeEnabled();
  await page.setViewportSize({ width: 600, height: 900 });
  await keyboardSolve(page);
  await expect(line).toBeVisible({ timeout: 5000 });
  await page.waitForTimeout(500);
  await page.reload();
  await expect(sessionButton(page)).toBeEnabled();
  await keyboardSolve(page);
  await page.waitForTimeout(2000);
  await expect(advice(page)).toHaveCount(0);
});

test("after midnight the night's advice comes, and its plate opens the trainers", async ({
  page,
}) => {
  await page.goto("/?now=2026-12-10T01:30");
  await inspectionOff(page);
  await addCeiling(page, "100");
  await keyboardSolve(page);
  const line = advice(page, "night");
  await expect(line).toBeVisible({ timeout: 5000 });
  await expect(line).toHaveText(/Past midnight solves get slower/);
  // Algorithms were off: the plate turns them on and goes.
  await line.locator('[data-action="advice-trainers"]').click();
  await expect(page).toHaveURL(/#\/trainers$/);
  await page.evaluate(() => {
    location.hash = "#/";
  });
  await expect(page.locator("[data-timer-surface]")).toBeVisible();
  await expect(advice(page)).toHaveCount(0);
  await expect(sessionButton(page)).toBeEnabled();
  await keyboardSolve(page);
  await page.waitForTimeout(2000);
  await expect(advice(page)).toHaveCount(0);
});

test("two ao12 in a row over the threshold bring the averages' advice", async ({
  page,
}) => {
  // 23 solves of about 13 s today; the 24th makes two ao12 over 12.00.
  await page.goto("/?state=advice-ao12&now=2026-12-10T18:00");
  await expect(sessionButton(page)).toBeEnabled();
  await keyboardSolve(page);
  const line = advice(page, "ao12");
  await expect(line).toBeVisible({ timeout: 5000 });
  await expect(line).toHaveText(/Two ao12 in a row over 12\.00/);
});

test("on a phone a real-length press on the cross closes the advice and starts nothing", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "real touches are sent over CDP");
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
    locale: "en-US",
  });
  await context.addInitScript(() => {
    localStorage.setItem("cubehaus.welcome", "seen");
  });
  const page = await context.newPage();
  await page.goto("/?state=advice-ceiling&now=2026-12-10T18:00");
  await expect(sessionButton(page)).toBeEnabled();
  await keyboardSolve(page);
  const line = advice(page, "ceiling");
  await expect(line).toBeVisible({ timeout: 5000 });
  await expect(line).toHaveText(/100 solves today, your limit/);
  const close = line.locator('[data-action="advice-close"]');
  const box = await close.boundingBox();
  if (!box) throw new Error("the cross has no box");
  const cdp = await context.newCDPSession(page);
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 };
  // A finger as long as a person's tap.
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [point],
  });
  await page.waitForTimeout(120);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect(advice(page)).toHaveCount(0);
  await page.waitForTimeout(400);
  await expect(page.locator("main")).toHaveAttribute(
    "data-phase",
    /^(idle|stopped)$/,
  );
  await expect(page.locator("main")).not.toHaveAttribute(
    "data-inspecting",
    /.*/,
  );
  await context.close();
});
