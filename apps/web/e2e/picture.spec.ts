import { cubeState } from "@cubehaus/cube";
import type { Locator } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  inspectionOff,
  keyboardSolve,
  sessionButton,
  spaceStarts,
} from "./helpers";

const part = (name: string) => `[data-part="${name}"]`;
const picture = part("scramble-picture");
const drawing = part("picture-drawing");
const zoom = part("picture-zoom");
const scramble = part("scramble");
const topFace = (svg: Locator) =>
  svg
    .locator("[data-sticker]")
    .evaluateAll((stickers) =>
      stickers
        .slice(0, 9)
        .map((sticker) => sticker.getAttribute("data-sticker")),
    );

test("R F from white top and green front gives the expected nine top stickers", async ({
  page,
}) => {
  await page.goto("/?test-scramble=R%20F");
  await expect(page.locator(scramble)).toHaveText("R F");
  const svg = page.locator(picture).locator(drawing);
  await expect(svg).toBeVisible();
  expect(await topFace(svg)).toEqual(cubeState(3, "R F").U);
});

test("P hides and restores the picture across reloads", async ({ page }) => {
  await page.goto("/?test-scramble=R%20F");
  const figure = page.locator(picture);
  await expect(figure.locator("svg")).toBeVisible();
  await page.keyboard.press("KeyP");
  await expect(figure).toHaveCount(0);
  await page.reload();
  await expect(sessionButton(page)).toBeEnabled();
  await expect(page.locator(scramble)).toHaveAttribute("data-ready", "true");
  await expect(figure).toHaveCount(0);
  await page.keyboard.press("KeyP");
  await expect(figure.locator("svg")).toBeVisible();
});

test("P works after a solve as before one", async ({ page }) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  const figure = page.locator(picture);
  await expect(figure.locator("svg")).toBeVisible();
  await keyboardSolve(page);
  // Keys are ignored for 200 ms after a stop, so a bounce cannot act.
  await page.waitForTimeout(250);
  await page.keyboard.press("KeyP");
  await expect(figure).toHaveCount(0);
  await page.keyboard.press("KeyP");
  await expect(figure.locator("svg")).toBeVisible();
});

test("mouse hover steps both drawings and leaving restores the whole scramble", async ({
  page,
}) => {
  await page.goto("/?test-scramble=R%20F");
  const figure = page.locator(picture);
  const line = page.locator(scramble);
  const svg = figure.locator(drawing);
  await expect(svg).toBeVisible();
  const firstMove = line.locator('[data-n="0"]');
  for (const pointerType of ["touch", "pen"]) {
    await firstMove.dispatchEvent("pointermove", { pointerType });
    await expect(line).not.toHaveAttribute("data-upto");
  }
  const originalSticker = await svg
    .locator("[data-sticker]")
    .first()
    .elementHandle();
  await firstMove.hover();
  await expect(line).toHaveAttribute("data-upto", "0");
  await expect(line.locator('[data-n="0"]')).not.toHaveAttribute("data-after");
  await expect(line.locator('[data-n="1"]')).toHaveAttribute("data-after", "");
  // At once, with no fade to run behind the pointer.
  await expect(figure).toHaveAttribute("data-stepping", "jump");
  expect(await topFace(svg)).toEqual(cubeState(3, "R").U);
  expect(
    await svg
      .locator("[data-sticker]")
      .first()
      .evaluate((sticker, original) => sticker === original, originalSticker),
  ).toBe(true);
  await page.keyboard.press("KeyF");
  await expect(line).toHaveAttribute("data-over-zoom", "");
  const large = page.locator(zoom).locator(drawing);
  expect(await topFace(large)).toEqual(cubeState(3, "R").U);
  await page.mouse.move(4, 200);
  await expect(line).not.toHaveAttribute("data-upto");
  expect(await topFace(large)).toEqual(cubeState(3, "R F").U);
  // At once, with no fade to run behind the pointer.
  await expect(figure).toHaveAttribute("data-stepping", "jump");
  await firstMove.hover();
  expect(await topFace(large)).toEqual(cubeState(3, "R").U);
});

