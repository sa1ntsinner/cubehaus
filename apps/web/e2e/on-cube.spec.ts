import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, chooseExercise, inSetup, letGo } from "./helpers";

// Trainers › On the cube (DESIGN.md section 14c) and the inspection's length in the cross
// and x-cross trainers. The drill is Algorithms' own: an attempt made here is in the
// Algorithms drill's results too.

const drill = (page: Page) => page.locator('[data-part="train-drill"]');
const scramble = (page: Page) =>
  page.locator('[data-part="train-scramble"][data-ready="true"]');

/** Opens a set on the cube and waits for its first scramble (the database is open). */
async function openCube(page: Page, hash: string) {
  await page.goto(`/${hash}`);
  await expect(drill(page)).toHaveAttribute("data-phase", "shown");
  // At rest: while the screen moves in from the timer it takes no keys yet.
  await expect(
    page.locator('[data-part="screen-layer"][data-moving]'),
  ).toHaveCount(0);
  await page.waitForFunction(() => !document.documentElement.dataset.nav);
  await expect(scramble(page)).toBeVisible({ timeout: 30_000 });
}

/** One attempt from the keys: hold, let go, any key stops. */
async function attempt(page: Page) {
  // The next case is drawn first: until then the last one's scramble stands.
  await expect(drill(page)).toHaveAttribute("data-phase", "shown");
  await expect(scramble(page)).toBeVisible({ timeout: 30_000 });
  await page.keyboard.down("Space");
  await page.waitForTimeout(450);
  await page.keyboard.up("Space");
  await expect(drill(page)).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(200);
  await page.keyboard.press("KeyJ");
  await expect(drill(page)).toHaveAttribute("data-phase", "stopped");
  await expect(page.locator('[data-part="train-result"]')).toBeVisible();
}

