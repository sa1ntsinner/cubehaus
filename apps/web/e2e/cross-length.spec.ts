import type { Locator, Page } from "@playwright/test";
import { test as base, expect } from "./fixtures";
import { choose, enableAlgorithms } from "./helpers";

// Cross (DESIGN.md section 14c): after an attempt the person may give the length of their
// own cross, as a count (digits, or the stepper on a phone) or as the moves themselves,
// checked on the cube model. The figures say how often it was within the shortest + 1.
const test = base.extend({
  page: async ({ page }, use) => {
    await enableAlgorithms(page);
    await use(page);
  },
});

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const action = (page: Page, name: string) =>
  page.locator(`[data-action="${name}"]`);
const section = (page: Page) =>
  page.locator('[data-part="tr-task"][data-trainer="cross"]');

const DAY = 24 * 3600 * 1000;

/**
 * The cross trainer's history as the database would give it: a row from before lengths
 * were kept, and rows with a length over the last days and one older than the week.
 */
async function seedHistory(page: Page) {
  await page.evaluate((day) => {
    const now = Date.now();
    const row = (id: string, at: number, scramble: string) => ({
      id,
      setId: "tr-cross",
      caseId: "seven",
      mode: "scramble",
      auf: 0,
      scramble,
      recogMs: 6000,
      execMs: 2500,
      missed: 0,
      grade: "good",
      at,
      split: 0,
    });
    const rows = [
      // Ten days ago: outside the week.
      row("w0", now - 10 * day, "R U F // 7 // 8 // 15 // 14"),
      // Before lengths were kept: no length, left out of the figures.
      row("w1", now - 3 * day, "R U F // 7 // 8 // 15"),
      row("w2", now - 3 * day + 60_000, "R U F // 6 // 7 // 15"),
      row("w3", now - 2 * day, "R U F // 7 // 8 // 15 // 8"),
      row("w4", now - 2 * day + 60_000, "R U F // 6 // 7 // 15 // 9"),
      row("w5", now - day, "R U F // 5 // 6 // 15 // F R D L' B"),
      row("w6", now - day + 60_000, "R U F // 7 // 8 // 15 // 10"),
    ];
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, options) {
      if (
        message.method === "all" &&
        message.args?.[0]?.includes("FROM trainer_attempt") &&
        message.args?.[1]?.[0] === "tr-cross"
      ) {
        queueMicrotask(() =>
          this.dispatchEvent(
            new MessageEvent("message", {
              data: { id: message.id, result: rows },
            }),
          ),
        );
        return;
      }
      send.call(
        this,
        message,
        Array.isArray(options) ? { transfer: options } : options,
      );
    };
  }, DAY);
}

async function openCross(page: Page) {
  await page.evaluate(() => {
    location.hash = "#/trainers/cross/practice";
  });
  await expect(section(page)).toHaveAttribute("data-phase", "ready");
  await expect(
    page.locator('[data-part="screen-layer"][data-moving]'),
  ).toHaveCount(0);
}

/** Space through the three presses, to the person's answer. */
async function toAnswer(page: Page) {
  for (const phase of ["inspect", "execute", "answer"]) {
    await page.keyboard.press("Space");
    await expect(section(page)).toHaveAttribute("data-phase", phase);
  }
}

