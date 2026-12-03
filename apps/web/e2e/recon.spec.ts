import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, spaceStarts } from "./helpers";

// A solve's reconstruction (screens/Reconstruction.tsx; DESIGN.md section 8a): written a
// step a line in the solve's window, named from the cube, counted, copied and pasted.
const at = (state: string) =>
  `/?state=${state}&lang=en&theme=dark&now=2026-11-22T12:00`;
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`).first();
const field = (page: Page) => page.locator('[data-part="recon-field"]');
const lines = (page: Page) =>
  page.locator('[data-part="recon-sheet"] [data-part="recon-text"]');

// The steps of the made-up solve the `recon` states plant (src/testing/seed.ts).
const STEPS = [
  ["z2", "inspection"],
  ["R' F D2 L' B' D'", "cross"],
  ["U R' U' R", "1st pair"],
  ["U' L U L'", "2nd pair"],
  ["U2 L' U' L", "3rd pair"],
  ["U R U' R' U R U' R'", "4th pair"],
  ["F R U R' U' F'", "OLL"],
  ["R U' R U R U R U' R' U' R2", "PLL"],
  ["U2", "AUF"],
] as const;
const WHOLE = STEPS.map(([moves, name]) => `${moves} // ${name}`).join("\n");

test("steps typed a line each take their names from the cube, and are kept", async ({
  page,
}) => {
  await page.goto(at("recon-empty"));
  await expect(field(page)).toBeFocused();
  for (const [moves] of STEPS.slice(0, -1)) {
    await page.keyboard.type(moves);
    await page.keyboard.press("Enter");
  }
  // Every finished line has the name of what it did; nothing was typed after `//`.
  await expect(field(page)).toHaveValue(
    `${STEPS.slice(0, -1)
      .map(([moves, name]) => `${moves} // ${name}`)
      .join("\n")}\n`,
  );
  await expect(part(page, "recon-verdict")).not.toHaveAttribute(
    "data-solved",
    "",
  );
  // The last line is offered its name, and Tab takes it.
  await page.keyboard.type("U2");
  await expect(part(page, "recon-offer")).toHaveText(" // AUF");
  await page.keyboard.press("Tab");
  await expect(field(page)).toHaveValue(WHOLE);
  await expect(part(page, "recon-verdict")).toHaveText("Solved");
  await expect(action(page, "recon-metric")).toHaveText("44 STM");
  await expect(part(page, "recon-totals")).toContainText("3.57 TPS");
  // The moves of each line, in their column.
  await expect(
    page.locator('[data-part="recon-sheet"] [data-part="recon-count"]'),
  ).toHaveText(["", "6", "4", "4", "4", "8", "6", "11", "1"]);
  // Another way of counting, a press away.
  await action(page, "recon-metric").click();
  await expect(action(page, "recon-metric")).toHaveText("44 HTM");
  await action(page, "recon-metric").click();
  await expect(action(page, "recon-metric")).toHaveText("48 QTM");
  await action(page, "recon-metric").click();
  await action(page, "recon-metric").click();
  await expect(action(page, "recon-metric")).toHaveText("44 STM");

  // Esc goes back to the solve, where the steps stand under the comment.
  await field(page).focus();
  await page.keyboard.press("Escape");
  const summary = part(page, "recon-summary");
  await expect(summary).toBeVisible();
  await expect(summary.locator('[data-part="recon-text"]')).toHaveCount(9);
  await expect(summary).toContainText("Solved");
  // E opens it again as it was left.
  await page.keyboard.press("e");
  await expect(field(page)).toHaveValue(WHOLE);
  // One undo takes the whole sitting back.
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(part(page, "recon-summary")).toHaveCount(0);
  await expect(action(page, "recon-open")).toBeVisible();
});

test("a cross that solved a pair is named so, and a mistyped move is marked, not named", async ({
  page,
}) => {
  await page.goto(at("recon-empty"));
  await expect(field(page)).toBeFocused();
  // The cross and the first pair on one line.
  await page.keyboard.type("z2\nR' F D2 L' B' D' U R' U' R\n");
  await expect(lines(page).nth(1)).toContainText("// xcross");
  // A person's own word for a line is never replaced.
  await page.keyboard.type("U' L U L' // my pair\n");
  await expect(lines(page).nth(2)).toContainText("// my pair");
  // Not a move of this cube: marked, counted as nothing, and the cube stays where it was.
  await page.keyboard.type("U2 Lq");
  await expect(lines(page).nth(3).locator('[data-token="invalid"]')).toHaveText(
    "Lq",
  );
  await expect(part(page, "recon-verdict")).toHaveText("Not solved");
});

test("the step menu writes a name, the cross in its forms, and takes one off", async ({
  page,
}) => {
  await page.goto(at("recon-empty"));
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("R U R'");
  const step = action(page, "recon-step");
  await step.click();
  const list = page.locator('[data-part="choice-list"]');
  await expect(list).toBeVisible();
  await list.locator('[role="option"][data-value="OLL"]').click();
  await expect(field(page)).toHaveValue("R U R' // OLL");
  await expect(field(page)).toBeFocused();
  // The cross is one line of the menu; its forms stand on it.
  await step.click();
  await list
    .locator('[data-part="choice-forms"] [data-value="xxcross"]')
    .click();
  await expect(field(page)).toHaveValue("R U R' // xxcross");
  await expect(step).toHaveText("xxcross");
  // By the keys: down to the cross, right along its forms, Enter.
  await step.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(
    list.locator('[data-part="choice-forms"] [data-value="xcross"]'),
  ).toHaveAttribute("data-active", "true");
  await page.keyboard.press("Enter");
  await expect(field(page)).toHaveValue("R U R' // xcross");
  // Another method, its own steps.
  await action(page, "recon-method").click();
  await list.locator('[role="option"][data-value="roux"]').click();
  await step.click();
  await expect(list).toContainText("CMLL");
  await list.locator('[role="option"][data-value=""]').click();
  await expect(field(page)).toHaveValue("R U R'");
});

test("the cube follows the caret, the pointer and the steps under it", async ({
  page,
}) => {
  await page.goto(at("recon-edit"));
  await expect(field(page)).toHaveValue(WHOLE);
  const made = page.locator('[data-part="recon-sheet"] [data-at]');
  await expect(made).toHaveText("U2");
  // One step back: the move before the last is the one just made.
  await action(page, "recon-earlier").click();
  await expect(made).toHaveText("R2");
  await action(page, "recon-later").click();
  await expect(made).toHaveText("U2");
  await expect(action(page, "recon-later")).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  // The pointer on a move shows the cube after it; leaving gives the caret's back.
  await lines(page)
    .nth(1)
    .locator("[data-move]")
    .first()
    .hover({ force: true });
  await expect(made).toHaveText("R'");
  await expect(
    page.locator('[data-part="recon-sheet"] [data-after]'),
  ).not.toHaveCount(0);
  await part(page, "recon-stage").hover();
  await expect(made).toHaveText("U2");
  // The arrow keys are the field's own: the caret moves, and the cube with it.
  await field(page).focus();
  await page.keyboard.press(
    process.platform === "darwin" ? "Meta+ArrowUp" : "Control+Home",
  );
  await expect(made).toHaveCount(0);
  // Play from the start walks every move to the end.
  await action(page, "recon-play").click();
  await expect(action(page, "recon-play")).toHaveAttribute(
    "aria-label",
    "Pause",
  );
  await expect
    .poll(async () => Number(await made.getAttribute("data-t")))
    .toBeGreaterThan(2);
  await action(page, "recon-play").click();
  await expect(action(page, "recon-play")).toHaveAttribute(
    "aria-label",
    "Play",
  );
});

test("Copy gives the block cubers post, and a pasted block fills the editor", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "clipboard permissions are Chromium's");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(at("recon-edit"));
  await expect(field(page)).toHaveValue(WHOLE);
  await action(page, "recon-copy").click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const scramble =
    "D2 L2 D L D L' D' L' D' L' D L' F D L D' L' F' L D L' D' L D L' D' R' D R D2 R D' R' D L' D L D' U B R U2 F' L";
  expect(copied.split("\n")).toEqual([
    expect.stringContaining("12.34"),
    `Scramble: ${scramble}`,
    "",
    ...WHOLE.split("\n"),
    "",
    "44 STM, 3.57 TPS",
  ]);
  // The same block pasted over everything: the steps come back, without the rest.
  await field(page).focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await expect(field(page)).toHaveValue("");
  await page.keyboard.press("ControlOrMeta+v");
  await expect(field(page)).toHaveValue(WHOLE);
  // The editor's own undo: the paste, then the erasing.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(field(page)).toHaveValue("");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(field(page)).toHaveValue(WHOLE);
});

test("a comment keeps its lines, and one that is the moves becomes the reconstruction", async ({
  page,
}) => {
  await page.goto(at("recon-empty"));
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Escape");
  const comment = page.locator('textarea[name="solve-comment"]');
  await comment.fill("");
  await comment.focus();
  await page.keyboard.type("lost the cross");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("good last layer");
  await page.keyboard.press("Enter");
  await expect(comment).not.toBeFocused();
  await expect(comment).toHaveValue("lost the cross\ngood last layer");
  // The solve's line on the timer shows both, on one line with a mark between.
  await part(page, "solve-window")
    .locator('[data-action="dialog-close"]')
    .click();
  await expect(part(page, "solve-window")).toHaveCount(0);

  // A comment that is the solve's moves is what the editor opens with.
  await page.goto(at("recon-empty"));
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Escape");
  const moves = "z2 F' L D R' D2 U L' U L R' U R U2 L U L'";
  await comment.fill(moves);
  await comment.press("Enter");
  await expect(comment).toHaveValue(moves);
  await action(page, "recon-open").click();
  await expect(field(page)).toHaveValue(moves);
  await page.keyboard.press("Escape");
  // It moved: the steps are the reconstruction, the comment is free.
  await expect(part(page, "recon-summary")).toContainText("z2 F' L D R'");
  await expect(comment).toHaveValue("");
  // One undo puts both back.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(part(page, "recon-summary")).toHaveCount(0);
  await expect(comment).toHaveValue(moves);
});

// Every way out of the editor gives the keys back to the timer: Space right after must
// start the next attempt (the solve window's own rule; e2e/sweep.spec.ts goes wider).
for (const way of [
  "its ×",
  "Esc twice from the field",
  "Esc twice from a control",
  "a press beside the window",
  "back to the solve, then Esc",
  "back to the solve, then its ×",
] as const)
  test(`Space starts the timer after the editor is left by ${way}`, async ({
    page,
  }) => {
    await page.goto("/?state=session");
    await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
      { timeout: 15_000 },
    );
    await action(page, "solve-show").first().click();
    const win = page.locator('dialog[data-part="solve-window"]');
    await expect(win).toBeVisible();
    await win.locator('[data-action="recon-open"]').click();
    await expect(field(page)).toBeFocused();
    await page.keyboard.type("R U R' U'");
    const close = win.locator('[data-action="dialog-close"]');
    if (way === "its ×") await close.click();
    else if (way === "Esc twice from the field") {
      await page.keyboard.press("Escape");
      await expect(field(page)).toHaveCount(0);
      await page.keyboard.press("Escape");
    } else if (way === "Esc twice from a control") {
      await action(page, "recon-play").click();
      await page.keyboard.press("Escape");
      await expect(field(page)).toHaveCount(0);
      await page.keyboard.press("Escape");
    } else if (way === "a press beside the window")
      await page.mouse.click(6, 6);
    else {
      await action(page, "recon-back").click();
      // What was written stands in the solve's window.
      await expect(part(page, "recon-summary")).toContainText("R U R' U'");
      if (way === "back to the solve, then Esc")
        await page.keyboard.press("Escape");
      else await close.click();
    }
    // A person's fastest: Space follows within a few frames.
    await page.waitForTimeout(50);
    // Nothing stands over the timer any more, so the answer is about Space itself.
    await expect(page.locator("dialog[open]:not([data-leaving])")).toHaveCount(
      0,
    );
    expect(await spaceStarts(page)).toBeNull();
  });

test.describe("on a phone", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("the move keys write: a face, the same again, its turn, a new step", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "firefox", "no mobile emulation");
    await page.goto(at("recon-empty"));
    const pad = part(page, "recon-pad");
    await expect(pad).toBeVisible();
    // The system's keyboard stays down: the field takes no keys of its own.
    await expect(field(page)).toHaveAttribute("inputmode", "none");
    const key = (name: string) => pad.locator(`[data-key="${name}"]`);
    await key("R").tap();
    await expect(field(page)).toHaveValue("R");
    // The same key again at once turns the move on: R2, R', and away.
    await key("R").tap();
    await expect(field(page)).toHaveValue("R2");
    await key("R").tap();
    await expect(field(page)).toHaveValue("R'");
    await key("U").tap();
    await key("'").tap();
    await expect(field(page)).toHaveValue("R' U'");
    await key("F").tap();
    await key("w").tap();
    await key("2").tap();
    await expect(field(page)).toHaveValue("R' U' Fw2");
    await key("erase").tap();
    await expect(field(page)).toHaveValue("R' U'");
    await key("step").tap();
    await key("x").tap();
    await expect(field(page)).toHaveValue(/\nx$/);
    // The cube is over the text and the keys under it, all in the screen.
    const cube = await part(page, "cube-3d").boundingBox();
    const keys = await pad.boundingBox();
    const text = await part(page, "recon-scroll").boundingBox();
    expect(cube && text && cube.y + cube.height <= text.y + 1).toBe(true);
    expect(keys && text && text.y + text.height <= keys.y + 1).toBe(true);
    expect(keys && keys.y + keys.height <= 844).toBe(true);
    // Words are the system keyboard's: the key for it gives the field its keys back.
    await key("keyboard").tap();
    await expect(field(page)).toHaveAttribute("inputmode", "text");
    await expect(pad).toHaveCount(0);
    await action(page, "recon-pad-back").tap();
    await expect(part(page, "recon-pad")).toBeVisible();
  });
});

test.describe("on a phone on its side", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 874, height: 402 },
  });

  test("the clock, the steps and the speed under the cube are whole", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "firefox", "no mobile emulation");
    await page.goto(at("recon-edit"));
    await expect(part(page, "cube-3d")).toBeVisible();
    // The speed read `0.…` in the iPhone app: its column held three things on one line.
    await action(page, "recon-speed").tap();
    await page.locator('[role="option"]', { hasText: "0.25×" }).tap();
    await expect(action(page, "recon-speed")).toHaveText("0.25×");
    for (const name of ["recon-clock", "choice-value"]) {
      const cut = await page
        .locator(`[data-part="recon-under"] [data-part="${name}"]`)
        .evaluate((element) => element.scrollWidth > element.clientWidth);
      expect(cut, name).toBe(false);
    }
    const under = await part(page, "recon-under").boundingBox();
    const stage = await part(page, "recon-stage").boundingBox();
    expect(
      under && stage && under.x + under.width <= stage.x + stage.width + 1,
    ).toBe(true);
  });
});

test.describe("on the smallest phone", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 375, height: 667 },
  });

  test("with the system's keyboard up the line being typed is in sight", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "firefox", "no mobile emulation");
    await page.goto(at("recon-edit"));
    const words = page.locator('[data-key="keyboard"]');
    await expect(words).toBeVisible();
    await words.tap();
    await expect(field(page)).toHaveAttribute("inputmode", "text");
    // The keyboard's height as an iPhone SE's (input/keyboard-inset.ts keeps it there).
    await page.evaluate(() =>
      document.documentElement.style.setProperty("--keyboard-inset", "301px"),
    );
    // On an iPhone SE the line stood cut under the cube, a third of it in sight.
    await expect(part(page, "recon-stage")).toBeHidden();
    const scroll = await part(page, "recon-scroll").boundingBox();
    expect(scroll && scroll.height >= 100).toBe(true);
  });
});
