import { expect, test } from "./fixtures";
import { inspectionOff, keyboardSolve } from "./helpers";

test.use({
  hasTouch: true,
  isMobile: true,
  viewport: { width: 390, height: 844 },
});
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
});
const field = '[data-part="time-comment-input"]';
const preview = '[data-part="time-comment"]';

test("a hidden page keeps a dirty comment even without blur", async ({
  page,
}) => {
  await page.goto("/");
  await inspectionOff(page);
  await keyboardSolve(page);
  await page.waitForTimeout(750);
  await page.keyboard.press("c");
  const area = page.locator(field);
  const drafts = () =>
    page.evaluate(() =>
      Object.keys(sessionStorage)
        .filter((key) => key.startsWith("cubehaus.comment-draft."))
        .map((key) => sessionStorage.getItem(key)),
    );
  await area.fill("background");
  expect(await drafts()).toEqual(['"background"']);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pagehide"));
  });
  await expect(area).toHaveCount(0);
  expect(await drafts()).toEqual([]);
  await page.reload();
  await expect(page.locator(preview)).toHaveText("// background");
  await page.keyboard.press("c");
  await area.fill("discard");
  await area.press("Escape");
  await expect(area).toHaveCount(0);
  expect(await drafts()).toEqual([]);
  // The browser removes the field’s temporary Back entry asynchronously.
  await page.waitForTimeout(250);
  await page.reload();
  await expect(page.locator(preview)).toHaveText("// background");
});

test("a literal final mark line survives reload", async ({ page }) => {
  await page.goto("/");
  await inspectionOff(page);
  await keyboardSolve(page);
  await page.waitForTimeout(750);
  await page.keyboard.press("c");
  const area = page.locator(field);
  await area.fill("timing\n#pll");
  await area.press("Enter");
  await expect(page.locator(preview)).toContainText("#pll");
  await page.reload();
  await expect(page.locator(preview)).toContainText("#pll");
  await page.keyboard.press("c");
  await expect(area).toHaveValue("timing\n#pll");
});

test("only the dismissing touch misses the scramble arrow", async ({
  page,
}) => {
  await page.goto("/?state=comment");
  await page.locator(field).fill("keep");
  await page.waitForTimeout(1000);
  const moves = page.locator('[data-part="scramble-moves"]');
  const before = (await moves.textContent()) ?? "";
  const arrow = page.locator('[data-action="scramble-next"]');
  await arrow.tap();
  await expect(page.locator(field)).toHaveCount(0);
  expect(await moves.textContent()).toBe(before);
  await page.waitForTimeout(80);
  await arrow.tap();
  await expect(moves).not.toHaveText(before);
  await expect(page.locator(preview)).toHaveText("// keep");
});

test("comment dismissal ignores keyboard clicks and cancelled touches", async ({
  page,
}) => {
  for (const end of ["pointerup", "pointercancel"]) {
    await page.goto("/?state=comment");
    await page.locator(field).fill("keep");
    const clicks = await page.evaluate((end) => {
      const target = document.body;
      for (const type of ["pointerdown", end])
        target.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerType: "touch",
            pointerId: 17,
          }),
        );
      return [0, 1, 1].map((detail) =>
        target.dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true, detail }),
        ),
      );
    }, end);
    expect(clicks).toEqual([true, end === "pointercancel", true]);
    await expect(page.locator(field)).toHaveCount(0);
  }
});

test("a saved preview fits above the controls and both fields share a limit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?state=comment");
  const area = page.locator(field);
  await area.fill("A".repeat(2000));
  await area.press("Enter");
  const note = page.locator(preview);
  await expect(note).toBeVisible();
  expect(
    await note.evaluate(
      (el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight),
    ),
  ).toBeLessThanOrEqual(2);
  for (const part of ["file", "stats", "status-line"])
    await expect(page.locator(`main > [data-part="${part}"]`)).toBeInViewport({
      ratio: 1,
    });
  await page.keyboard.press("c");
  await expect(area).toHaveAttribute("maxlength", "500");
  await expect(area).toHaveValue("A".repeat(500));
  await area.press("Escape");
  await page.keyboard.press("Enter");
  await expect(
    page.locator('dialog[open] textarea[name="solve-comment"]'),
  ).toHaveValue("A".repeat(500));
});