test("the mouse points at the nearest move: the gap between two moves answers for the nearer one", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?test-scramble=R%20F%20U2%20L'%20D");
  const line = page.locator(scramble);
  await expect(page.locator(picture).locator(drawing)).toBeVisible();
  const box = async (n: number) => {
    const found = await line.locator(`[data-n="${n}"]`).boundingBox();
    if (!found) throw new Error(`move ${n} has no box`);
    return found;
  };
  const [first, second, third] = [await box(0), await box(1), await box(2)];
  const y = second.y + second.height / 2;
  const gap = second.x - (first.x + first.width);
  expect(gap).toBeGreaterThan(4);
  // In the space between the first two moves: the nearer one, on either side of the middle.
  await page.mouse.move(first.x + first.width + gap * 0.25, y);
  await expect(line).toHaveAttribute("data-upto", "0");
  await page.mouse.move(first.x + first.width + gap * 0.75, y);
  await expect(line).toHaveAttribute("data-upto", "1");
  await page.mouse.move(third.x + 1, third.y + 1);
  await expect(line).toHaveAttribute("data-upto", "2");
  // The moves take their colours at once: nothing eases behind the pointer.
  expect(
    await line
      .locator('[data-n="3"]')
      .evaluate((move) => getComputedStyle(move).transitionDuration),
  ).toBe("0s");
  await page.mouse.move(4, 400);
  await expect(line).not.toHaveAttribute("data-upto");
});

test("click enlarges, and Escape, a click and Space close without timing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?test-scramble=R%20F");
  const open = page.getByRole("button", {
    name: "Enlarge the scramble picture",
  });
  const overlay = page.locator(zoom);
  const box = overlay.locator(part("picture-zoom-box"));
  await open.click();
  await expect(box).toBeVisible();
  const line = page.locator(scramble);
  const bottom = await line.evaluate(
    (element) => element.getBoundingClientRect().bottom,
  );
  await expect
    .poll(async () => (await box.boundingBox())?.y)
    .toBeCloseTo(bottom + 24, 0);
  const adjusted = await box.boundingBox();
  expect(adjusted?.height).toBeGreaterThanOrEqual(630);
  expect(
    adjusted && Math.abs(adjusted.x + adjusted.width / 2 - 720),
  ).toBeLessThanOrEqual(2);

  // With a clear top edge, the full-sized box is centered on both axes.
  // A constructed sheet: the page's Content-Security-Policy refuses an inline <style>.
  await page.evaluate((css) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }, `main > ${scramble} { position: fixed !important; top: 0; font-size: 16px; }`);
  await expect
    .poll(async () => {
      const rect = await box.boundingBox();
      return rect
        ? Math.hypot(
            rect.x + rect.width / 2 - 720,
            rect.y + rect.height / 2 - 450,
          )
        : Infinity;
    })
    .toBeLessThanOrEqual(2);
  expect((await box.boundingBox())?.height).toBeGreaterThanOrEqual(630);
  // Tab stays in the overlay: on it and its visible way out (picture-close).
  for (const key of ["Tab", "Shift+Tab", "Tab"]) {
    await page.keyboard.press(key);
    await expect
      .poll(() =>
        overlay.evaluate((element) => element.contains(document.activeElement)),
      )
      .toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(overlay).toHaveCount(0);
  await expect(open).toBeFocused();

  await page.keyboard.press("KeyF");
  await expect(overlay).toBeVisible();
  await page.mouse.click(4, 200);
  await expect(overlay).toHaveCount(0);

  await open.click();
  const main = page.locator("main");
  await main.dispatchEvent("pointerdown", {
    pointerType: "touch",
    pointerId: 5,
    button: 0,
  });
  await expect(main).toHaveAttribute("data-phase", "idle");
  await main.dispatchEvent("pointerup", {
    pointerType: "touch",
    pointerId: 5,
    button: 0,
  });
  await page.keyboard.press("Space");
  await expect(overlay).toHaveCount(0);
  await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  await expect(page.locator(`${part("solves")} [data-solve-id]`)).toHaveCount(
    0,
  );
});