test.describe("on the cube, from the keys", () => {
  test("a scramble, the hold, the stop, the case and the next, with no mouse", async ({
    page,
  }) => {
    await openCube(page, "#/trainers/oll/practice/cube");
    await expect(page.locator("main[data-part='train']")).toHaveAttribute(
      "data-way",
      "cube",
    );
    // No picture before the attempt: the case is first seen on the cube.
    await expect(page.locator('[data-part="train-picture"]')).toHaveCount(0);
    const first = await scramble(page).textContent();
    await attempt(page);
    // The answer: the case's name, its small picture and the algorithm.
    await expect(page.locator('[data-part="train-label"]')).toHaveText(
      /^OLL \d+/,
    );
    await expect(
      page.locator('[data-part="train-answer-picture"] svg'),
    ).toBeVisible();
    // M marks it missed, and again takes the mark off.
    await page.keyboard.press("KeyM");
    await expect(action(page, "train-missed")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator('[data-part="train-time"]')).toHaveAttribute(
      "data-missed",
      "",
    );
    await page.keyboard.press("Space");
    await expect(drill(page)).toHaveAttribute("data-phase", "shown");
    await expect(scramble(page)).toBeVisible({ timeout: 30_000 });
    const second = await scramble(page).textContent();
    expect(second).not.toBe(first);
    // ← brings the scramble before back, → the newer one again.
    await page.keyboard.press("ArrowLeft");
    await expect(scramble(page)).toHaveText(first as string);
    await page.keyboard.press("ArrowRight");
    await expect(scramble(page)).toHaveText(second as string);
    // Two more: the sitting's line, then S asks for its slowest again.
    await attempt(page);
    await page.keyboard.press("Space");
    await attempt(page);
    await page.keyboard.press("Space");
    await expect(drill(page)).toHaveAttribute("data-phase", "shown");
    await expect(action(page, "train-repeat")).toBeVisible();
    await page.keyboard.press("KeyS");
    await expect(page.locator('[data-part="train-session"]')).toContainText(
      "to go",
    );
    // The case's own page knows of the same attempts.
    await page.goto("/#/train/oll/learn");
    await expect(
      page
        .locator('[data-part="train-case-list"] [data-know="learning"]')
        .first(),
    ).toBeVisible();
    await page.goto("/#/trainers/oll/practice/cube");
    await expect(drill(page)).toHaveAttribute("data-phase", "shown");
    await page.keyboard.press("KeyR");
    const results = page.locator('dialog[data-part="train-results"]');
    await expect(results).toBeVisible();
    await expect(results.locator("tbody tr").first()).toBeVisible();
  });

  test("PLL keeps its way to train; COLL and More drill on the cube", async ({
    page,
  }) => {
    await page.goto("/#/trainers/pll/practice");
    await expect(action(page, "tr-exercise")).toHaveAttribute(
      "data-exercise",
      "recognise",
    );
    await chooseExercise(page, "cube");
    await expect(drill(page)).toHaveAttribute("data-phase", "shown");
    await expect(page).toHaveURL(/#\/trainers\/pll\/practice\/cube$/);
    // Remembered: the tab opens the drill on the cube again.
    await page.goto("/#/trainers/cross/practice");
    await page.locator('[data-action="trainer"][data-trainer="pll"]').click();
    await expect(page).toHaveURL(/#\/trainers\/pll\/practice\/cube$/);
    await expect(drill(page)).toBeVisible();
    // COLL is More's first set since the tabs became the stages (2026-12-16).
    await page.locator('[data-action="trainer"][data-trainer="more"]').click();
    await expect(page).toHaveURL(/#\/trainers\/coll\/practice$/);
    await expect(scramble(page)).toBeVisible({ timeout: 30_000 });
  });

  test("COLL starts without the Sune cases Learn advises against, until they are chosen", async ({
    page,
  }) => {
    await openCube(page, "#/trainers/coll/practice");
    const cases = action(page, "tr-cases");
    await expect(cases).toHaveText(/ 30$/);
    await cases.click();
    const sheet = page.locator('dialog[data-part="case-picker"]');
    await sheet.locator('[data-action="pick-all"]').click();
    await expect(cases).toHaveText("All cases");
    await expect(sheet).toHaveCount(0);
    await page.reload();
    await expect(cases).toHaveText("All cases");
    // Why: on the case's own page.
    await page.goto("/#/train/coll/learn/c/coll-01320222");
    const note = page.locator(
      '[data-part="train-case"] [data-part="train-recognise"]',
    );
    await expect(note).toContainText("S 5");
    await page.goto("/#/train/coll/learn/c/coll-01322220");
    await expect(note).toContainText("take this one");
    await page.goto("/#/train/coll/learn/c/coll-01230012");
    await expect(page.locator('[data-part="train-case"]')).toHaveAttribute(
      "data-case-id",
      "coll-01230012",
    );
    await expect(note).not.toContainText("ZBLL");
  });
});

test.describe("on the cube, with a finger", () => {
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "Chromium's own touch input",
  );
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("hold and let go starts, a tap stops, a swipe goes on", async ({
    page,
  }) => {
    await openCube(page, "#/trainers/oll/practice/cube");
    const box = await page.locator('[data-part="train-time"]').boundingBox();
    if (!box) throw new Error("no time");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    // A real touch through Chromium's own input (a synthetic pointer cannot be captured).
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchEnd") =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y }],
      });
    await touch("touchStart");
    await expect(drill(page)).toHaveAttribute("data-phase", "holding");
    await page.waitForTimeout(500);
    await touch("touchEnd");
    await expect(drill(page)).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(200);
    await touch("touchStart");
    await touch("touchEnd");
    await expect(drill(page)).toHaveAttribute("data-phase", "stopped");
    await expect(page.locator('[data-part="train-label"]')).toBeVisible();
    // The swipe left is the next case (after the moment the other hand comes down).
    await page.waitForTimeout(800);
    const stage = await page.locator('[data-part="train-stage"]').boundingBox();
    if (!stage) throw new Error("no stage");
    await page.evaluate(
      async ({ x, y }) => {
        const target = document.elementFromPoint(x, y) ?? document.body;
        const fire = (type: string, px: number) =>
          target.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              composed: true,
              pointerId: 52,
              pointerType: "touch",
              isPrimary: true,
              button: type === "pointermove" ? -1 : 0,
              buttons: type === "pointerup" ? 0 : 1,
              clientX: px,
              clientY: y,
            }),
          );
        fire("pointerdown", x);
        for (let step = 1; step <= 12; step++) {
          await new Promise((done) => setTimeout(done, 20));
          fire("pointermove", x - (120 * step) / 12);
        }
        fire("pointerup", x - 120);
      },
      { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 },
    );
    await expect(drill(page)).toHaveAttribute("data-phase", "shown");
  });
});

