import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { choose, setResultEntry } from "./helpers";

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const solves = (page: Page) => part(page, "solves").locator("[data-solve-id]");

async function addTypedSolve(page: Page, time: string) {
  await expect(part(page, "scramble")).toHaveAttribute("data-ready", "true");
  const input = part(page, "entry-input");
  await input.fill(time);
  await input.press("Enter");
  await expect(part(page, "solve-time").first()).toHaveText(time);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await setResultEntry(page, "typing");
  await addTypedSolve(page, "12.34");
  await addTypedSolve(page, "10.00");
  await setResultEntry(page, "timer");
  await expect(part(page, "entry")).toHaveCount(0);
  await page.locator("main").focus();
});

test("Review Focus 5: typing 2 in the comment field changes no penalty", async ({
  page,
}) => {
  const newest = solves(page).first();
  await newest.locator('[data-action="solve-show"]').press("Enter");
  const comment = page.locator('dialog[data-part="solve-window"] textarea');
  await comment.press("Digit2");
  await expect(comment).toHaveValue("2");
  await comment.press("Enter");

  await expect(newest.locator('[data-part="solve-noted"]')).toHaveAttribute(
    "title",
    "// 2",
  );
  await expect(newest).toHaveAttribute("data-penalty", "ok");
  await expect(newest).toHaveAttribute("data-plus2", "0");
});

test("status-line Keys opens help and pointer dismissal restores focus", async ({
  page,
}) => {
  const keys = page.locator('[data-action="keys"]');
  const help = part(page, "keys-help");
  const close = help.locator(
    ':scope > [data-action="dialog-close"]:first-child',
  );
  await keys.click();
  await expect(close).toHaveText("Timer");
  await close.click();
  await expect(help).toHaveCount(0);
  await expect(keys).toBeFocused();

  await keys.click();
  await expect(help).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help).toHaveCount(0);
  await expect(keys).toBeFocused();
});

