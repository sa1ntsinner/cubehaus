import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, choose, spaceStarts, still } from "./helpers";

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
/** The text as the field holds it: no line breaks between a `//` and its name, nor in it. */
const held = (text: string) =>
  text.replace(/\/\/ (?:\S{1,5} )?/g, (all) => all.replaceAll(" ", "\u00a0"));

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
    held(
      `${STEPS.slice(0, -1)
        .map(([moves, name]) => `${moves} // ${name}`)
        .join("\n")}\n`,
    ),
  );
  await expect(part(page, "recon-verdict")).not.toHaveAttribute(
    "data-solved",
    "",
  );
  // The last line is offered its name, and Tab takes it.
  await page.keyboard.type("U2");
  await expect(part(page, "recon-offer")).toHaveText(" // AUF");
  await page.keyboard.press("Tab");
  await expect(field(page)).toHaveValue(held(WHOLE));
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

  // Esc goes back to the solve, whose plate has a cell for it.
  await field(page).focus();
  await page.keyboard.press("Escape");
  const summary = part(page, "solve-recon");
  await expect(summary).toBeVisible();
  await expect(summary).toContainText("Solved");
  // E opens it again as it was left.
  await page.keyboard.press("e");
  await expect(field(page)).toHaveValue(held(WHOLE));
  // One undo takes the whole sitting back.
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(part(page, "solve-recon")).toHaveCount(0);
  // With none written, the way into the editor is in the window's More.
  await action(page, "solve-more").click();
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
  // It is not judged while it is being written.
  await expect(part(page, "recon-verdict")).not.toContainText("Lq");
  await page.keyboard.type(" ");
  // The foot names the word: "Not solved" would blame the solution for it.
  await expect(part(page, "recon-verdict")).toHaveText(
    "“Lq” is not a move of a 3×3.",
  );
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
  await expect(field(page)).toHaveValue(held("R U R' // OLL"));
  await expect(field(page)).toBeFocused();
  // The cross is one line of the menu; its forms stand on it.
  await step.click();
  await list
    .locator('[data-part="choice-forms"] [data-value="xxcross"]')
    .click();
  await expect(field(page)).toHaveValue(held("R U R' // xxcross"));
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
  await expect(field(page)).toHaveValue(held("R U R' // xcross"));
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
  await expect(field(page)).toHaveValue(held(WHOLE));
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
  await expect(field(page)).toHaveValue(held(WHOLE));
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
  await expect(field(page)).toHaveValue(held(WHOLE));
  // What is picked in the field and copied by the keys is the text as it is written.
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+c");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(WHOLE);
  // The editor's own undo: the paste, then the erasing.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(field(page)).toHaveValue("");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(field(page)).toHaveValue(held(WHOLE));
  // Nor is a space the field held left in the text when its slash is taken out.
  await field(page).evaluate((field) => {
    const area = field as HTMLTextAreaElement;
    const at = area.value.indexOf("//") + 1;
    area.setSelectionRange(at, at);
  });
  await page.keyboard.press("Backspace");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+c");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    WHOLE.replace("//", "/"),
  );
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
  await action(page, "solve-more").click();
  await action(page, "recon-open").click();
  await expect(field(page)).toHaveValue(moves);
  await page.keyboard.press("Escape");
  // It moved: the steps are the reconstruction, the comment is free.
  await expect(part(page, "solve-recon")).toBeVisible();
  await expect(comment).toHaveValue("");
  // One undo puts both back.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(part(page, "solve-recon")).toHaveCount(0);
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
    // Opened with the pointer: the session's best, the newest solve here.
    await page
      .locator('[data-part="stats-totals"] button')
      .filter({ hasText: "8.28" })
      .first()
      .click();
    const win = page.locator('dialog[data-part="solve-window"]');
    await expect(win).toBeVisible();
    await win.locator('[data-action="solve-more"]').click();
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
      await expect(part(page, "solve-recon")).toBeVisible();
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
    await key("erase").tap();
    await expect(field(page)).toHaveValue("");
    // The same key again at once (within 450 ms) turns the move on: R2, R', and away.
    // The page itself presses, at a finger's pace: two taps sent from outside came more
    // than those 450 ms apart on a busy machine, and are then two moves, as they should be.
    const quick = (name: string, times: number, apart: number) =>
      key(name).evaluate(
        async (button, { times, apart }) => {
          const { x, y, width, height } = button.getBoundingClientRect();
          const at = { clientX: x + width / 2, clientY: y + height / 2 };
          const init = { bubbles: true, cancelable: true, ...at };
          const touch = { ...init, pointerId: 9, pointerType: "touch" };
          for (let i = 0; i < times; i++) {
            if (i > 0) await new Promise((done) => setTimeout(done, apart));
            const on = document.elementFromPoint(at.clientX, at.clientY);
            on?.dispatchEvent(new PointerEvent("pointerdown", touch));
            on?.dispatchEvent(new PointerEvent("pointerup", touch));
            on?.dispatchEvent(new MouseEvent("click", init));
          }
        },
        { times, apart },
      );
    await quick("R", 2, 80);
    await expect(field(page)).toHaveValue("R2");
    await key("erase").tap();
    await expect(field(page)).toHaveValue("");
    await quick("R", 2, 500);
    await expect(field(page)).toHaveValue("R R");
    await key("erase").tap();
    await key("erase").tap();
    await expect(field(page)).toHaveValue("");
    await quick("R", 3, 80);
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

// A reconstruction for one's own scramble (screens/OwnRecon.tsx; DESIGN.md section 8a,
// *Your own scramble*): typed or pasted, kept as a draft, then a solve of the session.
const OWN_SOLUTION = "F R B' U2 L' D B2 R F' D2 L U2 R2 B' L2 D' F2 U' R";
const invert = (moves: string) =>
  moves
    .split(" ")
    .reverse()
    .map((move) =>
      move.endsWith("2") ? move : move.endsWith("'") ? move[0] : `${move}'`,
    )
    .join(" ");
