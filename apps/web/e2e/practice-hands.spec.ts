import { cubeState } from "@cubehaus/cube";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, choose, inSetup, tapTwice } from "./helpers";

/**
 * What the fourth walk found: the moves an exercise answers with, a set that goes on where
 * it was left, and presses that do one thing (DESIGN.md section 14c).
 */
const at = (state: string, hash: string, lang = "en") =>
  `/?state=${state}&algorithms=1&lang=${lang}&theme=dark${hash}`;
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const alike = (faces: readonly string[]) => new Set(faces).size === 1;

/** One try to its answer. */
async function tried(page: Page, worked = true) {
  const start = action(page, "case-done").or(action(page, "case-start"));
  await expect(action(page, "case-try").or(start).first()).toBeVisible();
  if (await action(page, "case-try").isVisible())
    await action(page, "case-try").click();
  await expect(start).toBeVisible();
  const timed = await action(page, "case-start").isVisible();
  await start.click();
  if (timed) await action(page, "case-stop").click();
  const plate = action(page, worked ? "case-worked" : "case-not-yet");
  await expect(plate).toBeVisible();
  // A hand coming down after the stop is no answer.
  await page.waitForTimeout(400);
  await plate.click();
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  for (const [set, state, way] of [
    ["f2l", "empty", ""],
    ["oll", "empty", "/cube"],
    ["pll", "learn-ten", "/cube"],
  ] as const)
    test(`from a scramble the answer solves the cube in the hands, ${set}`, async ({
      page,
    }) => {
      await page.goto(at(state, `#/trainers/${set}/practice${way}`));
      const scramble = part(page, "train-scramble");
      for (let i = 0; i < 4; i++) {
        await expect(scramble).toHaveAttribute("data-ready", "true", {
          timeout: 30_000,
        });
        if (i === 0)
          await expect(part(page, "train-hint")).toContainText(
            "Yellow on top, green in front",
          );
        const made = (await scramble.innerText()).trim();
        await page.locator('[data-part="tr-start-place"] button').tap();
        await expect(part(page, "train-drill")).toHaveAttribute(
          "data-phase",
          "running",
        );
        await page.touchscreen.tap(195, 300);
        const moves = await part(page, "train-answer")
          .locator("[data-heard]")
          .innerText();
        const cube = cubeState(3, `${made} ${moves}`);
        const whole = [
          cube.D,
          cube.F.slice(3),
          cube.R.slice(3),
          cube.B.slice(3),
          cube.L.slice(3),
          ...(set === "f2l" ? [] : [cube.U]),
        ].every(alike);
        expect(whole, `${made} / ${moves}`).toBe(true);
        if (set === "f2l") expect(moves).not.toMatch(/[xyzd]/);
        await action(page, "train-next").tap();
      }
    });

  test("a finger tapping twice does one step", async ({ page }) => {
    await page.goto(at("learn-ten", "#/train/f2l/drill/known"));
    const twice = async (name: string) => {
      const box = await action(page, name).boundingBox();
      if (!box) throw new Error(`no ${name}`);
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await tapTwice(page, x, y);
    };
    await expect(action(page, "case-start")).toBeEnabled();
    // The clock goes on: its second tap is no stop.
    await twice("case-start");
    await expect(action(page, "case-stop")).toBeVisible();
    await page.waitForTimeout(500);
    await action(page, "case-stop").tap();
    await page.waitForTimeout(500);
    // Answered once, the next case waits for its moves to be made.
    await twice("case-worked");
    await expect(action(page, "case-start")).toBeVisible();
    await page.waitForTimeout(300);
    await expect(action(page, "case-start")).toBeVisible();
  });

  test("X-cross settings stay open after typing a solution", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/trainers/xcross/practice"));
    await expect(part(page, "tr-task")).toHaveAttribute("data-phase", "ready");
    await action(page, "tr-primary").tap();
    await page.waitForTimeout(500);
    await action(page, "tr-enter").tap();
    const field = part(page, "tr-field");
    await field.fill("R U");
    await expect(field).toBeFocused();
    await action(page, "tr-setup").tap();
    // The history entry for the field goes after the tap. It used to take the panel too.
    await page.waitForTimeout(500);
    await expect(part(page, "tr-setup-panel")).toBeVisible();
  });

  test("a double tap in X-cross does one step, and answers nothing", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/trainers/xcross/practice"));
    const task = page.locator('[data-part="tr-task"][data-trainer="xcross"]');
    const primary = action(page, "tr-primary");
    const twice = async (name: string, along = 0.5) => {
      const box = await action(page, name).first().boundingBox();
      if (!box) throw new Error(`no ${name}`);
      const [x, y] = [box.x + box.width * along, box.y + box.height / 2];
      await tapTwice(page, x, y);
      await page.waitForTimeout(500);
    };
    await expect(task).toHaveAttribute("data-phase", "ready");
    await twice("tr-primary", 0.8);
    await expect(task).toHaveAttribute("data-phase", "plan");
    await expect(part(page, "tr-field")).toHaveCount(0);
    // The solutions: It worked comes where the button was, and is not said by it.
    await twice("tr-primary");
    await expect(task).toHaveAttribute("data-phase", "revealed");
    await twice("tr-worked");
    await expect(task).toHaveAttribute("data-phase", "ready");

    // Typing can be left as it was come to: with nothing typed the solutions are shown.
    await primary.tap();
    await page.waitForTimeout(500);
    await action(page, "tr-enter").tap();
    await expect(part(page, "tr-field")).toBeVisible();
    await expect(primary).toHaveText("Show solutions");
    await part(page, "tr-pad").locator('[data-key="R"]').tap();
    await expect(primary).toHaveText("Check");
    await part(page, "tr-pad").locator('[data-key="erase"]').tap();
    await primary.tap();
    await expect(task).toHaveAttribute("data-phase", "revealed");
    await page.waitForTimeout(500);
    await action(page, "tr-worked").tap();
    await expect(task).toHaveAttribute("data-phase", "ready");
    // The clock's room is there before it: the cube stays where it was.
    const cube = async () => (await part(page, "cube-3d").boundingBox())?.y;
    const stood = await cube();
    await primary.tap();
    await expect(part(page, "tr-clock")).not.toBeEmpty();
    expect(await cube()).toBe(stood);
    await page.waitForTimeout(500);
    await primary.tap();
    await page.waitForTimeout(500);
    await action(page, "tr-worked").tap();
    await expect(task).toHaveAttribute("data-phase", "ready");

    // Worth it? puts its two answers where Start was.
    const was = await part(page, "tr-scramble").textContent();
    await inSetup(page, () => choose(action(page, "tr-level"), "worth"));
    await expect(part(page, "tr-scramble")).not.toHaveText(was as string);
    await twice("tr-primary", 0.3);
    await expect(task).toHaveAttribute("data-phase", "plan");
    await expect(action(page, "tr-worth")).toHaveCount(2);
    await expect(primary).toHaveCount(0);
  });

  test("a double tap on Check in X-cross still shows how the solution did", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/trainers/xcross/practice"));
    const task = page.locator('[data-part="tr-task"][data-trainer="xcross"]');
    const primary = action(page, "tr-primary");
    await expect(task).toHaveAttribute("data-phase", "ready");
    await primary.tap();
    await page.waitForTimeout(500);
    await action(page, "tr-enter").tap();
    const best = (await task.getAttribute("data-test-best")) as string;
    await part(page, "tr-field").fill(best);
    await expect(primary).toHaveText("Check");
    await page.waitForTimeout(500);
    const box = await primary.boundingBox();
    if (!box) throw new Error("no Check");
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await tapTwice(page, x, y);
    await page.waitForTimeout(500);
    await expect(task).toHaveAttribute("data-phase", "revealed");
    await expect(part(page, "tr-verdict")).toContainText(
      String(best.split(" ").length),
    );
    // A press of its own goes on.
    await action(page, "tr-next").tap();
    await expect(task).toHaveAttribute("data-phase", "ready");
  });

  test("two buttons pressed one right after the other both hear it", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/train/f2l/drill/known"));
    await action(page, "case-start").tap();
    await page.waitForTimeout(500);
    await action(page, "case-stop").tap();
    await page.waitForTimeout(500);
    const middle = async (name: string) => {
      const box = await action(page, name).boundingBox();
      if (!box) throw new Error(`no ${name}`);
      return [box.x + box.width / 2, box.y + box.height / 2] as const;
    };
    const [missX, missY] = await middle("case-not-yet");
    // Again comes where It worked stood, on the other side.
    const [againX, againY] = await middle("case-worked");
    await page.touchscreen.tap(missX, missY);
    await expect(action(page, "case-try")).toBeVisible();
    await page.touchscreen.tap(againX, againY);
    await expect(
      action(page, "case-done").or(action(page, "case-start")),
    ).toBeVisible();
  });

  test("choosing a slot leaves the slots where they are", async ({ page }) => {
    await page.goto(at("learn-fast", "#/train/f2l/learn"));
    const row = part(page, "slot-choice");
    await expect(row).toBeVisible();
    const before = await row.boundingBox();
    await row.locator('[data-slot="fl"]').tap();
    await expect(page).toHaveURL(/f2l-left/);
    await expect(row).toBeVisible();
    expect((await row.boundingBox())?.y).toBe(before?.y);
  });

  test("a letter past the six sides is told on a case's page too, to a person who learns", async ({
    page,
  }) => {
    const told = page.locator(
      '[data-part="train-case-pages"] [data-part="play-letters"]',
    );
    const open = async (state: string) => {
      await page.goto(at(state, "#/train/oll/learn"));
      await page.getByRole("button", { name: /^OLL 20,/ }).tap();
      await expect(part(page, "train-case-title").first()).toBeVisible();
    };
    await open("empty");
    await expect(told).toContainText("M is the middle layer");
    await open("learn-fast");
    await expect(told).toHaveCount(0);
  });

  test("in another slot everybody is told how the picture is held", async ({
    page,
  }) => {
    await page.goto(at("learn-fast", "#/train/f2l-back-left/drill"));
    await expect(
      action(page, "case-try").or(action(page, "case-start")).first(),
    ).toBeVisible();
    if (await action(page, "case-try").isVisible())
      await action(page, "case-try").tap();
    await expect(part(page, "try-hold")).toContainText("on the left");
  });
});

