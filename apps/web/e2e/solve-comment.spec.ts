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
  await open.click();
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
  await open.click();
  await expect(action(page, "solve-mark")).toHaveText("OLL");
  await expect(comment).toHaveValue("");
});
