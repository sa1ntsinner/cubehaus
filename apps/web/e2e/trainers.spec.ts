import type { Locator, Page } from "@playwright/test";
import { PLL_BOOK } from "../src/trainers/pll-book";
import { test as base, expect } from "./fixtures";
import {
  arrived,
  choose,
  chooseExercise,
  enableAlgorithms,
  inSetup,
  keyboardSolve,
  letGo,
  openExercise,
  sessionButton,
} from "./helpers";

// The trainers (DESIGN.md section 14c): each one's main way through, with keys on a
// desktop and with fingers on a phone. A test build says the answer in an attribute
// (`data-test-answer`, `data-test-best`), so the test can answer right and wrong on purpose.
const test = base.extend({
  page: async ({ page }, use) => {
    await enableAlgorithms(page);
    await use(page);
  },
});

test("X-cross opens when its saved level cannot be read", async ({ page }) => {
  const errors: string[] = [];
  // WebKit's notice of a layout that settles a frame later is not an error of the app.
  page.on("pageerror", (error) => {
    if (!error.message.startsWith("ResizeObserver loop completed"))
      errors.push(error.message);
  });
  await expect(sessionButton(page)).toBeEnabled();
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, options) {
      if (
        message.method === "all" &&
        message.args?.[1]?.[0] === "trainers.xcross.level"
      ) {
        queueMicrotask(() =>
          this.dispatchEvent(
            new MessageEvent("message", {
              data: {
                id: message.id,
                error: "Could not read the trainer level",
              },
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
  });
  await open(page, "xcross");
  await expect(task(page, "xcross")).toHaveAttribute("data-phase", "ready");
  await expect(part(page, "tr-scramble")).not.toBeEmpty();
  expect(errors).toEqual([]);
});

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const action = (page: Page, name: string) =>
  page.locator(`[data-action="${name}"]`);
const task = (page: Page, trainer: string) =>
  page.locator(`[data-part="tr-task"][data-trainer="${trainer}"]`);

async function open(page: Page, trainer: string, mode = "practice") {
  await page.evaluate((hash) => {
    location.hash = hash;
  }, `#/trainers/${trainer}/${mode}`);
  await expect(page.locator("main[data-part='train']")).toHaveAttribute(
    "data-trainers",
    trainer,
  );
  // Measured at rest: while the screen moves in from the timer the page is wider and its
  // targets a fraction smaller. The trainers used to load for longer than the move lasts.
  await expect(
    page.locator('[data-part="screen-layer"][data-moving]'),
  ).toHaveCount(0);
}

/** PLL and OLL: answers from the whole set (`All`) rather than among look-alikes. */
async function answerFromAll(page: Page, set: "pll" | "oll") {
  await page.locator('[data-action="rec-mode"][data-mode="all"]').click();
  await expect(
    page.locator(`[data-part="tr-task"][data-trainer="${set}"]`),
  ).toHaveAttribute("data-answer", "all");
  // The click gave the button no keys: Space and the letters stay the round's.
  await page.locator('[data-action="rec-mode"][data-mode="all"]').blur();
}

/** Answers a place question as the test build says it is. */
async function place(page: Page, name: string, facing: string, kind: string) {
  const picker = page.locator(`[data-part="tr-picker"][data-kind="${kind}"]`);
  await picker
    .locator(`[data-action="tr-place"][data-place="${name}"]`)
    .click();
  await picker
    .locator(`[data-action="tr-face"][data-face="${facing}"]`)
    .click();
}

/** One line of an exercise's menu, the menu open: a press on it is the choice. */
async function lineOf(page: Page, menu: string, value: string) {
  await action(page, menu).click();
  const line = page.locator(
    `[data-part="choice-list"] [role="option"][data-value="${value}"]`,
  );
  await expect(line).toBeVisible();
  return line;
}

/** Chooses a level and waits for its first scramble. */
async function level(page: Page, id: string) {
  const was = await part(page, "tr-scramble").textContent();
  // A row of plates beside the exercise in a wide window, a menu on a phone.
  const row = page.locator(
    `[role="radio"][data-action="tr-level"][data-level="${id}"]`,
  );
  if (await row.isVisible()) await row.click();
  else await choose(action(page, "tr-level"), id);
  await expect(part(page, "tr-scramble")).not.toHaveText(was as string);
}

type PairAnswer = {
  corner: string;
  cornerFacing: string;
  edge: string;
  edgeFacing: string;
  best: string;
  ask: "corner" | "edge" | "pair" | "best";
};
const pairAnswer = async (section: Locator): Promise<PairAnswer> =>
  JSON.parse((await section.getAttribute("data-test-answer")) as string);

/** The scramble is made on the cube: X-cross's inspection begins, as Cross's does. */
async function inspect(page: Page) {
  const section = task(page, "xcross");
  await expect(section).toHaveAttribute("data-phase", "ready");
  await action(page, "tr-primary").click();
  await expect(section).toHaveAttribute("data-phase", "plan");
}

async function xcrossByEntry(
  page: Page,
  write: (best: string) => Promise<void>,
) {
  const section = task(page, "xcross");
  await expect(section).toHaveAttribute("data-phase", /^(ready|plan)$/);
  await expect(part(page, "tr-scramble")).not.toBeEmpty();
  if ((await section.getAttribute("data-phase")) === "ready")
    await inspect(page);
  const best = (await section.getAttribute("data-test-best")) as string;
  if (!(await part(page, "tr-field").isVisible()))
    await action(page, "tr-enter").click();
  await write(best);
  await action(page, "tr-primary").click();
  await expect(section).toHaveAttribute("data-phase", "revealed");
  await expect(part(page, "tr-verdict")).toContainText(
    String(best.split(" ").length),
  );
  // The cross and each of the four pairs, shortest first.
  const counts = await part(page, "tr-solutions")
    .locator('[data-part="tr-count"]')
    .allTextContents();
  expect(counts).toHaveLength(5);
  expect(counts.map(Number)).toEqual(
    [...counts.map(Number)].sort((a, b) => a - b),
  );
}

test.describe("on a desktop", () => {
  test("Practice is reached from the timer, and Space in an exercise starts no solve under it", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(sessionButton(page)).toBeEnabled();
    await action(page, "trainers").click();
    await expect(page).toHaveURL(/#\/trainers/);
    await expect(page.locator("h1")).toHaveText("Practice");
    await expect(part(page, "practice")).toBeVisible();
    await openExercise(page, "cross-cross");
    // The cross trainer comes first; Space is its own, and the timer under it hears nothing.
    const section = task(page, "cross");
    await expect(section).toHaveAttribute("data-phase", "ready");
    const timer = page.locator("main[data-phase]");
    const phase = await timer.getAttribute("data-phase");
    await letGo(page);
    await page.keyboard.down("Space");
    await page.waitForTimeout(500);
    await expect(timer).toHaveAttribute("data-phase", phase as string);
    await page.keyboard.up("Space");
    await page.waitForTimeout(200);
    await expect(timer).toHaveAttribute("data-phase", phase as string);
    await expect(section).toHaveAttribute("data-phase", "inspect");
    // After going from trainer to trainer, Escape is still the way to the timer.
    await open(page, "pll");
    await open(page, "oll", "guide");
    // A guide is a page over the exercise it was opened from.
    await page.keyboard.press("Escape");
    await expect(task(page, "pll")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(part(page, "practice")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("main[data-part='train']")).toHaveCount(0);
    await expect(page.locator("main[data-phase]")).toBeVisible();
  });

  test("the trainers have their own picture in the timer's row, reached by keys too", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(sessionButton(page)).toBeEnabled();
    const link = action(page, "trainers");
    await expect(link).toHaveAccessibleName("Practice");
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#\/trainers/);
    await expect(part(page, "practice")).toBeVisible();
    await openExercise(page, "cross-cross");
    await expect(task(page, "cross")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(part(page, "practice")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("main[data-part='train']")).toHaveCount(0);
  });

  test("cross: each answer starts from its quickest front, shown by a square; a front fixed in the settings takes the square away", async ({
    page,
  }) => {
    const section = task(page, "cross");
    const reveal = async () => {
      await expect(section).toHaveAttribute("data-phase", "ready");
      await letGo(page);
      for (const phase of ["inspect", "execute", "answer"]) {
        await page.keyboard.press("Space");
        await expect(section).toHaveAttribute("data-phase", phase);
      }
      await page.keyboard.press("y");
      await expect(section).toHaveAttribute("data-phase", "revealed");
    };
    await open(page, "cross");
    // The scramble's own front is green (yellow on top). Rounds until the quickest answer
    // starts from another side.
    let other = false;
    for (let round = 0; round < 12 && !other; round++) {
      await reveal();
      const rows = action(page, "tr-solution");
      const count = await rows.count();
      for (let i = 0; i < count; i++) {
        const square = rows
          .nth(i)
          .locator('[data-part="tr-front"] [role="img"]');
        await expect(square).toHaveAccessibleName(/^\w+ in front$/);
      }
      const first = await rows.first().getAttribute("data-front");
      if (first && first !== "F") {
        other = true;
        const names = { R: "red", B: "blue", L: "orange" } as const;
        await expect(rows.first()).toHaveAccessibleName(
          new RegExp(`^${names[first as keyof typeof names]} in front`),
        );
        // Choosing another row leaves every row where it was.
        const before = await rows.evaluateAll((all) =>
          all.map((row) => row.getBoundingClientRect().top),
        );
        await rows.nth(1).click();
        await expect(rows.nth(1)).toHaveAttribute("aria-pressed", "true");
        expect(
          await rows.evaluateAll((all) =>
            all.map((row) => row.getBoundingClientRect().top),
          ),
        ).toEqual(before);
      } else await page.keyboard.press("Space");
    }
    expect(other).toBe(true);

    // Green in front, always: one front, no square.
    await page.evaluate(() => {
      location.hash = "#/settings/look";
    });
    const front = page.locator("#setting-holdingFront");
    await expect(front).toHaveAttribute("data-value", "any");
    await front.click();
    await page
      .locator('[data-part="choice-list"] [role="option"][data-value="F"]')
      .click();
    await expect(front).toHaveAttribute("data-value", "F");
    await open(page, "cross");
    await reveal();
    await expect(action(page, "tr-solution").first()).toBeVisible();
    await expect(part(page, "tr-front")).toHaveCount(0);
    await expect(action(page, "tr-solution").first()).not.toHaveAttribute(
      "data-front",
    );
  });

  test("the trainers' scramble is coloured as the timer's: a move's kind is its colour", async ({
    page,
  }) => {
    for (const trainer of ["cross", "xcross", "pair"]) {
      await open(page, trainer);
      const moves = part(page, "tr-scramble").locator("[data-move]");
      await expect(moves.first()).toBeVisible();
      const colours = await moves.evaluateAll((all) =>
        Object.fromEntries(
          all.map((move) => [
            move.getAttribute("data-move"),
            getComputedStyle(move).color,
          ]),
        ),
      );
      // A quarter turn back, a half turn and a plain one: three colours.
      expect(new Set(Object.values(colours)).size).toBe(
        Object.keys(colours).length,
      );
      expect(Object.keys(colours)).toEqual(
        expect.arrayContaining(["prime", "double"]),
      );
    }
  });

  test("cross: planned and made with Space, answered with keys, then the shortest crosses play", async ({
    page,
  }) => {
    await open(page, "cross");
    const section = task(page, "cross");
    await expect(section).toHaveAttribute("data-phase", "ready");
    await expect(
      page.locator('[data-action="tr-level"][data-level="seven"]'),
    ).toHaveAttribute("aria-checked", "true");
    const cross = (await section.getAttribute("data-test-cross")) as string;
    expect(cross.split(" ")).toHaveLength(7);
    const scramble = await part(page, "tr-scramble").textContent();

    await letGo(page);
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-phase", "inspect");
    await expect(part(page, "tr-clock")).toHaveText(/^1[0-5]$/);
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-phase", "execute");
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-phase", "answer");
    // Space does not answer for the person.
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-phase", "answer");
    await page.keyboard.press("y");
    await expect(section).toHaveAttribute("data-phase", "revealed");
    await expect(part(page, "tr-verdict")).toContainText("Solved. Plan");
    await expect(action(page, "tr-solution").first()).toBeVisible();
    // The answers: a shortest one among them, none more than two turns longer, and no
    // count or name on a row, only the moves (with the front's square before them).
    const lengths = (
      await part(page, "tr-solutions")
        .locator('[data-part="tr-moves"]')
        .allTextContents()
    ).map((moves) => moves.split(" ").length);
    expect(lengths).toContain(7);
    for (const length of lengths) expect(length).toBeLessThanOrEqual(9);
    await expect(
      part(page, "tr-solutions").locator('[data-part="tr-count"]'),
    ).toHaveCount(0);
    await expect(action(page, "tr-solution").first()).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await action(page, "tr-later").click();
    await expect(part(page, "tr-step")).toHaveText(
      new RegExp(`^1\\s*/\\s*${lengths[0]}$`),
    );
    await expect(part(page, "tr-progress")).toHaveAttribute(
      "data-right",
      "100",
    );

    // The next scramble, and a miss said with N. A button of the player keeps its own
    // Space while it has the focus.
    await letGo(page);
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-phase", "ready");
    await expect(part(page, "tr-scramble")).not.toHaveText(scramble as string);
    for (const phase of ["inspect", "execute", "answer"]) {
      await page.keyboard.press("Space");
      await expect(section).toHaveAttribute("data-phase", phase);
    }
    await page.keyboard.press("n");
    await expect(part(page, "tr-verdict")).toContainText("Not solved.");
    await expect(part(page, "tr-progress")).toHaveAttribute("data-right", "50");

    // A level is kept.
    await level(page, "five");
    expect(
      ((await section.getAttribute("data-test-cross")) as string).split(" ")
        .length,
    ).toBeLessThanOrEqual(5);
    // The level was clicked: Space is the trainer's, not the level word's.
    await expect(section).toHaveAttribute("data-phase", "ready");
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-phase", "inspect");
    await page.reload();
    await expect(
      page.locator('[data-action="tr-level"][data-level="five"]'),
    ).toHaveAttribute("aria-checked", "true");
  });

  test("cross: Space continues after clicking a playback control", async ({
    page,
  }) => {
    await open(page, "cross");
    const section = task(page, "cross");
    await expect(section).toHaveAttribute("data-phase", "ready");

    for (const phase of ["inspect", "execute", "answer"]) {
      await page.keyboard.press("Space");
      await expect(section).toHaveAttribute("data-phase", phase);
    }
    await page.keyboard.press("y");
    await expect(section).toHaveAttribute("data-phase", "revealed");
    const scramble = await part(page, "tr-scramble").textContent();

    await action(page, "tr-later").click();
    await expect(part(page, "tr-step")).toHaveText(/^1\s*\/\s*\d+$/);
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-phase", "ready");
    await expect(part(page, "tr-scramble")).not.toHaveText(scramble ?? "");
  });

  test("cross + pair: answered for the cross and the pair, the xcross shown for each slot", async ({
    page,
  }) => {
    await open(page, "cross");
    const section = task(page, "cross");
    await expect(section).toHaveAttribute("data-phase", "ready");
    await chooseExercise(page, "pair");
    await expect(section).toHaveAttribute("data-mode", "pair");
    await expect(section).toHaveAttribute("data-phase", "ready");
    for (const phase of ["inspect", "execute", "answer"]) {
      await action(page, "tr-primary").click();
      await expect(section).toHaveAttribute("data-phase", phase);
    }
    await expect(action(page, "tr-cross-only")).toBeVisible();
    await page.keyboard.press("c");
    await expect(part(page, "tr-verdict")).toContainText("Cross only.");
    // The crosses, then the four pairs' xcrosses, shortest first.
    await expect(
      page.locator('[data-action="tr-solution"]:not([data-row="cross"])'),
    ).toHaveCount(4);
    const pairs = await page
      .locator(
        '[data-action="tr-solution"]:not([data-row="cross"]) [data-part="tr-count"]',
      )
      .allTextContents();
    expect(pairs.map(Number)).toEqual(
      [...pairs.map(Number)].sort((a, b) => a - b),
    );
    await page
      .locator('[data-action="tr-solution"]:not([data-row="cross"])')
      .first()
      .click();
    await action(page, "tr-later").click();
    await expect(part(page, "tr-step")).toHaveText(/^1\s*\//);
    // The mode is its own line of figures.
    await expect(part(page, "tr-progress")).toHaveAttribute(
      "data-right",
      "100",
    );
    await page.reload();
    await expect(section).toHaveAttribute("data-mode", "pair");
  });

  test("xcross: a typed solution is checked, the answers play on the cube, and the level is kept", async ({
    page,
  }) => {
    await open(page, "xcross");
    const section = task(page, "xcross");
    // The seconds are for looking: they wait until the cube is scrambled.
    await expect(section).toHaveAttribute("data-phase", "ready");
    await page.waitForTimeout(1200);
    await expect(part(page, "tr-clock")).toBeEmpty();
    await inspect(page);
    await expect(part(page, "tr-clock")).toHaveText(/^1[0-5]$/);
    const scramble = await part(page, "tr-scramble").textContent();

    // Not a solution: said, and nothing is written down.
    await action(page, "tr-enter").click();
    await part(page, "tr-field").fill("R U hello");
    await part(page, "tr-field").press("Enter");
    await expect(section).toHaveAttribute("data-phase", "plan");
    await expect(part(page, "tr-said")).not.toBeEmpty();
    await part(page, "tr-field").fill("");

    await xcrossByEntry(page, async (best) => {
      await part(page, "tr-field").fill(best);
    });
    // A row plays on the cube, a step at a time.
    const rows = action(page, "tr-solution");
    await rows.nth(1).click();
    await expect(rows.nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(part(page, "tr-step")).toHaveText(/^0\s*\/\s*\d+$/);
    await action(page, "tr-later").click();
    await expect(part(page, "tr-step")).toHaveText(/^1\s*\/\s*\d+$/);
    await action(page, "tr-earlier").click();
    await expect(part(page, "tr-step")).toHaveText(/^0\s*\/\s*\d+$/);
    await expect(part(page, "tr-progress")).toHaveAttribute(
      "data-right",
      "100",
    );

    await action(page, "tr-next").click();
    await expect(section).toHaveAttribute("data-phase", "ready");
    await expect(part(page, "tr-scramble")).not.toHaveText(scramble as string);
    await inspect(page);

    // Shown without typing: the person says how it went on their own cube.
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "revealed");
    const shown = await part(page, "tr-scramble").textContent();
    await action(page, "tr-missed").click();
    await expect(part(page, "tr-scramble")).not.toHaveText(shown as string);
    await expect(section).toHaveAttribute("data-phase", "ready");

    // The free pair: the best xcross is as short as the cross.
    await level(page, "free");
    await inspect(page);
    await action(page, "tr-primary").click();
    const counts = await part(page, "tr-solutions")
      .locator('[data-part="tr-count"]')
      .allTextContents();
    expect(counts[0]).toBe(counts[1]);
    const free = await part(page, "tr-scramble").textContent();
    await action(page, "tr-worked").click();
    await expect(part(page, "tr-scramble")).not.toHaveText(free as string);
    await inSetup(page, () => choose(action(page, "tr-limit"), "0"));
    // The choice shows at once but is written in the background: a reload at once could
    // end the write (WebKit, 1 run in 3). Opened again, the trainer reads it back from the
    // store behind the write, so the reload comes after it.
    await open(page, "cross");
    await open(page, "xcross");
    await inSetup(page, () =>
      expect(action(page, "tr-limit")).toHaveAttribute("data-value", "0"),
    );
    await page.reload();
    await expect(action(page, "tr-level")).toHaveAttribute(
      "data-value",
      "free",
    );
    await inSetup(page, () =>
      expect(action(page, "tr-limit")).toHaveAttribute("data-value", "0"),
    );
    await inspect(page);
    // No limit: the clock counts the seconds spent up (it showed nothing before 2026-12-08).
    await expect(part(page, "tr-clock")).toHaveAttribute("data-up", "true");
    await expect(part(page, "tr-clock")).toHaveText(/^\d+$/);
    await expect(part(page, "tr-progress")).toHaveAttribute("data-tries", /./);
  });

  test("a trainer's level survives a reload right after it is chosen", async ({
    page,
  }) => {
    await open(page, "xcross");
    await expect(task(page, "xcross")).toHaveAttribute("data-phase", "ready");
    // Hold the database's write until after this document is gone.
    await page.evaluate(() => {
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, options) {
        if (
          message?.method === "batch" &&
          message.args?.[0]?.some(
            (statement: { params?: unknown[] }) =>
              statement.params?.[0] === "trainers.xcross.level",
          )
        )
          return;
        send.call(
          this,
          message,
          Array.isArray(options) ? { transfer: options } : options,
        );
      };
    });
    const free = await lineOf(page, "tr-level", "free");
    await Promise.all([
      page.waitForEvent("load"),
      free.evaluate((line: HTMLElement) => {
        line.click();
        location.reload();
      }),
    ]);
    await expect(action(page, "tr-level")).toHaveAttribute(
      "data-value",
      "free",
    );
  });

  test("xcross: a typed solution that misses the cross says how far it got", async ({
    page,
  }) => {
    await open(page, "xcross");
    const section = task(page, "xcross");
    await inspect(page);
    const best = (
      (await section.getAttribute("data-test-best")) as string
    ).split(" ");
    await action(page, "tr-enter").click();
    // The shortest answer without its last turn: no shorter one makes the cross.
    await part(page, "tr-field").fill(best.slice(0, -1).join(" "));
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "revealed");
    await expect(part(page, "tr-verdict")).toContainText(
      /of 4 cross edges are in place|four edges are together|^Cross/,
    );
  });

  test("xcross, Worth it?: an x-cross or the cross and a pair, said in 8 seconds", async ({
    page,
  }) => {
    await open(page, "xcross");
    const section = task(page, "xcross");
    await expect(section).toHaveAttribute("data-phase", "ready");
    await level(page, "worth");
    await inspect(page);
    await expect(part(page, "tr-clock")).toHaveText(/^[0-8]$/);
    await expect(action(page, "tr-limit")).toHaveCount(0);
    await expect(action(page, "tr-primary")).toHaveCount(0);
    const pays = (await section.getAttribute("data-test-worth")) === "true";
    await page
      .locator(
        `[data-action="tr-worth"][data-value="${pays ? "xcross" : "plus"}"]`,
      )
      .click();
    await expect(part(page, "tr-said").first()).toContainText("Right.");
    // Then the plan goes on as on any level, and the answer is what was kept.
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "revealed");
    await expect(action(page, "tr-worked")).toHaveCount(0);
    await expect(part(page, "tr-progress")).toHaveAttribute(
      "data-right",
      "100",
    );
    const shown = await part(page, "tr-scramble").textContent();
    await action(page, "tr-next").click();
    await expect(part(page, "tr-scramble")).not.toHaveText(shown as string);
    await inspect(page);
    const next = (await section.getAttribute("data-test-worth")) === "true";
    await page
      .locator(
        `[data-action="tr-worth"][data-value="${next ? "plus" : "xcross"}"]`,
      )
      .click();
    await expect(part(page, "tr-said").first()).toContainText("Wrong.");
    await expect(part(page, "tr-progress")).toHaveAttribute("data-right", "50");
  });

  test("xcross, Worth it? from the keys: X or C answers, the keys are named, Space goes on", async ({
    page,
  }) => {
    await open(page, "xcross");
    const section = task(page, "xcross");
    await level(page, "worth");
    // Its letters answer once the question is asked.
    await expect(part(page, "tr-keys")).toHaveCount(0);
    await letGo(page);
    await page.keyboard.press("Space");
    await expect(part(page, "tr-keys")).toHaveText(
      "X for X-cross, C for cross + 1",
    );
    await letGo(page);
    const pays = (await section.getAttribute("data-test-worth")) === "true";
    await page.keyboard.press(pays ? "x" : "c");
    await expect(part(page, "tr-said").first()).toContainText("Right.");
    await expect(part(page, "tr-keys")).toHaveCount(0);
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-phase", "revealed");
    const shown = await part(page, "tr-scramble").textContent();
    await page.keyboard.press("Space");
    await expect(part(page, "tr-scramble")).not.toHaveText(shown as string);
    await page.keyboard.press("Space");
    const next = (await section.getAttribute("data-test-worth")) === "true";
    await page.keyboard.press(next ? "c" : "x");
    await expect(part(page, "tr-said").first()).toContainText("Wrong.");
  });

  test("xcross, Worth it?: Space after Space gives no answer", async ({
    page,
  }) => {
    await open(page, "xcross");
    const section = task(page, "xcross");
    await level(page, "worth");
    await expect(section).toHaveAttribute("data-phase", "ready");
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-phase", "plan");
    // The page itself puts the focus on the first answer: no letting go here.
    await expect(action(page, "tr-worth").first()).toBeFocused();
    await page.keyboard.press("Space");
    await page.keyboard.press("Space");
    await page.waitForTimeout(300);
    await expect(action(page, "tr-worth")).toHaveCount(2);
    await expect(part(page, "tr-keys")).toHaveCount(1);
    // Nothing was stored either: opened again, there is nothing to count.
    await open(page, "cross");
    await open(page, "xcross");
    await expect(section).toHaveAttribute("data-phase", "ready");
    await expect(part(page, "tr-task")).not.toContainText("% right");
    // A letter answers still.
    await page.keyboard.press("Space");
    await expect(action(page, "tr-worth").first()).toBeFocused();
    await page.keyboard.press("x");
    await expect(part(page, "tr-progress")).toHaveAttribute("data-tries", "1");
  });

  for (const [trainer, how] of [
    ["cross", "Space"],
    ["xcross", "a press"],
    ["pair", "the network's return"],
  ] as const)
    test(`${trainer} without a scramble asks again by ${how}`, async ({
      page,
    }) => {
      const worker = "**/assets/plan-worker-*.js";
      await page.route(worker, (route) => route.abort());
      await open(page, trainer);
      const again = page.locator('[data-action="scramble-again"]');
      await expect(again).toBeVisible();
      await page.unroute(worker);
      if (how === "Space") await page.keyboard.press("Space");
      else if (how === "a press") await again.click();
      else await page.evaluate(() => dispatchEvent(new Event("online")));
      await expect(
        page.locator(
          'main[data-trainers] [data-part="tr-task"]:not([data-phase="loading"], [data-phase="failed"])',
        ),
      ).toBeVisible({ timeout: 15_000 });
    });

  test("xcross reports a worker load failure and works after returning from the guide", async ({
    page,
  }) => {
    const worker = "**/assets/plan-worker-*.js";
    await page.route(worker, (route) => route.abort());
    await open(page, "xcross");
    await expect(part(page, "tr-note")).toHaveText(
      "Could not make a scramble. Try again",
    );
    // A screen reader hears it too.
    await expect(part(page, "tr-note")).toHaveRole("alert");
    await open(page, "xcross", "guide");
    await expect(part(page, "tr-guide")).toBeVisible();
    await page.unroute(worker);
    await open(page, "xcross");
    await expect(task(page, "xcross")).toHaveAttribute("data-phase", "ready");
  });

  for (const [trainer, level] of [
    ["xcross", "free"],
    ["pair", "pair"],
  ] as const) {
    test(`${trainer} drops the old question as soon as its level changes`, async ({
      page,
    }) => {
      await open(page, trainer);
      await expect(task(page, trainer)).toHaveAttribute(
        "data-phase",
        trainer === "xcross" ? "ready" : "plan",
      );
      const line = await lineOf(page, "tr-level", level);
      const stale = await line.evaluate(
        (choice, level) =>
          new Promise<boolean>((resolve) => {
            const button = document.querySelector(
              '[data-action="tr-level"]',
            ) as HTMLElement;
            const screen = button.closest("main") as HTMLElement;
            // What is seen: the old scramble keeps its place unseen while the next
            // task loads, so the screen under it does not move.
            const scramble = () => {
              const line = screen.querySelector<HTMLElement>(
                '[data-part="tr-scramble"]',
              );
              // biome-ignore lint/performance/useDomNodeTextContent: the words a person sees, the unseen old scramble left out.
              return line?.innerText;
            };
            const old = scramble();
            const observer = new MutationObserver(() => {
              if (button.dataset.value !== level && scramble() === old) return;
              observer.disconnect();
              resolve(scramble() === old);
            });
            observer.observe(screen, {
              attributes: true,
              childList: true,
              subtree: true,
            });
            (choice as HTMLElement).click();
          }),
        level,
      );
      expect(stale).toBe(false);
      await expect(task(page, trainer)).toHaveAttribute(
        "data-phase",
        trainer === "xcross" ? "ready" : "plan",
      );
    });
  }

  test("first pair: ← and → walk the scrambles, as in Slow turning", async ({
    page,
  }) => {
    await open(page, "pair");
    const section = task(page, "pair");
    await expect(section).toHaveAttribute("data-phase", "plan");
    const scramble = part(page, "tr-scramble");
    const first = (await scramble.textContent()) as string;
    // Nothing before the first: ← leaves it.
    await page.keyboard.press("ArrowLeft");
    await expect(scramble).toHaveText(first);
    await page.keyboard.press("ArrowRight");
    await expect(scramble).not.toHaveText(first);
    await expect(section).toHaveAttribute("data-phase", "plan");
    const second = (await scramble.textContent()) as string;
    await page.keyboard.press("ArrowLeft");
    await expect(scramble).toHaveText(first);
    // → comes back to the one already drawn, not a new one.
    await page.keyboard.press("ArrowRight");
    await expect(scramble).toHaveText(second);
    // The level's menu keeps its own arrows.
    await action(page, "tr-level").focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(action(page, "tr-level")).toHaveAttribute(
      "data-value",
      "pair",
    );
  });

  test("first pair: a place and its orientation are checked against the cube, then the cross plays", async ({
    page,
  }) => {
    await open(page, "pair");
    const section = task(page, "pair");
    await expect(section).toHaveAttribute("data-phase", "plan");
    await expect(section).toHaveAttribute("data-level", "piece");
    // Nothing chosen: asked to choose.
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "plan");
    let answer = await pairAnswer(section);
    if (answer.ask === "corner")
      await place(page, answer.corner, answer.cornerFacing, "corner");
    else await place(page, answer.edge, answer.edgeFacing, "edge");
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "revealed");
    await expect(part(page, "tr-progress")).toHaveAttribute(
      "data-right",
      "100",
    );
    await expect(action(page, "tr-play")).toBeVisible();

    // The pair: the corner right, the edge in the right place turned the other way.
    await level(page, "pair");
    await expect(section).toHaveAttribute("data-level", "pair");
    answer = await pairAnswer(section);
    await place(page, answer.corner, answer.cornerFacing, "corner");
    const other = [...answer.edge].find(
      (face) => face !== answer.edgeFacing,
    ) as string;
    await place(page, answer.edge, other, "edge");
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "revealed");
    await expect(part(page, "tr-verdict")).toContainText(answer.edge);

    // The best pair: the one the solver finds quickest.
    await level(page, "best");
    await expect(section).toHaveAttribute("data-level", "best");
    answer = await pairAnswer(section);
    await page
      .locator(`[data-action="tr-pair"][data-slot="${answer.best}"]`)
      .click();
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "revealed");
    await expect(
      page.locator(`[data-action="tr-pair"][data-slot="${answer.best}"]`),
    ).toHaveAttribute("data-right", "");

    // After the cross: a look for a moment, then the cube is hidden.
    await level(page, "after");
    await expect(section).toHaveAttribute("data-level", "after");
    await expect(part(page, "tr-hidden")).toBeVisible();
    await choose(action(page, "tr-look"), "2");
    await action(page, "tr-primary").click();
    await expect(part(page, "tr-hidden")).toHaveCount(0);
    await expect(part(page, "tr-hidden")).toBeVisible({ timeout: 5000 });
    answer = await pairAnswer(section);
    await page
      .locator(`[data-action="tr-pair"][data-slot="${answer.best}"]`)
      .click();
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "revealed");
  });

  test("first pair: Space and Enter check and go on after the answer is clicked", async ({
    page,
  }) => {
    await open(page, "pair");
    const section = task(page, "pair");
    await expect(section).toHaveAttribute("data-phase", "plan");
    const answer = await pairAnswer(section);
    if (answer.ask === "corner")
      await place(page, answer.corner, answer.cornerFacing, "corner");
    else await place(page, answer.edge, answer.edgeFacing, "edge");
    const scramble = await part(page, "tr-scramble").textContent();
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-phase", "revealed");
    await page.keyboard.press("Enter");
    await expect(section).toHaveAttribute("data-phase", "plan");
    await expect(part(page, "tr-scramble")).not.toHaveText(scramble ?? "");
  });

  test("first pair: an own cross is taken when it solves the cross", async ({
    page,
  }) => {
    await open(page, "pair");
    const section = task(page, "pair");
    await expect(section).toHaveAttribute("data-phase", "plan");
    const shortest = await part(page, "tr-cross")
      .locator('[data-part="tr-moves"]')
      .textContent();
    await action(page, "tr-own").click();
    await part(page, "tr-field").fill("R U R'");
    await action(page, "tr-own-use").click();
    await expect(part(page, "tr-said")).not.toBeEmpty();
    // The shortest cross with a turn of the top and back before it: still a cross.
    await part(page, "tr-field").fill(`U U' ${shortest}`);
    await action(page, "tr-own-use").click();
    await expect(
      part(page, "tr-cross").locator('[data-part="tr-moves"]'),
    ).toHaveText(`U U' ${shortest}`);
  });

  test("leaving First Pair while checking an own cross leaves no page error", async ({
    page,
  }) => {
    const errors: string[] = [];
    // The engine's note that a size changed again inside its own callback is put off a
    // frame and loses nothing (monkey.spec.ts): it is not the page's error.
    page.on("pageerror", (error) => {
      if (!error.message.startsWith("ResizeObserver loop completed"))
        errors.push(error.message);
    });
    await open(page, "pair");
    const shortest = part(page, "tr-cross").locator('[data-part="tr-moves"]');
    await expect(shortest).not.toBeEmpty();
    const cross = await shortest.textContent();
    await page.evaluate(() => {
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, options) {
        if (message.type === "pairs") {
          document.documentElement.dataset.heldPair = "";
          return;
        }
        send.call(
          this,
          message,
          Array.isArray(options) ? { transfer: options } : options,
        );
      };
    });
    await action(page, "tr-own").click();
    await part(page, "tr-field").fill(`U U' ${cross}`);
    await action(page, "tr-own-use").click();
    await expect(page.locator("html")).toHaveAttribute("data-held-pair", "");
    await open(page, "pair", "guide");
    await expect(part(page, "tr-guide")).toBeVisible();
    await open(page, "pair");
    await expect(task(page, "pair")).toHaveAttribute("data-phase", "plan");
    expect(errors).toEqual([]);
  });

  test("two checks of the same first pair log one attempt", async ({
    page,
  }) => {
    await open(page, "pair");
    await expect(task(page, "pair")).toHaveAttribute("data-phase", "plan");
    await level(page, "best");
    await action(page, "tr-pair").first().click();
    await action(page, "tr-primary").evaluate((check) => {
      (check as HTMLButtonElement).click();
      (check as HTMLButtonElement).click();
    });
    await expect(part(page, "tr-progress")).toHaveAttribute("data-tries", "1");
  });

  test("two answers to the same X-cross log one attempt", async ({ page }) => {
    await open(page, "xcross");
    await inspect(page);
    await action(page, "tr-primary").click();
    await action(page, "tr-worked").evaluate((worked) => {
      (worked as HTMLButtonElement).click();
      (worked as HTMLButtonElement).click();
    });
    await expect(part(page, "tr-progress")).toHaveAttribute("data-tries", "1");
  });

  test("xcross keeps a new attempt when history arrives after the answer", async ({
    page,
  }) => {
    await page.evaluate(() => {
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, options) {
        if (
          message.method === "all" &&
          message.args?.[0]?.includes("FROM trainer_attempt") &&
          message.args?.[1]?.[0] === "tr-xcross"
        ) {
          Object.assign(window, {
            loadTrainerHistory: () =>
              this.dispatchEvent(
                new MessageEvent("message", {
                  data: {
                    id: message.id,
                    result: [
                      {
                        id: "old-xcross",
                        setId: "tr-xcross",
                        caseId: "plus1",
                        mode: "scramble",
                        auf: 0,
                        scramble: null,
                        recogMs: 2000,
                        execMs: 0,
                        missed: 1,
                        grade: "again",
                        at: 1,
                        split: 0,
                      },
                    ],
                  },
                }),
              ),
          });
          return;
        }
        send.call(
          this,
          message,
          Array.isArray(options) ? { transfer: options } : options,
        );
      };
    });
    await open(page, "xcross");
    await xcrossByEntry(page, (best) => part(page, "tr-field").fill(best));
    await expect(part(page, "tr-progress")).toHaveAttribute("data-tries", "1");
    await page.evaluate(() => {
      (
        window as unknown as { loadTrainerHistory(): void }
      ).loadTrainerHistory();
    });
    await expect(part(page, "tr-progress")).toHaveAttribute("data-tries", "2");
  });

  test("PLL at one look: typed by name, a wrong answer is explained and leads to the case", async ({
    page,
  }) => {
    await open(page, "pll");
    await answerFromAll(page, "pll");
    const section = task(page, "pll");
    await expect(section).toHaveAttribute("data-phase", "ask");
    await expect(action(page, "tr-answer")).toHaveCount(21);
    await expect(part(page, "side-view")).toHaveAttribute("role", "img");
    // The picture's name for a screen reader does not say the case.
    const name = (await part(page, "side-view").getAttribute(
      "aria-label",
    )) as string;
    const right = (await section.getAttribute("data-test-answer")) as string;
    expect(name.length).toBeGreaterThan(3);
    expect(name).not.toContain(right);

    await page.keyboard.type(right);
    await expect(part(page, "tr-time")).toContainText(right);
    // The next one comes by itself.
    await expect(section).toHaveAttribute("data-phase", "ask", {
      timeout: 5000,
    });

    const now = (await section.getAttribute("data-test-answer")) as string;
    const wrong = now === "T" ? "Y" : "T";
    // Where the answers stand on the page, whatever is scrolled.
    const stand = () =>
      part(page, "tr-tiles").evaluate((tiles) => {
        const { top, left, width } = tiles.getBoundingClientRect();
        return [Math.round(top + scrollY), Math.round(left), Math.round(width)];
      });
    const box = await stand();
    await page
      .locator(`[data-action="tr-answer"][data-case="${wrong}"]`)
      .click();
    await expect(section).toHaveAttribute("data-phase", "wrong");
    await expect(part(page, "tr-verdict")).toContainText(now);
    await expect(part(page, "tr-verdict")).toContainText(wrong);
    expect(await part(page, "tr-facts").locator("li").count()).toBeGreaterThan(
      1,
    );
    await expect(part(page, "tr-whole")).toBeVisible();
    // Nothing under the picture moved.
    expect(await stand()).toEqual(box);
    // Two answers say nothing yet of the times.
    await expect(part(page, "tr-board-cases")).toHaveCount(0);

    await action(page, "tr-open-case").click();
    await expect(page).toHaveURL(/#\/train\/pll\/learn/);
    await expect(part(page, "train-case").locator("h2")).toHaveText(now);
    await action(page, "train-close").click();
    await expect(section).toHaveAttribute("data-phase", "wrong");
    await expect(part(page, "tr-verdict")).toContainText(now);
    await expect(part(page, "tr-verdict")).toContainText(wrong);
    await action(page, "tr-open-case").click();
    await expect(part(page, "train-case").locator("h2")).toHaveText(now);
    await page.goBack();
    await expect(section).toHaveAttribute("data-phase", "wrong");
    await action(page, "tr-next").click();
    await expect(section).toHaveAttribute("data-phase", "ask");
  });

  test("OLL at one look: by number, within a group", async ({ page }) => {
    // The full set starts at OLL 22 for this seed, which is also in the cross group.
    await page.goto("/?test-seed=49#/trainers/oll/practice");
    await answerFromAll(page, "oll");
    // From the start of the seed's draws, as before there were look-alikes.
    await page.reload();
    const section = task(page, "oll");
    await expect(section).toHaveAttribute("data-phase", "ask");
    await expect(section).toHaveAttribute("data-test-answer", "OLL 22");
    await expect(action(page, "tr-answer")).toHaveCount(57);
    const line = await lineOf(page, "tr-group", "cross");
    const first = await line.evaluate(
      (choice) =>
        new Promise<string | null | undefined>((resolve) => {
          const cross = document.querySelector(
            '[data-action="tr-group"]',
          ) as HTMLElement;
          const observer = new MutationObserver(() => {
            if (cross.dataset.value !== "cross") return;
            observer.disconnect();
            resolve(
              document
                .querySelector('[data-part="tr-task"]')
                ?.getAttribute("data-test-answer"),
            );
          });
          observer.observe(cross, { attributes: true });
          (choice as HTMLElement).click();
        }),
    );
    expect(first).not.toBe("OLL 22");
    await expect(action(page, "tr-answer")).toHaveCount(7);
    await expect(section).toHaveAttribute("data-test-answer", "OLL 26");
    const right = "OLL 26";
    await page.keyboard.type(right.replace("OLL ", ""));
    await expect(section).toHaveAttribute("data-phase", "ask");
    await page.keyboard.press("Enter");
    await expect(part(page, "tr-time")).toContainText(right);
    await expect(section).toHaveAttribute("data-phase", "ask", {
      timeout: 5000,
    });
    await page.reload();
    await expect(action(page, "tr-answer")).toHaveCount(7);
    await expect(part(page, "tr-progress")).toHaveAttribute(
      "data-right",
      "100",
    );
  });

  test("OLL discards a partial number when the group changes", async ({
    page,
  }) => {
    await open(page, "oll");
    await answerFromAll(page, "oll");
    const section = task(page, "oll");
    await expect(section).toHaveAttribute("data-phase", "ask");
    await page.keyboard.type("2");
    await choose(action(page, "tr-group"), "cross");
    await expect(action(page, "tr-answer")).toHaveCount(7);
    // OLL 21 is in this group. A stray 1 must not complete the previous answer.
    await page.keyboard.type("1");
    await page.keyboard.press("Enter");
    await expect(section).toHaveAttribute("data-phase", "ask");
    await expect(part(page, "tr-progress")).toBeEmpty();
  });

  test("a second answer before the screen redraws does not count", async ({
    page,
  }) => {
    await open(page, "pll");
    await answerFromAll(page, "pll");
    const section = task(page, "pll");
    await expect(section).toHaveAttribute("data-phase", "ask");
    await section.evaluate((section) => {
      const tiles = Array.from(
        section.querySelectorAll<HTMLButtonElement>(
          '[data-action="tr-answer"]',
        ),
      );
      const right = section.getAttribute("data-test-answer");
      tiles.find((tile) => tile.dataset.case !== right)?.click();
      tiles.find((tile) => tile.dataset.case === right)?.click();
    });
    await expect(section).toHaveAttribute("data-phase", "wrong");
    await expect(part(page, "tr-progress")).toHaveAttribute("data-right", "0");
  });

  for (const [set, count] of [
    ["pll", 21],
    ["oll", 57],
  ] as const)
    test(`${set.toUpperCase()} answers are one grid, one Tab stop, walked by the arrows`, async ({
      page,
    }) => {
      await open(page, set);
      await answerFromAll(page, set);
      await expect(task(page, set)).toHaveAttribute("data-phase", "ask");
      const grid = page.getByRole("grid");
      await expect(grid).toHaveAccessibleName(/./);
      const cells = grid.getByRole("gridcell");
      await expect(cells).toHaveCount(count);
      const columns = await part(page, "tr-tiles").evaluate(
        (tiles) =>
          getComputedStyle(tiles).gridTemplateColumns.split(" ").length,
      );
      // The rows a screen reader counts are the rows on the screen.
      await expect(grid.getByRole("row")).toHaveCount(
        Math.ceil(count / columns),
      );
      await expect(
        grid.getByRole("row").first().getByRole("gridcell"),
      ).toHaveCount(columns);
      const tiles = action(page, "tr-answer");
      await expect(
        page.locator('[data-action="tr-answer"][tabindex="0"]'),
      ).toHaveCount(1);
      const at = () =>
        page.evaluate(() =>
          Array.from(
            document.querySelectorAll('[data-action="tr-answer"]'),
          ).indexOf(document.activeElement as Element),
        );
      // Tab comes in on the first answer, the arrows walk, Tab goes on past the grid.
      await tiles.first().focus();
      await page.keyboard.press("ArrowRight");
      expect(await at()).toBe(1);
      await page.keyboard.press("ArrowDown");
      expect(await at()).toBe(1 + columns);
      await page.keyboard.press("ArrowLeft");
      expect(await at()).toBe(columns);
      await page.keyboard.press("End");
      expect(await at()).toBe(2 * columns - 1);
      await page.keyboard.press("Home");
      expect(await at()).toBe(columns);
      await page.keyboard.press("ArrowUp");
      expect(await at()).toBe(0);
      await page.keyboard.press("Control+End");
      expect(await at()).toBe(count - 1);
      await page.keyboard.press("Control+Home");
      expect(await at()).toBe(0);
      await expect(task(page, set)).toHaveAttribute("data-phase", "ask");
      // The walked-to answer keeps the one stop.
      await page.keyboard.press("ArrowRight");
      await expect(tiles.nth(1)).toHaveAttribute("tabindex", "0");
      await expect(
        page.locator('[data-action="tr-answer"][tabindex="0"]'),
      ).toHaveCount(1);
      await page.keyboard.press("Tab");
      expect(await at()).toBe(-1);
      await page.keyboard.press("Shift+Tab");
      expect(await at()).toBe(1);
    });

  /** The digit that picks a case among the look-alikes on show. */
  const digit = async (page: Page, label: string) =>
    (await page
      .locator(`[data-action="rec-pick"][data-case="${label}"]`)
      .getAttribute("data-key")) as string;
  const answerOf = async (page: Page, set: string) =>
    (await task(page, set).getAttribute("data-test-answer")) as string;
  const pickLabels = (page: Page) =>
    page
      .locator('[data-action="rec-pick"]')
      .evaluateAll((all) =>
        all.map((each) => (each as HTMLElement).dataset.case),
      );

  for (const set of ["pll", "oll"] as const)
    test(`${set.toUpperCase()} among look-alikes: a digit answers, a right one goes on by itself, a wrong one shows the difference and goes on by a key`, async ({
      page,
    }) => {
      await open(page, set);
      const section = task(page, set);
      await expect(section).toHaveAttribute("data-phase", "ask");
      await expect(section).toHaveAttribute("data-answer", "near");
      const count = await action(page, "rec-pick").count();
      expect(count).toBeGreaterThanOrEqual(2);
      expect(count).toBeLessThanOrEqual(9);
      const right = await answerOf(page, set);
      await page.keyboard.press(await digit(page, right));
      await expect(part(page, "tr-time")).toContainText(right);
      await expect(
        page.locator(`[data-action="rec-pick"][data-right]`),
      ).toHaveAttribute("data-case", right);
      await expect(section).toHaveAttribute("data-phase", "ask", {
        timeout: 5000,
      });

      const now = await answerOf(page, set);
      const wrong = (await pickLabels(page)).find((label) => label !== now);
      await page.keyboard.press(await digit(page, wrong as string));
      await expect(section).toHaveAttribute("data-phase", "wrong");
      await expect(part(page, "tr-verdict")).toContainText(now);
      await expect(part(page, "tr-verdict")).toContainText(wrong as string);
      // The right plate and the chosen one stand; only the stickers that differ stay bright.
      const rightPlate = page.locator('[data-action="rec-pick"][data-right]');
      const chosenPlate = page.locator('[data-action="rec-pick"][data-wrong]');
      await expect(rightPlate).toHaveAttribute("data-case", now);
      await expect(chosenPlate).toHaveAttribute("data-case", wrong as string);
      const marked = await chosenPlate.locator("[data-marked]").count();
      expect(marked).toBeGreaterThan(0);
      expect(marked).toBeLessThan(21);
      await expect(rightPlate.locator("[data-marked]")).toHaveCount(marked);
      // It stays until a key: a pause does not move on.
      await page.waitForTimeout(800);
      await expect(section).toHaveAttribute("data-phase", "wrong");
      await page.keyboard.press("Space");
      await expect(section).toHaveAttribute("data-phase", "ask");
      // The case picked is remembered with the miss.
      await expect(part(page, "tr-progress")).toHaveAttribute(
        "data-right",
        "50",
      );
    });

  test("look-alikes: Space and the digits act on the round after a click", async ({
    page,
  }) => {
    await open(page, "oll");
    const section = task(page, "oll");
    await expect(section).toHaveAttribute("data-phase", "ask");
    // A pointer presses the choice of answers: Space and digits are still the round's.
    await page.locator('[data-action="rec-mode"][data-mode="near"]').click();
    const now = await answerOf(page, "oll");
    const wrong = (await pickLabels(page)).find((label) => label !== now);
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-phase", "ask");
    await expect(section).toHaveAttribute("data-answer", "near");
    // A wrong plate clicked with the mouse, then Space goes on.
    await page
      .locator(`[data-action="rec-pick"][data-case="${wrong}"]`)
      .click();
    await expect(section).toHaveAttribute("data-phase", "wrong");
    await page.waitForTimeout(400);
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-phase", "ask");
    // The clicked plate keeps no Enter: the next digit still answers.
    await page.keyboard.press("Enter");
    await expect(section).toHaveAttribute("data-phase", "ask");
    const next = await answerOf(page, "oll");
    await page.keyboard.press(await digit(page, next));
    await expect(part(page, "tr-time")).toContainText(next);
  });

  test("PLL groups: picked with keys, only the group's views and cases, a wrong answer shows the way through the tree, figures apart from All", async ({
    page,
  }) => {
    await open(page, "pll");
    const section = task(page, "pll");
    await expect(section).toHaveAttribute("data-phase", "ask");
    await expect(section).toHaveAttribute("data-group", "all");
    // The menu with keys alone: All, then the eleven shapes as the lesson has them.
    const menu = action(page, "tr-pll-group");
    await menu.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(section).toHaveAttribute("data-group", "diag-plain");
    await expect(section).toHaveAttribute("data-phase", "ask");
    // The group's cases in the set's order, the same every time; no choice of answers.
    expect(await pickLabels(page)).toEqual(["E", "V", "Y"]);
    await expect(action(page, "rec-mode")).toHaveCount(0);
    const right = await answerOf(page, "pll");
    await page.keyboard.press(await digit(page, right));
    await expect(part(page, "tr-time")).toContainText(right);
    await expect(section).toHaveAttribute("data-phase", "ask", {
      timeout: 5000,
    });
    expect(await pickLabels(page)).toEqual(["E", "V", "Y"]);

    const now = await answerOf(page, "pll");
    const wrong = (await pickLabels(page)).find((label) => label !== now);
    await page.keyboard.press(await digit(page, wrong as string));
    await expect(section).toHaveAttribute("data-phase", "wrong");
    const path = part(page, "tr-path");
    await expect(path.locator('[data-part="tr-path-step"]').first()).toHaveText(
      "Do the corners match on each side? on neither, the far corners differ",
    );
    await expect(path.locator('[data-part="tr-path-step"]').nth(1)).toHaveText(
      "How many blocks? none",
    );
    await expect(part(page, "tr-path-leaf")).toHaveText(now);
    await page.waitForTimeout(400);
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-phase", "ask");
    await expect(part(page, "tr-path")).toHaveCount(0);
    await expect(part(page, "tr-progress")).toHaveAttribute("data-right", "50");

    // Kept over a reload; All has its own figures, which these answers are not in.
    await page.reload();
    await expect(section).toHaveAttribute("data-group", "diag-plain");
    await action(page, "tr-pll-group").click();
    await page.locator('[role="option"][data-value="all"]').click();
    await expect(section).toHaveAttribute("data-group", "all");
    await expect(action(page, "rec-mode").first()).toBeVisible();
    await expect(part(page, "tr-progress")).toBeEmpty();
  });

  test("Cross by address: a link opens the cross with its pair, the address follows the choice", async ({
    page,
  }) => {
    const base = "#/trainers/cross/practice";
    const hash = () => page.evaluate(() => location.hash);
    await page.goto(`/${base}/pair`);
    const section = task(page, "cross");
    await expect(section).toHaveAttribute("data-mode", "pair", {
      timeout: 30_000,
    });
    expect(await hash()).toBe(`${base}/pair`);
    // The address changes what is trained.
    await chooseExercise(page, "cross");
    await expect(section).toHaveAttribute("data-mode", "cross", {
      timeout: 30_000,
    });
    await expect.poll(hash).toBe(base);
    await chooseExercise(page, "pair");
    await expect.poll(hash).toBe(`${base}/pair`);
    // The address without it, as before: what was trained last, and it is named.
    await page.goto("/#/");
    await page.goto(`/${base}`);
    await expect(section).toHaveAttribute("data-mode", "pair", {
      timeout: 30_000,
    });
    await expect.poll(hash).toBe(`${base}/pair`);
    // The cross alone by name, and a word there is none of.
    await page.evaluate((to) => {
      location.hash = to;
    }, `${base}/cross`);
    await expect(section).toHaveAttribute("data-mode", "cross", {
      timeout: 30_000,
    });
    await expect.poll(hash).toBe(base);
    await page.evaluate((to) => {
      location.hash = to;
    }, `${base}/nonsense`);
    await expect.poll(hash).toBe(base);
    // Another trainer's tab is not held back.
    await page.evaluate(() => {
      location.hash = "#/trainers/xcross/practice";
    });
    await expect.poll(hash).toBe("#/trainers/xcross/practice");
  });

  test("PLL groups by address: a link opens its group, the address follows the choice, an unknown group is All", async ({
    page,
  }) => {
    const base = "#/trainers/pll/practice/recognise";
    const hash = () => page.evaluate(() => location.hash);
    await page.goto(`/${base}/epll`);
    const section = task(page, "pll");
    await expect(section).toHaveAttribute("data-phase", "ask");
    await expect(section).toHaveAttribute("data-group", "epll");
    expect(await pickLabels(page)).toEqual(["H", "Ua", "Ub", "Z"]);
    expect(await hash()).toBe(`${base}/epll`);

    // Another group from the menu: the address names it, with no new step back.
    const steps = await page.evaluate(() => history.length);
    await action(page, "tr-pll-group").click();
    await page.locator('[role="option"][data-value="diag-plain"]').click();
    await expect(section).toHaveAttribute("data-group", "diag-plain");
    await expect.poll(hash).toBe(`${base}/diag-plain`);
    expect(await page.evaluate(() => history.length)).toBe(steps);
    await page.reload();
    await expect(section).toHaveAttribute("data-group", "diag-plain");
    expect(await hash()).toBe(`${base}/diag-plain`);

    // The address without a group, as before: the group remembered, and it is named.
    await page.goto("/#/");
    await page.goto(`/${base}`);
    await expect(section).toHaveAttribute("data-group", "diag-plain");
    await expect.poll(hash).toBe(`${base}/diag-plain`);
    // A link written by hand over the one open.
    await page.evaluate((to) => {
      location.hash = to;
    }, `${base}/epll`);
    await expect(section).toHaveAttribute("data-group", "epll");
    // All by name, and a group there is none of: the address is put right.
    await page.evaluate((to) => {
      location.hash = to;
    }, `${base}/all`);
    await expect(section).toHaveAttribute("data-group", "all");
    await expect.poll(hash).toBe(base);
    await page.evaluate((to) => {
      location.hash = to;
    }, `${base}/nonsense`);
    await expect.poll(hash).toBe(base);
    await expect(section).toHaveAttribute("data-group", "all");
    // The way on the cube is not held back by the group's address.
    await chooseExercise(page, "cube");
    await expect.poll(hash).toBe("#/trainers/pll/practice/cube");
  });

  test("look-alikes: OLL 19 is asked among 18 and 19 alone, OLL 8 among 7, 8, 11 and 12", async ({
    page,
  }) => {
    await open(page, "oll");
    const section = task(page, "oll");
    await expect(section).toHaveAttribute("data-phase", "ask");
    const seen = new Map<string, string[]>();
    for (let round = 0; round < 400 && seen.size < 2; round++) {
      const now = await answerOf(page, "oll");
      if (now === "OLL 19" || now === "OLL 8")
        seen.set(now, ((await pickLabels(page)) as string[]).sort());
      await page.keyboard.press(await digit(page, now));
      await page.keyboard.press("x");
      await expect(section).toHaveAttribute("data-phase", "ask");
    }
    expect(seen.get("OLL 19")).toEqual(["OLL 18", "OLL 19"]);
    expect(seen.get("OLL 8")).toEqual(["OLL 11", "OLL 12", "OLL 7", "OLL 8"]);
  });

  test("each trainer has a guide, in English and in Russian", async ({
    page,
  }) => {
    for (const id of [
      "cross",
      "xcross",
      "pair",
      ...(PLL_BOOK ? ["pll"] : []),
      "oll",
    ]) {
      await open(page, id, "guide");
      const guide = page.locator(`[data-part="tr-guide"][data-guide="${id}"]`);
      await expect(guide.locator("h1")).toBeVisible();
      expect(await guide.locator("p").count()).toBeGreaterThan(0);
      // OLL's guide alone leads to no other site.
      if (id === "oll") continue;
      const link = guide.locator('[data-part="tr-links"] a').first();
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("href", /^https:\/\//);
    }
    await chooseExercise(page, "recognise");
    await expect(task(page, "oll")).toBeVisible();

    await page.goto("/?state=train-learn&lang=ru#/trainers/xcross/guide");
    await expect(page.locator('[data-part="tr-guide"] h1')).toHaveText(
      "X-кросс",
    );
  });

  test("PLL is taught a shape to a screen: from the first question to its pictures, the next one and the exercise that asks it", async ({
    page,
  }) => {
    test.skip(!PLL_BOOK, "The book is not shown yet (trainers/pll-book.ts)");
    await page.goto("/?state=learn-fast#/train/pll/learn");
    await action(page, "guide-open").press("Enter");
    await expect(page).toHaveURL(/#\/trainers\/pll\/guide$/);
    await expect(page.locator("[data-part=looks] a")).toHaveCount(11);
    await page.locator('a[data-look-at="lights-block"]').press("Enter");
    const guide = part(page, "tr-guide");
    await expect(guide).toHaveAttribute("data-look-at", "lights-block");
    await expect(guide.locator("h1")).toHaveText("Headlights and a block");
    await expect(
      guide.locator('[data-part="look-parts"] li > span'),
    ).toHaveText([
      "T",
      "T",
      "Rb, left",
      "Ra, right",
      "Ab, left",
      "Aa, right",
      "Gc, left",
      "Ga, right",
    ]);
    await action(page, "look-next").press("Enter");
    await expect(guide).toHaveAttribute("data-look-at", "lights-opposite");
    // The next shape took the last one's place: one step back is the list.
    await action(page, "train-close").press("Enter");
    await expect(page).toHaveURL(/#\/trainers\/pll\/guide$/);
    await page.locator('a[data-look-at="far-plain"]').press("Enter");
    await expect(action(page, "look-next")).toHaveCount(0);
    await action(page, "look-practise").press("Enter");
    await expect(page).toHaveURL(
      /#\/trainers\/pll\/practice\/recognise\/diag-plain$/,
    );
    await expect(task(page, "pll")).toHaveAttribute("data-phase", "ask");
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 393, height: 852 }, hasTouch: true });

  test("the set sheet leads to a trainer, and nothing is wider than the screen", async ({
    page,
  }) => {
    await page.goto("/");
    await action(page, "trainers").tap();
    await expect(page).toHaveURL(/#\/trainers/);
    for (const [id, mode] of [
      ["cross", "practice"],
      ["cross", "guide"],
      ["pair", "practice"],
      ["xcross", "practice"],
      ["pll", "practice"],
      ["oll", "practice"],
      [PLL_BOOK ? "pll" : "oll", "guide"],
      ["xcross", "guide"],
    ] as const) {
      await open(page, id, mode);
      await expect(
        mode === "guide" ? part(page, "tr-guide") : task(page, id),
      ).toBeVisible();
      await expect(
        task(page, id).and(page.locator('[data-phase="loading"]')),
      ).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
        `${id} ${mode}`,
      ).toBeLessThanOrEqual(0);
    }
  });

  test("on the narrowest phone an exercise goes back to the list it was opened from, then to Practice and the timer", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/");
    await action(page, "trainers").tap();
    await expect(part(page, "practice")).toBeVisible();
    await openExercise(page, "cross-cross");
    await expect(task(page, "cross")).toBeVisible();
    // Each screen has slid in before the finger comes down on it.
    await arrived(page);
    // The first pair's tracking is one of F2L's exercises.
    await action(page, "train-close").tap();
    await page.locator('[data-exercise="f2l-track"]').tap();
    await expect(task(page, "pair")).toHaveAttribute("data-phase", "plan");
    await arrived(page);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await action(page, "train-close").tap();
    await expect(part(page, "practice")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("main[data-part='train']")).toHaveCount(0);
    await expect(page).not.toHaveURL(/#\/train/);
  });

  test("one tap on the trainers' picture opens them, upright and on its side", async ({
    page,
  }) => {
    for (const size of [
      { width: 393, height: 852 },
      { width: 320, height: 568 },
      { width: 852, height: 393 },
    ]) {
      await page.setViewportSize(size);
      await page.goto("/");
      // A new visit: Practice is not come back to where the last size left it.
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      const link = action(page, "trainers");
      await expect(link).toBeVisible();
      const box = await link.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(size.width);
      await link.tap();
      await expect(part(page, "practice")).toBeVisible();
      await openExercise(page, "cross-cross");
      await expect(task(page, "cross")).toBeVisible();
    }
  });

  test("cross: the presses and the answer are taps on targets large enough", async ({
    page,
  }) => {
    await open(page, "cross");
    const section = task(page, "cross");
    await expect(section).toHaveAttribute("data-phase", "ready");
    // Measured at rest: a press shrinks a button for a moment.
    const box = await action(page, "tr-primary").boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    for (const phase of ["inspect", "execute", "answer"]) {
      await action(page, "tr-primary").tap();
      await expect(section).toHaveAttribute("data-phase", phase);
    }
    for (const name of ["tr-solved", "tr-not-solved"]) {
      const box = await action(page, name).boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    await action(page, "tr-not-solved").tap();
    await expect(section).toHaveAttribute("data-phase", "revealed");
    await expect(part(page, "tr-verdict")).toContainText("Not solved.");
    // On a phone the figures stand behind the head's round plate.
    await inSetup(page, (panel) =>
      expect(panel.locator('[data-part="tr-progress"]')).toHaveAttribute(
        "data-right",
        "0",
      ),
    );
    await action(page, "tr-primary").tap();
    await expect(section).toHaveAttribute("data-phase", "ready");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });

  test("xcross: the solution is written with the move keys", async ({
    page,
  }) => {
    await open(page, "xcross");
    await xcrossByEntry(page, async (best) => {
      const pad = part(page, "tr-pad");
      await expect(pad).toBeVisible();
      await expect(part(page, "tr-field")).toHaveAttribute("inputmode", "none");
      for (const move of best.split(" ")) {
        await pad.locator(`[data-key="${move[0]}"]`).tap();
        if (move[1]) await pad.locator(`[data-key="${move[1]}"]`).tap();
      }
      // One key too many, taken back.
      await pad.locator('[data-key="R"]').tap();
      await pad.locator('[data-key="erase"]').tap();
      await expect(part(page, "tr-field")).toHaveValue(best);
      // A press on Check keeps the focus in the field, as the keys do.
      // Losing it scrolled the page back under the finger in WebKit, and
      // the release then fell on a key and checked nothing.
      await expect(part(page, "tr-field")).toBeFocused();
      const kept = await action(page, "tr-primary").evaluate(
        (button) =>
          !button.dispatchEvent(
            new PointerEvent("pointerdown", {
              bubbles: true,
              cancelable: true,
            }),
          ),
      );
      expect(kept).toBe(true);
    });
    for (const key of await part(page, "tr-pad").locator("button").all()) {
      const box = await key.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box?.width).toBeGreaterThanOrEqual(44);
    }
  });

  test("first pair and PLL: answered with a finger, on targets large enough", async ({
    page,
  }) => {
    await open(page, "pair");
    const section = task(page, "pair");
    await expect(section).toHaveAttribute("data-phase", "plan");
    const answer = await pairAnswer(section);
    const kind = answer.ask === "corner" ? "corner" : "edge";
    const picker = page.locator(`[data-part="tr-picker"][data-kind="${kind}"]`);
    const large = async (targets: Locator) => {
      for (const target of await targets.all()) {
        const box = await target.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect(box?.width).toBeGreaterThanOrEqual(44);
      }
    };
    await large(picker.locator('[data-action="tr-place"]'));
    await picker
      .locator(
        `[data-action="tr-place"][data-place="${kind === "corner" ? answer.corner : answer.edge}"]`,
      )
      .tap();
    await large(picker.locator('[data-action="tr-face"]'));
    await picker
      .locator(
        `[data-action="tr-face"][data-face="${kind === "corner" ? answer.cornerFacing : answer.edgeFacing}"]`,
      )
      .tap();
    await action(page, "tr-primary").tap();
    await expect(section).toHaveAttribute("data-phase", "revealed");

    await open(page, "pll");
    const look = task(page, "pll");
    await expect(look).toHaveAttribute("data-phase", "ask");
    const right = (await look.getAttribute("data-test-answer")) as string;
    const tile = page.locator(`[data-action="rec-pick"][data-case="${right}"]`);
    const box = await tile.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
    await tile.tap();
    await expect(part(page, "tr-time")).toContainText(right);
  });
});

test.describe("look-alikes on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("a tap answers, a wrong one is told and Next goes on; nothing is wider than the screen", async ({
    page,
  }) => {
    for (const [width, lang] of [
      [390, "en"],
      [320, "en"],
      [390, "ru"],
      [320, "ru"],
    ] as const) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/?lang=${lang}#/`);
      // The timer settles first, so its start does not take the trainer's address back.
      await expect(action(page, "trainers")).toBeVisible();
      await expect(page.locator("main[data-phase]")).toBeVisible();
      for (const set of ["pll", "oll"] as const) {
        await open(page, set);
        const section = task(page, set);
        await expect(section).toHaveAttribute("data-phase", "ask");
        const wide = () =>
          page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
        expect(await wide(), `${set} ${width} ${lang}`).toBeLessThanOrEqual(0);
        const now = (await section.getAttribute("data-test-answer")) as string;
        const plates = page.locator('[data-action="rec-pick"]');
        const box = await plates.first().boundingBox();
        expect(box?.width).toBeGreaterThanOrEqual(64);
        // No digits on a touch screen.
        await expect(
          page.locator('[data-part="rec-option-key"]').first(),
        ).toBeHidden();
        const wrong = page.locator(
          `[data-action="rec-pick"]:not([data-case="${now}"])`,
        );
        await wrong.first().tap();
        await expect(section).toHaveAttribute("data-phase", "wrong");
        expect(
          await wide(),
          `${set} ${width} ${lang} wrong`,
        ).toBeLessThanOrEqual(0);
        await action(page, "tr-next").tap();
        await expect(section).toHaveAttribute("data-phase", "ask");
        const next = (await section.getAttribute("data-test-answer")) as string;
        await page
          .locator(`[data-action="rec-pick"][data-case="${next}"]`)
          .tap();
        await expect(part(page, "tr-time")).toContainText(next);
      }
    }
  });
});

