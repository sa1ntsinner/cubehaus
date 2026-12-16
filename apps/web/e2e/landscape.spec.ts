import type { CDPSession, Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { sessionButton } from "./helpers";

// The phone's arrangement, upright and on its side (owner, 2026-12-05, sketch 04): the
// scramble across the top with its two steps beside it, the whole middle the timer's,
// and one block at the foot: the picture at the left, the last times with ao5 and ao12
// at the right. A finger anywhere in the middle starts an attempt, but for one strip: the
// 44 px right over the times, as wide as their column, is the file's way into the whole
// session (2026-12-13). Every control stands at an edge and still opens its thing. On its side an SE, a 14, a 15 Pro and a Pro Max;
// upright an SE, a 15 Pro and a Pro Max. Chromium also lays the page under the notch and
// the home indicator, as the phone does.
type Insets = { left: number; right: number; top: number; bottom: number };
const phones: { width: number; height: number; insets: Insets }[] = [
  { width: 667, height: 375, insets: { left: 0, right: 0, top: 0, bottom: 0 } },
  {
    width: 844,
    height: 390,
    insets: { left: 47, right: 47, top: 0, bottom: 21 },
  },
  {
    width: 852,
    height: 393,
    insets: { left: 59, right: 59, top: 0, bottom: 21 },
  },
  {
    width: 932,
    height: 430,
    insets: { left: 59, right: 59, top: 0, bottom: 21 },
  },
  {
    width: 375,
    height: 667,
    insets: { left: 0, right: 0, top: 20, bottom: 0 },
  },
  {
    width: 393,
    height: 852,
    insets: { left: 0, right: 0, top: 59, bottom: 34 },
  },
  {
    width: 430,
    height: 932,
    insets: { left: 0, right: 0, top: 59, bottom: 34 },
  },
];
const fixture = "/?state=session&algorithms=1&lang=en";

type Box = { x: number; y: number; width: number; height: number };

async function open(page: Page, insets: Insets) {
  if (test.info().project.name === "chromium") {
    const cdp: CDPSession = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets });
  }
  await page.goto(fixture);
  await expect(page.locator('main > [data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 15_000 },
  );
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  test.skip(
    !(await page.evaluate(
      () => matchMedia("(hover: none) and (pointer: coarse)").matches,
    )),
    "this browser does not report a touch screen",
  );
  await expect(page.locator("main")).toHaveAttribute("data-touch-phone");
  // The first visit's quiet screen has gone, and nothing is moving.
  await expect(page.locator('[data-part="stats-now"]')).toBeVisible();
  await page.waitForTimeout(300);
}

/** The free middle: under the scramble and its steps, over the foot block (upright) or
 * between the picture and the times (on its side), over the status row. */
async function middle(page: Page) {
  return page.evaluate(() => {
    const box = (selector: string) => {
      const element = document.querySelector(selector);
      const rect = element?.getBoundingClientRect();
      return rect && rect.width > 0 ? rect : null;
    };
    const upright = innerHeight > innerWidth;
    const picture = box('main > [data-part="scramble-picture"]');
    const right = ['main > [data-part="file"]', 'main > [data-part="stats"]']
      .map(box)
      .filter((rect): rect is DOMRect => rect !== null);
    const top = Math.max(
      ...[
        'main > [data-part="scramble"]',
        '[data-action="scramble-previous"]',
        '[data-action="scramble-next"]',
      ]
        .map(box)
        .map((rect) => rect?.bottom ?? 0),
    );
    const footer = box("main > footer[data-part='status-line']")?.top ?? 0;
    const time = box('main > output[data-part="time"]');
    return {
      left: upright ? 0 : (picture?.right ?? 0),
      right: upright
        ? innerWidth
        : Math.min(innerWidth, ...right.map((rect) => rect.left)),
      top,
      bottom: upright
        ? Math.min(footer, ...[picture, ...right].map((r) => r?.top ?? footer))
        : footer,
      time: time && {
        x: time.x,
        y: time.y,
        width: time.width,
        height: time.height,
      },
    };
  });
}

/** What a finger landing here would meet: the timer, or the control in its way. */
function blocker(page: Page, x: number, y: number) {
  return blockers(page, [[x, y]]).then((found) => found[0] ?? null);
}

/**
 * What a finger meets at each point, read in one call to the page: a grid read a point
 * a call ran past 30 s in WebKit under the full suite (2026-12-16, build 78), where each
 * call to the engine took about a second while the page itself stood idle.
 */