const OWN_SCRAMBLE = invert(OWN_SOLUTION);
const ownField = (page: Page) => part(page, "own-scramble-field");
const ownTime = (page: Page) => part(page, "own-time");
const scrambleReady = (page: Page) =>
  page
    .locator('[data-part="scramble"] [data-move]')
    .first()
    .waitFor({ timeout: 15_000 });
const ownWindow = (page: Page) =>
  page.locator("dialog[data-own][open]:not([data-leaving])");

test("own scramble: typed, checked, reconstructed, replayed, kept and added to the session", async ({
  page,
}) => {
  // A database of its own (no test state), so a reload keeps what was written.
  await page.goto("/?lang=en&theme=dark");
  await scrambleReady(page);
  await page.keyboard.press("Shift+E");
  await expect(ownWindow(page)).toBeVisible();
  await expect(ownField(page)).toBeFocused();
  // A word that is no move is named, and nothing can be added yet.
  await page.keyboard.type("R U Q R'");
  await expect(part(page, "own-scramble-note")).toHaveText(
    "“Q” is not a move of a 3×3.",
  );
  await expect(action(page, "own-save")).toHaveAttribute(
    "data-waiting",
    "true",
  );
  await ownField(page).fill(OWN_SCRAMBLE);
  await expect(part(page, "own-scramble-note")).toHaveText("");
  // Space in the window is typing, never the timer.
  await page.keyboard.press("Space");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  // Enter goes on to the time, and from there to the reconstruction.
  await page.keyboard.press("Enter");
  await expect(ownTime(page)).toBeFocused();
  await page.keyboard.type("nine");
  await expect(part(page, "own-time-note")).toContainText("12.34");
  await ownTime(page).fill("9.87");
  await page.keyboard.press("Enter");
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(OWN_SOLUTION);
  await expect(part(page, "recon-verdict")).toHaveText("Solved");
  await expect(part(page, "recon-totals")).toContainText("1.93 TPS");
  // The replay runs on the solve's clock, here at four times its pace.
  await choose(action(page, "recon-speed"), "4");
  await action(page, "recon-play").click();
  await expect(part(page, "recon-clock")).toHaveAttribute(
    "data-running",
    "true",
  );
  await expect(part(page, "recon-clock")).not.toHaveAttribute(
    "data-running",
    "true",
    { timeout: 6000 },
  );
  await expect(part(page, "recon-clock")).toHaveText("9.87");
  // Esc goes back to the window, where the steps stand.
  await field(page).focus();
  await page.keyboard.press("Escape");
  await expect(part(page, "recon-summary")).toContainText("Solved");

  // A reload loses nothing: the draft is on the device.
  await page.reload();
  await scrambleReady(page);
  await page.keyboard.press("Shift+E");
  await expect(ownWindow(page)).toBeVisible();
  await expect(ownTime(page)).toHaveValue("9.87");
  await expect(part(page, "recon-summary")).toContainText("Solved");

  // Added, it is a solve of the session and opens in its window.
  await action(page, "own-save").click();
  await expect(ownWindow(page)).toHaveCount(0);
  const solve = page.locator(
    'dialog[data-part="solve-window"][open]:not([data-own])',
  );
  await expect(solve).toBeVisible();
  await expect(solve.locator('[data-part="solve-window-time"]')).toHaveText(
    "9.87",
  );
  await expect(solve.locator('[data-part="solve-recon"]')).toContainText(
    "Solved",
  );
  await page.keyboard.press("Escape");
  // The newest solve of the session, large on the timer.
  await expect(page.locator('main [data-part="time"]')).toHaveText("9.87");

  // Kept after a reload, as any solve; the draft is gone.
  await page.reload();
  await scrambleReady(page);
  await page
    .locator('main [data-part="solves"] button', { hasText: "9.87" })
    .press("Enter");
  await expect(solve).toBeVisible();
  await expect(
    solve.locator('[data-part="solve-window-scramble"]'),
  ).toContainText(OWN_SCRAMBLE.split(" ")[0] as string);
  await expect(solve.locator('[data-part="solve-recon"]')).toContainText(
    "Solved",
  );
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+E");
  await expect(ownWindow(page)).toBeVisible();
  await expect(ownField(page)).toHaveValue("");
  await expect(ownTime(page)).toHaveValue("");
});