test.describe("the inspection's length", () => {
  test("cross: no limit counts up, I steps through, the plan time is said", async ({
    page,
  }) => {
    await page.goto("/#/trainers/cross/practice");
    const task = page.locator('[data-part="tr-task"][data-trainer="cross"]');
    await expect(task).toHaveAttribute("data-phase", "ready", {
      timeout: 60_000,
    });
    const limited = (value: string) =>
      inSetup(page, (panel) =>
        expect(panel.locator('[data-action="tr-limit"]')).toHaveAttribute(
          "data-limit",
          value,
        ),
      );
    await limited("15");
    for (let i = 0; i < 3; i++) await page.keyboard.press("KeyI");
    await limited("0");
    await letGo(page);
    await page.keyboard.press("Space");
    await expect(task).toHaveAttribute("data-phase", "inspect");
    const clock = page.locator('[data-part="tr-clock"]');
    await expect(clock).toHaveAttribute("data-up", "true");
    await expect(clock).toHaveText("0");
    await expect(clock).toHaveText("2", { timeout: 4_000 });
    await page.keyboard.press("Space");
    await page.keyboard.press("Space");
    await expect(task).toHaveAttribute("data-phase", "answer");
    await page.keyboard.press("KeyY");
    await expect(task).toHaveAttribute("data-phase", "revealed");
    await expect(page.locator('[data-part="tr-verdict"]')).toContainText(
      /Plan\s[2-9]\.\d\d\ss/,
    );
    await expect(page.locator('[data-part="tr-progress"]')).toContainText(
      /plan\s[2-9]\.\d\d\ss/,
    );
    // Remembered with the trainer's other choices.
    await page.reload();
    await limited("0");
  });

  test("x-cross: 60 seconds counts down from 60", async ({ page }) => {
    await page.goto("/#/trainers/xcross/practice");
    const task = page.locator('[data-part="tr-task"][data-trainer="xcross"]');
    await expect(task).toHaveAttribute("data-phase", "ready", {
      timeout: 60_000,
    });
    await page.locator('[data-action="tr-primary"]').click();
    await page.keyboard.press("KeyI");
    await page.keyboard.press("KeyI");
    await expect(page.locator('[data-part="tr-clock"]')).toHaveText(
      /^(60|59|58)$/,
    );
  });
});