test("reduced motion opens and closes without a flight and P hides the picture", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?test-scramble=R%20F");
  const svg = page.locator(picture).locator(drawing);
  const overlay = page.locator(zoom);
  await expect(svg).toBeVisible();
  await page.keyboard.press("KeyF");
  await expect(overlay).toBeVisible();
  await expect(svg).toBeHidden();
  // A fade at most: nothing moves or scales.
  expect(
    await overlay.evaluate((element) =>
      element
        .getAnimations({ subtree: true })
        .flatMap((animation) =>
          animation.effect instanceof KeyframeEffect
            ? animation.effect.getKeyframes()
            : [],
        )
        .some((frame) => "transform" in frame),
    ),
  ).toBe(false);
  await page.keyboard.press("KeyF");
  await expect(overlay).toHaveCount(0);
  await expect(svg).toBeVisible();
  await page.keyboard.press("KeyF");
  await expect(overlay).toBeVisible();
  await page.keyboard.press("KeyP");
  await expect(overlay).toHaveCount(0);
  await expect(page.locator(picture)).toHaveCount(0);
});

test("the picture is absent while armed and running and returns after a solve", async ({
  page,
}) => {
  await page.goto("/?test-scramble=R%20F");
  await inspectionOff(page);
  const figure = page.locator(picture);
  const main = page.locator("main");
  await expect(figure).toBeVisible();
  await page.keyboard.down("Space");
  await expect(main).toHaveAttribute("data-phase", "ready");
  await expect(figure).toHaveCount(0);
  await page.keyboard.up("Space");
  await expect(main).toHaveAttribute("data-phase", "running");
  await expect(figure).toHaveCount(0);
  await page.waitForTimeout(100);
  // The stop holds "stopped" until the key is let go; then the timer is idle.
  await page.keyboard.down("Space");
  await expect(main).toHaveAttribute("data-phase", "stopped");
  await page.keyboard.up("Space");
  await expect(main).toHaveAttribute("data-phase", "idle");
  await expect(figure).toBeVisible();
});

test("each puzzle draws its stickers or dials, with no broken path", async ({
  page,
}) => {
  for (const [event, partName, count] of [
    ["pyram", "[data-sticker]", 36],
    ["skewb", "[data-sticker]", 48],
    ["minx", "[data-sticker]", 180],
    ["fto", "[data-sticker]", 72],
    ["sq1", "[data-sticker]", 52],
    ["clock", part("clock-dial"), 18],
  ] as const) {
    await page.goto(`/?state=event-${event}`);
    await expect(page.locator(scramble)).toHaveAttribute("data-event", event);
    // The puzzle's first scramble in a page builds its search first (Square-1 most).
    await expect(page.locator(scramble)).toHaveAttribute("data-ready", "true", {
      timeout: 30_000,
    });
    const svg = page.locator(picture).locator(drawing);
    await expect(svg).toBeVisible();
    await expect(svg.locator(partName), event).toHaveCount(count);
    expect(
      await svg.evaluate((element) =>
        Array.from(element.querySelectorAll("path")).every(
          (path) => !/NaN|Infinity/.test(path.getAttribute("d") ?? ""),
        ),
      ),
      event,
    ).toBe(true);
  }
});

