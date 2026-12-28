import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  action,
  inspectionOff,
  keyboardSolve,
  openSwitch,
  sessionButton,
  tapNewestSolve,
} from "./helpers";

/** A finger at a point, through Chromium's own touch pipeline (CDP). */
async function finger(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return async (type: "down" | "up", at?: { x: number; y: number }) => {
    await cdp.send("Input.dispatchTouchEvent", {
      type: type === "down" ? "touchStart" : "touchEnd",
      touchPoints: type === "down" && at ? [at] : [],
    });
  };
}

async function centreOf(page: Page, selector: string) {
  // The session's name comes with the history, which may open after the first solve.
  await expect(page.locator(selector).first()).toBeVisible();
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`${selector} has no box`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// Guards for what iOS Safari showed in the simulator. The
// simulator itself is the check for what an emulated browser cannot show; these hold the
// CSS and markup the fixes rest on.
test.describe("on a phone", () => {
  test.use({ hasTouch: true });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  });

  test("the no-hold button stays visible and tappable until the solve stops", async ({
    page,
  }) => {
    await page.evaluate(() =>
      localStorage.setItem("cubehaus.timer-button", "1"),
    );
    await page.reload();
    const button = page.locator('[data-action="timer-activate"][data-visible]');
    const timer = page.locator("main");
    await expect(button).toHaveAccessibleName("Start inspection");
    await button.tap();
    await expect(timer).toHaveAttribute("data-phase", "inspecting");
    await expect(button).toHaveAccessibleName("Start solve");
    await button.tap();
    await expect(timer).toHaveAttribute("data-phase", "running");
    await expect(button).toHaveAccessibleName("Stop");
    // Playwright considers a fully transparent element visible.
    await button.evaluate(async (element) => {
      await Promise.all(
        element.getAnimations().map((animation) => animation.finished),
      );
    });
    await expect(button).toHaveCSS("opacity", "1");
    await expect(button).toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(100); // Beyond the minimum solve duration.
    await button.tap();
    await expect(timer).toHaveAttribute("data-phase", "stopped");
    await expect(
      page.locator('[data-part="solves"] [data-solve-id]'),
    ).toHaveCount(1);
  });

  test("a text field is at least 16 px, so iOS does not zoom into it", async ({
    page,
  }) => {
    test.skip(
      !(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)),
      "this browser does not report a coarse pointer for an emulated touch screen",
    );
    await inspectionOff(page);
    await keyboardSolve(page);
    // The timer ignores keyboard shortcuts for 200 ms after a stop.
    await page.waitForTimeout(250);
    await page.keyboard.press("KeyC");
    const field = page.locator('[data-part="time-comment-input"]');
    await expect(field).toBeVisible();
    const size = await field.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).fontSize),
    );
    expect(size).toBeGreaterThanOrEqual(16);
  });

  test("a downward drag never reaches the page as pull to refresh", async ({
    page,
  }) => {
    for (const element of ["html", "body"])
      await expect(page.locator(element)).toHaveCSS(
        "overscroll-behavior-y",
        "none",
      );
  });

  test("while the on-screen keyboard shows, the session sheet ends above it", async ({
    page,
  }) => {
    await expect(action(page, "session-switch")).toBeEnabled();
    await openSwitch(page);
    const sheet = page.locator('dialog[data-part="switch"]');
    const height = () =>
      sheet.evaluate((element) => element.getBoundingClientRect().bottom);
    // The sheet rises from the foot first (design/motion.css).
    await expect.poll(height).toBe(844);
    // What input/keyboard-inset.ts sets from the visual viewport while the keys show.
    await page.evaluate(() =>
      document.documentElement.style.setProperty("--keyboard-inset", "330px"),
    );
    expect(await height()).toBe(844 - 330);
  });

  // On a phone, inspection clears the ground around the count. A touch where
  // the status controls stood belongs to the timer.
  test("inspection hides the file and the status line, and a touch there holds", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "needs CDP touch");
    // The timer runs before the sessions have been read; the name is there after that.
    await expect(sessionButton(page)).toBeEnabled();
    await keyboardSolve(page);
    const main = page.locator("main");
    const touch = await finger(page);
    const time = await centreOf(page, 'main > output[data-part="time"]');
    const session = await centreOf(page, '[data-action="session-switch"]');
    await touch("down", time);
    await touch("up");
    await expect(main).toHaveAttribute("data-phase", "inspecting");
    for (const part of ["file", "stats", "status-line", "last-actions"])
      await expect(page.locator(`main > [data-part="${part}"]`)).toHaveCSS(
        "opacity",
        "0",
      );
    await expect(page.locator('main > [data-part="scramble"]')).toBeHidden();
    await touch("down", session);
    await expect(main).toHaveAttribute("data-phase", "holding");
    // Holding during inspection keeps the ground clear.
    await expect(page.locator('main > [data-part="file"]')).toHaveCSS(
      "opacity",
      "0",
    );
    await expect(page.locator('main > [data-part="scramble"]')).toBeHidden();
    await touch("up");
    await expect(main).toHaveAttribute("data-phase", "inspecting");
    await expect(page).not.toHaveURL(/#\/settings/);
  });

  // In the iPhone app the release that started a solve clicked the session's name under
  // the thumb: the grid opened over the running clock and took the stop (simulator,
  // 2026-11-26). Chromium calls that click a touch's and iOS a mouse's, so the click
  // itself is guarded in touch.test.ts; here, what keeps it off the controls.
  test("a hold where the session's name stands starts a solve one touch stops", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "needs CDP touch");
    // The timer runs before the sessions have been read; the name is there after that.
    await expect(sessionButton(page)).toBeEnabled();
    await keyboardSolve(page);
    const main = page.locator("main");
    const touch = await finger(page);
    const time = await centreOf(page, 'main > output[data-part="time"]');
    const session = await centreOf(page, '[data-action="session-switch"]');
    await touch("down", time);
    await touch("up");
    await expect(main).toHaveAttribute("data-phase", "inspecting");
    // The picture opens only at rest: during inspection a hold on it is the timer's.
    await expect(
      page.locator('main > [data-part="scramble-picture"]'),
    ).toHaveCSS("pointer-events", "none");
    await touch("down", session);
    await expect(main).toHaveAttribute("data-phase", "ready");
    await expect(page.locator('main > [data-part="status-line"]')).toHaveCSS(
      "pointer-events",
      "none",
    );
    await touch("up");
    await expect(main).toHaveAttribute("data-phase", "running");
    await expect(page.locator('main > [data-part="status-line"]')).toHaveCSS(
      "pointer-events",
      "none",
    );
    await page.waitForTimeout(300);
    await expect(page.locator('dialog[data-part="switch"]')).toHaveCount(0);
    await touch("down", session);
    await touch("up");
    await expect(main).toHaveAttribute("data-phase", "idle");
    await expect(page.locator('dialog[data-part="switch"]')).toHaveCount(0);
    await expect(
      page.locator('[data-part="solves"] > li[data-solve-id]'),
    ).toHaveCount(2);
  });

  test("a tap cancels inspection and keeps the scramble without recording a solve", async ({
    page,
  }) => {
    const main = page.locator("main");
    const scramble = page.locator('main > [data-part="scramble"]');
    const time = await centreOf(page, 'main > output[data-part="time"]');
    await expect(scramble).toHaveAttribute("data-ready", "true");
    const before = await scramble.textContent();
    const cancel = action(page, "inspection-cancel");
    await page.touchscreen.tap(time.x, time.y);
    await expect(main).toHaveAttribute("data-phase", "inspecting");
    await cancel.tap();
    await expect(main).toHaveAttribute("data-phase", "idle");
    await expect(cancel).toHaveCSS("visibility", "hidden");
    await expect(scramble).toHaveText(before ?? "");
    await expect(page.locator("li[data-solve-id]")).toHaveCount(0);
  });

  // Cancel stands where a resting thumb lands (2026-11-27, owner): a hold on it arms the
  // timer as a hold anywhere else does, and its release starts the solve.
  test("a hold on Cancel arms the timer and its release starts the solve", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "needs CDP touch");
    const main = page.locator("main");
    const count = page.locator('main > output[data-part="time"]');
    const cancel = action(page, "inspection-cancel");
    const touch = await finger(page);
    const time = await centreOf(page, 'main > output[data-part="time"]');
    await expect(page.locator('main > [data-part="scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
    );
    await touch("down", time);
    await touch("up");
    await expect(main).toHaveAttribute("data-phase", "inspecting");
    await expect(cancel).toHaveCSS("opacity", "1");
    await touch(
      "down",
      await centreOf(page, '[data-action="inspection-cancel"]'),
    );
    await expect(main).toHaveAttribute("data-phase", "ready");
    // The count runs on, sunk as a pressed key; the button leaves with the rest.
    await expect(count).toHaveAttribute("data-phase", "inspecting");
    await expect(count).toHaveCSS("scale", "0.94");
    await expect(cancel).toHaveCSS("opacity", "0");
    await touch("up");
    await expect(main).toHaveAttribute("data-phase", "running");
    await expect(cancel).toHaveCSS("visibility", "hidden");
    // Nothing under the button took the release.
    await page.waitForTimeout(300);
    await expect(main).toHaveAttribute("data-phase", "running");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(page).not.toHaveURL(/#\//);
    await touch("down", time);
    await touch("up");
    await expect(main).toHaveAttribute("data-phase", "idle");
    await expect(page.locator("li[data-solve-id]")).toHaveCount(1);
  });

  test("a second finger on Cancel neither cancels nor times: the hold goes on", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "needs CDP touch");
    const main = page.locator("main");
    const time = await centreOf(page, 'main > output[data-part="time"]');
    await expect(page.locator('main > [data-part="scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
    );
    await page.touchscreen.tap(time.x, time.y);
    await expect(main).toHaveAttribute("data-phase", "inspecting");
    const cdp = await page.context().newCDPSession(page);
    const held = { ...time, id: 1 };
    const button = {
      ...(await centreOf(page, '[data-action="inspection-cancel"]')),
      id: 2,
    };
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [held],
    });
    await expect(main).toHaveAttribute("data-phase", "ready");
    // The other hand taps where Cancel stood.
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [held, button],
    });
    // CDP ends the points a touchEnd names (the first finger stays down).
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [button],
    });
    await page.waitForTimeout(100);
    await expect(main).toHaveAttribute("data-phase", "ready");
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(main).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(300);
    await page.touchscreen.tap(time.x, time.y);
    await expect(main).toHaveAttribute("data-phase", "idle");
    await expect(page.locator("li[data-solve-id]")).toHaveCount(1);
  });

  test("phone file marks a commented solve; a tap opens it with its comment to edit", async ({
    page,
  }) => {
    test.skip(
      !(await page.evaluate(() => matchMedia("(hover: none)").matches)),
      "this browser does not report hover: none for an emulated phone",
    );
    await inspectionOff(page);
    await keyboardSolve(page);
    const mark = page.locator('[data-part="solve-noted"]');
    await expect(mark).toHaveCount(0);
    await page.waitForTimeout(250);
    await page.keyboard.press("KeyC");
    const field = page.locator('[data-part="time-comment-input"]');
    await expect(field).toBeFocused();
    await field.fill("Practice");
    await field.press("Enter");
    await expect(mark).toBeVisible();
    await tapNewestSolve(page);
    const sheet = page.locator('dialog[data-part="solve-window"]');
    await expect(sheet).toBeVisible();
    await expect(sheet.locator("textarea")).toHaveValue("Practice");
    // The sheet stands inside the screen, its actions a finger's size.
    const screen = page.viewportSize();
    if (!screen) throw new Error("no screen");
    // Once it has risen.
    await expect
      .poll(async () => {
        const box = await sheet.boundingBox();
        return box ? Math.round(box.y + box.height) : Number.POSITIVE_INFINITY;
      })
      .toBeLessThanOrEqual(screen.height);
    expect((await sheet.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0);
    for (const button of await sheet
      .locator(
        ':is([data-part="solve-plate"], [data-part="solve-window-head"]) button',
      )
      .all()) {
      const size = await button.boundingBox();
      expect(size?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(size?.width ?? 0).toBeGreaterThanOrEqual(44);
    }
  });

  test("while a solve runs, a finger on the file scrolls nothing", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "needs CDP touch");
    await inspectionOff(page);
    const solves = page.locator('[data-part="solves"]');
    await keyboardSolve(page);
    // The card of last times is pulled, never scrolled (DESIGN.md section 8).
    await expect(solves).toHaveCSS("touch-action", "none");
    const touch = await finger(page);
    const time = await centreOf(page, 'main > output[data-part="time"]');
    await touch("down", time);
    await expect(page.locator("main")).toHaveAttribute("data-phase", "ready");
    await touch("up");
    await expect(page.locator("main")).toHaveAttribute("data-phase", "running");
    await expect(solves).toHaveCSS("touch-action", "none");
    await touch("down", time);
    await touch("up");
    await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  });

  // Both hands come off the cube to stop, rarely together: the second, landing just after
  // the first has lifted, must not start the next attempt.
  test("the second hand landing just after the stop starts nothing", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "needs CDP touch");
    await inspectionOff(page);
    const main = page.locator("main");
    const touch = await finger(page);
    const time = await centreOf(page, 'main > output[data-part="time"]');
    await touch("down", time);
    await expect(main).toHaveAttribute("data-phase", "ready");
    await touch("up");
    await expect(main).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(300);
    await touch("down", time);
    await touch("up");
    await expect(main).toHaveAttribute("data-phase", "idle");
    await touch("down", { x: time.x + 40, y: time.y });
    await page.waitForTimeout(350);
    await expect(main).toHaveAttribute("data-phase", "idle");
    await touch("up");
    await expect(main).toHaveAttribute("data-phase", "idle");
    await expect(
      page.locator('[data-part="solves"] > li[data-solve-id]'),
    ).toHaveCount(1);
  });
});