test.describe("on a phone on its side", () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });

  test("the time attack has its start and its stop", async ({ page }) => {
    await page.goto(at("learn-ten", "#/trainers/pll/practice/attack"));
    const plates = part(page, "tr-actions");
    await expect(plates).toBeVisible();
    await plates.getByRole("button", { name: "Start" }).tap();
    await expect(plates).toContainText(/Stop|Next/);
    const box = await plates.boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(390);
  });
});

test("a set left half way goes on where it was, a reload in between or not", async ({
  page,
}) => {
  await page.goto(at("empty", "#/train/pll/drill"));
  await tried(page);
  const bars = part(page, "run-progress");
  const many = await bars.locator("i").count();
  const now = page.locator('[data-part="run-room"]');
  const which = await now.getAttribute("data-case-now");
  const done = await bars.getAttribute("aria-valuenow");
  await page.keyboard.press("Escape");
  await expect(part(page, "practice")).toBeVisible();
  await page.evaluate(() => {
    location.hash = "#/train/pll/drill";
  });
  await expect(bars).toHaveAttribute("aria-valuenow", done ?? "");
  await expect(bars.locator("i")).toHaveCount(many);
  await expect(now).toHaveAttribute("data-case-now", which ?? "");
});

test("a case missed and skipped fills nothing in the bar", async ({ page }) => {
  await page.goto(at("empty", "#/train/oll/drill"));
  const bars = part(page, "run-progress");
  await tried(page, false);
  await action(page, "case-skip").click();
  await expect(bars.locator("i").first()).toHaveAttribute("data-skipped", "");
  await expect(bars).toHaveAttribute("aria-valuenow", "0");
  const full = await bars
    .locator("i > b")
    .evaluateAll((all) => all.map((each) => getComputedStyle(each).scale));
  expect(full.every((scale) => scale.startsWith("0"))).toBe(true);
});