test("own scramble: a big cube is told by its scramble, and a draft without a time is not added", async ({
  page,
}) => {
  await page.goto(at("session"));
  await scrambleReady(page);
  await page.keyboard.press("Shift+E");
  await expect(ownField(page)).toBeFocused();
  await page.keyboard.type(`${"R U F ".repeat(10)}Rw Uw2 Fw'`);
  await expect(action(page, "own-puzzle")).toHaveText(/4×4/);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("Fw Uw2' Rw'");
  // No time: the replay keeps a pace of its own, and TPS is not said.
  await expect(part(page, "recon-totals")).not.toContainText("TPS");
  await page.keyboard.press("Escape");
  await action(page, "own-save").click();
  await expect(ownTime(page)).toBeFocused();
  await expect(part(page, "own-time-note")).toHaveText(
    "The time is needed to add it to the session.",
  );
  await expect(ownWindow(page)).toBeVisible();
  // Clear starts again.
  await action(page, "own-clear").click();
  await expect(ownField(page)).toHaveValue("");
  await expect(ownField(page)).toBeFocused();
});

test.describe("own scramble on a phone", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("from the session name's menu, written with the move keys and added", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "firefox", "no mobile emulation");
    await page.goto(at("session"));
    await scrambleReady(page);
    const name = page.locator('[data-part="sessions"] > button').first();
    await expect(name).toBeVisible();
    // A held press on the session's name opens its menu.
    await name.dispatchEvent("pointerdown", {
      pointerType: "touch",
      isPrimary: true,
    });
    await action(page, "session-own").tap();
    await expect(ownWindow(page)).toBeVisible();
    await ownField(page).fill(
      "R U R' U' F2 D L2 B R2 U2 L' D2 F R' B2 D' L U2 R' F'",
    );
    await ownTime(page).fill("12.5");
    await ownTime(page).blur();
    // The whole window is on the screen.
    await expect(action(page, "own-save")).toBeInViewport({ ratio: 1 });
    await action(page, "recon-open").tap();
    const pad = part(page, "recon-pad");
    await expect(pad).toBeVisible();
    await pad.locator('[data-key="R"]').tap();
    await pad.locator('[data-key="U"]').tap();
    await expect(field(page)).toHaveValue("R U");
    await action(page, "recon-back").tap();
    await expect(part(page, "recon-summary")).toBeVisible();
    await action(page, "own-save").tap();
    await expect(ownWindow(page)).toHaveCount(0);
    await expect(
      page.locator('dialog[data-part="solve-window"][open]:not([data-own])'),
    ).toBeVisible();
  });
});

