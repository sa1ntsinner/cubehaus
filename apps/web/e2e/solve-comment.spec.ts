import { expect, test } from "./fixtures";
import { action, sessionButton, setResultEntry } from "./helpers";

test("clearing a comment before its save returns survives a reload", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await setResultEntry(page, "typing");
  const entry = page.locator('[data-part="entry-input"]');
  await expect(action(page, "entry-save")).toBeEnabled();
  await entry.fill("12.34");
  await entry.press("Enter");
  const open = action(page, "solve-show").first();
  await open.press("Enter");
  const comment = page.locator('textarea[name="solve-comment"]');
  const note = "Cross\nCheck first pair";
  await comment.fill(note);
  // Both edits in one task: no reply from the database worker between them.
  await comment.evaluate((area: HTMLTextAreaElement) => {
    area.blur();
    area.focus();
    area.setRangeText("", 0, area.value.length);
    area.dispatchEvent(new Event("input", { bubbles: true }));
    area.blur();
  });
  // The mark uses the same queue and is stored alongside the comment.
  await action(page, "solve-mark").click();
  await action(page, "mark-oll").click();
  await expect(action(page, "solve-mark")).toHaveText("OLL");
  await expect(comment).toHaveValue("");
  // Both edits reached history. Undo the mark, then the erasure alone.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(action(page, "solve-mark")).toHaveText("Mistake");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(comment).toHaveValue(note);
  await comment.fill("");
  await comment.press("Enter");
  await action(page, "solve-mark").click();
  await action(page, "mark-oll").click();
  await expect(action(page, "solve-mark")).toHaveText("OLL");
  await page.reload();
  await expect(sessionButton(page)).toBeEnabled();
  await open.press("Enter");
  await expect(action(page, "solve-mark")).toHaveText("OLL");
  await expect(comment).toHaveValue("");
});

// The owner's rule: on a phone a window fits the screen (2026-12-22).
test("a solve stands whole on a small phone, upright and on its side", async ({
  page,
}) => {
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [667, 375],
    [844, 390],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("about:blank");
    await page.goto("/?state=solve-window&lang=ru&type=1.35");
    const box = page.locator('[data-part="solve-window-box"]');
    await expect(box).toBeVisible();
    await expect
      .poll(() => box.evaluate((el) => el.scrollHeight - el.clientHeight))
      .toBeLessThanOrEqual(1);
    for (const name of [
      '[data-part="solve-window-time"]',
      '[data-part="solve-window-picture"]',
      '[data-action="penalty-dnf"]',
    ])
      await expect(box.locator(name).first()).toBeInViewport({ ratio: 0.99 });
  }
});