test.describe("the set's list under a finger", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("a tap on a line chooses the set and never holds or starts the clock", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "firefox", "no touch emulation");
    await openCube(page, "#/trainers/coll/practice");
    const plate = page.locator('[data-action="tr-exercise"]');
    await plate.tap();
    const line = page.locator(
      '[data-part="choice-list"] [role="option"][data-value="cmll"]',
    );
    await expect(line).toBeVisible();
    // The plate's own press held nothing either.
    await expect(drill(page)).toHaveAttribute("data-phase", "shown");
    await line.scrollIntoViewIfNeeded();
    await line.tap();
    await expect(page).toHaveURL(/#\/trainers\/cmll\/practice/);
    await expect(page.locator('[data-part="choice-list"]')).toHaveCount(0);
    await expect(drill(page)).toHaveAttribute("data-phase", "shown");
    // Nothing ran in between: no result and no attempt stands.
    await page.waitForTimeout(600);
    await expect(drill(page)).toHaveAttribute("data-phase", "shown");
    await expect(page.locator('[data-part="train-result"]')).toHaveCount(0);
    await expect(plate).toHaveAttribute("data-exercise", "cmll");
  });

  test("the list stays clear of the status bar and the home line", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "firefox", "no touch emulation");
    await openCube(page, "#/trainers/coll/practice");
    // The device's own top and bottom, as the iPhone app has them (env() is 0 here).
    await page.evaluate(() => {
      // Through the CSSOM: the page's policy takes no inline style.
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(
        '[data-part="choice-layer"]{padding:59px 0 34px !important}',
      );
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    });
    await page.locator('[data-action="tr-exercise"]').tap();
    const list = page.locator('[data-part="choice-list"]');
    await expect(list).toBeVisible();
    const box = await list.boundingBox();
    if (!box) throw new Error("no list");
    // Under its plate at the head of the screen, and over the home line.
    const plate = await page
      .locator('[data-action="tr-exercise"]')
      .boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(
      (plate?.y ?? 0) + (plate?.height ?? 0),
    );
    expect(box.y + box.height).toBeLessThanOrEqual(844 - 34 - 8);
    // Past its 120 ms arrival: the shot is of the list at rest.
    await page.waitForTimeout(250);
    await page.screenshot({ path: test.info().outputPath("set-list.png") });
  });

  test("a slow press on a line is still a choice, not a hold", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "raw touch points");
    await openCube(page, "#/trainers/coll/practice");
    await page.locator('[data-action="tr-exercise"]').tap();
    const line = page.locator(
      '[data-part="choice-list"] [role="option"][data-value="cmll"]',
    );
    await expect(line).toBeVisible();
    const box = await line.boundingBox();
    if (!box) throw new Error("no line");
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [at],
    });
    // Longer than the drill's hold: the old fault armed the clock here.
    await page.waitForTimeout(700);
    await expect(drill(page)).toHaveAttribute("data-phase", "shown");
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(page).toHaveURL(/#\/trainers\/cmll\/practice/);
    await expect(drill(page)).toHaveAttribute("data-phase", "shown");
  });
});

// 2026-12-15: PLL's groups by what is seen, on the cube as in Recognise.
test("PLL groups on the cube: a named group keeps its menu and only its cases, one choice with Recognise", async ({
  page,
}) => {
  const hash = () => page.evaluate(() => location.hash);
  await openCube(page, "#/trainers/pll/practice/cube/diag-plain");
  const menu = action(page, "tr-pll-group");
  await expect(menu).toBeVisible();
  await expect(menu).toContainText("Diagonal, no blocks");
  expect(await hash()).toBe("#/trainers/pll/practice/cube/diag-plain");
  // Only the group's cases: E, V and Y.
  for (let n = 0; n < 4; n++) {
    await attempt(page);
    await expect(page.locator('[data-part="train-label"]')).toHaveText(
      /^(E|V|Y)\b/,
    );
    await page.keyboard.press("Space");
  }
  // One choice for both ways: Recognise opens in the same group.
  await chooseExercise(page, "recognise");
  await expect(
    page.locator('[data-part="tr-task"][data-trainer="pll"]'),
  ).toHaveAttribute("data-group", "diag-plain");
  await expect.poll(hash).toBe("#/trainers/pll/practice/recognise/diag-plain");
  // On the cube without a named group the case picker chooses (2026-12-16): one way
  // to choose cases in every case trainer.
  await chooseExercise(page, "cube");
  await expect(scramble(page)).toBeVisible({ timeout: 30_000 });
  await expect.poll(hash).toBe("#/trainers/pll/practice/cube");
  await expect(action(page, "tr-pll-group")).toHaveCount(0);
  await expect(action(page, "tr-cases")).toBeVisible();
  await action(page, "tr-cases").click();
  const search = page.getByRole("searchbox");
  await search.pressSequentially("r s?");
  await expect(search).toHaveValue("r s?");
  await expect(page.locator('dialog[data-part="train-results"]')).toHaveCount(
    0,
  );
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await search.press("Escape");
  await expect(action(page, "tr-cases")).toBeFocused();
  await expect(drill(page)).toHaveAttribute("data-phase", "shown");
});
