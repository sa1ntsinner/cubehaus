import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, inspectionOff, keyboardSolve, sessionButton } from "./helpers";

// The first-run tour (src/tour.ts, screens/Tour.tsx). `welcome: true` starts from a
// profile that has never had its first run; every other spec has it marked seen.

const tour = (page: Page) => page.locator('[data-part="tour"]');
const said = (page: Page) => page.locator('[data-part="tour-said"]');
const rows = (page: Page) => page.locator('[data-part="solve-time"]');

async function touchScreen(page: Page) {
  return page.evaluate(
    () => matchMedia("(hover: none) and (pointer: coarse)").matches,
  );
}

test.describe("a new person at a keyboard", () => {
  test.use({ welcome: true });

  test("sees the tour once; Done gives the timer back", async ({ page }) => {
    await page.goto("/");
    await expect(tour(page)).toBeVisible();
    await expect(tour(page)).toHaveAttribute("data-input", "keys");
    await expect(page.locator('[data-part="tour-dots"] i')).toHaveCount(6);
    // The step's words have the focus, so a screen reader reads them.
    await expect(said(page)).toBeFocused();
    await expect(said(page)).toContainText("1 of 6");
    await expect(said(page)).toContainText("Hold Space");
    // Never a swipe at a keyboard.
    await expect(said(page)).not.toContainText(/swipe/i);
    for (let step = 1; step < 6; step++)
      await action(page, "tour-next").click();
    await expect(tour(page)).toHaveAttribute("data-step", "commands");
    await expect(action(page, "tour-skip")).toHaveCount(0);
    await action(page, "tour-done").click();
    await expect(tour(page)).toHaveCount(0);
    await keyboardSolve(page);
    await expect(rows(page)).toHaveCount(1);
    await page.reload();
    await expect(page.locator('[data-part="time"]')).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
    await expect(tour(page)).toHaveCount(0);
  });

  test("keys walk it and never reach the timer; Escape skips", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(tour(page)).toBeVisible();
    // The arrows, Enter and, past the first step, Space walk the steps; no attempt starts
    // under the tour.
    await page.keyboard.press("ArrowRight");
    await expect(tour(page)).toHaveAttribute("data-step", "scramble");
    await page.keyboard.press("ArrowRight");
    await expect(tour(page)).toHaveAttribute("data-step", "penalty");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
    await expect(tour(page)).toHaveAttribute("data-step", "penalty");
    // The penalty keys try themselves on the demo time, which is saved nowhere.
    const demo = page.locator('[data-part="tour-demo"]');
    await page.keyboard.press("Digit2");
    await expect(demo).toHaveAttribute("data-shown", "plus2");
    await page.keyboard.press("KeyD");
    await expect(demo).toHaveAttribute("data-shown", "dnf");
    await page.keyboard.press("Backspace");
    await expect(demo).toHaveAttribute("data-shown", "delete");
    await page.keyboard.press(
      process.platform === "darwin" ? "Meta+KeyZ" : "Control+KeyZ",
    );
    await expect(demo).not.toHaveAttribute("data-shown");
    await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
    await page.keyboard.press("Escape");
    await expect(tour(page)).toHaveCount(0);
    await expect(rows(page)).toHaveCount(0);
    // Straight after, Space is the timer's.
    await keyboardSolve(page);
    await expect(rows(page)).toHaveCount(1);
    await page.reload();
    await expect(page.locator('[data-part="time"]')).toBeVisible();
    await expect(tour(page)).toHaveCount(0);
  });

  test("the step about the times stands clear of the big figure while there are none", async ({
    page,
  }) => {
    await page.goto("/");
    for (const step of ["scramble", "penalty", "stats"]) {
      await action(page, "tour-next").click();
      await expect(tour(page)).toHaveAttribute("data-step", step);
    }
    const time = await page
      .locator('main > output[data-part="time"]')
      .boundingBox();
    if (!time) throw new Error("no time");
    await expect
      .poll(async () => {
        const card = await page
          .locator('[data-part="tour-card"]')
          .boundingBox();
        return (
          !!card &&
          (card.y >= time.y + time.height || card.y + card.height <= time.y)
        );
      })
      .toBe(true);
  });

  test("Space held as the first step says starts the first inspection, and the tour waits on the timer", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(said(page)).toContainText("Hold Space");
    await page.keyboard.down("Space");
    await expect(tour(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    await page.keyboard.up("Space");
    const timer = page.locator("main[data-timer-surface]");
    await expect(timer).toHaveAttribute("data-phase", "inspecting");
    // The same key once more is the first solve.
    await page.keyboard.down("Space");
    await expect(timer).toHaveAttribute("data-phase", "ready");
    await page.keyboard.up("Space");
    await expect(timer).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(300);
    await page.keyboard.press("Space");
    await expect(rows(page)).toHaveCount(1);
    await expect(action(page, "tour-entry")).toBeVisible();
  });

  test("Skip in one press", async ({ page }) => {
    await page.goto("/");
    await action(page, "tour-skip").click();
    await expect(tour(page)).toHaveCount(0);
    await keyboardSolve(page);
    await expect(rows(page)).toHaveCount(1);
  });
});