test("the palette close button restores the same focus as Escape", async ({
  page,
}) => {
  await setResultEntry(page, "typing");
  await page.setViewportSize({ width: 390, height: 844 });
  const input = part(page, "entry-input");
  await input.focus();
  const palette = part(page, "palette");
  const close = palette.locator(
    ':scope > [data-action="dialog-close"]:first-child',
  );
  await page.keyboard.press("ControlOrMeta+KeyK");
  await expect(close).toHaveText("Timer");
  await close.click();
  await expect(palette).toHaveCount(0);
  await expect(input).toBeFocused();

  await page.keyboard.press("ControlOrMeta+KeyK");
  await expect(part(page, "palette-query")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
  await expect(input).toBeFocused();
});

test("Back closes a sheet opened by its hash and Forward opens it again", async ({
  page,
}) => {
  await page.goto("/#/");
  await expect(page.locator("main[data-timer-surface]")).toBeVisible();
  for (const [hash, part] of [
    ["#/commands", "palette"],
    ["#/drills", "training"],
  ] as const) {
    const sheet = page.locator(`dialog[data-part="${part}"]`);
    await page.evaluate((next) => {
      location.hash = next;
    }, hash);
    await expect(sheet).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/#\/$/);
    await expect(sheet).not.toBeVisible();
    await expect(page.locator("main[data-timer-surface]")).toBeFocused();
    await page.goForward();
    await expect(sheet).toBeVisible();
    await page.goBack();
    await expect(sheet).not.toBeVisible();
  }
});

test("scramble history restores the text and picture, copies, and times the shown scramble", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // Settings left the pointer over the timer. Keep the picture out of move previews.
  await page.mouse.move(1, 843);
  await page.keyboard.press("KeyI");
  const scramble = part(page, "scramble");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-inspection", "off");
  const stickerColours = () =>
    part(page, "scramble-picture")
      .locator("[data-sticker]")
      .evaluateAll((stickers) =>
        stickers.map((sticker) => sticker.getAttribute("data-sticker")),
      );
  await expect(scramble).toHaveAttribute("data-ready", "true");
  await expect
    .poll(async () => (await stickerColours()).length)
    .toBeGreaterThan(0);
  const first = (await scramble.textContent())?.trim() ?? "";
  const firstPicture = await stickerColours();

  await page.keyboard.press("ArrowRight");
  await expect(scramble).not.toHaveText(first);
  await expect(scramble).toHaveAttribute("data-ready", "true");
  const next = (await scramble.textContent())?.trim() ?? "";
  await expect
    .poll(async () => {
      const colours = await stickerColours();
      return colours.length > 0 && colours.join() !== firstPicture.join();
    })
    .toBe(true);
  const nextPicture = await stickerColours();

  await page.keyboard.press("ArrowLeft");
  await expect(scramble).toHaveText(first);
  await expect.poll(stickerColours).toEqual(firstPicture);

  const swipe = async (from: number, to: number) => {
    const touch = {
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
      clientY: 40,
    };
    // A finger moves on its way: the swipe follows it (input/swipe.ts) and acts on
    // letting go past its commit distance.
    await scramble.dispatchEvent("pointerdown", { ...touch, clientX: from });
    for (const step of [0.25, 0.5, 0.75, 1])
      await scramble.dispatchEvent("pointermove", {
        ...touch,
        clientX: from + (to - from) * step,
      });
    await scramble.dispatchEvent("pointerup", { ...touch, clientX: to });
  };
  await swipe(130, 40);
  await expect(scramble).toHaveText(next);
  await expect.poll(stickerColours).toEqual(nextPicture);
  await swipe(40, 130);
  await expect(scramble).toHaveText(first);
  // The steps stand quiet beside the scramble, always findable (DESIGN.md section 11), and
  // are drawn by CSS, so the line's text stays the moves alone.
  const nextButton = page.getByRole("button", { name: "Next scramble" });
  await expect(nextButton).toBeVisible();
  await expect(nextButton).toHaveCSS("opacity", "1");
  await scramble.hover();
  await nextButton.click();
  await expect(scramble).toHaveText(next);
  await page.getByRole("button", { name: "Previous scramble" }).click();
  await expect(scramble).toHaveText(first);

  const copied = part(page, "notice");
  await scramble.evaluate((element) => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          element.setAttribute("data-copied", text);
        },
      },
    });
    window.addEventListener("keydown", (key) => {
      if (key.code === "KeyC" && (key.metaKey || key.ctrlKey))
        element.setAttribute(
          "data-copy-prevented",
          String(key.defaultPrevented),
        );
    });
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(element);
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
  await page.keyboard.press("ControlOrMeta+KeyC");
  await expect(scramble).toHaveAttribute("data-copy-prevented", "false");
  await expect(scramble).not.toHaveAttribute("data-copied", /.+/);
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await page.keyboard.press("ControlOrMeta+KeyC");
  await expect(scramble).toHaveAttribute("data-copied", first);
  await expect(copied).toHaveText("Scramble copied");

  await main.focus();
  await page.keyboard.down("Space");
  await expect(main).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(main).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(100);
  await page.keyboard.press("KeyA");
  await expect(solves(page)).toHaveCount(3);
  const id = await solves(page).first().getAttribute("data-solve-id");
  await page.goto("/#/settings/data");
  const [backup] = await Promise.all([
    page.waitForEvent("download"),
    page.locator('[data-action="backup-save"]').click(),
  ]);
  const file = JSON.parse(await readFile(await backup.path(), "utf8")) as {
    tables: { solve: { id: string; scramble: string }[] };
  };
  expect(file.tables.solve.find((solve) => solve.id === id)?.scramble).toBe(
    first,
  );
});