// Slow turning (DESIGN.md section 14c): the beat is judged by the ticks the metronome
// places on its clock (a test build exposes them and makes no sound), never by ear.
type Beat = { ticks: number[]; clock: string | null; heard: number };
const beat = (page: Page): Promise<Beat> =>
  page.evaluate(() => {
    const m = (
      window as unknown as {
        __slowTurning: {
          ticks(): readonly number[];
          clock(): string | null;
          heard(): number;
        };
      }
    ).__slowTurning;
    return { ticks: [...m.ticks()], clock: m.clock(), heard: m.heard() };
  });
const gaps = (ticks: readonly number[]) =>
  ticks.slice(1).map((time, index) => time - (ticks[index] as number));

/** Runs for a while at `rate` and checks the beat: one tick per interval, on time. */
async function runsAt(page: Page, rate: number) {
  await page.waitForTimeout(1300);
  const { ticks, clock, heard } = await beat(page);
  expect(clock === "audio" || clock === "silent").toBe(true);
  const recent = ticks.filter((time) => time > heard - 1);
  expect(recent.length).toBeGreaterThanOrEqual(Math.floor(rate) - 1);
  for (const gap of gaps(recent)) expect(gap).toBeCloseTo(1 / rate, 6);
  // Placed ahead by at most the look-ahead, and none missing behind.
  expect((ticks.at(-1) as number) - heard).toBeLessThanOrEqual(0.35);
  expect(heard - (ticks.at(-1) as number)).toBeLessThan(1 / rate);
  await expect(part(page, "slow-figure")).not.toHaveText("0");
}