// Found by the monkey on 2026-12-02: a Tab inside the enlarged picture, then Escape, and
// Space pressed its button again instead of timing.
test("Space after a Tab inside the enlarged picture and Escape starts an attempt", async ({
  page,
}) => {
  await page.goto("/?state=session");
  await page.locator('[data-action="picture-enlarge"]').click();
  await expect(page.locator(zoom)).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await expect(page.locator(zoom)).toHaveCount(0);
  expect(await spaceStarts(page)).toBeNull();
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`the scramble preview grows from its lower left corner (${reducedMotion})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion });
    await page.goto("/?test-scramble=R%20F%20U");
    const line = page.locator(scramble);
    const preview = page.locator(picture).locator(drawing);
    await expect(preview).toBeVisible();
    const box = () =>
      preview.evaluate((element) => {
        const { left, right, top, bottom, width } =
          element.getBoundingClientRect();
        return { left, right, top, bottom, width };
      });
    const home = await box();
    const grown = async () => (await box()).width / home.width;
    await line.locator('[data-n="0"]').hover();
    await expect(line).toHaveAttribute("data-upto", "0");
    if (reducedMotion === "reduce") {
      expect(await grown()).toBeCloseTo(1.75, 2);
    } else {
      await expect.poll(grown).toBeCloseTo(1.75, 2);
    }
    const large = await box();
    expect(large.left).toBeCloseTo(home.left, 1);
    expect(large.bottom).toBeCloseTo(home.bottom, 1);
    expect(large.left).toBeGreaterThanOrEqual(0);
    expect(large.top).toBeGreaterThanOrEqual(0);
    expect(large.right).toBeLessThanOrEqual(1440);
    expect(large.bottom).toBeLessThanOrEqual(900);
    await line.locator('[data-n="1"]').hover();
    await expect(line).toHaveAttribute("data-upto", "1");
    expect(await grown()).toBeCloseTo(1.75, 2);
    expect(await topFace(preview)).toEqual(cubeState(3, "R F").U);
    await page.mouse.move(4, 200);
    await expect(line).not.toHaveAttribute("data-upto");
    if (reducedMotion === "reduce") {
      expect(await grown()).toBeCloseTo(1, 2);
    } else {
      await expect.poll(grown).toBeCloseTo(1, 2);
    }
  });
}

test("on a computer the picture of a wide puzzle stands clear of a time past a minute and its averages", async ({
  page,
}) => {
  // Thirty-five visits, each with a scramble of its own to make.
  test.setTimeout(180_000);
  const near: string[] = [];
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [1512, 860],
    [1024, 768],
    [1920, 1080],
    [700, 900],
    [760, 700],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const event of ["minx", "fto", "clock", "sq1", "777"]) {
      await page.goto("about:blank");
      await page.goto(`/?state=event-${event}&rows=30&final=72340&lang=en`);
      // Each visit makes a real scramble, and FTO and Square-1 build their search first.
      await expect(page.locator(scramble)).toHaveAttribute(
        "data-ready",
        "true",
        { timeout: 30_000 },
      );
      const drawing = page.locator(picture).locator("svg").first();
      await expect(drawing).toBeVisible();
      const time = page.locator('main > output[data-part="time"]');
      await page.keyboard.press("Digit2");
      await expect(time).toHaveText("1:14.34+");
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      // The figures themselves: the line's box is taller than they are.
      const ink = await time.evaluate((output) => {
        const style = getComputedStyle(output);
        const canvas = document.createElement("canvas").getContext("2d");
        if (!canvas) throw new Error("no canvas");
        canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const figures = canvas.measureText("0123456789");
        const line = document.createRange();
        line.selectNodeContents(output);
        const mark = document.createElement("span");
        mark.style.cssText = "display: inline-block; width: 0; height: 0";
        const left =
          line.getBoundingClientRect().left -
          canvas.measureText("1").actualBoundingBoxLeft;
        output.append(mark);
        const baseline = mark.getBoundingClientRect().bottom;
        mark.remove();
        return { left, bottom: baseline + figures.actualBoundingBoxDescent };
      });
      const averages = await page.locator(part("stats-now")).evaluate((row) => {
        const words = document.createRange();
        words.selectNodeContents(row);
        const { left, bottom } = words.getBoundingClientRect();
        return { left, bottom };
      });
      const drawn = await drawing.boundingBox();
      if (!drawn) throw new Error("no picture");
      for (const [name, text] of [
        ["time", ink],
        ["averages", averages],
      ] as const) {
        const across = Math.round(drawn.x + drawn.width - text.left);
        const down = Math.round(text.bottom - drawn.y);
        if (across > 0 && down > 0)
          near.push(
            `${event} ${width}×${height}, ${name}: ${across} by ${down}`,
          );
      }
    }
  }
  expect(near).toEqual([]);
});