test("rebinds actions, rejects a clash, and recovers an unbound palette", async ({
  page,
}) => {
  const keymap = part(page, "keymap");
  const row = (id: string) => keymap.locator(`[data-binding="${id}"]`);
  const keys = (id: string) => row(id).locator('[data-part="binding-keys"]');
  async function openKeymap() {
    await page.goto("/#/settings/keys");
  }
  async function capture(id: string, code: string, label?: string) {
    await row(id).locator('[data-action="binding-change"]').click();
    await page.keyboard.press(code);
    if (label) await expect(keys(id)).toHaveText(label);
  }
  await openKeymap();
  await capture("solve.dnf", "KeyJ", "J");
  await capture("solve.plus2", "KeyJ");
  await expect(part(page, "keymap-notice")).toContainText("J is used by");
  await expect(keys("solve.plus2")).toHaveText("2");
  await capture("picture.zoom", "KeyY", "Y");
  // G is Today's (a command of its own, in the list): the clash rule refuses it.
  await expect(row("today")).toBeVisible();
  await capture("timer.start", "KeyG");
  await expect(part(page, "keymap-notice")).toContainText("G is used by");
  await expect(keys("timer.start")).toHaveText("Space");
  await capture("timer.start", "KeyB", "B");
  await capture("timer.handLeft", "ShiftLeft", "Left Shift");
  await capture("timer.handRight", "ShiftRight", "Right Shift");
  await capture("progress.close", "KeyX", "X");
  await row("palette").locator('[data-action="binding-remove"]').click();
  await expect(keys("palette")).toHaveText("None");

  await page.reload();
  await expect(keys("solve.dnf")).toHaveText("J");
  await expect(keys("timer.handLeft")).toHaveText("Left Shift");
  await expect(keys("timer.handRight")).toHaveText("Right Shift");
  await keymap.locator('[data-action="commands-open"]').click();
  const palette = part(page, "palette");
  await expect(palette).toBeVisible();
  await part(page, "palette-query").fill("DNF");
  await expect(palette.locator('[data-action-id="solve.dnf"] kbd')).toHaveText(
    "J",
  );
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+KeyK");
  await expect(palette).toHaveCount(0);

  const main = page.locator("main");
  const last = solves(page).first();
  await main.focus();
  await page.keyboard.press("KeyD");
  await expect(last).toHaveAttribute("data-penalty", "ok");
  await page.keyboard.press("KeyJ");
  await expect(last).toHaveAttribute("data-penalty", "dnf");
  await page.keyboard.press("KeyJ");

  const helpButton = page.locator('[data-action="keys"]');
  await helpButton.click();
  const help = part(page, "keys-help");
  await expect(help.locator('[data-action-id="solve.dnf"] kbd')).toHaveText(
    "J",
  );
  await expect(help.locator('[data-action-id="timer.start"] kbd')).toHaveText(
    "B",
  );
  await help.locator('[data-action="commands-open"]').click();
  await expect(palette).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(helpButton).toBeFocused();
  await main.focus();
  await expect(part(page, "scramble-picture")).toBeVisible();
  await page.keyboard.press("KeyF");
  await expect(part(page, "picture-zoom")).toHaveCount(0);
  await page.keyboard.press("KeyY");
  await expect(part(page, "picture-zoom")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(part(page, "picture-zoom")).toHaveCount(0);
  await page.keyboard.press("KeyT");
  await expect(part(page, "progress")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(part(page, "progress")).toBeVisible();
  await page.keyboard.press("KeyX");
  // Progress is a <main> too: wait for it to go, not for any <main>, or the next key
  // reaches Progress before the hash change brings the timer back.
  await expect(part(page, "progress")).toHaveCount(0);
  await expect(page.locator("[data-timer-surface]")).toBeVisible();

  await page.keyboard.press("KeyI");
  await expect(main).toHaveAttribute("data-inspection", "off");
  await expect(part(page, "scramble")).toHaveAttribute("data-ready", "true");
  await main.focus();
  await page.keyboard.press("Space");
  await expect(main).toHaveAttribute("data-phase", "idle");
  await page.keyboard.down("KeyB");
  await expect(main).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("KeyB");
  await expect(main).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(100);
  await page.keyboard.press("KeyA");
  await page.keyboard.press("KeyJ");
  await expect(solves(page)).toHaveCount(3);
  await expect(solves(page).first()).toHaveAttribute("data-penalty", "ok");

  await page.goto("/#/settings/timer");
  const start = page.locator("#setting-startMode");
  await choose(start, "two-hand");
  await expect(start).toHaveAttribute("data-value", "two-hand");
  await page.locator('[data-action="settings-close"]').click();
  await expect(part(page, "hand-keys")).toHaveText("Left ShiftRight Shift");
  await expect(part(page, "scramble")).toHaveAttribute("data-ready", "true");
  await page.keyboard.down("ShiftLeft");
  await page.keyboard.down("ShiftRight");
  await expect(main).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("ShiftRight");
  await expect(main).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("ShiftLeft");
  await expect(main).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(100);
  await page.keyboard.press("KeyA");
  await expect(solves(page)).toHaveCount(4);

  await openKeymap();
  await keymap.locator('[data-action="keyboard-reset"]').click();
  await expect(keys("solve.dnf")).toHaveText("D");
  await expect(keys("timer.start")).toHaveText("Space");
  await expect(keys("palette")).not.toHaveText("None");
  // Reset again while its Undo stands: nothing more to reset, and the Undo still
  // brings back the keys from before the first.
  await keymap.locator('[data-action="keyboard-reset"]').click();
  const undo = keymap.locator('[data-action="keyboard-reset-undo"]');
  await expect(undo).toBeVisible();
  await undo.click();
  await expect(keys("solve.dnf")).toHaveText("J");
  await expect(keys("timer.start")).toHaveText("B");
});

test("copies an older average with both dropped attempts and a clipboard fallback", async ({
  page,
}) => {
  const slot = page.locator('[data-part="stats-now"] [data-slot="ao5"]');
  const detail = part(page, "average-window");
  const copy = detail.locator('[data-action="average-copy"]');
  const expected = [
    "ao5: 12.00",
    "",
    "1. (10.00)  R",
    "2. 11.00  U",
    "3. 12.00  F",
    "4. 13.00+  L",
    "5. (DNF (15.00))  D",
  ].join("\n");

  // Too few solves for an average: a click on the slot opens no window.
  await slot.click();
  await expect(detail).toHaveCount(0);

  await page.goto("/?state=average-window");
  await expect(part(page, "solve-no").first()).toHaveText("6");
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("main[data-phase]")).toHaveAttribute(
    "data-shown-no",
    "5",
  );
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          document.documentElement.setAttribute("data-copied-average", text);
        },
      },
    });
  });

  // Enter on the slot opens its window, and Escape gives the keys back to the slot.
  await slot.focus();
  await page.keyboard.press("Enter");
  await expect(detail).toHaveAccessibleName("ao5, 12.00");
  await expect(detail.locator("li")).toHaveCount(5);
  await expect(detail.locator("li[data-dropped]")).toHaveCount(2);
  await copy.click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-copied-average",
    expected,
  );
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  await expect(slot).toBeFocused();

  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: () =>
          Promise.reject(new DOMException("Denied", "NotAllowedError")),
      },
    });
  });
  await page.keyboard.press("KeyA");
  await expect(copy).toBeVisible();
  await page.keyboard.press("ControlOrMeta+KeyC");
  const fallback = part(page, "average-copy-text");
  await expect(fallback).toHaveValue(expected);
  await expect(fallback).toBeFocused();
  expect(
    await fallback.evaluate(
      (element: HTMLTextAreaElement) =>
        element.selectionStart === 0 &&
        element.selectionEnd === element.value.length,
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);

  await page.locator('[data-total="ao5-best"] button').click();
  await expect(detail).toHaveAccessibleName("session best ao5, 12.00");
  await expect(detail.locator("li").last()).toHaveAttribute(
    "data-solve-id",
    "average-5",
  );
});