function blockers(page: Page, points: readonly (readonly [number, number])[]) {
  return page.evaluate((points) => {
    return points.map(([x, y]) => {
      const top = document.elementFromPoint(x, y);
      if (!top?.closest("main[data-timer-surface]"))
        return top?.tagName ?? "none";
      const control = top.closest(
        'button, a, input, select, textarea, [data-no-timer]:not([data-no-timer="mouse"])',
      );
      if (control)
        return (
          control.getAttribute("data-action") ??
          control.getAttribute("data-part") ??
          control.tagName
        );
      if (top.closest('[data-part="scramble-moves"]')) return "scramble";
      return null;
    });
  }, points);
}

/** A finger held on a control for `ms`, then lifted where it landed. */
async function holdFinger(page: Page, target: Locator, ms: number) {
  const box = await target.boundingBox();
  if (!box) throw new Error("no box");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (test.info().project.name === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    const point = [{ x, y, id: 1 }];
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: point,
    });
    await page.waitForTimeout(ms);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    return;
  }
  // WebKit has no touch input to drive: the pointer events a finger makes, then the
  // click a released touch would bring.
  await target.evaluate(
    async (element, [x, y, ms]) => {
      const init = {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 7,
        pointerType: "touch",
        isPrimary: true,
        button: 0,
        clientX: x,
        clientY: y,
      };
      element.dispatchEvent(new PointerEvent("pointerdown", init));
      await new Promise((done) => setTimeout(done, ms));
      element.dispatchEvent(new PointerEvent("pointerup", init));
      element.dispatchEvent(
        new MouseEvent("click", { ...init, detail: 1 } as MouseEventInit),
      );
    },
    [x, y, ms] as const,
  );
}