test.describe("someone who skipped the tour", () => {
  test.use({ welcome: true });

  test("finds it again on the timer until it is taken or put away", async ({
    page,
  }) => {
    const entry = page.locator('[data-part="tour-entry"]');
    await page.goto("/");
    await expect(tour(page)).toBeVisible();
    // While the tour shows, nothing waits on the timer.
    await expect(entry).toHaveCount(0);
    await action(page, "tour-skip").click();
    await expect(tour(page)).toHaveCount(0);
    await expect(entry).toBeVisible();
    await expect(action(page, "tour-entry")).toHaveText("Quick tour");
    // It stays across a reload, and takes no key from the timer.
    await page.reload();
    await expect(entry).toBeVisible();
    await keyboardSolve(page);
    await expect(rows(page)).toHaveCount(1);
    // Taken: the tour opens over the timer and the offer is gone for good.
    await action(page, "tour-entry").click();
    await expect(tour(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tour(page)).toHaveCount(0);
    await expect(entry).toHaveCount(0);
    // Closing goes back in the history to the timer's entry; a reload started before
    // that Back lands would be cancelled by it.
    await expect.poll(() => page.evaluate(() => location.hash)).toBe("");
    await page.reload();
    await expect(page.locator('[data-part="time"]')).toBeVisible();
    await expect(entry).toHaveCount(0);
  });

  test("draws the offer once, not again after each solve, and after five solves it is gone", async ({
    page,
  }) => {
    const entry = page.locator('[data-part="tour-entry"]');
    const moving = () =>
      entry.evaluate(
        (element) =>
          element
            .getAnimations({ subtree: true })
            .filter(({ playState }) => playState === "running").length,
      );
    await page.goto("/");
    await action(page, "tour-skip").click();
    await expect(entry).toBeVisible();
    await expect.poll(moving).toBeGreaterThan(0);
    await expect.poll(moving).toBe(0);
    await inspectionOff(page);
    for (let solve = 1; solve <= 4; solve++) {
      await page.waitForTimeout(250);
      await keyboardSolve(page);
      await expect(entry).toBeVisible();
      expect(await moving()).toBe(0);
    }
    await page.waitForTimeout(250);
    await keyboardSolve(page);
    await expect(entry).toHaveCount(0);
    await page.reload();
    await expect(rows(page)).toHaveCount(5);
    await expect(entry).toHaveCount(0);
  });

  test("puts the offer away with its ×", async ({ page }) => {
    const entry = page.locator('[data-part="tour-entry"]');
    await page.goto("/");
    await expect(tour(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(entry).toBeVisible();
    await action(page, "tour-entry-hide").click();
    await expect(entry).toHaveCount(0);
    await page.reload();
    await expect(page.locator('[data-part="time"]')).toBeVisible();
    await expect(entry).toHaveCount(0);
  });
});

test.describe("someone who used the app before the tour", () => {
  test.use({ welcome: true });

  test("is not shown it, and can start it from Settings", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("cubehaus.started", "1");
    });
    await page.goto("/");
    await expect(page.locator('[data-part="time"]')).toBeVisible();
    await page.waitForTimeout(500);
    await expect(tour(page)).toHaveCount(0);
    await page.goto("/#/settings/keys");
    await page.locator('[data-action="tour-open"]').click();
    await expect(tour(page)).toBeVisible();
    await expect(page).toHaveURL(/#\/tour$/);
    await page.keyboard.press("Escape");
    await expect(tour(page)).toHaveCount(0);
    await expect(page).toHaveURL(/#\/$/);
    await keyboardSolve(page);
    await expect(rows(page)).toHaveCount(1);
  });
});

test.describe("the tour again", () => {
  test("from the command palette and the help sheet", async ({ page }) => {
    await page.goto("/");
    // The time is painted before the app hears a key; the sessions are there once it does.
    await expect(sessionButton(page)).toBeEnabled();
    await expect(tour(page)).toHaveCount(0);
    await page.keyboard.press(
      process.platform === "darwin" ? "Meta+KeyK" : "Control+KeyK",
    );
    await page.keyboard.type("Tour");
    await page.keyboard.press("Enter");
    await expect(tour(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tour(page)).toHaveCount(0);
    await page.keyboard.press("Shift+Slash");
    await page
      .locator('[data-part="keys-help"] [data-action="tour-open"]')
      .click();
    await expect(tour(page)).toBeVisible();
    await action(page, "tour-skip").click();
    await expect(tour(page)).toHaveCount(0);
    await keyboardSolve(page);
    await expect(rows(page)).toHaveCount(1);
  });
});

test.describe("the tour closed again", () => {
  test("goes back in the history: the next Back leaves the page", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(sessionButton(page)).toBeEnabled();
    await page.keyboard.press(
      process.platform === "darwin" ? "Meta+KeyK" : "Control+KeyK",
    );
    await page.keyboard.type("Tour");
    await page.keyboard.press("Enter");
    await expect(tour(page)).toBeVisible();
    await expect(page).toHaveURL(/#\/tour$/);
    await page.keyboard.press("Escape");
    await expect(tour(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => location.hash)).toBe("");
    // Space is the timer's at once.
    await keyboardSolve(page);
    await expect(rows(page)).toHaveCount(1);
    // No second timer entry under the tour: Back leaves the app.
    await page.goBack();
    await expect(page).not.toHaveURL(/127\.0\.0\.1:\d+\/(#\/?)?$/);
  });
});

test.describe("a new person on a touch phone", () => {
  test.use({
    welcome: true,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("is taught by touch; the swipes are tried on a demo time", async ({
    page,
  }) => {
    await page.goto("/");
    test.skip(
      !(await touchScreen(page)),
      "this browser does not report a touch screen for an emulated phone",
    );
    await expect(tour(page)).toHaveAttribute("data-input", "touch");
    await expect(page.locator('[data-part="tour-dots"] i')).toHaveCount(5);
    await expect(said(page)).toContainText("Hold the screen");
    // Never a hover or a key on a phone.
    await expect(tour(page)).not.toContainText(/point at|click|kbd/i);
    await expect(tour(page).locator("kbd")).toHaveCount(0);
    await action(page, "tour-next").tap();
    await expect(tour(page)).toHaveAttribute("data-step", "swipe");
    const demo = page.locator('[data-part="tour-demo"]');
    const box = await demo.boundingBox();
    if (!box) throw new Error("no demo time");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await demo.dispatchEvent("pointerdown", {
      pointerId: 7,
      clientX: x,
      clientY: y,
      isPrimary: true,
    });
    await demo.dispatchEvent("pointermove", {
      pointerId: 7,
      clientX: x - 80,
      clientY: y,
    });
    await demo.dispatchEvent("pointerup", {
      pointerId: 7,
      clientX: x - 80,
      clientY: y,
    });
    await expect(demo).toHaveAttribute("data-shown", "delete");
    await expect(demo).toContainText("Deleted");
    for (let step = 2; step < 5; step++) await action(page, "tour-next").tap();
    await action(page, "tour-done").tap();
    await expect(tour(page)).toHaveCount(0);
    await expect(rows(page)).toHaveCount(0);
    // The tour stood on a history entry of its own while it had the focus, so Back closes
    // it (input/back-field.ts). The page takes that entry off with a Back of its own a
    // moment after it closes; a reload started before that Back is cancelled by it.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (history.state as Record<string, unknown> | null)?.cubehausBack ===
            true,
        ),
      )
      .toBe(false);
    await page.reload();
    await expect(page.locator('[data-part="time"]')).toBeVisible();
    await expect(tour(page)).toHaveCount(0);
  });
});

test.describe("a new person who does what the first step says", () => {
  test.use({
    welcome: true,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("a finger held on the screen starts the first inspection; a control under the dim does nothing", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "a held finger needs CDP");
    await page.goto("/");
    await expect(said(page)).toContainText("Hold the screen");
    const settings = await page
      .locator('main [data-action="settings"]')
      .boundingBox();
    if (!settings) throw new Error("no settings");
    await page.touchscreen.tap(
      settings.x + settings.width / 2,
      settings.y + settings.height / 2,
    );
    await expect(tour(page)).toBeVisible();
    expect(await page.evaluate(() => location.hash)).toBe("");
    const time = await page
      .locator('main > output[data-part="time"]')
      .boundingBox();
    if (!time) throw new Error("no time");
    const finger = await page.context().newCDPSession(page);
    await finger.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { x: time.x + time.width / 2, y: time.y + time.height / 2 },
      ],
    });
    await expect(tour(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    await finger.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(page.locator("main[data-timer-surface]")).toHaveAttribute(
      "data-phase",
      "inspecting",
    );
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe("someone on a touch phone who skipped the tour", () => {
  test.use({
    welcome: true,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("the tour dismiss button keeps a full touch target", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 402, height: 874 });
    await page.goto("/");
    test.skip(!(await touchScreen(page)), "requires touch input");
    await action(page, "tour-skip").tap();
    const hide = action(page, "tour-entry-hide");
    await expect(hide).toBeVisible();
    const box = await hide.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  });

  test("the tour plate is separated from the session plate", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    test.skip(!(await touchScreen(page)), "requires touch input");
    await action(page, "tour-skip").tap();
    const entry = action(page, "tour-entry");
    await expect(entry).toBeVisible();
    const session = await action(page, "session-switch").boundingBox();
    const tour = await entry.boundingBox();
    expect(
      session && tour ? session.y - (tour.y + tour.height) : 0,
    ).toBeGreaterThanOrEqual(8);
  });

  test("closes it again with the phone's Back, and the next Back leaves", async ({
    page,
  }) => {
    await page.goto("/");
    test.skip(
      !(await touchScreen(page)),
      "this browser does not report a touch screen for an emulated phone",
    );
    await action(page, "tour-skip").tap();
    await expect(tour(page)).toHaveCount(0);
    await action(page, "tour-entry").tap();
    await expect(tour(page)).toBeVisible();
    await expect(page).toHaveURL(/#\/tour$/);
    // The tour has the focus: Back closes it (input/back-field.ts).
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (history.state as Record<string, unknown> | null)?.cubehausBack ===
            true,
        ),
      )
      .toBe(true);
    await page.goBack();
    await expect(tour(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => location.hash)).toBe("");
    await page.goBack();
    await expect(page).not.toHaveURL(/127\.0\.0\.1:\d+\/(#\/?)?$/);
  });
});

// The first run takes the browser's language (DESIGN.md 18d).
for (const [locale, skip, lang] of [
  ["ru-RU", "Пропустить", "ru"],
  ["en-US", "Skip", "en"],
] as const) {
  test.describe(`the first run in ${locale}`, () => {
    test.use({ welcome: true, locale });

    test("speaks the browser's language", async ({ page }) => {
      await page.goto("/");
      await expect(action(page, "tour-skip")).toHaveText(skip);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
    });
  });
}

test.describe("the tour's card", () => {
  for (const { width, height } of [
    { width: 320, height: 568 },
    { width: 844, height: 390 },
  ])
    test.describe(`on a ${width}×${height} phone`, () => {
      test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });
      for (const lang of ["en", "ru"])
        test(`holds its buttons on every step in ${lang}`, async ({ page }) => {
          await page.goto(`/?state=session&lang=${lang}#/tour`);
          const card = page.locator('[data-part="tour-card"]');
          const steps = page.locator('[data-part="tour-dots"] i');
          await expect(card).toBeVisible();
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          const count = await steps.count();
          for (let at = 0; at < count; at++) {
            await expect(steps.nth(at)).toHaveAttribute("data-on", "true");
            // Within the card, and the card within the screen.
            const past = () =>
              card.evaluate((element) => {
                const box = element.getBoundingClientRect();
                const out = [...element.querySelectorAll("button")]
                  .map((button) => button.getBoundingClientRect())
                  .filter(
                    (button) =>
                      button.left < box.left ||
                      button.right > box.right ||
                      button.bottom > box.bottom,
                  );
                return (
                  out.length +
                  Number(
                    box.left < 0 ||
                      box.top < 0 ||
                      box.right > innerWidth ||
                      box.bottom > innerHeight,
                  )
                );
              });
            await expect.poll(past, { message: `step ${at + 1}` }).toBe(0);
            if (at < count - 1) await action(page, "tour-next").tap();
          }
        });
    });

  for (const [width, height, touch] of [
    [320, 844, true],
    [360, 844, true],
    [375, 844, true],
    [390, 844, true],
    [430, 932, true],
    [844, 390, true],
    [1440, 900, false],
  ] as const)
    test.describe(`in Russian at ${width}×${height}`, () => {
      test.use({
        viewport: { width, height },
        hasTouch: touch,
        isMobile: touch,
      });
      test("keeps the dots in place from step to step", async ({ page }) => {
        await page.goto("/?state=session&lang=ru#/tour");
        const steps = page.locator('[data-part="tour-dots"] i');
        await expect(steps.first()).toHaveAttribute("data-on", "true");
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const count = await steps.count();
        const seen: { dots: number; height: number }[] = [];
        for (let at = 0; at < count; at++) {
          await expect(steps.nth(at)).toHaveAttribute("data-on", "true");
          seen.push(
            await page.locator('[data-part="tour-foot"]').evaluate((foot) => {
              const dots = foot.querySelector('[data-part="tour-dots"] > i');
              if (!dots) throw new Error("no dots");
              return {
                dots:
                  dots.getBoundingClientRect().left -
                  foot.getBoundingClientRect().left,
                height: Math.round(foot.getBoundingClientRect().height),
              };
            }),
          );
          if (at < count - 1) await action(page, "tour-next").click();
        }
        // From the second step to the one before the last they do not move at all. The first
        // has no Back and the last Done for Next: there they lean by what that takes.
        const lefts = seen.map(({ dots }) => dots);
        const [first = 0, still = 0, ...rest] = lefts;
        const last = rest.pop() ?? 0;
        expect(rest.length).toBeGreaterThan(1);
        for (const left of rest)
          expect(Math.abs(left - still)).toBeLessThan(0.5);
        expect(Math.abs(first - still)).toBeLessThan(36);
        expect(Math.abs(last - still)).toBeLessThan(12);
        expect(new Set(seen.map(({ height }) => height)).size).toBe(1);
      });
    });

  test.describe("on a large phone on its side", () => {
    test.use({
      viewport: { width: 932, height: 430 },
      hasTouch: true,
      isMobile: true,
    });
    for (const lang of ["en", "ru"])
      test(`stands beside the time it speaks of in ${lang}`, async ({
        page,
      }) => {
        await page.goto(`/?state=session&lang=${lang}#/tour`);
        const card = page.locator('[data-part="tour-card"]');
        await expect(card).toBeVisible();
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const over = () =>
          card.evaluate((element) => {
            const words = document.createRange();
            const time = document.querySelector(
              'main > output[data-part="time"]',
            );
            if (!time) throw new Error("no time");
            words.selectNodeContents(time);
            const at = words.getBoundingClientRect();
            const box = element.getBoundingClientRect();
            return (
              Math.min(box.right, at.right) - Math.max(box.left, at.left) > 0
            );
          });
        await expect.poll(over).toBe(false);
      });
  });

  test("keeps the word on Next under the pointer", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/?state=session&lang=en#/tour");
    const next = action(page, "tour-next");
    await next.hover();
    // Nothing of its own is laid between the plate and its word.
    await expect
      .poll(() =>
        next.evaluate((button) => getComputedStyle(button, "::after").content),
      )
      .toBe("none");
  });
});

test.describe("a tour opened by its address on touch", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  test("Skip leaves the timer in place after the tour gives up the focus", async ({
    page,
  }) => {
    await page.goto("/?state=session&lang=en#/tour");
    await expect(said(page)).toBeFocused();
    await action(page, "tour-next").tap();
    await action(page, "tour-skip").tap();
    await expect(tour(page)).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => [location.hash, !!history.state?.cubehausBack]),
      )
      .toEqual(["#/", false]);
    await expect(tour(page)).toHaveCount(0);
  });
});

test.describe("progress on a small phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const [width, height] of [
    [320, 568],
    [844, 390],
  ] as const)
    test(`the dots stand under the buttons at ${width} × ${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/?state=empty&lang=ru&type=1.3#/tour");
      const dots = page.locator('[data-part="tour-dots"]');
      const steps = dots.locator("i");
      await expect(dots).toBeVisible();
      const count = await steps.count();
      for (let i = 0; i < count; i++) {
        await expect(steps.nth(i)).toHaveAttribute("data-on", "true");
        await expect(dots).toBeInViewport({ ratio: 1 });
        await expect
          .poll(() =>
            dots.evaluate((row) => {
              const foot = row.parentElement as HTMLElement;
              const buttons = Array.from(
                foot.querySelectorAll("button"),
                (each) => each.getBoundingClientRect().bottom,
              );
              return row.getBoundingClientRect().top >= Math.max(...buttons);
            }),
          )
          .toBe(true);
        if (i + 1 < count) await action(page, "tour-next").tap();
      }
    });
});

test.describe("swipe instructions on a phone", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 375, height: 844 },
  });
  test("each swipe sign shares a line with its meaning", async ({ page }) => {
    await page.goto("/?state=session&lang=ru#/tour");
    await action(page, "tour-next").tap();
    const words = page.locator('[data-part="tour-said"]');
    await expect(words).toContainText("DNF");
    await page.evaluate(() => document.fonts.ready);
    expect(
      await words.evaluate((p) => {
        const text = p.lastChild as Text;
        return Array.from(text.data.matchAll(/[←→↓↑]\s\S+/g), (m) => {
          const r = document.createRange();
          r.setStart(text, m.index);
          r.setEnd(text, m.index + m[0].length);
          return (
            r.getBoundingClientRect().height <
            parseFloat(getComputedStyle(p).lineHeight) * 1.4
          );
        });
      }),
    ).toEqual([true, true, true, true]);
  });
});

test("the tour dots stay centred clear of Back", async ({ page }) => {
  await page.goto("/?state=session&lang=ru#/tour");
  await action(page, "tour-next").click();
  await expect(action(page, "tour-back")).toBeVisible();
  await expect
    .poll(
      () =>
        page.locator('[data-part="tour-foot"]').evaluate((foot) => {
          const dots = foot
            .querySelector('[data-part="tour-dots"]')
            ?.getBoundingClientRect();
          const back = foot
            .querySelector("button[data-action=tour-back]")
            ?.getBoundingClientRect();
          if (!dots || !back) return false;
          const row = foot.getBoundingClientRect();
          return (
            Math.abs(dots.left + dots.right - row.left - row.right) < 2 &&
            (dots.top >= back.bottom + 4 || dots.right + 16 <= back.left)
          );
        }),
      { timeout: 1500 },
    )
    .toBe(true);
});