const slow = (page: Page) => task(page, "slow");
const figure = (page: Page) => part(page, "slow-figure");
const scrambleText = (page: Page) =>
  page.locator('[data-trainer="slow"] [data-part="scramble-heard"]');

const rates = (page: Page) => page.locator('[data-action="tr-rate"]');
const offered = (page: Page) => page.locator("[data-offer]");
/** The pace on offer has finished lighting up. */
const lit = (page: Page) =>
  expect
    .poll(() =>
      offered(page).evaluate(
        (plate) =>
          plate.getAnimations().filter((each) => each.playState === "running")
            .length,
      ),
    )
    .toBe(0);
/** Runs already made at `rate`, a minute apart and the last a minute ago, by their ticks. */
async function ranBefore(
  page: Page,
  rate: number,
  ticks: readonly number[],
  name = "run",
) {
  if (page.url() === "about:blank") await page.goto("/");
  await page.evaluate(
    ([rate, ticks, name]) => {
      for (const [n, count] of ticks.entries()) {
        const id = `${name}-${ticks.length}-${n}`;
        // Kept as a page that closed too early keeps them (attempt-journal.ts).
        localStorage.setItem(
          `cubehaus.pending-attempt.${id}`,
          JSON.stringify({
            id,
            setId: "tr-slow",
            caseId: String(rate),
            mode: "scramble",
            auf: 0,
            scramble: "R U R' U'",
            recogMs: null,
            execMs: Math.round(((count - 0.5) * 1000) / rate),
            missed: count > 70,
            grade: count > 70 ? "again" : "good",
            at: Date.now() - (ticks.length - n) * 60_000,
          }),
        );
      }
    },
    [rate, ticks, name] as const,
  );
}