test("a panned or zoomed viewport contains the field and its small time", async ({
  page,
}) => {
  await page.goto("/?state=comment");
  const area = page.locator(field);
  await area.fill(`${"abc\n".repeat(9)}abc`);
  await page.setViewportSize({ width: 844, height: 390 });
  for (const scale of [1, 1.2]) {
    await page.evaluate((scale) => {
      const view = window.visualViewport;
      if (!view) throw Error();
      for (const [key, value] of Object.entries({
        offsetTop: 60,
        offsetLeft: 25,
        width: 675,
        height: 124,
        scale,
      }))
        Object.defineProperty(view, key, { configurable: true, value });
      view.dispatchEvent(new Event("resize"));
      view.dispatchEvent(new Event("scroll"));
    }, scale);
    for (const item of [area, page.locator('[data-part="comment-bar-time"]')]) {
      await expect(item).toBeVisible();
      const box = await item.boundingBox();
      if (!box) throw Error();
      expect(box.x).toBeGreaterThanOrEqual(25);
      expect(box.x + box.width).toBeLessThanOrEqual(700);
      expect(box.y).toBeGreaterThanOrEqual(60);
      expect(box.y + box.height).toBeLessThanOrEqual(176);
    }
  }
});

test("ten lines fit and a swipe on the bar saves a longer comment", async ({
  page,
}) => {
  await page.goto("/?state=comment");
  const area = page.locator(field);
  await area.fill(`${"abc\n".repeat(9)}abc`);
  await page.evaluate(() => {
    const view = window.visualViewport;
    if (!view) throw Error();
    Object.defineProperty(view, "height", { configurable: true, value: 464 });
    view.dispatchEvent(new Event("resize"));
  });
  await expect
    .poll(() => area.evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBeLessThanOrEqual(1);
  await area.fill(`${"abc\n".repeat(20)}end`);
  expect(
    await area.evaluate((el) => el.scrollHeight - el.clientHeight),
  ).toBeGreaterThan(0);
  await page.locator('[data-part="comment-bar"]').evaluate((bar) => {
    for (const target of [bar.querySelector("textarea"), bar]) {
      if (!target?.isConnected) throw Error("Scrolling the field closed it");
      for (const [type, y] of [
        ["touchstart", 220],
        ["touchmove", 275],
      ] as const)
        target.dispatchEvent(
          Object.assign(new Event(type, { bubbles: true }), {
            touches: [{ clientX: 8, clientY: y }],
          }),
        );
    }
  });
  await expect(area).toHaveCount(0);
  await expect(page.locator(preview)).toContainText("end");
});

test("an existing long comment stays whole in both editors", async ({
  page,
}) => {
  await page.goto("/");
  await inspectionOff(page);
  await keyboardSolve(page);
  const long = "A".repeat(2000);
  const id = await page
    .locator("main li[data-solve-id]")
    .first()
    .getAttribute("data-solve-id");
  await page.evaluate(
    ({ id, long }) =>
      localStorage.setItem(`cubehaus.pending-note.${id}`, JSON.stringify(long)),
    { id, long },
  );
  await page.reload();
  const note = page.locator(preview);
  await expect(note).toContainText(long);
  expect(
    await note.evaluate(
      (el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight),
    ),
  ).toBeLessThanOrEqual(2);
  await page.keyboard.press("c");
  const area = page.locator(field);
  await expect(area).toHaveValue(long);
  await area.press("Enter");
  await page.keyboard.press("Enter");
  await expect(
    page.locator('dialog[open] textarea[name="solve-comment"]'),
  ).toHaveValue(long);
});

// Upright, the row is hidden for a moment as the field lets go of the keys, and a field
// that is not drawn does not scroll: the comment stayed at its end, a line of it cut.
test("a long comment is read from its start once it is written", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=solve-window&lang=en");
  const comment = page.locator('textarea[name="solve-comment"]');
  for (const leave of ["Enter", "a tap"]) {
    await comment.tap();
    await comment.fill("Lost the second pair and looked for it. ".repeat(8));
    if (leave === "Enter") await comment.press("Enter");
    else await page.locator('[data-part="solve-window-time"]').tap();
    await expect(comment, leave).not.toBeFocused();
    await expect
      .poll(() => comment.evaluate((area) => area.scrollTop), leave)
      .toBe(0);
    // It is longer than its field, and says so.
    await expect(
      page.locator('[data-part="solve-window-comment"]'),
      leave,
    ).toHaveAttribute("data-more");
  }
});