test("A8: ↓ and ↑ move through the palette's results and Enter runs the one marked", async ({
  page,
}) => {
  await page.locator("main").focus();
  await page.keyboard.press("ControlOrMeta+KeyK");
  const query = part(page, "palette-query");
  await expect(query).toBeFocused();
  await query.fill("s");
  const results = part(page, "palette-results").locator("li");
  await expect(results.first()).toHaveAttribute("data-selected", "true");
  const count = await results.count();
  expect(count).toBeGreaterThan(1);
  await page.keyboard.press("ArrowDown");
  await expect(results.nth(1)).toHaveAttribute("data-selected", "true");
  await expect(results.first()).not.toHaveAttribute("data-selected");
  await page.keyboard.press("ArrowUp");
  await expect(results.first()).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("ArrowDown");
  const marked = await results.nth(1).getAttribute("data-action-id");
  await page.keyboard.press("Enter");
  await expect(part(page, "palette")).toHaveCount(0);
  expect(marked).not.toBeNull();
});

// The tester's ⌘ was a Mac's: on Windows and Linux the same commands take Ctrl, and ⌘
// (the Windows key) does nothing.
for (const [system, platform, agent] of [
  [
    "Windows",
    "Win32",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  ],
  [
    "Linux",
    "Linux x86_64",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  ],
] as const) {
  test(`K6: on ${system} Ctrl undoes, opens the palette and copies`, async ({
    page,
  }) => {
    await page.addInitScript(
      ([platform, agent]) => {
        Object.defineProperty(Navigator.prototype, "platform", {
          get: () => platform,
        });
        Object.defineProperty(Navigator.prototype, "userAgent", {
          get: () => agent,
        });
      },
      [platform, agent],
    );
    await page.reload();
    const main = page.locator("main");
    await expect(solves(page)).toHaveCount(2);
    await main.focus();

    await page.keyboard.press("Meta+KeyK");
    await expect(part(page, "palette")).toHaveCount(0);
    await page.keyboard.press("Control+KeyK");
    await expect(part(page, "palette-query")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(part(page, "palette")).toHaveCount(0);

    await main.focus();
    await page.keyboard.press("Delete");
    await expect(solves(page)).toHaveCount(1);
    await page.keyboard.press("Meta+KeyZ");
    await expect(solves(page)).toHaveCount(1);
    await page.keyboard.press("Control+KeyZ");
    await expect(solves(page)).toHaveCount(2);

    const scramble = part(page, "scramble");
    await expect(scramble).toHaveAttribute("data-ready", "true");
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            document.body.setAttribute("data-copied", text);
          },
        },
      });
    });
    await main.focus();
    await page.keyboard.press("Control+KeyC");
    await expect(page.locator("body")).toHaveAttribute(
      "data-copied",
      (await scramble.textContent())?.trim() ?? "",
    );
  });
}

test("with the sets and exercises off, Keys and the commands offer no Practice; on, Q opens it", async ({
  page,
}) => {
  await page.goto("/#/settings/look/shown");
  const algorithms = page.locator("#setting-algorithms");
  await expect(algorithms).toBeChecked();
  const main = page.locator("main[data-timer-surface]");
  const listed = page.locator(
    '[data-part="keys-help"] [data-action-id^="practice"]',
  );
  const open = async (key: string) => {
    await page.goto("/#/");
    await expect(part(page, "scramble")).toHaveAttribute("data-ready", "true");
    await main.focus();
    await page.keyboard.press(key);
  };
  await open("Shift+Slash");
  await expect(part(page, "keys-help")).toBeVisible();
  await expect(listed).toHaveCount(2);
  await page.keyboard.press("Escape");
  await open("KeyQ");
  await expect(page).toHaveURL(/#\/trainers$/);

  await page.goto("/#/settings/look/shown");
  await algorithms.click();
  await expect(algorithms).not.toBeChecked();
  await open("Shift+Slash");
  await expect(part(page, "keys-help")).toBeVisible();
  await expect(listed).toHaveCount(0);
});