/** One run from the keyboard alone, with inspection: Space, hold, let go, a key to stop. */
async function keyboardRun(page: Page, ms = 400) {
  const section = slow(page);
  await expect(section).toHaveAttribute("data-phase", /^(idle|stopped)$/);
  const before = await scrambleText(page).textContent();
  if ((await section.getAttribute("data-inspection")) === "on") {
    await page.keyboard.down("Space");
    await page.keyboard.up("Space");
    await expect(section).toHaveAttribute("data-inspecting", "true");
  }
  await page.keyboard.down("Space");
  await expect(section).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(section).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(ms);
  // Any key stops it, as on the timer.
  await page.keyboard.press("KeyK");
  await expect(figure(page)).toHaveAttribute("data-look", "result");
  // The next scramble is already there.
  await expect(scrambleText(page)).not.toHaveText(before as string);
}

/** A finger held on an element for `ms`, then lifted where it landed. */
async function holdFinger(page: Page, target: Locator, ms: number) {
  const box = await target.boundingBox();
  if (!box) throw new Error("no box");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (test.info().project.name === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y, id: 1 }],
    });
    await page.waitForTimeout(ms);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    return;
  }
  // WebKit has no touch input to drive: the pointer events a finger makes.
  await target.evaluate(
    async (element, [x, y, ms]) => {
      const init = {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 7,
        pointerType: "touch",
        isPrimary: true,
        button: 0,
        clientX: x,
        clientY: y,
      };
      element.dispatchEvent(new PointerEvent("pointerdown", init));
      await new Promise((done) => setTimeout(done, ms));
      element.dispatchEvent(new PointerEvent("pointerup", init));
    },
    [x, y, ms] as const,
  );
}