for (const { width, height, insets } of phones) {
  const upright = height > width;
  test.describe(`a phone ${upright ? "upright" : "on its side"}, ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test("the middle is the timer's, the strip over the times is the file's", async ({
      page,
      browserName,
    }) => {
      test.skip(browserName === "firefox", "no touch");
      await open(page, insets);
      const zone = await middle(page);
      if (!zone.time) throw new Error("No time on screen");
      test.info().annotations.push({
        type: "zone",
        description: `${Math.round(zone.right - zone.left)}×${Math.round(zone.bottom - zone.top)}`,
      });
      // Wide and tall: the figure with room around it, and most of the screen.
      if (upright) {
        expect(zone.right - zone.left).toBeGreaterThan(width * 0.9);
        // Half the screen, a little less on an SE, whose 667 px hold the same parts.
        expect(zone.bottom - zone.top).toBeGreaterThan(
          height * (height < 700 ? 0.48 : 0.5),
        );
      } else {
        expect(zone.right - zone.left).toBeGreaterThan(width * 0.45);
      }
      expect(zone.bottom - zone.top).toBeGreaterThan(zone.time.height + 80);

      // The file's strip, where it stands: right over the times, no wider than their
      // column, a finger's height and no more.
      const strip = await page.evaluate(() => {
        const box = (selector: string) => {
          const rect = document
            .querySelector(selector)
            ?.getBoundingClientRect();
          return rect && rect.width > 0
            ? {
                left: rect.left,
                right: rect.right,
                top: rect.top,
                bottom: rect.bottom,
                height: rect.height,
              }
            : null;
        };
        return {
          strip: box(
            'main > [data-part="file"] > [data-action="solves-history"]',
          ),
          file: box('main > [data-part="file"]'),
          times: box('main > [data-part="file"] > [data-part="solves"]'),
        };
      });
      const inStrip = (x: number, y: number) =>
        strip.strip !== null &&
        x >= strip.strip.left &&
        x <= strip.strip.right &&
        y >= strip.strip.top &&
        y <= strip.strip.bottom;
      if (strip.strip) {
        if (!strip.file || !strip.times)
          throw new Error("No file under the strip");
        expect(strip.strip.left).toBeGreaterThanOrEqual(strip.file.left - 1);
        expect(strip.strip.right).toBeLessThanOrEqual(strip.file.right + 1);
        expect(
          Math.abs(strip.strip.bottom - strip.times.top),
        ).toBeLessThanOrEqual(2);
        expect(strip.strip.height).toBeGreaterThanOrEqual(44);
        expect(strip.strip.height).toBeLessThanOrEqual(48);
      }

      // Every point of a 9 × 6 grid over the middle, and where ao5 and ao12 once stood:
      // under the figure, at its centre and its two ends.
      const points: [number, number][] = [];
      for (let i = 0; i < 9; i++)
        for (let j = 0; j < 6; j++)
          points.push([
            zone.left + 4 + ((zone.right - zone.left - 8) * i) / 8,
            zone.top + 4 + ((zone.bottom - zone.top - 8) * j) / 5,
          ]);
      const under = zone.time.y + zone.time.height + 22;
      for (const dx of [-0.5, 0, 0.5])
        points.push([zone.time.x + zone.time.width * (0.5 + dx), under]);
      // Inside the strip a finger meets the strip; anywhere else, nothing.
      const met = await blockers(page, points);
      const blocked = points.flatMap(([x, y], index) => {
        const what = met[index] ?? null;
        const expected = inStrip(x, y) ? "solves-history" : null;
        return what === expected
          ? []
          : [`${Math.round(x)},${Math.round(y)}: ${what}`];
      });
      expect(blocked).toEqual([]);

      // A real finger at a few of them: each starts inspection (on by default), and
      // Escape puts the timer back at rest for the next.
      const main = page.locator("main[data-arrangement]");
      // A tap is drawn to a control within a few pixels (both engines adjust a touch
      // to the nearest target), so the corners are taken 16 px in.
      const tries: [number, number][] = [
        [zone.left + 16, zone.top + 16],
        [zone.right - 16, zone.bottom - 16],
        [zone.left + 16, zone.bottom - 16],
        [zone.right - 16, zone.top + 16],
        [zone.time.x + zone.time.width / 2, under],
        [zone.time.x - 4, under],
        [zone.time.x + zone.time.width + 4, under],
      ];
      for (const [x0, y] of tries) {
        // A try that would land on the strip goes 16 px to the left of it.
        const x = inStrip(x0, y) && strip.strip ? strip.strip.left - 16 : x0;
        await page.touchscreen.tap(x, y);
        await expect(main, `${x},${y}`).toHaveAttribute("data-inspecting");
        await page.keyboard.press("Escape");
        await expect(main).not.toHaveAttribute("data-inspecting");
        await expect(main).toHaveAttribute("data-phase", /idle|stopped/);
        await page.waitForTimeout(450);
      }
    });

    test("every control stands at an edge and still opens its thing", async ({
      page,
      browserName,
    }) => {
      test.skip(browserName === "firefox", "no touch");
      await open(page, insets);
      const box = async (selector: string): Promise<Box> => {
        const found = await page.locator(selector).first().boundingBox();
        if (!found) throw new Error(`${selector} has no box`);
        return found;
      };
      // The times and the averages at the right; the picture at the left; upright both
      // in the foot block.
      const right = [
        'main > [data-part="file"] > [data-part="solves"]',
        '[data-part="stats-now"] > [data-slot="ao5"]',
        '[data-part="stats-now"] > [data-slot="ao12"]',
      ];
      const picture = await box('main > [data-part="scramble-picture"]');
      for (const selector of right) {
        const found = await box(selector);
        expect(found.x, selector).toBeGreaterThan(
          width * (upright ? 0.5 : 0.7),
        );
        if (upright) expect(found.y, selector).toBeGreaterThan(height * 0.65);
      }
      expect(picture.x + picture.width, "picture").toBeLessThan(
        width * (upright ? 0.65 : 0.3),
      );
      if (upright) expect(picture.y, "picture").toBeGreaterThan(height * 0.6);
      // No numbers stand beside the times.
      await expect(
        page.locator(
          'main [data-part="solves"] [data-part="solve-no"]:visible',
        ),
      ).toHaveCount(0);
      // ao5 and ao12 stand closer to each other than ao5 to the last time above it.
      const ao5 = await box(
        '[data-part="stats-now"] [data-slot="ao5"] [data-stat]',
      );
      const ao12 = await box(
        '[data-part="stats-now"] [data-slot="ao12"] [data-stat]',
      );
      const newest = await box(
        'main [data-part="solves"] > li[data-solve-id] [data-part="solve-time"]',
      );
      expect(ao12.y - (ao5.y + ao5.height)).toBeLessThan(
        ao5.y - (newest.y + newest.height),
      );
      // The steps bracket the scramble in its band, at its two ends, not under it.
      const scramble = await box('main > [data-part="scramble"]');
      const previous = await box('[data-action="scramble-previous"]');
      const next = await box('[data-action="scramble-next"]');
      expect(previous.x + previous.width).toBeLessThanOrEqual(scramble.x + 6);
      expect(next.x).toBeGreaterThanOrEqual(scramble.x + scramble.width - 6);
      for (const step of [previous, next]) {
        expect(step.y + step.height).toBeLessThanOrEqual(
          scramble.y + scramble.height + 1,
        );
        expect(step.width).toBeGreaterThanOrEqual(44);
        expect(step.height).toBeGreaterThanOrEqual(44);
        expect(step.x).toBeGreaterThanOrEqual(0);
        expect(step.x + step.width).toBeLessThanOrEqual(width);
      }

      const main = page.locator("main[data-arrangement]");
      const fresh = async () => {
        await page.goto(fixture);
        await expect(
          page.locator('main > [data-part="scramble"]'),
        ).toHaveAttribute("data-ready", "true", { timeout: 15_000 });
        await page.waitForTimeout(300);
      };
      // A tap on ao5 opens its average in the average window.
      await page.locator('[data-part="stats-now"] > [data-slot="ao5"]').tap();
      await expect(
        page.locator('dialog[data-part="average-window"]'),
      ).toBeVisible();
      await expect(main).not.toHaveAttribute("data-inspecting");
      await fresh();
      await page
        .locator('main [data-part="solves"] [data-action="solve-show"]')
        .first()
        .tap();
      await expect(
        page.locator('dialog[data-part="solve-window"]'),
      ).toBeVisible();
      await fresh();
      const before = await page
        .locator('main > [data-part="scramble"] [data-part="scramble-moves"]')
        .textContent();
      await page.locator('[data-action="scramble-next"]').tap();
      await expect(
        page.locator(
          'main > [data-part="scramble"] [data-part="scramble-moves"]',
        ),
      ).not.toHaveText(before ?? "");
      await page.locator('main > [data-part="scramble-picture"] button').tap();
      await expect(main).toHaveAttribute("data-no-timer", "");
      await fresh();
      await sessionButton(page).tap();
      await expect(page.locator('[data-part="switch"]')).toBeVisible();
      await fresh();
      await page.getByRole("link", { name: "Settings", exact: true }).tap();
      await expect(page).toHaveURL(/#\/settings/);
      expect(await main.getAttribute("data-phase")).not.toBe("running");
    });

    test("a finger held on ao5 opens its list of statistics, never the timer", async ({
      page,
      browserName,
    }) => {
      test.skip(browserName === "firefox", "no touch");
      await open(page, insets);
      const main = page.locator("main[data-arrangement]");
      const slot = page.locator('[data-part="stats-now"] > [data-slot="ao5"]');
      await holdFinger(page, slot, 700);
      const picker = page.locator('[data-part="stat-picker"]');
      await expect(picker).toBeVisible();
      await page.waitForTimeout(300);
      // The release opened no window, and the timer neither started nor inspected.
      await expect(
        page.locator('dialog[data-part="average-window"]'),
      ).toHaveCount(0);
      await expect(main).not.toHaveAttribute("data-inspecting");
      await expect(main).toHaveAttribute("data-phase", /idle|stopped/);
      // The list stays inside the screen.
      const list = await picker.boundingBox();
      if (!list) throw new Error("The statistic list has no box");
      expect(list.y).toBeGreaterThanOrEqual(0);
      expect(list.y + list.height).toBeLessThanOrEqual(height);
      expect(list.x).toBeGreaterThanOrEqual(0);
      expect(list.x + list.width).toBeLessThanOrEqual(width);
      // A choice puts that stat in the slot.
      await picker.locator('[data-stat-choice="mo3"]').tap();
      await expect(picker).toHaveCount(0);
      await expect(
        page.locator('[data-part="stats-now"] > [data-slot]').first(),
      ).toHaveAttribute("data-slot", "mo3");
      // A short press is a tap: the window, not the list.
      await holdFinger(
        page,
        page.locator('[data-part="stats-now"] > [data-slot="ao12"]'),
        80,
      );
      await expect(
        page.locator('dialog[data-part="average-window"]'),
      ).toBeVisible();
      await expect(picker).toHaveCount(0);
    });

    // The owner on an iPhone on its side, build 52: the last two moves of the first line
    // stood glued ("F2D2"). WebKit kept the row's width from the scramble before when
    // the moves were patched in place, one gap short, and dropped that gap. Every step
    // of the scramble now draws its moves anew; this walks hundreds of seeded scrambles
    // of every long puzzle and measures each pair of neighbours on a line.
    test("no two neighbouring moves on a line are closer than the gap, scramble after scramble", async ({
      page,
      browserName,
    }) => {
      test.skip(browserName === "firefox", "no touch");
      test.setTimeout(240_000);
      if (test.info().project.name === "chromium") {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets });
      }
      const walks: [string, number][] = [
        ["333", 240],
        ["444", 30],
        ["555", 20],
        ["666", 15],
        ["777", 15],
        ["minx", 15],
      ];
      for (const [event, count] of walks) {
        await page.goto(
          `/?state=event-${event}&rows=12&lang=en&test-seed=${width * 7 + height}`,
        );
        const moves = page.locator(
          'main > [data-part="scramble"][data-ready="true"] [data-move]',
        );
        await expect(moves.first()).toBeVisible({ timeout: 15_000 });
        await expect(page.locator("main")).toHaveAttribute(
          "data-phase",
          /idle|stopped/,
        );
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        // One round trip a scramble: measured, stepped on with ›, and its layout settled
        // as a person would see it, all in the page. Under a full run's load WebKit took
        // about a second for every call (build 79), and four calls a scramble ran out of
        // time; the steps are the same.
        for (let index = 0; index < count; index++) {
          const { gap, pair, text, missing } = await page.evaluate(async () => {
            const line = document.querySelector<HTMLElement>(
              'main > [data-part="scramble"]',
            );
            if (!line) throw new Error("no scramble");
            // The usual gap: 0.6ch. The ch is measured, not taken as 0.6em: the mono face
            // a Linux machine falls back to has another advance.
            const probe = document.createElement("span");
            probe.style.cssText =
              "position:absolute;visibility:hidden;display:block;width:10ch";
            line.append(probe);
            const usual = (probe.getBoundingClientRect().width / 10) * 0.6;
            probe.remove();
            const read = () =>
              [...line.querySelectorAll("[data-move]")].map((move) => ({
                move: move.textContent ?? "",
                box: move.getBoundingClientRect(),
              }));
            const boxes = read();
            let gap = Number.POSITIVE_INFINITY;
            let pair = "";
            for (let at = 1; at < boxes.length; at++) {
              const before = boxes[at - 1];
              const after = boxes[at];
              if (!before || !after) continue;
              if (Math.abs(after.box.top - before.box.top) > 2) continue;
              const apart = (after.box.left - before.box.right) / usual;
              if (apart < gap) {
                gap = apart;
                pair = `${before.move}|${after.move}`;
              }
            }
            const text = boxes.map(({ move }) => move).join(" ");
            const next = line.querySelector<HTMLElement>(
              '[data-action="scramble-next"]',
            );
            // Why › would be gone: a window open over the timer, or the timer not idle.
            if (!next)
              return {
                gap,
                pair,
                text,
                missing: `phase ${document.querySelector("main")?.getAttribute("data-phase")}, open ${[
                  ...document.querySelectorAll("dialog[open]"),
                ]
                  .map((d) => d.getAttribute("data-part"))
                  .join(",")}`,
              };
            next.click();
            const frame = () =>
              new Promise((done) => requestAnimationFrame(done));
            const until = performance.now() + 20_000;
            while (
              read()
                .map(({ move }) => move)
                .join(" ") === text &&
              performance.now() < until
            )
              await frame();
            await frame();
            await frame();
            return { gap, pair, text, missing: "" };
          });
          expect(missing, `› at ${event}, scramble ${index}`).toBe("");
          expect(
            gap,
            `${event} at ${width}×${height}: ${pair} in "${text}"`,
          ).toBeGreaterThan(0.97);
        }
      }
    });
  });
}

// The long scramble's `Aa` (DESIGN.md section 18a) is drawn under `‹` in the margin, and
// on a short block its drawing may stand past the block's foot; its touch area may not:
// the middle stays wholly the timer's.
for (const { width, height } of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
]) {
  test.describe(`a long scramble at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    for (const event of ["555", "777", "minx"])
      test(`${event}: the glyph to read it part by part takes no touch in the middle`, async ({
        page,
        browserName,
      }) => {
        test.skip(browserName === "firefox", "no touch");
        await page.goto(`/?state=event-${event}&lang=en`);
        const scramble = page.locator('main > [data-part="scramble"]');
        await expect(scramble).toHaveAttribute("data-ready", "true", {
          timeout: 15_000,
        });
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const read = scramble.locator('[data-action="scramble-read"]');
        // Offered by the lines the scramble stands on here, not by puzzle.
        const lines = await scramble.evaluate(
          (element) =>
            new Set(
              [...element.querySelectorAll("[data-n]")].map((move) =>
                Math.round(move.getBoundingClientRect().top),
              ),
            ).size,
        );
        await expect(read).toHaveCount(lines >= 5 ? 1 : 0);
        if (lines < 5) return;
        const zone = await middle(page);
        const box = await read.boundingBox();
        if (!box) throw new Error("no glyph");
        expect(box.y + box.height).toBeLessThanOrEqual(zone.top + 0.5);
        expect(box.height).toBeGreaterThanOrEqual(24);
        // Just under the block, where the glyph's drawing may still stand: the timer's.
        expect(
          await blocker(page, box.x + box.width / 2, zone.top + 2),
        ).toBeNull();
      });
  });
}