test("one answer does not change the first screen of a person who knows it all", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(at("learn-known", "#/train/pll/drill"));
  await tried(page);
  await page.evaluate(() => {
    location.hash = "#/trainers/learn";
  });
  await expect(part(page, "practice")).toHaveAttribute("data-for", "expert");
  await expect(part(page, "practice-puzzles")).toBeVisible();
  await expect(action(page, "practice-go")).toHaveText("Go on with PLL");
});

test("a set's name in Find leads to the set, and a word is not found inside another", async ({
  page,
}) => {
  await page.goto(at("learn-ten", "#/trainers/all", "ru"));
  const field = part(page, "everything-field");
  const found = part(page, "everything");
  // The cases have come once one is found by its name.
  await field.fill("Jb");
  await expect(found.locator('[data-section="cases"] a')).not.toHaveCount(0);
  await field.fill("pll");
  await expect(found.locator('[data-section="cases"]')).toHaveCount(0);
  await field.fill("пара");
  await expect(found.locator("a").first()).toBeVisible();
  await expect(found).not.toContainText("Паритет");
});

test("a try leaves the list beside it where it was", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(at("learn-fast", "#/train/coll/learn"));
  const tiles = page.locator("li[data-case-id] button");
  await expect(tiles.last()).toBeVisible();
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await tiles.last().click();
  await expect(action(page, "case-try")).toBeVisible();
  const was = await page.evaluate(() => window.scrollY);
  expect(was).toBeGreaterThan(100);
  await action(page, "case-try").click();
  await expect(action(page, "case-start")).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(was);
});