test.describe("slow turning", () => {
  test("holding Escape cancels inspection without leaving Slow turning", async ({
    page,
  }) => {
    await open(page, "slow");
    const section = slow(page);
    await expect(section).toHaveAttribute("data-phase", "idle");
    await expect(section).toHaveAttribute("data-inspection", "on");
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-inspecting", "true");
    await page.keyboard.press("Escape");
    await expect(section).not.toHaveAttribute("data-inspecting", "true");
    const consumed = await section.evaluate((task) => {
      const repeat = new KeyboardEvent("keydown", {
        key: "Escape",
        code: "Escape",
        repeat: true,
        bubbles: true,
        cancelable: true,
      });
      task.dispatchEvent(repeat);
      return repeat.defaultPrevented;
    });
    expect(consumed).toBe(true);
    await expect(page).toHaveURL(/#\/trainers\/slow\/practice$/);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/#\/$/);
    await expect(section).toHaveCount(0);
  });

  test("Escape cancels an uncommitted custom rate", async ({ page }) => {
    await open(page, "slow");
    const section = slow(page);
    await expect(section).toHaveAttribute("data-rate", "3");
    const field = part(page, "tr-rate");
    await field.fill("2.5");
    await field.press("Escape");
    await expect(field).not.toBeFocused();
    await expect(section).toHaveAttribute("data-rate", "3");
  });
  test("from the keyboard alone, as the timer: inspection, hold, the beat from the release, any key stops, the next scramble waits; twice and more", async ({
    page,
  }) => {
    await page.goto("/");
    await open(page, "slow");
    const section = slow(page);
    await expect(section).toHaveAttribute("data-phase", "idle");
    // Inspection follows the timer's setting, which is on by default.
    await expect(section).toHaveAttribute("data-inspection", "on");
    await expect(section).toHaveAttribute("data-rate", "3");
    await expect(figure(page)).toHaveAttribute("data-look", "empty");
    await expect(part(page, "slow-line")).toHaveText(
      "3 turns per secondPress Space",
    );

    // The first run, with the beat checked while it runs.
    await page.keyboard.down("Space");
    await page.keyboard.up("Space");
    await expect(section).toHaveAttribute("data-inspecting", "true");
    // Inspection's count, in the large figure, as on the timer.
    await expect(figure(page)).toHaveAttribute("data-look", "inspecting");
    await page.keyboard.down("Space");
    await expect(section).toHaveAttribute("data-phase", "ready");
    await page.keyboard.up("Space");
    await expect(section).toHaveAttribute("data-phase", "running");
    await runsAt(page, 3);
    // The first tick is the release: placed before the run's first interval was out.
    const { ticks } = await beat(page);
    for (const gap of gaps(ticks)) expect(gap).toBeCloseTo(1 / 3, 6);
    await page.keyboard.press("KeyK");
    await expect(figure(page)).toHaveAttribute("data-look", "result");
    const placed = (await beat(page)).ticks.length;
    await page.waitForTimeout(500);
    expect((await beat(page)).ticks.length).toBe(placed);
    await expect(part(page, "slow-line")).toHaveText(/^ticks in \d\.\d\d\ss$/);

    // The second and third straight after, with nothing pressed between.
    await keyboardRun(page);
    await keyboardRun(page);
    // Runs of a second or two are no solves: they ask for no other pace.
    await expect(offered(page)).toHaveCount(0);

    // → and ← walk the scrambles while nothing runs.
    const now = await scrambleText(page).textContent();
    await page.keyboard.press("ArrowRight");
    await expect(scrambleText(page)).not.toHaveText(now as string);
    await page.keyboard.press("ArrowLeft");
    await expect(scrambleText(page)).toHaveText(now as string);

    // Esc lets go of inspection and stays; then Esc leads back to the timer.
    await page.keyboard.down("Space");
    await page.keyboard.up("Space");
    await expect(section).toHaveAttribute("data-inspecting", "true");
    await page.keyboard.press("Escape");
    await expect(section).not.toHaveAttribute("data-inspecting", "true");
    await expect(page.locator("main[data-part='train']")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("main[data-part='train']")).toHaveCount(0);
  });

  test("five runs that keep the beat light up the next pace: one key takes it, and going back does not light it again", async ({
    page,
  }) => {
    await ranBefore(page, 3, [66, 64, 68, 62]);
    await open(page, "slow");
    const section = slow(page);
    await expect(figure(page)).toHaveText("62");
    // The figures at this pace, each by its name.
    await expect(part(page, "tr-progress")).toHaveText("Median 65Best 62");
    await expect(offered(page)).toHaveCount(0);
    await expect(rates(page)).toHaveText(["2", "2.5", "3", "3.5", "4"]);
    const places = async () => {
      const all = await rates(page).all();
      return Promise.all(all.map((plate) => plate.boundingBox()));
    };
    const before = await places();

    await ranBefore(page, 3, [65], "last");
    await page.reload();
    await expect(offered(page)).toHaveText("3.5");
    await expect(offered(page)).toHaveAttribute("data-offer", "up");
    // It lights a plate that stood there already, and says why, not what to do.
    await lit(page);
    expect(await places()).toEqual(before);
    await expect(part(page, "slow-line").locator("span").last()).toHaveText(
      "Five in a row within 70 ticks",
    );
    await page.keyboard.press("ArrowUp");
    await expect(section).toHaveAttribute("data-rate", "3.5");
    await expect(offered(page)).toHaveCount(0);
    await expect(part(page, "slow-line")).not.toContainText("Five");
    // The row did not move under the finger.
    await expect(rates(page)).toHaveText(["2", "2.5", "3", "3.5", "4"]);
    // Nothing run at 3.5 yet: nothing is said of it.
    await expect(part(page, "tr-progress")).toHaveText("");
    await page.keyboard.press("ArrowDown");
    await expect(section).toHaveAttribute("data-rate", "3");
    await expect(part(page, "tr-progress")).toContainText("Median 65");
    await expect(offered(page)).toHaveCount(0);
    await page.reload();
    await expect(slow(page)).toHaveAttribute("data-rate", "3");
    await expect(figure(page)).toHaveText("65");
    await expect(offered(page)).toHaveCount(0);
  });

  test("a beat that keeps getting away lights up the slower pace, and one press takes it", async ({
    page,
  }) => {
    // The first two of a sitting are cold and count for nothing.
    await ranBefore(page, 3, [88, 90, 86, 95, 74, 91, 92]);
    await open(page, "slow");
    await expect(offered(page)).toHaveText("2.5");
    await expect(offered(page)).toHaveAttribute("data-offer", "down");
    await expect(part(page, "slow-line").locator("span").last()).toHaveText(
      "4 of the last 5 over 82 ticks",
    );
    await offered(page).click();
    await expect(slow(page)).toHaveAttribute("data-rate", "2.5");
    await expect(offered(page)).toHaveCount(0);
    // Space is the run's again.
    await keyboardRun(page);
  });

  test("a pace on offer outlives a run let go of, is passed over by the next solve, and stays so after a reload", async ({
    page,
  }) => {
    await ranBefore(page, 3, [66, 64, 68, 62, 65]);
    await open(page, "slow");
    await expect(offered(page)).toHaveText("3.5");
    await keyboardRun(page);
    await expect(offered(page)).toHaveText("3.5");
    // Why it is lit was said of the run that lit it, not of this one.
    await expect(part(page, "slow-line")).toHaveText(/^ticks? in \d\.\d\d\ss$/);
    await expect(
      slow(page).locator('[data-part="time-said"]'),
    ).not.toContainText("Five");
    await page.reload();
    await expect(offered(page)).toHaveText("3.5");
    // A sixth that kept the beat, at the same pace.
    await ranBefore(page, 3, [63], "sixth");
    await page.reload();
    await expect(figure(page)).toHaveAttribute("data-look", "result");
    await expect(offered(page)).toHaveCount(0);
  });

  test("a run's result is said once, whether the pace it lights up is taken or not", async ({
    page,
  }) => {
    await ranBefore(page, 5, [66, 64, 68, 62]);
    await open(page, "slow");
    await part(page, "tr-rate").fill("5");
    await part(page, "tr-rate").press("Enter");
    await expect(slow(page)).toHaveAttribute("data-rate", "5");
    await page.evaluate(() => {
      const told: string[] = [];
      Object.assign(window, { told });
      const line = document.querySelector(
        '[data-trainer="slow"] [data-part="time-said"]',
      );
      if (line)
        new MutationObserver(() => {
          if (line.textContent) told.push(line.textContent);
        }).observe(line, {
          childList: true,
          characterData: true,
          subtree: true,
        });
    });
    const told = () =>
      page.evaluate(() => (window as unknown as { told: string[] }).told);
    // Fifty-nine ticks at 5 a second: the fifth in a row that keeps the beat.
    await keyboardRun(page, 11_800);
    await expect(offered(page)).toHaveText("5.5");
    await expect.poll(async () => (await told()).length).toBe(1);
    expect((await told())[0]).toContain("Five in a row within 70 ticks");
    await offered(page).click();
    await expect(slow(page)).toHaveAttribute("data-rate", "5.5");
    await page.waitForTimeout(500);
    expect(await told()).toHaveLength(1);
  });

  test("two windows beside each other show the same pace, runs and answered offer", async ({
    page,
    context,
  }) => {
    await ranBefore(page, 3, [66, 64, 68, 62, 65]);
    await open(page, "slow");
    await expect(offered(page)).toHaveText("3.5");
    const beside = await context.newPage();
    await beside.goto(page.url());
    await expect(offered(beside)).toHaveText("3.5");
    await page.keyboard.press("ArrowUp");
    await expect(slow(beside)).toHaveAttribute("data-rate", "3.5");
    await expect(offered(beside)).toHaveCount(0);
    await expect(figure(beside)).toHaveText("65");
    await keyboardRun(page);
    await expect(figure(page)).not.toHaveText("65");
    await expect(figure(beside)).toHaveText(
      (await figure(page).textContent()) as string,
    );
    await beside.close();
  });

  test("a clicked button never keeps Space: after a rate, the next scramble or inspection's plate, Space acts on the run", async ({
    page,
  }) => {
    await page.goto("/");
    await open(page, "slow");
    const section = slow(page);
    await page.locator('[data-action="tr-rate"][data-rate="4"]').click();
    await expect(section).toHaveAttribute("data-rate", "4");
    await page.keyboard.press("Space");
    await expect(section).toHaveAttribute("data-inspecting", "true");
    // Space did not press the 4 again, nor anything else.
    await expect(section).toHaveAttribute("data-rate", "4");
    await page.keyboard.press("Escape");
    await expect(section).toHaveAttribute("data-phase", "idle");

    const was = await scrambleText(page).textContent();
    await page
      .locator('[data-trainer="slow"] [data-action="scramble-next"]')
      .click();
    await expect(scrambleText(page)).not.toHaveText(was as string);
    const shown = await scrambleText(page).textContent();
    await keyboardRun(page);
    expect(await section.getAttribute("data-rate")).toBe("4");
    // The scramble the run used was the one shown, and only one step was taken.
    expect(shown).not.toBe(await scrambleText(page).textContent());

    // The inspection plate, clicked off: Space then holds and starts at once.
    await inSetup(page, (panel) =>
      panel.locator('[data-action="slow-inspection"]').click(),
    );
    await expect(section).toHaveAttribute("data-inspection", "off");
    await keyboardRun(page);

    // The other rate, typed: Enter keeps it and gives Space back to the run.
    const field = part(page, "tr-rate");
    await field.click();
    await field.fill("2,5");
    await field.press("Enter");
    await expect(section).toHaveAttribute("data-rate", "2.5");
    // It stands in the row with the others, and the field is free for another.
    await expect(field).toHaveValue("");
    await expect(
      page.locator('[data-action="tr-rate"][data-rate="2.5"]'),
    ).toHaveAttribute("aria-checked", "true");
    await keyboardRun(page);

    // The exercise's name, clicked: Space is still the run's.
    await page.locator('[data-part="trainers-head"] > h1').click();
    await keyboardRun(page);
  });

  test("the mouse on the empty ground beside the figure runs as Space does; outside an open list or panel it only closes it", async ({
    page,
  }) => {
    await page.goto("/");
    await open(page, "slow");
    const section = slow(page);
    await expect(section).toHaveAttribute("data-phase", "idle");
    const box = await figure(page).boundingBox();
    if (!box) throw new Error("the figure has no box");
    await page.mouse.move(box.x - 160, box.y + box.height / 2);

    for (const [open, over] of [
      ["tr-setup", '[data-action="slow-inspection"]'],
    ] as const) {
      await page.locator(`[data-action="${open}"]`).click();
      await expect(page.locator(over)).toBeVisible();
      await page.mouse.move(box.x - 160, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(400);
      await page.mouse.up();
      await expect(page.locator(over)).toBeHidden();
      await expect(section).not.toHaveAttribute("data-inspecting", "true");
      await expect(section).toHaveAttribute("data-phase", "idle");
    }

    // Twice: the double click that inspection and the hold make leaves no selected text
    // for the next press to clear.
    for (let run = 0; run < 2; run++) {
      await page.mouse.click(box.x - 160, box.y + box.height / 2);
      await expect(section).toHaveAttribute("data-inspecting", "true");
      await page.mouse.down();
      await expect(section).toHaveAttribute("data-phase", "ready");
      await page.mouse.up();
      await expect(section).toHaveAttribute("data-phase", "running");
      await page.waitForTimeout(500);
      await page.mouse.click(box.x - 160, box.y + box.height / 2);
      await expect(figure(page)).toHaveAttribute("data-look", "result");
      await page.waitForTimeout(500);
    }
  });

  test("inspection's switch and the rate are set from the keyboard and kept after a reload", async ({
    page,
  }) => {
    await page.goto("/");
    await open(page, "slow");
    const section = slow(page);
    // Its keys work once the stored choices have loaded: the database opens slowly on a
    // hosted runner, and an I before that is not taken.
    await expect(section).toHaveAttribute("data-phase", "idle");
    await page.keyboard.press("KeyI");
    await expect(section).toHaveAttribute("data-inspection", "off");
    await expect(part(page, "slow-line")).toContainText(
      "Hold Space, let go to start",
    );
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("+");
    await expect(section).toHaveAttribute("data-rate", "4.5");
    await page.keyboard.press("-");
    await expect(section).toHaveAttribute("data-rate", "4");
    await expect(
      page.locator('[data-action="tr-rate"][data-rate="4"]'),
    ).toHaveAttribute("aria-checked", "true");
    // Without inspection a hold and its release start the run.
    await keyboardRun(page);
    await page.reload();
    await expect(slow(page)).toHaveAttribute("data-inspection", "off");
    await expect(slow(page)).toHaveAttribute("data-rate", "4");
    // The newest run is still on show.
    await expect(figure(page)).toHaveAttribute("data-look", "result");
    await page.keyboard.press("KeyI");
    await expect(slow(page)).toHaveAttribute("data-inspection", "on");
    await page.reload();
    await expect(slow(page)).toHaveAttribute("data-inspection", "on");
  });

  test("a first rate from the person's own 3×3 times, until one is chosen", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(sessionButton(page)).toBeEnabled();
    for (let n = 0; n < 5; n++) {
      await keyboardSolve(page);
      // Keys are ignored for 200 ms after a stop, so a bounce cannot act.
      await page.waitForTimeout(250);
    }
    await open(page, "slow");
    // Five solves of about a tenth of a second: the fastest suggestion there is.
    await expect(slow(page)).toHaveAttribute("data-rate", "6");
    await expect(
      page.locator('[data-action="tr-rate"][data-rate="6"]'),
    ).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowDown");
    await expect(slow(page)).toHaveAttribute("data-rate", "5.5");
  });

  test.describe("on a phone", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    for (const locale of ["en-US", "ru-RU"]) {
      test.describe(locale, () => {
        test.use({ locale });

        test("a tap starts inspection, a hold and its release the beat, a tap stops it; targets are large enough and nothing is wider than the screen", async ({
          page,
        }) => {
          await page.goto("/");
          await open(page, "slow");
          const section = slow(page);
          await expect(section).toHaveAttribute("data-phase", "idle");
          for (const name of ["tr-rate", "tr-setup", "scramble-next"]) {
            const box = await page
              .locator(`main[data-trainers] [data-action="${name}"]:visible`)
              .first()
              .boundingBox();
            expect(box?.height, name).toBeGreaterThanOrEqual(44);
            expect(box?.width, name).toBeGreaterThanOrEqual(44);
          }
          await page.locator('[data-action="tr-rate"][data-rate="4"]').tap();
          await expect(section).toHaveAttribute("data-rate", "4");
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
          ).toBeLessThanOrEqual(0);

          // A tap: inspection, with the timer's Cancel at the foot.
          await holdFinger(page, figure(page), 30);
          await expect(section).toHaveAttribute("data-inspecting", "true");
          // A hold past the hold time, let go: the run and its beat.
          await holdFinger(page, figure(page), 600);
          await expect(section).toHaveAttribute("data-phase", "running");
          await runsAt(page, 4);
          await holdFinger(page, figure(page), 30);
          await expect(figure(page)).toHaveAttribute("data-look", "result");
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
          ).toBeLessThanOrEqual(0);
          await page.reload();
          await expect(slow(page)).toHaveAttribute("data-rate", "4");
        });

        test("a pace on offer fits the smallest phone, in the place it had before", async ({
          page,
        }) => {
          await page.setViewportSize({ width: 320, height: 568 });
          await ranBefore(page, 3, [66, 64, 68, 62]);
          await open(page, "slow");
          const plate = page.locator(
            '[data-action="tr-rate"][data-rate="3.5"]',
          );
          await expect(figure(page)).toHaveText("62");
          const before = await plate.boundingBox();
          await ranBefore(page, 3, [65], "last");
          await page.reload();
          await expect(plate).toHaveAttribute("data-offer", "up");
          await expect(plate).toBeInViewport({ ratio: 1 });
          await lit(page);
          expect((await plate.boundingBox())?.x).toBe(before?.x);
          expect((await plate.boundingBox())?.width).toBe(before?.width);
          expect(
            await part(page, "slow-rates").evaluate((row) =>
              [row, ...row.querySelectorAll("*")].every(
                (each) =>
                  getComputedStyle(each).overflowX !== "auto" ||
                  each.scrollWidth <= each.clientWidth,
              ),
            ),
          ).toBe(true);
        });
      });
    }
  });
});