for (const [width, height] of [
  [744, 1133],
  [768, 1024],
  [820, 1180],
] as const)
  test.describe(`the editor on an upright tablet, ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });

    test("a step and its name stand on one line, and no // is left without its word", async ({
      page,
    }) => {
      /** The comments that go over two lines, and whether the field breaks as the text. */
      const breaks = () =>
        page.locator('[data-part="recon-sheet"]').evaluate((sheet) => {
          const field = sheet.querySelector("textarea");
          const text = sheet.querySelector('[data-part="recon-text"]');
          const range = document.createRange();
          const split: string[] = [];
          const parted: string[] = [];
          for (const comment of sheet.querySelectorAll(
            '[data-token="comment"]',
          )) {
            const node = comment.firstChild as Text;
            const top = (at: number) => {
              range.setStart(node, at);
              range.setEnd(node, at + 1);
              return Math.round(range.getBoundingClientRect().top);
            };
            if (top(node.length - 1) > top(0)) split.push(node.data);
            if (top(3) > top(0)) parted.push(node.data);
          }
          return {
            split,
            parted,
            over: field && field.scrollHeight - field.clientHeight,
            // To the pixel: clientWidth is a whole number of them.
            apart:
              !field ||
              !text ||
              Math.abs(
                field.clientWidth -
                  text.clientWidth +
                  Number.parseFloat(getComputedStyle(text).paddingInlineEnd),
              ) > 1.01,
          };
        });
      await page.goto(at("recon-edit"));
      await expect(field(page)).toBeFocused();
      await expect.poll(breaks).toEqual({
        split: [],
        parted: [],
        over: 0,
        apart: false,
      });
      await still(page);
      const window = await page
        .locator('dialog[data-part="solve-window"]')
        .boundingBox();
      expect(window?.width).toBe(Math.min(800, width - 32));
      // Any step, however long: its // goes down with the word.
      const long = "U R U' R' U R U' R' F R F' U2 R U R'".split(" ");
      for (let turns = 7; turns <= long.length; turns++) {
        await field(page).fill(
          `${long.slice(0, turns).join(" ")} // PLL\nU2 // AUF`,
        );
        await expect
          .poll(breaks, `${turns} turns`)
          .toMatchObject({ parted: [], over: 0, apart: false });
      }
    });
  });

// The sheet gives up some of its width so that no // is left without its name. Decided
// anew at every letter, it set the finished lines over while a name was typed in another.
for (const [width, height, touch] of [
  [768, 1024, true],
  [820, 1180, true],
  [390, 844, true],
  [320, 568, true],
  [1280, 800, false],
] as const)
  test.describe(`typing in one line, ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch });
    test("moves no other", async ({ page }) => {
      test.setTimeout(120_000);
      await page.goto(at("recon-edit"));
      await expect(field(page)).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await still(page);
      const sheet = page.locator('[data-part="recon-sheet"]');
      /** Where every part of the other lines stands in its line. */
      const others = (typed: number) =>
        sheet.evaluate(
          (sheet, typed) =>
            [...sheet.querySelectorAll('[data-part="recon-line"]')]
              .filter((_, index) => index !== typed)
              .map((line) => {
                const from = line.getBoundingClientRect();
                return [...line.querySelectorAll("[data-move], [data-token]")]
                  .flatMap((part) => [...part.getClientRects()])
                  .map(({ left, top }) =>
                    [left - from.left, top - from.top].map(Math.round).join(),
                  )
                  .join(" ");
              }),
          typed,
        );
      const turns = "U R U' R' U R U' R' F R F' U2 R U R'".split(" ");
      const done = [
        `${turns.slice(0, 9).join(" ")} // 1st pair`,
        `${turns.slice(0, 13).join(" ")} // 2nd pair`,
      ];
      for (const line of [2, 0])
        for (let length = 7; length <= turns.length; length += 2) {
          const before = turns.slice(0, length).join(" ");
          const all = done.toSpliced(line, 0, before);
          await field(page).fill(all.join("\n"));
          const caret = all.slice(0, line + 1).join("\n").length;
          await field(page).evaluate(
            (field, caret) =>
              (field as HTMLTextAreaElement).setSelectionRange(caret, caret),
            caret,
          );
          const stood = await others(line);
          for (const letter of " // PLL") {
            await page.keyboard.insertText(letter);
            expect(
              await others(line),
              `“${letter}” after ${length} turns in line ${line + 1}`,
            ).toEqual(stood);
          }
          // The field breaks its lines where the text under it does.
          expect(
            await sheet.evaluate((sheet) => {
              const field = sheet.querySelector("textarea");
              return field && field.scrollHeight - field.clientHeight;
            }),
          ).toBe(0);
        }
    });
  });