test.describe("on a desktop", () => {
  test("a count from the digits is kept with the attempt and counted; old attempts are not", async ({
    page,
  }) => {
    await seedHistory(page);
    await openCross(page);
    const progress = part(page, "tr-progress");
    // The week from the seeded rows: 8 over 7, 9 over 6, 5 over 5, 10 over 7 (the
    // ten-day-old one and the two without a length left out): 2 of 4 within +1, +1.75.
    await expect(progress).toContainText("7 days: 50% within +1 · +1.8 moves");
    await expect(progress).not.toContainText("This sitting");

    await page.locator("h1").click();
    await toAnswer(page);
    // Two digits close together make one count; Backspace takes it back.
    await page.keyboard.press("1");
    await page.keyboard.press("2");
    await expect(section(page)).toHaveAttribute("data-own", "12");
    await page.keyboard.press("Backspace");
    await expect(section(page)).not.toHaveAttribute("data-own", /./);
    await page.keyboard.press("8");
    await expect(action(page, "tr-length").locator("output")).toHaveText(
      "8 moves",
    );
    await page.keyboard.press("y");
    await expect(section(page)).toHaveAttribute("data-phase", "revealed");
    await expect(part(page, "tr-verdict")).toContainText(
      /^Solved\. Plan .* s, cross .* s, 8 moves\.$/,
    );
    // The level is 7: one over the shortest.
    await expect(progress).toContainText(
      "This sitting: 100% within +1 · +1.0 moves",
    );
    await expect(progress).toContainText("7 days: 60% within +1 · +1.6 moves");

    // The next one, said without a length: the figures stay as they were.
    await page.keyboard.press("Space");
    await expect(section(page)).toHaveAttribute("data-phase", "ready");
    await toAnswer(page);
    await page.keyboard.press("n");
    await expect(part(page, "tr-verdict")).toHaveText(
      /^Not solved\. Plan .* s, cross .* s\.$/,
    );
    await expect(progress).toContainText(
      "This sitting: 100% within +1 · +1.0 moves",
    );
  });

  test("a length given or changed after Y or N is kept with that attempt", async ({
    page,
  }) => {
    await openCross(page);
    const progress = part(page, "tr-progress");
    await page.locator("h1").click();
    await toAnswer(page);
    await page.keyboard.press("y");
    await expect(section(page)).toHaveAttribute("data-phase", "revealed");
    await expect(part(page, "tr-verdict")).toHaveText(
      /^Solved\. Plan .* s, cross .* s\.$/,
    );
    // The answer given, the length still can be: the stepper stays, and the keys too.
    await expect(action(page, "tr-length")).toBeVisible();
    await page.keyboard.press("8");
    await expect(part(page, "tr-verdict")).toContainText("8 moves.");
    await expect(progress).toContainText(
      "This sitting: 100% within +1 · +1.0 moves",
    );
    // Changed: the same attempt, not a second one.
    await page.waitForTimeout(1600);
    await page.keyboard.press("9");
    await expect(part(page, "tr-verdict")).toContainText("9 moves.");
    await expect(progress).toContainText(
      "This sitting: 0% within +1 · +2.0 moves",
    );
    // Kept: opened again, the week counts the one attempt with its new length.
    await page.reload();
    await openCross(page);
    await expect(progress).toContainText("7 days: 0% within +1 · +2.0 moves");
  });

  test("a timer connected to the app times the cross: its release starts the cross, its stop ends it", async ({
    page,
  }) => {
    await page.goto("/?hardware=sim#/settings/timer");
    await choose(page.getByLabel("Device", { exact: true }), "stackmat");
    await action(page, "settings-close").click();
    await action(page, "hardware-reconnect").click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(
      sheet.getByText("Start and stop the timer once"),
    ).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).click();
    await openCross(page);
    await page.locator("h1").click();
    // Inspection starts with Space; the timer does the rest.
    await page.keyboard.press("Space");
    await expect(section(page)).toHaveAttribute("data-phase", "inspect");
    await page.evaluate(() => {
      const sim = (
        window as Window & {
          cubehausTimerSim?: { stackmatSolve(time: number): void };
        }
      ).cubehausTimerSim;
      if (!sim) throw new Error("Hardware simulator did not start");
      sim.stackmatSolve(1730);
    });
    await expect(section(page)).toHaveAttribute("data-phase", "answer");
    await page.keyboard.press("y");
    // The cross's time is the timer's own.
    await expect(part(page, "tr-verdict")).toContainText("cross 1.73 s");
    // A trainer's attempt is no solve on the timer.
    await page.evaluate(() => {
      location.hash = "#/";
    });
    await expect(page.locator("main[data-phase]")).toBeVisible();
    await expect(page.locator("li[data-solve-id]")).toHaveCount(0);
  });

  test("the cross typed as moves is checked on the model: a wrong one is refused", async ({
    page,
  }) => {
    await openCross(page);
    const shortest = (await section(page).getAttribute(
      "data-test-cross",
    )) as string;
    await page.locator("h1").click();
    await toAnswer(page);
    await page.keyboard.press("m");
    const field = part(page, "tr-field");
    await expect(field).toBeFocused();
    // The shortest cross without its last move: no shorter one makes the cross.
    await field.fill(shortest.split(" ").slice(0, -1).join(" "));
    await page.keyboard.press("Enter");
    await expect(part(page, "tr-said")).toHaveText(
      /of 4 cross edges are in place|four edges are together/,
    );
    await expect(section(page)).not.toHaveAttribute("data-own", /./);
    // Letters typed in the field are moves, not answers.
    await expect(section(page)).toHaveAttribute("data-phase", "answer");
    await field.fill("hello");
    await page.keyboard.press("Enter");
    await expect(part(page, "tr-said")).toHaveText(
      "This is not a sequence of moves.",
    );
    // A turn of the top first: still a cross, one move longer.
    await field.fill(`U U' ${shortest}`);
    await page.keyboard.press("Enter");
    await expect(section(page)).toHaveAttribute(
      "data-own",
      String(shortest.split(" ").length + 2),
    );
    await expect(field).toHaveCount(0);
    // The keys are the answer's again.
    await page.keyboard.press("y");
    await expect(part(page, "tr-verdict")).toContainText(
      `${shortest.split(" ").length + 2} moves.`,
    );
  });

  test("entering nothing keeps the answer as quick as before", async ({
    page,
  }) => {
    await openCross(page);
    await page.locator("h1").click();
    await toAnswer(page);
    await expect(action(page, "tr-solved")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(section(page)).toHaveAttribute("data-phase", "revealed");
    await expect(part(page, "tr-verdict")).toHaveText(
      /^Solved\. Plan .* s, cross .* s\.$/,
    );
    await expect(part(page, "tr-progress")).not.toContainText("within +1");
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  /** A finger on the element for a real press's length, then lifted. */
  async function press(page: Page, target: Locator) {
    const box = await target.boundingBox();
    if (!box) throw new Error("no box");
    const cdp = await page.context().newCDPSession(page);
    const point = {
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
      id: 1,
    };
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point],
    });
    await page.waitForTimeout(110);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await cdp.detach();
  }

  test("the count is set with the stepper, and the moves with the move keys", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "Real touches are Chromium's (CDP)");
    await openCross(page);
    for (const phase of ["inspect", "execute", "answer"]) {
      await press(page, action(page, "tr-primary"));
      await expect(section(page)).toHaveAttribute("data-phase", phase);
    }
    const stepper = action(page, "tr-length");
    await expect(stepper.locator("output")).toHaveText("Moves");
    // From nothing, a step starts at the level's shortest (7), then goes on.
    await press(page, stepper.locator('[data-step="up"]'));
    await press(page, stepper.locator('[data-step="up"]'));
    await expect(stepper.locator("output")).toHaveText("8 moves");
    await expect(section(page)).toHaveAttribute("data-own", "8");
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(wide).toBeLessThanOrEqual(0);

    // The moves on the move keys: R and its prime, then erased.
    await press(page, action(page, "tr-as-moves"));
    await expect(part(page, "tr-pad")).toBeVisible();
    await press(page, page.locator('[data-part="tr-pad"] [data-key="R"]'));
    await press(page, page.locator('[data-part="tr-pad"] [data-key="\'"]'));
    await expect(part(page, "tr-field")).toHaveValue("R'");
    await press(page, page.locator('[data-part="tr-pad"] [data-key="erase"]'));
    await expect(part(page, "tr-field")).toHaveValue("");
    await press(page, action(page, "tr-own-use"));
    await expect(part(page, "tr-said")).toHaveText("Enter your moves first.");
    // The count stays as it was until moves are taken.
    await expect(section(page)).toHaveAttribute("data-own", "8");
    await press(page, action(page, "tr-solved"));
    await expect(section(page)).toHaveAttribute("data-phase", "revealed");
    await expect(part(page, "tr-verdict")).toContainText("8 moves.");
  });
});