test("PLL by angle: the person's times list each case's angles, once for each look", async ({
  page,
}) => {
  await page.goto("/?state=train-angles#/trainers/pll/practice");
  await expect(task(page, "pll")).toHaveAttribute("data-phase", "ask");
  const board = part(page, "tr-board-cases");
  await expect(board.locator("h2")).toHaveText("Your times");
  // The seeded person is slowest on Ga from the back: it is listed, its back angle marked.
  const ga = board.locator('li[data-case="Ga"]');
  await expect(ga.locator('[data-part="tr-case-looks"] > li')).toHaveCount(4);
  await expect(ga.locator('[data-look="2"]')).toHaveAttribute(
    "data-slow",
    "true",
  );
  await expect(ga.locator('[data-look="2"]')).toHaveAttribute(
    "aria-label",
    /^from the back, \d\.\d\d/,
  );
  await action(page, "tr-board-all").click();
  await expect(board.locator("ul > li[data-case]")).toHaveCount(21);
  // H looks the same from every side, Z from two pairs: never shown as different things.
  await expect(
    board.locator('li[data-case="H"] [data-part="tr-case-looks"] > li'),
  ).toHaveCount(1);
  await expect(
    board.locator('li[data-case="Z"] [data-part="tr-case-looks"] > li'),
  ).toHaveCount(2);
  await expect(
    board.locator('li[data-case="H"] [data-part="tr-case-looks"] > li'),
  ).toHaveAttribute("aria-label", /^from any side/);
});