// One width for the whole sheet could not keep both: as a long solve was typed, a finished
// line was left with its // at the end and its name alone under it.
for (const [width, height, touch] of [
  [320, 568, true],
  [375, 667, true],
  [390, 844, true],
  [430, 932, true],
  [768, 1024, true],
  [1280, 800, false],
] as const)
  test.describe(`a solve with long steps typed from nothing, ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch });
    test("keeps every // with its name and every other line where it stands", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await page.goto(at("recon-empty"));
      await expect(field(page)).toBeFocused();
      await page.evaluate(() => document.fonts.ready);
      await still(page);
      /** Each line: where its parts stand in it, and whether its // is without the name. */
      const look = () =>
        page.locator('[data-part="recon-sheet"]').evaluate((sheet) => {
          const range = document.createRange();
          const field = sheet.querySelector("textarea");
          return {
            over: field && field.scrollHeight - field.clientHeight,
            lines: [
              ...sheet.querySelectorAll<HTMLElement>(
                '[data-part="recon-line"]',
              ),
            ].map((line) => {
              const from = line.getBoundingClientRect();
              const node = line.querySelector('[data-token="comment"]')
                ?.firstChild as Text | undefined;
              const top = (at: number) => {
                range.setStart(node as Text, at);
                range.setEnd(node as Text, at + 1);
                return range.getBoundingClientRect().top;
              };
              const name = node ? node.data.slice(2).search(/\S/) + 2 : 0;
              return {
                parted: name > 1 && top(name) - top(0) > 2,
                // A name of a step is short: in one piece it always has room.
                split:
                  name > 1 &&
                  top((node?.data.trimEnd().length ?? 1) - 1) - top(name) > 2,
                shape: [...line.querySelectorAll("[data-move], [data-token]")]
                  .flatMap((part) => [...part.getClientRects()])
                  .map(({ left, top }) =>
                    [left - from.left, top - from.top].map(Math.round).join(),
                  )
                  .join(" "),
              };
            }),
          };
        });
      const turns = "U R U' R' U R U' R' F R F' U2".split(" ");
      const solve = [
        "R' F D2 L' B' D' // cross",
        `${turns.slice(0, 11).join(" ")} // 1st pair`,
        `${turns.join(" ")} // 2nd pair`,
        `${turns.slice(0, 10).join(" ")} // 3rd pair`,
        `${turns.slice(0, 9).join(" ")} // 4th pair`,
        "U2 // AUF",
      ];
      let before = await look();
      for (const [line, written] of solve.entries()) {
        for (const letter of written) {
          await page.keyboard.type(letter);
          const now = await look();
          const where = `“${letter}” in line ${line + 1}`;
          expect(now.lines[line]?.parted, where).toBe(false);
          expect(now.lines.slice(0, line), where).toEqual(
            before.lines.slice(0, line),
          );
          expect(now.over, where).toBe(0);
          before = now;
        }
        await page.keyboard.press("Enter");
        before = await look();
        expect(
          before.lines.filter(({ parted, split }) => parted || split),
          `line ${line + 1} is finished`,
        ).toEqual([]);
      }
      await expect(field(page)).toHaveValue(held(`${solve.join("\n")}\n`));
      // A line finished long ago, written in again: the others stand.
      const first = solve[0]?.length ?? 0;
      await field(page).evaluate(
        (field, at) => (field as HTMLTextAreaElement).setSelectionRange(at, at),
        first,
      );
      for (const letter of " and a pair") {
        await page.keyboard.type(letter);
        const now = await look();
        expect(now.lines.slice(1)).toEqual(before.lines.slice(1));
        expect(now.lines[0]?.parted).toBe(false);
      }
      expect(
        await field(page).evaluate(
          (field) => (field as HTMLTextAreaElement).selectionStart,
        ),
      ).toBe(first + " and a pair".length);
    });
  });
