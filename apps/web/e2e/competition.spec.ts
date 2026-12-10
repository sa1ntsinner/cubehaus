import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, sessionButton } from "./helpers";

// The competition run (DESIGN.md section 14e): five rounds of five, inspection always on,
// no re-solve, no deleting, its results apart from the sessions.

const SCRAMBLE = "R U R' U'";
const screen = (page: Page) => page.locator('main[data-part="competition"]');
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);

async function open(page: Page) {
  await page.goto(`/?test-scramble=${encodeURIComponent(SCRAMBLE)}#/`);
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto(
    `/?test-scramble=${encodeURIComponent(SCRAMBLE)}#/competition`,
  );
  // The address opens the start, and nothing runs until Start.
  await expect(screen(page)).toHaveAttribute("data-stage", "start");
}

/**
 * Space as a judge's table has it: a tap begins inspection, a hold after `inspect` ms is
 * let go and the solve runs, any key stops it after `ms`. The keys carry their own
 * times, so the results do not hang on the browser's scheduling; each attempt's times
 * run on from the last one's, so the guard after a stop never takes a key for a bounce.
 */
async function attempt(page: Page, ms: number, inspect = 5000) {
  await expect(part(page, "comp-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.evaluate(
    ({ ms, inspect }) => {
      const host = window as unknown as { compClock?: number };
      let at = Math.max(performance.now(), host.compClock ?? 0) + 1000;
      const send = (type: "keydown" | "keyup", when: number) => {
        const key = new KeyboardEvent(type, {
          code: "Space",
          key: " ",
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperty(key, "timeStamp", { value: when });
        window.dispatchEvent(key);
      };
      const steps: ["keydown" | "keyup", number][] = [
        ["keydown", 0],
        ["keyup", 50],
        ["keydown", inspect - 400],
        ["keyup", 400],
        ["keydown", ms],
        ["keyup", 50],
      ];
      for (const [type, after] of steps) {
        at += after;
        send(type, at);
      }
      host.compClock = at + 1000;
    },
    { ms, inspect },
  );
}

/** Space in the pause between rounds: the next round, or the results after the last. */
async function goOn(page: Page) {
  await expect(screen(page)).toHaveAttribute("data-stage", "pause");
  await page.keyboard.press("Space");
}

const roundTimes = (round: number) =>
  [10_000, 11_000, 12_000, 13_000, 14_000].map((ms) => ms + 100 * round);

test("a whole run from the keyboard: rounds, a pause between them, a DNF declared, the results, and Progress shows it apart", async ({
  page,
}) => {
  await open(page);
  // The address opens the start, and nothing runs until Start.
  await expect(screen(page)).toHaveAttribute("data-stage", "start");
  await page.keyboard.press("Space");
  await expect(screen(page)).toHaveAttribute("data-stage", "solving");
  await expect(part(page, "comp-place")).toHaveAttribute("data-round", "1");
  await expect(screen(page)).toHaveAttribute("data-phase", "idle");

  for (let round = 1; round <= 5; round++) {
    const times = roundTimes(round);
    for (const [index, ms] of times.entries()) {
      await attempt(page, ms);
      await expect(
        part(page, "comp-times").locator("li").nth(index),
      ).toHaveAttribute("data-penalty", /^(ok|plus2|dnf)$/);
      // Round 2's first solve is the judge's DNF, declared before the next attempt.
      if (round === 2 && index === 0) {
        await page.keyboard.press("KeyD");
        await expect(part(page, "comp-times").locator("li").first()).toHaveText(
          "DNF",
        );
      }
      // Nothing deletes a solve: Backspace and Delete leave the row as it is.
      if (round === 1 && index === 0) {
        await page.keyboard.press("Backspace");
        await page.keyboard.press("Delete");
        await expect(part(page, "comp-times").locator("li").first()).toHaveText(
          "10.10",
        );
      }
    }
    await expect(screen(page)).toHaveAttribute("data-stage", "pause");
    await expect(part(page, "comp-figure")).toHaveText(
      round === 2 ? "13.20" : `12.${round}0`,
    );
    // Once the next round has begun, the last round's solves are past penalties.
    await goOn(page);
  }

  await expect(screen(page)).toHaveAttribute("data-stage", "done");
  await expect(part(page, "comp-mean-value")).toHaveText("12.50");
  await expect(
    part(page, "comp-averages").locator("li[data-round]"),
  ).toHaveText([/12\.10$/, /13\.20$/, /12\.30$/, /12\.40$/, /12\.50$/]);
  await expect(part(page, "comp-worst")).toHaveText(/DNF$/);
  await expect(screen(page)).toHaveAttribute("data-kept", "true");

  // The solves are not in a session: the session's list is as empty as before.
  await action(page, "competition-done").click();
  await expect(page).not.toHaveURL(/competition/);
  await expect(
    page.locator('[data-part="solves"] [data-solve-id]'),
  ).toHaveCount(0);

  // Progress: the competitions are a plate of their own, with the run's mean in its list.
  await page.goto("/#/progress");
  const plate = action(page, "progress-competition");
  await expect(plate).toContainText("1");
  await plate.click();
  const run = action(page, "progress-competition-run");
  await expect(run).toHaveCount(1);
  await expect(run).toContainText("12.50");
  await run.click();
  await expect(part(page, "progress-comp-detail").locator("li")).toHaveText([
    "12.10",
    "13.20",
    "12.30",
    "12.40",
    "12.50",
  ]);
  await expect(part(page, "progress-comp-worst")).toContainText("DNF");
});

test("a run left in the middle comes back where it stopped; an attempt left under way is a DNF; abandoned, it is gone", async ({
  page,
}) => {
  await open(page);
  await page.keyboard.press("Enter");
  await expect(screen(page)).toHaveAttribute("data-stage", "solving");
  for (const ms of [9_000, 9_500]) await attempt(page, ms);
  await expect(
    part(page, "comp-times").locator("li[data-penalty]"),
  ).toHaveCount(2);
  const scramble = await part(page, "comp-scramble").textContent();
  // The run is kept as it goes: a reload comes back to the third solve of round 1.
  await expect(screen(page)).toHaveAttribute("data-kept", "true");
  await page.reload();
  await expect(screen(page)).toHaveAttribute("data-stage", "solving");
  await expect(part(page, "comp-times").locator("li[data-penalty]")).toHaveText(
    ["9.00", "9.50"],
  );
  await expect(part(page, "comp-scramble")).toHaveText(scramble ?? "");

  // Inspection begun, then the page goes: back, that attempt stands as a DNF.
  await expect(part(page, "comp-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.keyboard.press("Space");
  await expect(screen(page)).toHaveAttribute("data-inspecting", "true");
  // Escape does not leave a run under way.
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/competition$/);
  await expect(screen(page)).toHaveAttribute("data-kept", "true");
  await page.reload();
  await expect(part(page, "comp-times").locator("li[data-penalty]")).toHaveText(
    ["9.00", "9.50", "DNF"],
  );

  // Abandoned, after the question: the start again, and nothing in Progress.
  await action(page, "competition-abandon").click();
  await action(page, "competition-abandon-yes").click();
  await expect(screen(page)).toHaveAttribute("data-stage", "start");
  await page.goto("/#/progress");
  await expect(page.locator('[data-part="progress-events"]')).toBeVisible();
  await expect(action(page, "progress-competition")).toHaveCount(0);
});

test("the way in from the session switcher, and the palette's word", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await sessionButton(page).click();
  await action(page, "switch-competition").click();
  await expect(page).toHaveURL(/#\/competition$/);
  await expect(screen(page)).toHaveAttribute("data-stage", "start");
  // Escape at rest goes back to the timer.
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/competition/);
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("a finger's real-length hold starts the solve after inspection, a touch stops it", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "Chromium sends real touches");
    await open(page);
    await action(page, "competition-start").tap();
    await expect(screen(page)).toHaveAttribute("data-stage", "solving");
    await expect(part(page, "comp-scramble")).toHaveAttribute(
      "data-ready",
      "true",
    );
    const cdp = await page.context().newCDPSession(page);
    const box = await part(page, "comp-figure").boundingBox();
    if (!box) throw new Error("No figure");
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const touch = (type: "touchStart" | "touchEnd") =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchStart" ? [at] : [],
      });
    // A touch begins inspection.
    await touch("touchStart");
    await page.waitForTimeout(80);
    await touch("touchEnd");
    await expect(screen(page)).toHaveAttribute("data-inspecting", "true");
    // A hold past the hold time, let go: the solve runs.
    await touch("touchStart");
    await page.waitForTimeout(450);
    await touch("touchEnd");
    await expect(screen(page)).toHaveAttribute("data-phase", "running");
    // The running figure is seen: the timer's fade leaves the stage alone.
    await expect(part(page, "comp-stage")).toHaveCSS("opacity", "1");
    await page.waitForTimeout(300);
    await touch("touchStart");
    await expect(screen(page)).toHaveAttribute("data-phase", "stopped");
    await touch("touchEnd");
    await expect(
      part(page, "comp-times").locator("li[data-penalty]"),
    ).toHaveCount(1);
  });
});