test("the drill's results show a PLL case by angle", async ({ page }) => {
  await page.goto("/?state=train-angles#/trainers/pll/practice/cube");
  await expect(part(page, "train-drill")).toBeVisible();
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.keyboard.press("r");
  const results = part(page, "train-results");
  await expect(results).toBeVisible();
  await results
    .locator('tr:has([data-part="results-name"]:text-is("Ga"))')
    .locator('[data-action="results-why"]')
    .click();
  const angles = part(page, "results-angles");
  await expect(angles.locator("h3")).toHaveText("By angle");
  await expect(angles.locator('[data-part="tr-case-looks"] > li')).toHaveCount(
    4,
  );
});

test("opened from another screen, the way back names it and leads there over the trainers' own steps", async ({
  page,
}) => {
  await expect(sessionButton(page)).toBeEnabled();
  const close = page.locator('main[data-trainers] [data-action="train-close"]');
  for (const [from, word, back] of [
    ["#/today", "Today", 'main[data-part="today"]'],
    [
      "#/train/pll/learn",
      "PLL",
      'main[data-part="train"]:not([data-trainers])',
    ],
  ] as const) {
    await page.evaluate((hash) => {
      location.hash = hash;
    }, from);
    await expect(page.locator(back)).toBeVisible();
    await page.evaluate(() => {
      location.hash = "#/trainers/cross/practice";
    });
    await expect(close).toHaveText(word);
    // Its guide is a page over it: Back from there is the exercise, with the same way back.
    await chooseExercise(page, "guide");
    // The screen shows the guide once the address change is heard.
    await expect(
      page.locator('main[data-trainers="cross"][data-mode="guide"]'),
    ).toBeVisible();
    await page.goBack();
    await expect(
      page.locator('main[data-trainers="cross"][data-mode="practice"]'),
    ).toBeVisible();
    await expect(close).toHaveText(word);
    if (from === "#/today") await close.click();
    else await page.keyboard.press("Escape");
    await expect(page.locator("main[data-trainers]")).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => location.hash))
      .toMatch(new RegExp(`^${from}(/|$)`));
    await expect(page.locator(back)).toBeVisible();
    // One step back from there is the timer, not a trainer.
    await page.goBack();
    await expect(page.locator('main[data-part="train"]')).toHaveCount(0);
    await expect(page.locator('main[data-part="today"]')).toHaveCount(0);
    await expect(page).toHaveURL(/#\/$|\/$/);
  }
  // Opened from Practice an exercise stands on it, and Practice on the timer. The key
  // opens its first screen; the picture would open it where it was left.
  await page.keyboard.press("KeyQ");
  await openExercise(page, "cross-cross");
  await expect(close).toHaveText("Practice");
  await close.click();
  await expect(part(page, "practice")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/$|\/$/);
});
