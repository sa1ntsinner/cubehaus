import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  action,
  choose,
  createSession,
  enableAlgorithms,
  inspectionOff,
  keyboardSolve,
  sessionButton,
  still,
  tapNewestSolve,
} from "./helpers";

// Touch gestures (DESIGN.md section 18a). The finger is a run of touch pointer events
// dispatched in the page, so the same steps drive Chromium and WebKit; ios.spec.ts drives
// Chromium's own touch pipeline where that matters.

interface Stroke {
  dx: number;
  dy?: number;
  /** How long the finger takes over the move. */
  ms?: number;
  /** How long it rests before moving. */
  rest?: number;
  /** It moves as soon as a hold of this many ms has armed. */
  armed?: number;
  /** Where on the part it starts, as a fraction of its box (default the centre). */
  at?: { x: number; y: number };
}

async function swipe(page: Page, selector: string, stroke: Stroke) {
  // A screen still sliding in (feel/screens.ts) takes no touches yet.
  await page.waitForFunction(() => !document.documentElement.dataset.nav);
  // A part still springing back from the last stroke is not where its box says.
  await page
    .locator(selector)
    .first()
    .evaluate((element) =>
      Promise.all(
        element
          .getAnimations({ subtree: true })
          .map((animation) => animation.finished.catch(() => {})),
      ),
    );
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`${selector} has no box`);
  const at = stroke.at ?? { x: 0.5, y: 0.5 };
  await page.evaluate(
    async ({ selector, x, y, dx, dy, ms, rest, armed }) => {
      const part = document.querySelector(selector);
      if (!part) throw new Error(selector);
      const target = document.elementFromPoint(x, y) ?? part;
      const fire = (type: string, px: number, py: number, at?: number) => {
        const event = new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: 41,
          pointerType: "touch",
          isPrimary: true,
          button: type === "pointermove" ? -1 : 0,
          buttons: type === "pointerup" ? 0 : 1,
          clientX: px,
          clientY: py,
        });
        if (at !== undefined)
          Object.defineProperty(event, "timeStamp", { value: at });
        target.dispatchEvent(event);
        return event.timeStamp;
      };
      const wait = (time: number) =>
        new Promise((done) => setTimeout(done, time));
      const pressed = fire("pointerdown", x, y);
      if (rest) await wait(rest);
      const main = document.querySelector<HTMLElement>("main[data-phase]");
      while (armed !== undefined && main?.dataset.phase !== "ready")
        await wait(4);
      // The first move goes past the 12 px a swipe needs at once, in the same task: a
      // stroke's first steps waited on the page's own timers, and on a loaded runner they
      // came more than 250 ms after the press, which the app rightly reads as a hold
      // (input/swipe.ts, holdMs), so the swipe never began. After a rest it is the hold
      // the stroke means.
      const length = Math.hypot(dx, dy);
      if (length > 13)
        fire(
          "pointermove",
          x + (dx * 13) / length,
          y + (dy * 13) / length,
          // The finger's own time, a frame after the hold has armed: a busy page hears of
          // it later, past the 250 ms in which a stroke is still a swipe.
          armed === undefined ? undefined : pressed + armed + 16,
        );
      const steps = 12;
      for (let step = 1; step <= steps; step++) {
        await wait(ms / steps);
        // Never back behind that first move.
        if (length > 13 && (length * step) / steps <= 13) continue;
        fire("pointermove", x + (dx * step) / steps, y + (dy * step) / steps);
      }
      fire("pointerup", x + dx, y + dy);
    },
    {
      selector,
      x: box.x + box.width * at.x,
      y: box.y + box.height * at.y,
      dx: stroke.dx,
      dy: stroke.dy ?? 0,
      ms: stroke.ms ?? 240,
      rest: stroke.rest ?? 0,
      armed: stroke.armed,
    },
  );
}

/** A finger put down on the part and moved, still down: the returned function lifts it. */
async function drag(page: Page, selector: string, dx: number, dy: number) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`${selector} has no box`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const fire = (type: string, px: number, py: number) =>
    page.evaluate(
      ({ type, px, py, x, y }) => {
        const target = document.elementFromPoint(x, y);
        target?.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: 43,
            pointerType: "touch",
            isPrimary: true,
            button: type === "pointermove" ? -1 : 0,
            buttons: type === "pointerup" ? 0 : 1,
            clientX: px,
            clientY: py,
          }),
        );
      },
      { type, px, py, x, y },
    );
  await fire("pointerdown", x, y);
  for (let step = 1; step <= 6; step++)
    await fire("pointermove", x + (dx * step) / 6, y + (dy * step) / 6);
  // The part is painted on the next frame.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => done(null))),
  );
  return () => fire("pointerup", x + dx, y + dy);
}

/** The parts the time or its word lies on, and whether the word is all on screen. */
const covered = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) =>
      document.querySelector(selector)?.getBoundingClientRect();
    const time = box('main > output[data-part="time"]');
    const word = box('[data-part="swipe-word"]');
    if (!time || !word) return ["no time or no word"];
    const out = [
      "scramble",
      "scramble-picture",
      "time-under",
      "stats",
      "file",
      "status-line",
    ].filter((name) => {
      const part = box(`main > [data-part="${name}"]`);
      return (
        part &&
        part.left < time.right &&
        part.right > time.left &&
        part.top < time.bottom &&
        part.bottom > time.top
      );
    });
    if (
      word.left < 0 ||
      word.top < 0 ||
      word.right > innerWidth ||
      word.bottom > innerHeight
    )
      out.push("the word leaves the screen");
    return out;
  });
const TIME = 'main > output[data-part="time"]';
const lines = (page: Page) =>
  page.locator('[data-part="solves"] > li[data-solve-id]');

/** A solve, then the moment after a stop in which gestures wait. */
async function solve(page: Page) {
  await keyboardSolve(page);
  await page.waitForTimeout(750);
}

test.describe("touch gestures", () => {
  test.use({ hasTouch: true, isMobile: true });

  test.beforeEach(async ({ page, browserName }) => {
    test.skip(
      browserName === "firefox",
      "Firefox has no mobile emulation in Playwright",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
    await inspectionOff(page);
  });

  test("the comment line stands above the keys, clear of the time and the status line", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await solve(page);
    await swipe(page, TIME, { dx: 0, dy: -120 });
    const field = page.locator('[data-part="time-comment-input"]');
    await expect(field).toBeFocused();
    // The keys as iOS lays them over the page, with the QuickType bar: the visual
    // viewport ends 380 px above the layout viewport's foot.
    await page.evaluate(() => {
      const viewport = window.visualViewport;
      if (!viewport) return;
      Object.defineProperty(viewport, "height", {
        configurable: true,
        get: () => innerHeight - 380,
      });
      viewport.dispatchEvent(new Event("resize"));
    });
    const bar = page.locator('[data-part="comment-bar"]');
    const status = page.locator('footer[data-part="status-line"]');
    await expect(page.locator("main")).toHaveAttribute(
      "data-comment-placed",
      "",
    );
    await expect(status).toBeHidden();
    await still(page);
    const box = await bar.boundingBox();
    const time = await page.locator('output[data-part="time"]').boundingBox();
    if (!box || !time)
      throw new Error("the comment line or the time is not laid out");
    expect(box.y + box.height).toBeLessThanOrEqual(852 - 380 + 1);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(393);
    expect(time.y + time.height).toBeLessThanOrEqual(box.y);
    await field.fill("Smooth");
    await field.press("Enter");
    await page.evaluate(() => {
      const viewport = window.visualViewport;
      if (!viewport) return;
      Object.defineProperty(viewport, "height", {
        configurable: true,
        get: () => innerHeight,
      });
      viewport.dispatchEvent(new Event("resize"));
    });
    await expect(bar).toHaveCount(0);
    await expect(status).toBeVisible();
    await expect(page.locator('[data-part="time-comment"]')).toContainText(
      "Smooth",
    );
  });

  // Owner on the iPhone, 2026-12-27: the field was one caret wide at the top of an empty
  // screen, and nothing typed could be seen.
  test("a comment's words stand whole over the keys at every length, and leaving it keeps them", async ({
    page,
  }) => {
    await solve(page);
    const field = page.locator('[data-part="time-comment-input"]');
    const kept = page.locator('main [data-part="time-comment"]');
    const KEYS = 336;
    const keys = (px: number) =>
      page.evaluate((px) => {
        const viewport = window.visualViewport;
        if (!viewport) return;
        Object.defineProperty(viewport, "height", {
          configurable: true,
          get: () => innerHeight - px,
        });
        viewport.dispatchEvent(new Event("resize"));
      }, px);
    const open = async () => {
      await swipe(page, TIME, { dx: 0, dy: -120 });
      await expect(field).toBeFocused();
      await keys(KEYS);
      // A shift of the notes under the time, even of nothing, once held the line to them.
      await page.evaluate(() => {
        for (const part of document.querySelectorAll<HTMLElement>(
          'main > :is([data-part="time-under"], [data-part="stats"])',
        ))
          part.style.translate = "0px";
      });
      await still(page);
    };
    const look = () =>
      field.evaluate((element) => {
        const area = element as HTMLTextAreaElement;
        const box = area.getBoundingClientRect();
        const style = getComputedStyle(area);
        const light = (colour: string) => {
          const [r = 0, g = 0, b = 0] = (colour.match(/[\d.]+/g) ?? []).map(
            (part) => {
              const value = Number(part) / 255;
              return value <= 0.04045
                ? value / 12.92
                : ((value + 0.055) / 1.055) ** 2.4;
            },
          );
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const ink = light(style.color);
        const ground = light(getComputedStyle(document.body).backgroundColor);
        return {
          left: box.left,
          right: innerWidth - box.right,
          width: box.width,
          top: box.top,
          bottom: box.bottom,
          size: Number.parseFloat(style.fontSize),
          contrast:
            (Math.max(ink, ground) + 0.05) / (Math.min(ink, ground) + 0.05),
          hiddenBelow: area.scrollHeight - area.clientHeight,
          hiddenBeside: area.scrollWidth - area.clientWidth,
          caret: [area.selectionStart, area.selectionEnd, area.value.length],
        };
      });
    const wholeOverTheKeys = async () => {
      await still(page);
      const now = await look();
      expect(now.width).toBeGreaterThanOrEqual(200);
      expect(now.left).toBeCloseTo(now.right, 0);
      expect(now.top).toBeGreaterThanOrEqual(0);
      expect(now.bottom).toBeLessThanOrEqual(844 - KEYS);
      expect(now.bottom).toBeGreaterThan(844 - KEYS - 24);
      expect(now.size).toBeGreaterThanOrEqual(17);
      expect(now.contrast).toBeGreaterThan(7);
      expect(now.hiddenBelow).toBeLessThanOrEqual(1);
      expect(now.hiddenBeside).toBeLessThanOrEqual(1);
      const time = await page.locator(TIME).boundingBox();
      expect(time?.y ?? -1).toBeGreaterThanOrEqual(0);
      expect((time?.y ?? 0) + (time?.height ?? 0)).toBeLessThanOrEqual(now.top);
      return now;
    };

    await open();
    const empty = await wholeOverTheKeys();
    await field.fill("Smooth cross 🔥");
    expect((await wholeOverTheKeys()).width).toBe(empty.width);
    const long = `Превысокомногорассмотрительствующему кресту: ${"потерял вторую пару, нашёл её сзади, закрыл слот. ".repeat(4).slice(0, 154)}!`;
    await field.fill(long);
    expect((await wholeOverTheKeys()).width).toBe(empty.width);

    // A touch beside it closes it and keeps what was written.
    await page.touchscreen.tap(195, 60);
    await expect(field).toHaveCount(0);
    await keys(0);
    await expect(kept).toContainText(long);
    await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
    await page.waitForTimeout(700);

    // It opens again ready to be gone on with, and drawn down it is kept too.
    await open();
    expect((await look()).caret).toEqual([200, 200, 200]);
    await field.fill("Smooth");
    await field.evaluate((area) => {
      const at = (type: string, y: number) =>
        area.dispatchEvent(
          Object.assign(new Event(type, { bubbles: true }), {
            touches: [{ clientX: 100, clientY: y }],
          }),
        );
      at("touchstart", 470);
      at("touchmove", 485);
      at("touchmove", 520);
    });
    await expect(field).toHaveCount(0);
    await keys(0);
    await expect(kept).toHaveText("// Smooth");
    await page.waitForTimeout(700);

    // Emptied, the comment is gone.
    await open();
    await field.fill("");
    await field.press("Enter");
    await expect(field).toHaveCount(0);
    await keys(0);
    await expect(kept).toHaveCount(0);
  });

  test("the time: right is +2, down DNF, up comments, a short or slow move nothing, left deletes; a hold that moves times", async ({
    page,
  }) => {
    await solve(page);
    const line = lines(page).first();
    await swipe(page, TIME, { dx: 120 });
    await expect(line).toHaveAttribute("data-penalty", "plus2");
    await swipe(page, TIME, { dx: 120 });
    await expect(line).not.toHaveAttribute("data-penalty", "plus2");
    await swipe(page, TIME, { dx: 0, dy: 120 });
    await expect(line).toHaveAttribute("data-penalty", "dnf");
    await swipe(page, TIME, { dx: 0, dy: 120 });
    await expect(line).not.toHaveAttribute("data-penalty", "dnf");
    await swipe(page, TIME, { dx: 0, dy: -120 });
    const comment = page.locator('[data-part="time-comment-input"]');
    await expect(comment).toBeFocused();
    await comment.fill("Practice");
    await comment.press("Enter");
    await expect(comment).toHaveCount(0);
    // A short or slow move springs back and changes nothing.
    await swipe(page, TIME, { dx: 40, ms: 600 });
    await expect(line).toHaveAttribute("data-penalty", "ok");
    await expect(page.locator(TIME)).not.toHaveAttribute("data-swiping");
    // None of it started an attempt.
    await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
    await expect(lines(page)).toHaveCount(1);

    // Left deletes, even begun beside a short time on its row (a tenth of a second is a
    // narrow number: start to its right, on the ground); Undo brings it back.
    await swipe(page, TIME, { dx: -120, at: { x: 1.25, y: 0.5 } });
    await expect(lines(page)).toHaveCount(0);
    // The click a timing touch may still send is swallowed for 600 ms (input/touch.ts).
    await page.waitForTimeout(700);
    await action(page, "undo-delete").click();
    await expect(lines(page)).toHaveCount(1);
    await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");

    // A hold that then moves is the timer's: it starts, it never swipes.
    await swipe(page, TIME, { dx: 150, rest: 400 });
    await expect(page.locator("main")).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(200);
    await page.keyboard.press("Space");
    await expect(lines(page)).toHaveCount(2);
    await expect(lines(page).nth(0)).toHaveAttribute("data-penalty", "ok");

    // Nothing acts in the moment after a stop, when the other hand lands.
    await page.waitForTimeout(800);
    await keyboardSolve(page);
    await swipe(page, TIME, { dx: -120 });
    await expect(lines(page)).toHaveCount(3);

    // A line of the file swiped left is deleted (a line on screen: the larger picture
    // leaves the file room for the newest lines only).
    await page.waitForTimeout(750);
    await swipe(
      page,
      '[data-part="solves"] > li[data-solve-id]:not([data-fit-hidden])',
      {
        dx: -140,
        at: { x: 0.7, y: 0.5 },
      },
    );
    await expect(lines(page)).toHaveCount(2);
  });

  // With no hold time a press is armed at once, and with a short one a finger may still
  // set off after it has armed: it is a swipe all the same (input/attempt.ts).
  for (const hold of [0, 100, 200])
    test(`without inspection and with a hold of ${hold} ms the time and the scramble still take swipes, and a hold starts`, async ({
      page,
    }) => {
      const main = page.locator("main[data-phase]");
      await page.goto("/#/settings/timer");
      await choose(page.locator("#setting-holdMs"), String(hold));
      await page.goto("/#/");
      await expect(page.locator("main")).toHaveCount(1);
      await expect(main).toHaveAttribute("data-inspection", "off");
      await solve(page);
      const line = lines(page).first();
      const armed = hold;
      await swipe(page, TIME, { dx: 120, armed });
      await expect(line).toHaveAttribute("data-penalty", "plus2");
      await swipe(page, TIME, { dx: 0, dy: 120, armed });
      await expect(line).toHaveAttribute("data-penalty", "dnf");
      await swipe(page, TIME, { dx: 0, dy: -120, armed });
      const comment = page.locator('[data-part="time-comment-input"]');
      await expect(comment).toBeFocused();
      await comment.press("Escape");
      await expect(comment).toHaveCount(0);
      const scramble = page.locator('main > [data-part="scramble"]');
      await expect(scramble).toHaveAttribute("data-ready", "true");
      const part = 'main > [data-part="scramble"]';
      // Beside the moves of a short line: a finger on a move, or within 12 px of a line's
      // end, looks at it and holds nothing. Null when every line fills the width.
      const beside = () =>
        page.locator(part).evaluate((element) => {
          const box = element.getBoundingClientRect();
          const ends = new Map<number, DOMRect>();
          for (const move of element.querySelectorAll("[data-n]")) {
            const rect = move.getBoundingClientRect();
            ends.set(rect.top, rect);
          }
          for (const { right, top, height } of ends.values())
            if (box.right - right > 20)
              return {
                x: (right + 14 - box.left) / box.width,
                y: (top + height / 2 - box.top) / box.height,
              };
          return null;
        });
      // While one scramble travels out and the next one in, both are in the text.
      const paged = async () => {
        await expect(scramble.locator('[data-n="0"]')).toHaveCount(1);
        await still(page);
      };
      for (let step = 0; step < 12 && (await beside()) === null; step++) {
        const shown = (await scramble.textContent()) ?? "";
        await swipe(page, part, { dx: -120 });
        await expect(scramble).not.toHaveText(shown);
        await paged();
      }
      const at = await beside();
      if (!at) throw new Error("no scramble leaves room beside it");
      const first = await scramble.textContent();
      await swipe(page, part, { dx: -120, at, armed });
      await expect(scramble).not.toHaveText(first ?? "");
      await paged();
      await swipe(page, part, { dx: 120 });
      await expect(scramble).toHaveText(first ?? "");
      await swipe(page, TIME, { dx: -120, armed });
      await expect(lines(page)).toHaveCount(0);
      await expect(main).toHaveAttribute("data-phase", "idle");
      // The finger that stays where it is starts the clock as it lifts.
      await swipe(page, TIME, { dx: 0, armed });
      await expect(main).toHaveAttribute("data-phase", "running");
      await page.waitForTimeout(150);
      await swipe(page, TIME, { dx: 0 });
      await expect(lines(page)).toHaveCount(1);
    });

  // Owner on the iPhone, 2026-12-27: pulling the time down pulled its averages into the
  // bottom row and off the screen. Only the time and its word move, whichever way.
  for (const [width, height] of [
    [390, 844],
    [320, 568],
  ] as const)
    test(`a pull on the time moves nothing else and covers nothing at ${width}×${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/?state=stopped");
      await expect(page.locator(TIME)).toBeVisible();
      await page.waitForTimeout(900);
      await still(page);
      /** Every other part of the stage and all inside it: place, size and strength. */
      const others = () =>
        page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>("main > *, main > * *")]
            .filter((part) => !part.closest('main > output[data-part="time"]'))
            .map((part) => {
              const { x, y, width, height } = part.getBoundingClientRect();
              const { opacity } = getComputedStyle(part);
              const name = part.dataset.part ?? part.dataset.action;
              return [name ?? part.tagName, x, y, width, height, opacity].join(
                " ",
              );
            }),
        );
      const rest = await others();
      const home = await page.locator(TIME).boundingBox();
      for (const [x, y] of [
        [0, 1],
        [0, -1],
        [-1, 0],
        [1, 0],
      ] as const)
        for (const by of [40, 80, 160]) {
          const lift = await drag(page, TIME, x * by, y * by);
          // The press dims the stage for the moment in which it could still be a hold.
          await expect.poll(others, `${x * by}, ${y * by}`).toEqual(rest);
          expect(await covered(page), `${x * by}, ${y * by}`).toEqual([]);
          const now = await page.locator(TIME).boundingBox();
          expect(now?.width).toBeCloseTo(home?.width ?? 0, 0);
          expect(
            x * ((now?.x ?? 0) - (home?.x ?? 0)) +
              y * ((now?.y ?? 0) - (home?.y ?? 0)),
          ).toBeGreaterThan(20);
          // A second finger ends the swipe: the time goes home and nothing is done.
          await page.locator(TIME).dispatchEvent("pointerdown", {
            pointerId: 44,
            pointerType: "touch",
            clientX: 10,
            clientY: 300,
          });
          await lift();
          await page.locator(TIME).dispatchEvent("pointerup", {
            pointerId: 44,
            pointerType: "touch",
          });
          await expect
            .poll(async () => await page.locator(TIME).boundingBox())
            .toEqual(home);
          await expect.poll(others).toEqual(rest);
        }
    });

  for (const [width, height] of [
    [320, 568],
    [390, 844],
  ] as const)
    for (const state of ["stopped-plus2", "comment", "live +2", "live comment"])
      test(`a pull clears the note at ${width} in ${state}, even after reversing`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height });
        if (state.startsWith("live")) {
          await solve(page);
          if (state === "live +2") {
            await swipe(page, TIME, { dx: 120 });
            await expect(page.locator('[data-part="time-note"]')).toContainText(
              "+ 2",
            );
          } else await swipe(page, TIME, { dx: 0, dy: -120 });
        } else await page.goto(`/?state=${state}`);
        if (state.endsWith("comment")) {
          const field = page.locator('[data-part="time-comment-input"]');
          await field.fill("first line\nsecond line");
          await field.press("Enter");
          await expect(
            page.locator('[data-part="time-comment"]'),
          ).toBeVisible();
        }
        const under = page.locator('main > [data-part="time-under"]');
        await expect(under).toBeVisible();
        await page.waitForTimeout(950);
        const time = page.locator(TIME);
        const home = await time.boundingBox();
        const note = await under.boundingBox();
        if (!home || !note) throw Error();
        for (const by of [40, 80, 160, -120]) {
          const lift = await drag(page, TIME, 0, by);
          if (by < 0)
            await time.dispatchEvent("pointermove", {
              pointerId: 43,
              pointerType: "touch",
              buttons: 1,
              isPrimary: true,
              clientX: home.x + home.width / 2,
              clientY: home.y + home.height / 2 + 160,
            });
          await expect(
            page.locator('[data-part="swipe-word"]'),
          ).toHaveAttribute("data-direction", "down");
          await still(page);
          expect(await covered(page)).toEqual([]);
          expect(await under.boundingBox()).toEqual(note);
          if (note.y - home.y - home.height < 4)
            expect(await time.boundingBox()).toEqual(home);
          await time.dispatchEvent("pointercancel", {
            pointerId: 43,
            pointerType: "touch",
          });
          await lift();
          await expect.poll(() => time.boundingBox()).toEqual(home);
        }
      });

  test("Undo and the session never share a touch target at 320px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await solve(page);
    await swipe(page, TIME, { dx: -120 });
    const undo = action(page, "undo-delete");
    await expect(undo).toBeVisible();
    const session = sessionButton(page);
    if (await session.isVisible()) {
      const box = await session.boundingBox();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
        (await undo.boundingBox())?.x ?? -1,
      );
    }
    await undo.tap();
    await expect(session).toBeVisible();
    await expect(lines(page)).toHaveCount(1);
  });

  // Undo is a picture beside the screens' own: it takes no room, so nothing moves when it
  // comes or goes, and it is named for a screen reader.
  test("after a delete Undo is a picture in the status row that moves nothing", async ({
    page,
  }) => {
    await solve(page);
    await solve(page);
    const picture = page.locator('main > [data-part="scramble-picture"]');
    const name = page.locator('[data-action="session-switch"]');
    const settings = page.locator('footer [data-action="settings"]');
    const at = async () => [
      (await picture.boundingBox())?.y,
      (await name.boundingBox())?.y,
      (await settings.boundingBox())?.x,
    ];
    await swipe(page, TIME, { dx: -120 });
    const undo = action(page, "undo-delete");
    await expect(undo).toBeVisible();
    // With the offer standing; the same must hold once it has gone.
    const before = await at();
    await expect(undo).toHaveAccessibleName("Undo");
    await expect(undo).toHaveText("");
    const announced = page
      .getByRole("status")
      .filter({ hasText: /^Deleted\.$/ });
    await expect(announced).toHaveCount(1);
    // Measured once it has come in: mid-way its slide leaves the width a float's
    // rounding under 44.
    await undo.evaluate((button) =>
      Promise.all(button.getAnimations().map((each) => each.finished)),
    );
    const box = await undo.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    // Six seconds on it leaves, and nothing has moved.
    await expect(undo).toHaveCount(0, { timeout: 8000 });
    expect(await at()).toEqual(before);
    // Offered again, it brings the solve back.
    await swipe(page, TIME, { dx: -120 });
    await page.waitForTimeout(700);
    await undo.click();
    await expect(lines(page)).toHaveCount(1);
    await expect(undo).toHaveCount(0);
  });

  // The scramble's own steps say which way: no word stands over its letters, the moves
  // travel and the steps stay.
  test("a swiped scramble shows no word; its moves travel and its steps stay", async ({
    page,
  }) => {
    const scramble = page.locator('main > [data-part="scramble"]');
    await expect(scramble).toHaveAttribute("data-ready", "true");
    const next = action(page, "scramble-next");
    const stood = await next.boundingBox();
    const lift = await drag(page, 'main > [data-part="scramble"]', -100, 0);
    await expect(page.locator('[data-part="swipe-word"]')).toHaveCount(0);
    await expect(
      scramble.locator('[data-part="scramble-moves"]'),
    ).toHaveAttribute("data-swiping", "");
    await expect(scramble).toHaveAttribute("data-armed", "");
    expect(await next.boundingBox()).toEqual(stood);
    await lift();
    await expect(scramble.locator('[data-part="swipe-leaving"]')).toHaveCount(
      0,
    );
  });

  // The page that goes is a copy, and its lines break where the scramble's did.
  test("a scramble swiped away keeps its last two moves on one line", async ({
    page,
  }) => {
    await page.goto("/?state=event-sq1&lang=en");
    const scramble = page.locator('main > [data-part="scramble"]');
    await expect(scramble).toHaveAttribute("data-ready", "true");
    await scramble
      .locator('[data-part="scramble-moves"]')
      .evaluate((moves) => moves.setAttribute("data-pair", ""));
    await page.evaluate(() => {
      const wraps: string[] = [];
      Object.assign(window, { wraps });
      new MutationObserver(() => {
        const pair = document.querySelector(
          '[data-part="swipe-leaving"] [data-part="move-pair"]',
        );
        if (pair) wraps.push(getComputedStyle(pair).whiteSpace);
      }).observe(document.body, { childList: true, subtree: true });
    });
    await swipe(page, 'main > [data-part="scramble"]', { dx: -140 });
    await expect
      .poll(() =>
        page.evaluate(() => [
          ...new Set((window as unknown as { wraps: string[] }).wraps),
        ]),
      )
      .toEqual(["nowrap"]);
  });

  test("the session grid on a phone leaves the timer in view and goes back down on a touch beside it", async ({
    page,
  }) => {
    await sessionButton(page).tap();
    const sheet = page.locator(
      'dialog[data-part="switch"][data-layout="grid"]',
    );
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    const veil = page.locator('[data-part="sheet-scrim"][data-layout="grid"]');
    await expect(veil).toHaveCSS("opacity", "1");
    // A touch on the page beside the tiles: it is still there while it goes down.
    await page.touchscreen.tap(195, 60);
    await expect(sheet).toHaveAttribute("data-sheet-held", "");
    await expect(sheet).toHaveCount(0);
    await expect(veil).toHaveCount(0);
    await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  });

  test("the moving sessions hide the timer behind them on every frame", async ({
    page,
  }) => {
    const watch = () =>
      page.evaluateHandle(() => {
        const seen = { moved: 0, through: [] as string[] };
        const solid = (node: Element | null) => {
          if (!node) return false;
          const { backgroundColor, opacity } = getComputedStyle(node);
          return opacity === "1" && /^rgb\(/.test(backgroundColor);
        };
        const look = () => {
          requestAnimationFrame(look);
          const sheet = document.querySelector(
            'dialog[data-part="switch"][data-layout="grid"][open]',
          );
          if (!sheet) return;
          const box = sheet.getBoundingClientRect();
          if (box.top > 1 && box.top < innerHeight - 1) seen.moved++;
          const veil = document.querySelector(
            '[data-part="sheet-scrim"][data-layout="grid"]',
          );
          // At rest the veil is the ground; on the way the sheet brings its own.
          if (Math.abs(box.top) <= 1 && solid(veil)) return;
          const tiles = [...sheet.querySelectorAll("[data-tile]")].filter(
            (tile) => tile.getBoundingClientRect().top < innerHeight,
          );
          const covered = tiles.every((tile) => {
            const at = tile.getBoundingClientRect();
            return (
              at.left >= box.left &&
              at.right <= box.right &&
              at.top >= box.top &&
              Math.min(at.bottom, innerHeight) <= box.bottom
            );
          });
          if (!solid(sheet) || !covered)
            seen.through.push(`at ${Math.round(box.top)} px`);
        };
        look();
        return seen;
      });
    const sheet = page.locator(
      'dialog[data-part="switch"][data-layout="grid"]',
    );
    const veil = page.locator('[data-part="sheet-scrim"][data-layout="grid"]');
    const opening = await watch();
    await sessionButton(page).tap();
    await expect(sheet).toBeVisible();
    await sheet.evaluate((node) =>
      Promise.all(node.getAnimations().map((each) => each.finished)),
    );
    await expect(veil).toHaveCSS("opacity", "1");
    const closing = await watch();
    await sheet.locator('> [data-action="dialog-close"]').tap();
    await expect(sheet).toHaveCount(0);
    for (const seen of [opening, closing]) {
      const { moved, through } = await seen.jsonValue();
      expect(through).toEqual([]);
      expect(moved).toBeGreaterThan(3);
    }
  });

  test("the scramble swiped left is the next one, right the one before", async ({
    page,
  }) => {
    const scramble = page.locator('main > [data-part="scramble"]');
    await expect(scramble).toHaveAttribute("data-ready", "true");
    const first = await scramble.textContent();
    await swipe(page, 'main > [data-part="scramble"]', { dx: -120 });
    await expect(scramble).not.toHaveText(first ?? "");
    await swipe(page, 'main > [data-part="scramble"]', { dx: 120 });
    await expect(scramble).toHaveText(first ?? "");
  });

  test("the session name swiped left goes to the next session", async ({
    page,
  }) => {
    await createSession(page, "Second", "333");
    await expect(sessionButton(page)).toHaveText("Second");
    await still(page);
    await swipe(page, '[data-action="session-switch"]', { dx: 120 });
    await expect(sessionButton(page)).not.toHaveText("Second");
    await expect(page.locator('dialog[data-part="switch"]')).toHaveCount(0);
  });

  test("after the second solve one hint names a gesture, and it retires once used", async ({
    page,
  }) => {
    test.skip(
      !(await page.evaluate(() => matchMedia("(hover: none)").matches)),
      "this browser does not report hover: none for an emulated phone",
    );
    const hint = page.locator('[data-part="notice"][data-kind="hint"]');
    await solve(page);
    await page.waitForTimeout(1000);
    await expect(hint).toHaveCount(0);
    await solve(page);
    await expect(hint).toContainText("Swipe the time right for +2");
    await expect(page.locator(TIME)).toHaveAttribute("data-nudge", "right");
    // Its word opens the list of gestures.
    await hint.locator('[data-action="gestures-open"]').click();
    const list = page.locator('dialog[data-part="keys-help"]');
    await expect(list).toContainText("Swipe the time ←");
    await list.locator('[data-action="dialog-close"]').click();
    // Used once: never hinted again.
    await swipe(page, TIME, { dx: 120 });
    await swipe(page, TIME, { dx: 120 });
    const learned = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("cubehaus.gestures") ?? "{}"),
    );
    expect(learned["time-right"]).toEqual({ shown: 1, used: true });
    await solve(page);
    await solve(page);
    await expect(hint).toContainText("Swipe the time down for DNF");
  });

  test("a hold that starts during the hint's nudge takes the time back without a jump", async ({
    page,
  }) => {
    test.skip(
      !(await page.evaluate(() => matchMedia("(hover: none)").matches)),
      "this browser does not report hover: none for an emulated phone",
    );
    await solve(page);
    await page.waitForTimeout(1000);
    await solve(page);
    const time = page.locator(TIME);
    await expect(time).toHaveAttribute("data-nudge", "right");
    // Measured in the animations' own time, not in frames: a slow runner drops frames,
    // and a dropped frame doubles a step. The nudge is held near its furthest point (35 %
    // of 900 ms), still running, and the way back the hold starts is paused where it
    // begins, so its course can be read step by step.
    const away = await time.evaluate((element) => {
      const move = element.getAnimations().find((each) => each.id === "nudge");
      if (!move) throw new Error("no nudge");
      move.currentTime = 280;
      move.playbackRate = 0;
      const made: Animation[] = [];
      (window as unknown as { made: Animation[] }).made = made;
      const animate = element.animate.bind(element);
      element.animate = (...args: Parameters<Element["animate"]>) => {
        const animation = animate(...args);
        animation.pause();
        made.push(animation);
        return animation;
      };
      return Number.parseFloat(getComputedStyle(element).translate) || 0;
    });
    // It really is away from its place.
    expect(away).toBeGreaterThan(4);
    await page.keyboard.down("Space");
    await expect(page.locator("main")).toHaveAttribute("data-phase", "ready");
    await page.keyboard.up("Space");
    await expect(page.locator("main")).toHaveAttribute("data-phase", "running");
    await page.keyboard.down("Space");
    await page.keyboard.up("Space");
    const { xs, nudges, rest } = await time.evaluate((element) => {
      const back = (window as unknown as { made: Animation[] }).made.find(
        (each) =>
          each.effect instanceof KeyframeEffect &&
          each.effect.getKeyframes().some((frame) => "translate" in frame),
      );
      if (!back?.effect) throw new Error("no way back: the time dropped");
      const end = Number(back.effect.getComputedTiming().endTime);
      const read = () =>
        Number.parseFloat(getComputedStyle(element).translate) || 0;
      const xs: number[] = [];
      for (let at = 0; at < end; at += 10) {
        back.currentTime = at;
        xs.push(read());
      }
      back.finish();
      return {
        xs,
        nudges: element.getAnimations().filter((each) => each.id === "nudge")
          .length,
        rest: read(),
      };
    });
    // The way back starts where the nudge stood, so the hold's first frame does not jump,
    // and takes it home by small steps (at most 2.5 px in 10 ms), not in one.
    expect(nudges).toBe(0);
    expect(xs.length).toBeGreaterThan(5);
    expect(Math.abs((xs[0] ?? 0) - away)).toBeLessThan(0.5);
    const steps = xs.slice(1).map((x, i) => Math.abs(x - (xs[i] ?? 0)));
    expect(Math.max(...steps)).toBeLessThanOrEqual(2.5);
    expect(Math.abs(rest)).toBeLessThan(0.5);
  });

  test("Settings › More opens the guide on a touch phone", async ({ page }) => {
    test.skip(
      !(await page.evaluate(
        () => matchMedia("(hover: none) and (pointer: coarse)").matches,
      )),
      "this browser does not report a touch screen for an emulated phone",
    );
    await expect(action(page, "keys")).toBeHidden();
    await expect(action(page, "gestures")).toBeHidden();
    await action(page, "settings").click();
    // A phone has no Keys: the gestures open from the Timer list.
    await page.goto("/#/settings/timer");
    await expect(
      page.locator('[data-part="settings-sections"] [data-section="keys"]'),
    ).toHaveCount(0);
    await expect(page.locator('[data-setting="commands"]')).toHaveCount(0);
    await expect(
      page.locator('[data-setting="gestures"] > button > span:first-child'),
    ).toHaveText("Controls");
    const opener = action(page, "settings-gestures");
    await opener.click();
    const guide = page.locator('dialog[data-part="welcome"]');
    // The timer's eight, and Practice's one.
    await expect(guide.locator("li")).toHaveCount(9);
    await expect(guide.locator("li").first()).toContainText(
      "Hold the screen, let go",
    );
    await guide.locator('[data-action="welcome-close"]').click();
    await expect(guide).toHaveCount(0);
    await expect(opener).toBeFocused();
  });
});

/** One finger, event by event: every event goes to what lay under it as it came down. */
function finger(page: Page, pointerId = 47) {
  const fire = (type: string, x: number, y: number, primary = true) =>
    page.evaluate(
      ({ type, x, y, pointerId, primary }) => {
        const held = window as unknown as { fingers?: Map<number, Element> };
        held.fingers ??= new Map();
        const target =
          type === "pointerdown"
            ? (document.elementFromPoint(x, y) ?? document.body)
            : (held.fingers.get(pointerId) ?? document.body);
        if (type === "pointerdown") held.fingers.set(pointerId, target);
        target.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId,
            pointerType: "touch",
            isPrimary: primary,
            button: type === "pointermove" ? -1 : 0,
            buttons: type === "pointerup" ? 0 : 1,
            clientX: x,
            clientY: y,
          }),
        );
      },
      { type, x, y, pointerId, primary },
    );
  return {
    down: (x: number, y: number, primary = true) =>
      fire("pointerdown", x, y, primary),
    move: (x: number, y: number) => fire("pointermove", x, y),
    up: (x: number, y: number) => fire("pointerup", x, y),
  };
}

// A finger on a move of the scramble shows the cube after it (DESIGN.md section 18a).
test.describe("the scramble under a finger", () => {
  test.use({ hasTouch: true, isMobile: true });

  const SCRAMBLE = 'main > [data-part="scramble"]';
  const PICTURE = 'main > [data-part="scramble-picture"]';
  const middle = async (page: Page, n: number) => {
    const box = await page.locator(`${SCRAMBLE} [data-n="${n}"]`).boundingBox();
    if (!box) throw new Error(`move ${n} has no box`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };

  test.beforeEach(async ({ page, browserName }) => {
    test.skip(
      browserName === "firefox",
      "Firefox has no mobile emulation in Playwright",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    // Playwright's WebKit reports no touch points even with `hasTouch`; a phone does.
    await page.addInitScript(() => {
      if (navigator.maxTouchPoints === 0)
        Object.defineProperty(Navigator.prototype, "maxTouchPoints", {
          get: () => 5,
        });
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
    await inspectionOff(page);
    await expect(page.locator(SCRAMBLE)).toHaveAttribute("data-ready", "true");
    await expect(page.locator(PICTURE)).toBeVisible();
  });

  test("a finger resting on a move shows the cube after it, walks the moves, and holds nothing", async ({
    page,
  }) => {
    const main = page.locator("main");
    const scramble = page.locator(SCRAMBLE);
    const picture = page.locator(PICTURE);
    const lens = scramble.locator('[data-part="scrub-lens"]');
    const home = await picture
      .locator('svg[data-part="picture-drawing"]')
      .boundingBox();
    const boxes = await main.evaluate((element) =>
      [...element.children].map((child) => {
        const box = child.getBoundingClientRect();
        return [child.getAttribute("data-part"), box.top, box.height];
      }),
    );
    const third = await middle(page, 3);
    const touch = finger(page);
    await touch.down(third.x, third.y);
    await expect(scramble).toHaveAttribute("data-upto", "3");
    await expect(scramble).toHaveAttribute("data-scrub", "touch");
    const preview = picture.locator('svg[data-part="picture-drawing"]');
    // The move stays readable beside the finger. The drawing grows at its own corner.
    await expect(lens).toHaveAttribute("data-on", "");
    await expect(lens).toHaveAttribute("data-bare", "");
    await expect(lens).toHaveText(
      (await scramble.locator('[data-n="3"]').textContent()) ?? "",
    );
    await expect(scramble.locator('[data-part="scrub-mark"]')).toHaveAttribute(
      "data-on",
      "",
    );
    await expect(scramble.locator("[data-after]")).toHaveCount(
      (await scramble.locator("[data-n]").count()) - 4,
    );
    await preview.evaluate(async (svg) => {
      const transitions = svg.parentElement?.getAnimations() ?? [];
      await Promise.all(transitions.map((animation) => animation.finished));
    });
    await expect
      .poll(
        async () =>
          ((await preview.boundingBox())?.width ?? 0) /
          (home?.width ?? Infinity),
      )
      .toBeCloseTo(1.75, 2);
    const enlarged = await preview.boundingBox();
    if (!home || !enlarged) throw new Error("Missing scramble picture");
    expect(enlarged.x).toBeCloseTo(home.x, 0);
    expect(enlarged.y + enlarged.height).toBeCloseTo(home.y + home.height, 0);
    expect(enlarged.y).toBeGreaterThan(third.y + 28);
    expect(enlarged.x + enlarged.width).toBeLessThanOrEqual(390);
    // Nothing in the page's flow moved for it.
    expect(
      await main.evaluate((element) =>
        [...element.children].map((child) => {
          const box = child.getBoundingClientRect();
          return [child.getAttribute("data-part"), box.top, box.height];
        }),
      ),
    ).toEqual(
      boxes.map((box) =>
        box[0] === "scramble-picture" ? expect.anything() : box,
      ),
    );
    // Held well past the timer's hold time: it is a look, never a hold.
    await page.waitForTimeout(450);
    await expect(main).toHaveAttribute("data-phase", "idle");
    await expect(page.locator(TIME)).not.toHaveAttribute(
      "data-phase",
      "holding",
    );
    // Along the line, and down to the next one.
    const sixth = await middle(page, 6);
    await touch.move((third.x + sixth.x) / 2, third.y);
    await touch.move(sixth.x, sixth.y);
    await expect(scramble).toHaveAttribute("data-upto", "6");
    const last = (await scramble.locator("[data-n]").count()) - 2;
    const below = await middle(page, last);
    expect(below.y).toBeGreaterThan(sixth.y + 10);
    await touch.move(below.x, below.y);
    await expect(scramble).toHaveAttribute("data-upto", String(last));
    // Lifted: nothing starts, and the whole scramble is back at once, the picture in
    // its place (2026-12-12: the look lasts as long as the finger, no longer).
    await page.waitForTimeout(40);
    await expect(lens).toHaveAttribute("data-move", "follow");
    await touch.up(below.x, below.y);
    await expect(scramble).not.toHaveAttribute("data-upto", /./, {
      timeout: 1000,
    });
    await expect(main).toHaveAttribute("data-phase", "idle");
    await expect(scramble.locator("[data-after]")).toHaveCount(0);
    await expect(lens).not.toHaveAttribute("data-on", "");
    await expect
      .poll(
        async () =>
          (
            await picture
              .locator('svg[data-part="picture-drawing"]')
              .boundingBox()
          )?.y,
      )
      .toBe(home?.y);
  });

  test("the move card follows the finger while the enlarged picture stays clear of it", async ({
    page,
  }) => {
    await page.goto("/?state=session");
    const main = page.locator("main");
    const file = main.locator(':scope > [data-part="file"]');
    await expect(file).toBeVisible();
    const fileBox = await file.boundingBox();
    if (!fileBox) throw new Error("Missing solve file");
    const scramble = page.locator(SCRAMBLE);
    const lens = scramble.locator('[data-part="scrub-lens"]');
    const drawing = page
      .locator(PICTURE)
      .locator('svg[data-part="picture-drawing"]');
    const first = await middle(page, 0);
    const touch = finger(page);
    await touch.down(first.x, first.y);
    await expect(scramble).toHaveAttribute("data-upto", "0");
    await expect(lens).toHaveAttribute("data-on", "");
    // Across the whole first line, drifting a little: at every step the card is whole
    // on the screen, the finger is outside it, and its foot is not far under the finger
    // (a hand comes from below).
    const sides = new Set<string>();
    for (let x = first.x; x <= 372; x += 12) {
      const y = first.y + 6;
      await touch.move(x, y);
      // It has flown to the finger, or to its other side.
      await page.waitForTimeout(40);
      await expect(lens).toHaveAttribute("data-move", "follow");
      const card = await lens.boundingBox();
      const picture = await drawing.boundingBox();
      if (!card || !picture) throw new Error("no card");
      sides.add((await lens.getAttribute("data-at")) ?? "");
      expect(card.x).toBeGreaterThanOrEqual(0);
      expect(card.x + card.width).toBeLessThanOrEqual(390);
      expect(card.y).toBeGreaterThanOrEqual(0);
      const inside =
        x > card.x - 12 &&
        x < card.x + card.width + 12 &&
        y > card.y &&
        y < card.y + card.height;
      expect(inside, `finger at ${x} under the card`).toBe(false);
      expect(card.y + card.height).toBeLessThan(y + 160);
      expect(picture.y).toBeGreaterThan(y + 28);
      expect(picture.x).toBeGreaterThanOrEqual(0);
      expect(picture.x + picture.width).toBeLessThanOrEqual(fileBox.x - 4);
    }
    // The scramble stands at the top: no room over it, so beside, on both sides in turn.
    expect([...sides].sort()).toEqual(["left", "right"]);
    // Held there as long as one likes: never a hold of the timer.
    await page.waitForTimeout(400);
    await expect(main).toHaveAttribute("data-phase", "idle");
    await touch.up(372, first.y + 6);
    await expect(scramble).not.toHaveAttribute("data-scrub", /./);
  });

  test("a slide along the first line that drifts onto the second stays on the first", async ({
    page,
  }) => {
    const scramble = page.locator(SCRAMBLE);
    const second = await middle(page, 2);
    // The last move of the first line and the first of the second, whatever they hold.
    const count = await scramble.locator("[data-n]").count();
    let last = 2;
    let end = second;
    let below = second;
    for (let n = 3; n < count && below.y <= second.y + 10; n++) {
      below = await middle(page, n);
      if (below.y <= second.y + 10) {
        last = n;
        end = below;
      }
    }
    expect(below.y).toBeGreaterThan(second.y + 10);
    expect(last).toBeGreaterThan(2);
    const touch = finger(page);
    await touch.down(second.x, second.y);
    await expect(scramble).toHaveAttribute("data-upto", "2");
    // Down to just short of the second line's middle while sliding across.
    const drift = second.y + (below.y - second.y) * 0.8;
    await touch.move((second.x + end.x) / 2, (second.y + drift) / 2);
    await touch.move(end.x, drift);
    await expect(scramble).toHaveAttribute("data-upto", String(last));
    await touch.up(end.x, drift);
  });

  test("a look ends as the finger lifts; a new touch on a move looks again, a touch elsewhere times", async ({
    page,
  }) => {
    const main = page.locator("main");
    const scramble = page.locator(SCRAMBLE);
    const touch = finger(page);
    const second = await middle(page, 2);
    await touch.down(second.x, second.y);
    await expect(scramble).toHaveAttribute("data-upto", "2");
    await touch.up(second.x, second.y);
    await expect(scramble).not.toHaveAttribute("data-upto", /./);
    await expect(scramble).not.toHaveAttribute("data-scrub", /./);
    const fifth = await middle(page, 5);
    await touch.down(fifth.x, fifth.y);
    await expect(scramble).toHaveAttribute("data-upto", "5");
    await touch.up(fifth.x, fifth.y);
    await expect(scramble).not.toHaveAttribute("data-upto", /./);
    // A finger on the ground: the step is gone at once, and the hold is the timer's.
    const time = await page.locator(TIME).boundingBox();
    const ground = { x: 12, y: (time?.y ?? 400) + (time?.height ?? 0) / 2 };
    await touch.down(ground.x, ground.y);
    await expect(scramble).not.toHaveAttribute("data-upto", /./);
    await expect(scramble).not.toHaveAttribute("data-scrub", /./);
    await expect(main).toHaveAttribute("data-phase", "ready");
    await touch.up(ground.x, ground.y);
    await expect(main).toHaveAttribute("data-phase", "running");
    // A stop under 0.06 s is not a solve.
    await page.waitForTimeout(150);
    await touch.down(ground.x, ground.y);
    await touch.up(ground.x, ground.y);
    await expect(main).toHaveAttribute("data-phase", "idle");
    await expect(page.locator(TIME)).not.toHaveText("0.00");
  });

  test("a quick swipe that begins on a move still pages, and shows no step on the way", async ({
    page,
  }) => {
    const scramble = page.locator(SCRAMBLE);
    const first = await scramble.textContent();
    const seen = await scramble.evaluateHandle((element) => {
      const seen: string[] = [];
      new MutationObserver(() => {
        const step = element.getAttribute("data-scrub");
        if (step) seen.push(step);
      }).observe(element, { attributes: true });
      return seen;
    });
    const box = await page.locator(`${SCRAMBLE} [data-n="4"]`).boundingBox();
    const whole = await scramble.boundingBox();
    if (!box || !whole) throw new Error("no scramble");
    await swipe(page, SCRAMBLE, {
      dx: -120,
      at: {
        x: (box.x + box.width / 2 - whole.x) / whole.width,
        y: (box.y + box.height / 2 - whole.y) / whole.height,
      },
    });
    await expect(scramble).not.toHaveText(first ?? "");
    expect(await seen.jsonValue()).toEqual([]);
    await expect(scramble).not.toHaveAttribute("data-upto", /./);
  });

  test("two hands down, the first on a move: the look ends and the other hand times", async ({
    page,
  }) => {
    const main = page.locator("main");
    const scramble = page.locator(SCRAMBLE);
    const one = finger(page, 51);
    const two = finger(page, 52);
    const third = await middle(page, 3);
    await one.down(third.x, third.y);
    await expect(scramble).toHaveAttribute("data-upto", "3");
    const time = await page.locator(TIME).boundingBox();
    const ground = { x: 12, y: (time?.y ?? 400) + (time?.height ?? 0) / 2 };
    await two.down(ground.x, ground.y, false);
    await expect(scramble).not.toHaveAttribute("data-upto", /./);
    await expect(main).toHaveAttribute("data-phase", "ready");
    await one.up(third.x, third.y);
    await expect(main).toHaveAttribute("data-phase", "ready");
    await two.up(ground.x, ground.y);
    await expect(main).toHaveAttribute("data-phase", "running");
  });

  test("with inspection on, a tap on a move starts nothing; no look during inspection", async ({
    page,
  }) => {
    const main = page.locator("main");
    const scramble = page.locator(SCRAMBLE);
    await page.keyboard.press("KeyI");
    const touch = finger(page);
    const third = await middle(page, 3);
    await touch.down(third.x, third.y);
    await expect(scramble).toHaveAttribute("data-upto", "3");
    await touch.up(third.x, third.y);
    await expect(scramble).not.toHaveAttribute("data-upto", /./);
    await page.waitForTimeout(300);
    await expect(main).not.toHaveAttribute("data-inspecting", /./);
    // A tap on the ground starts inspection, and ends the step with it.
    const time = await page.locator(TIME).boundingBox();
    const ground = { x: 12, y: (time?.y ?? 400) + (time?.height ?? 0) / 2 };
    await touch.down(ground.x, ground.y);
    await touch.up(ground.x, ground.y);
    await expect(main).toHaveAttribute("data-inspecting", /./);
    await expect(scramble).not.toHaveAttribute("data-upto", /./);
    await expect(page.locator(PICTURE)).not.toHaveAttribute(
      "data-scrub-raised",
      /./,
    );
  });

  test("in a solve's window a finger on a move looks at it; it neither steps to another solve nor pulls the sheet down", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "real touches are sent over CDP");
    await keyboardSolve(page);
    await keyboardSolve(page);
    await tapNewestSolve(page);
    const sheet = page.locator('dialog[data-part="solve-window"]');
    const scramble = sheet.locator('[data-part="solve-window-scramble"]');
    const picture = sheet.locator('[data-part="solve-window-picture"]');
    const no = sheet.locator('[data-part="solve-window-no"]');
    await expect(picture.locator("svg").first()).toBeVisible();
    const number = await no.textContent();
    // Once the sheet has risen and stands still.
    const at = async (n: number) => {
      const box = await scramble.locator(`[data-n="${n}"]`).boundingBox();
      if (!box) throw new Error(`move ${n} has no box`);
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    await expect
      .poll(async () => {
        const first = (await at(3)).y;
        await page.waitForTimeout(80);
        return (await at(3)).y - first;
      })
      .toBe(0);
    const third = await at(3);
    // Real touches: the sheet's pull and the step are the touch events' own.
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, points: { x: number; y: number }[]) =>
      cdp.send("Input.dispatchTouchEvent", {
        type: type as "touchStart",
        touchPoints: points.map((point) => ({ ...point, id: 1 })),
      });
    const drag = async (
      from: { x: number; y: number },
      to: { x: number; y: number },
    ) => {
      for (let step = 1; step <= 6; step++) {
        await touch("touchMove", [
          {
            x: from.x + ((to.x - from.x) * step) / 6,
            y: from.y + ((to.y - from.y) * step) / 6,
          },
        ]);
        await page.waitForTimeout(16);
      }
    };
    await touch("touchStart", [third]);
    await expect(scramble).toHaveAttribute("data-upto", "3");
    await expect(scramble.locator('[data-part="scrub-lens"]')).toHaveAttribute(
      "data-on",
      "",
    );
    await expect(picture).toHaveAttribute("data-scrub-raised", /fly|follow/);
    // Far down, where a pull would close the sheet: the moves are walked, it stays.
    const fifth = await at(5);
    await drag(third, fifth);
    await expect(scramble).toHaveAttribute("data-upto", "5");
    await drag(fifth, { x: fifth.x, y: fifth.y + 260 });
    await touch("touchEnd", []);
    await expect(scramble).not.toHaveAttribute("data-scrub", /./);
    await page.waitForTimeout(400);
    await expect(sheet).toBeVisible();
    await expect(sheet).not.toHaveAttribute("data-leaving", /.*/);
    // A flick across that begins on a move is a look too, not a step.
    await touch("touchStart", [third]);
    await drag(third, { x: third.x + 150, y: third.y });
    await touch("touchEnd", []);
    await page.waitForTimeout(400);
    await expect(no).toHaveText(number ?? "");
    // The same flick on the result steps to the solve before.
    const result = await sheet
      .locator('[data-part="solve-window-time"]')
      .boundingBox();
    if (!result) throw new Error("no result");
    const from = { x: result.x + 60, y: result.y + result.height / 2 };
    await touch("touchStart", [from]);
    await drag(from, { x: from.x + 160, y: from.y });
    await touch("touchEnd", []);
    await expect(no).not.toHaveText(number ?? "");
    await expect(scramble).not.toHaveAttribute("data-upto", /.*/);
  });

  test("with reduced motion the touch preview grows at once without turning", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const scramble = page.locator(SCRAMBLE);
    const picture = page.locator(PICTURE);
    const drawing = picture.locator('svg[data-part="picture-drawing"]');
    const home = await drawing.boundingBox();
    const third = await middle(page, 3);
    const touch = finger(page);
    await touch.down(third.x, third.y);
    await expect(scramble).toHaveAttribute("data-upto", "3");
    const fourth = await middle(page, 4);
    await touch.move(fourth.x, fourth.y);
    await expect(scramble).toHaveAttribute("data-upto", "4");
    await expect(picture.locator('[data-part="picture-turn"]')).toHaveCount(0);
    const grown = await drawing.boundingBox();
    if (!home || !grown) throw new Error("Missing scramble picture");
    expect(grown.width / home.width).toBeCloseTo(1.75, 2);
    expect(grown.y + grown.height).toBeCloseTo(home.y + home.height, 0);
    expect(grown.y).toBeGreaterThan(fourth.y + 28);
    expect(
      await drawing.evaluate(
        (svg) => svg.parentElement?.getAnimations().length,
      ),
    ).toBe(0);
    await touch.up(fourth.x, fourth.y);
    await expect(scramble).not.toHaveAttribute("data-scrub", /./);
  });
});

test.describe("touch gestures in Practice", () => {
  test.use({ hasTouch: true, isMobile: true });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enableAlgorithms(page);
  });

  test("after a case, a swipe left is the next case and right marks it missed", async ({
    page,
  }) => {
    await page.goto("/#/trainers/pll/practice/cube");
    const drill = page.locator('[data-part="train-drill"]');
    await expect(drill).toHaveAttribute("data-phase", "shown");
    // The hold counts from a scramble on: until there is one the drill cannot start.
    await expect(drill.locator('[data-part="train-scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
    );
    await page.keyboard.down("Space");
    await page.waitForTimeout(400);
    await page.keyboard.up("Space");
    await expect(drill).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(250);
    await page.keyboard.press("Space");
    await expect(drill).toHaveAttribute("data-phase", "stopped");
    for (const name of ["train-next", "train-missed"]) {
      const button = action(page, name);
      await expect(button).toBeInViewport();
      expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    await page.waitForTimeout(800);
    await swipe(page, '[data-part="train-stage"]', { dx: 120 });
    await expect(action(page, "train-missed")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await swipe(page, '[data-part="train-stage"]', { dx: -120 });
    await expect(drill).toHaveAttribute("data-phase", "shown");
  });
});

// A press on the sheet's close as it rises: the button went on up under a press that
// stood still, the press came up on the box, and the browser gave its click to the box,
// so the sheet stayed (monkey seed 1010, 2026-12-06). A press acts on what it went down on.
test("a quick swipe over the scramble is taken though the end of its touch's hold is not drawn yet", async ({
  page,
}) => {
  // A narrow window, not a phone: there a touch on the scramble begins no hold.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=session&lang=en");
  const scramble = page.locator('[data-part="scramble"]');
  await expect(scramble).toHaveAttribute("data-ready", "true");
  const first = (await scramble.textContent()) ?? "";
  await scramble.evaluate(async (line) => {
    const { top, height } = line.getBoundingClientRect();
    const fire = (type: string, clientX: number) =>
      line.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: "touch",
          isPrimary: true,
          clientX,
          clientY: top + height / 2,
        }),
      );
    fire("pointerdown", 200);
    // The hold it begins is drawn; its end has no time to be.
    await new Promise((done) => setTimeout(done, 60));
    fire("pointermove", 170);
    fire("pointermove", 100);
    fire("pointerup", 100);
  });
  // The line that leaves goes on in a copy of its own.
  await page.waitForTimeout(400);
  await expect(page.locator('[data-part="swipe-leaving"]')).toHaveCount(0);
  await expect(scramble).not.toHaveText(first);
  await expect(scramble).toHaveAttribute("data-ready", "true");
});

test("a close pressed while the solve's sheet still rises closes it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?state=stopped");
  await expect(action(page, "solve-show").first()).toBeVisible();
  // The window's code comes with the first solves shown (App.tsx): what is tried here is a
  // press on a sheet that rises, not one that is still being fetched.
  await page.waitForLoadState("networkidle");
  await action(page, "solve-show").first().press("Enter");
  // The rise a little way in and slowed down, so the press goes down on the close where
  // it is at that moment (Chromium may not have started it yet).
  const rate = (value: number) =>
    page.evaluate((value) => {
      for (const animation of document.getAnimations()) {
        if (value < 1) animation.currentTime = 60;
        animation.playbackRate = value;
      }
    }, value);
  await rate(0.02);
  const close = page.locator('dialog[open] [data-action="dialog-close"]');
  const box = await close.boundingBox();
  if (!box) throw new Error("the sheet has no close");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await rate(1);
  await page.waitForTimeout(400);
  expect((await close.boundingBox())?.y).toBeLessThan(box.y - box.height);
  await page.mouse.up();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test.describe("a long scramble part by part", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("the glyph under ‹ opens the parts; a tap, a swipe and the keys step them, and nothing starts", async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName === "firefox",
      "Firefox has no mobile emulation in Playwright",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      if (navigator.maxTouchPoints === 0)
        Object.defineProperty(Navigator.prototype, "maxTouchPoints", {
          get: () => 5,
        });
    });
    const scramble = page.locator('main > [data-part="scramble"]');
    const read = scramble.locator('[data-action="scramble-read"]');
    // A 3×3 stands on three lines: it is read where it is.
    await page.goto("/?state=event-333&lang=en");
    await expect(scramble).toHaveAttribute("data-ready", "true");
    await expect(read).toHaveCount(0);

    await page.goto("/?state=event-777&lang=en");
    await expect(scramble).toHaveAttribute("data-ready", "true");
    const heard = await page
      .locator('[data-part="scramble-heard"]')
      .textContent();
    await read.tap();
    const view = page.locator('dialog[data-part="scramble-reading"]');
    const place = view.locator('[data-part="solve-window-meta"]');
    const parts = view.locator('[data-action="reading-part"]');
    await expect(place).toHaveText("Part 1 of 10");
    await expect(parts).toHaveCount(10);
    // Heard part by part, the moves of each in its name, the one being read marked.
    await expect(parts.first()).toHaveAttribute("aria-current", "step");
    await expect(parts.first()).toHaveAccessibleName(
      new RegExp(
        `^Part 1 of 10: ${heard?.split(/\s+/).slice(0, 10).join(" ")}$`,
      ),
    );

    await parts.first().tap();
    await expect(place).toHaveText("Part 2 of 10");
    await swipe(page, '[data-part="reading-parts"]', { dx: -140 });
    await expect(place).toHaveText("Part 3 of 10");
    await swipe(page, '[data-part="reading-parts"]', { dx: 140 });
    await expect(place).toHaveText("Part 2 of 10");
    await page.keyboard.press("ArrowRight");
    await expect(place).toHaveText("Part 3 of 10");
    await expect(parts.nth(2)).toHaveAttribute("data-at", "current");
    await expect(parts.nth(1)).toHaveAttribute("data-at", "read");
    // Space reads on, and starts nothing behind the window.
    await page.keyboard.press("Space");
    await expect(place).toHaveText("Part 4 of 10");
    await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");

    await page.keyboard.press("Escape");
    await expect(view).toHaveCount(0);
    await expect(page.locator('[data-part="scramble-heard"]')).toHaveText(
      heard ?? "",
    );
    await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
    // The same scramble opens where it was left.
    await read.tap();
    await expect(place).toHaveText("Part 4 of 10");
  });
});

for (const locale of ["en-US", "ru-RU"])
  test.describe(`a penalty and a comment in ${locale}`, () => {
    test.use({ hasTouch: true, locale });
    for (const [width, height] of [
      [320, 568],
      [375, 667],
      [390, 844],
    ] as const)
      test(`clear the last times at ${width}×${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto("/");
        await inspectionOff(page);
        await expect(page.locator("html")).toHaveAttribute(
          "lang",
          locale.slice(0, 2),
        );
        await solve(page);
        await solve(page);
        await expect(lines(page)).toHaveCount(2);
        await swipe(page, TIME, { dx: 120 });
        const note = page.locator('[data-part="time-note"]');
        await expect(note).toContainText("+ 2");
        await still(page);
        await page.keyboard.press("KeyC");
        const field = page.locator('[data-part="time-comment-input"]');
        const text =
          locale === "ru-RU"
            ? "первая строка\nвторая строка"
            : "first line\nsecond line";
        await field.fill(text);
        await field.press("Enter");
        const comment = page.locator('[data-part="time-comment"]');
        await expect(comment).toContainText(text);
        await still(page);
        const sum = await note.boundingBox();
        const saved = await comment.boundingBox();
        const file = await page
          .locator('main > [data-part="file"]')
          .boundingBox();
        if (!sum || !saved || !file)
          throw Error("missing result or last times");
        expect(sum.y + sum.height).toBeLessThanOrEqual(saved.y);
        expect(saved.y + saved.height).toBeLessThanOrEqual(file.y);
        expect(saved.height).toBe(width === 320 ? 22 : 44);
      });
  });

test.describe("phone measurements", () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 548 } });
  test("three solves and a saved comment cause no page errors", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    // Chromium can send ResizeObserver errors only to the window.
    const reported = await page.evaluateHandle(() => {
      const messages: string[] = [];
      window.addEventListener("error", (event) => messages.push(event.message));
      return messages;
    });
    await inspectionOff(page);
    for (let count = 1; count <= 3; count++) {
      await solve(page);
      await expect(lines(page)).toHaveCount(count);
      await page.keyboard.press("Digit2");
      await page.keyboard.press("KeyC");
      const field = page.locator('[data-part="time-comment-input"]');
      await field.fill("first line\nsecond line");
      await field.press("Enter");
      await expect(page.locator('[data-part="time-comment"]')).toContainText(
        "second line",
      );
      await still(page);
    }
    expect(await reported.jsonValue()).toEqual([]);
    expect(errors).toEqual([]);
  });
});

for (const locale of ["en-US", "ru-RU"])
  test.describe(`saved comments in ${locale}`, () => {
    test.use({ hasTouch: true, locale });
    test("a saved comment clears every size of the last times and the picture", async ({
      page,
    }) => {
      test.setTimeout(120000);
      const lang = locale.slice(0, 2);
      const main = page.locator("main");
      const comment = main.locator('[data-part="time-comment"]');
      const note = main.locator('[data-part="time-note"]');
      for (const count of [1, 2, 3, 0]) {
        await page.setViewportSize({ width: 320, height: 568 });
        if (count === 1 || count === 0) {
          await page.goto(count ? "/" : `/?state=layout-focus&lang=${lang}`);
          await inspectionOff(page);
          await expect(page.locator("html")).toHaveAttribute("lang", lang);
        }
        await solve(page);
        await expect(lines(page)).toHaveCount(count);
        const time = page.locator(TIME);
        const baseline = new Map<
          string,
          Awaited<ReturnType<typeof time.boundingBox>>
        >();
        const first = lang === "ru" ? "первая строка" : "first line";
        const second =
          first + (lang === "ru" ? "\nвторая строка" : "\nsecond line");
        for (const plus of [false, true]) {
          if (plus) await page.keyboard.press("Digit2");
          if (plus) await expect(note).toContainText("+ 2");
          else await expect(note).toHaveCount(0);
          for (const text of ["", first, second]) {
            if (text || plus) {
              await page.keyboard.press("KeyC");
              const field = page.locator('[data-part="time-comment-input"]');
              await field.fill(text);
              await field.press("Enter");
            }
            if (text) await expect(comment).toContainText(text);
            else await expect(comment).toHaveCount(0);
            await still(page);
            for (const [width, height] of [
              [320, 568],
              [375, 548],
              [360, 568],
              [390, 580],
              [320, 620],
              [360, 640],
              [375, 667],
              [390, 844],
              [430, 932],
            ] as const) {
              await page.setViewportSize({ width, height });
              await still(page);
              const size = `${width}×${height}`;
              const at = `${size}, ${count} recent, +2 ${plus}, ${text}`;
              const figure = await time.boundingBox();
              if (!figure) throw Error("missing time");
              if (!text && !plus) baseline.set(size, figure);
              else expect.soft(figure, at).toEqual(baseline.get(size));
              if (!text && !plus) continue;
              const boxes = await main.evaluate((el) => {
                const sum = el
                  .querySelector('[data-part="time-note"]')
                  ?.getBoundingClientRect();
                const saved = el
                  .querySelector('[data-part="time-comment"]')
                  ?.getBoundingClientRect();
                const box = saved ?? sum;
                if (!box) throw Error("missing note");
                const next = [
                  ...document.querySelectorAll(
                    'main > :is([data-part="file"],[data-part="focus-history"],[data-part="stats"],[data-part="scramble-picture"],[data-part="status-line"])',
                  ),
                ]
                  .map((e) => e.getBoundingClientRect())
                  .filter((b) => b.height > 0);
                const top = Math.min(...next.map((b) => b.top));
                return {
                  start: (sum ?? box).top,
                  separate: !sum || !saved || sum.bottom <= saved.top,
                  gap: top - box.bottom,
                  height: box.height,
                  room: top - box.top,
                };
              });
              expect
                .soft(boxes.start, at)
                .toBeGreaterThanOrEqual(figure.y + figure.height);
              expect.soft(boxes.separate, at).toBe(true);
              expect.soft(boxes.gap, at).toBeGreaterThan(0);
              if (!text) continue;
              expect
                .soft(boxes.height, at)
                .toBe(text === first || boxes.room <= 44 ? 22 : 44);
              if (plus && text === second) {
                await page.keyboard.down("Space");
                await expect(main).toHaveAttribute("data-phase", "holding");
                const held = await time.boundingBox();
                await page.keyboard.up("Space");
                expect.soft(held, `hold at ${at}`).toEqual(baseline.get(size));
              }
            }
          }
        }
      }
    });
  });

test.describe("a short pull on the sessions sheet", () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const how of ["release", "cancel", "catch", "return", "reduce"])
    test(`the foot stays at the bottom after a short pull: ${how}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 393, height: 852 });
      if (how === "reduce")
        await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/?state=switch-many&lang=en&theme=dark");
      const sheet = page.locator('dialog[data-part="switch"]');
      await expect(
        sheet.locator('[data-action="switch-new-foot"]'),
      ).toBeVisible();
      const result = await sheet.evaluate(async (s, how) => {
        const frame = () => new Promise(requestAnimationFrame);
        const settle = async () => {
          await frame();
          await Promise.all(
            s
              .getAnimations({ subtree: true })
              .map((a) => a.finished.catch(() => {})),
          );
          await frame();
        };
        await settle();
        const plus = s.querySelector('[data-action="switch-new-foot"]');
        if (!plus) throw new Error("Missing shortcut");
        const start = plus.getBoundingClientRect().top;
        const strip = getComputedStyle(s, "::after");
        if (strip.position !== "fixed" || strip.content === "none")
          throw new Error("Missing strip");
        const edge =
          innerHeight -
          Number.parseFloat(strip.bottom) -
          Number.parseFloat(strip.height);
        const fire = (type: string, y: number) => {
          const touch = { identifier: 1, clientX: 195, clientY: y };
          s.dispatchEvent(
            Object.assign(
              new Event(type, { bubbles: true, cancelable: true }),
              {
                touches:
                  type === "touchend" || type === "touchcancel" ? [] : [touch],
                changedTouches: [touch],
              },
            ),
          );
        };
        const pull = () => {
          fire("touchstart", 80);
          fire("touchmove", 92);
          fire("touchmove", 152);
        };
        pull();
        const pulled = s.getBoundingClientRect().top;
        if (how === "catch") {
          await new Promise((done) => setTimeout(done, 100));
          fire("touchend", 152);
          await frame();
          if (!s.getAnimations().length) throw new Error("No spring to catch");
          pull();
          if (s.getBoundingClientRect().top < 60 || s.getAnimations().length)
            throw new Error("The spring kept the sheet");
        }
        if (how === "return") fire("touchmove", 92);
        // Lift a stationary finger, without a flick.
        await new Promise((done) => setTimeout(done, 100));
        fire(
          how === "cancel" ? "touchcancel" : "touchend",
          how === "return" ? 92 : 152,
        );
        await settle();
        const { translate, transform } = getComputedStyle(s);
        const plates = s.querySelectorAll('[data-action="switch-pick"]');
        const end = s.scrollHeight - s.clientHeight;
        let checked = 0;
        const problems = new Set<string>();
        for (let y = 0; y < end + 17; y += 17) {
          s.scrollTop = y;
          await frame();
          // The fixed strip ignores hit tests. Its fixed sibling gives the
          // displacement of their common containing block, even while scrolling.
          // At the last row New session itself takes the shortcut's place.
          const fixed = s.querySelector('[data-action="switch-new-foot"]');
          if (!fixed) {
            const add = s.querySelector('[data-tile="add"]');
            if (
              !add ||
              add.getBoundingClientRect().top >= innerHeight ||
              strip.content !== "none"
            )
              problems.add("missing shortcut before New session");
          }
          const shift = fixed ? fixed.getBoundingClientRect().top - start : 0;
          if (shift !== 0) problems.add("shortcut moved");
          for (const plate of plates) {
            const box = plate.getBoundingClientRect();
            if (box.bottom <= 0 || box.top >= edge) continue;
            if (
              Math.max(0, box.top, edge + shift) <
              Math.min(edge, box.bottom, innerHeight + shift)
            )
              problems.add("strip over plate");
            const cy = box.top + box.height / 2;
            if (cy < 0 || cy >= edge) continue;
            checked++;
            if (
              !plate.contains(
                document.elementFromPoint(box.left + box.width / 2, cy),
              )
            )
              problems.add("covered centre");
          }
        }
        return {
          pulled,
          checked,
          end: s.scrollTop,
          translate,
          transform,
          problems: [...problems],
        };
      }, how);
      expect(result.pulled).toBeCloseTo(60, 0);
      expect(result.end).toBeGreaterThan(85);
      expect(result.checked).toBeGreaterThan(0);
      expect(result).toMatchObject({
        translate: "none",
        transform: "none",
        problems: [],
      });
    });
});

test.describe("Help on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 800 } });

  test("Backspace before Help gets a history entry stays in the app", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("**/earlier", (route) =>
      route.fulfill({ contentType: "text/html", body: "Previous page" }),
    );
    await page.goto("/earlier");
    await page.goto("/?state=learn-fast&lang=en&algorithms=1");
    const newest = page.locator("li[data-newest]").first();
    await expect(newest).toHaveAttribute("aria-setsize", "160");
    await still(page);
    const level = await page.evaluateHandle(() => {
      const sample: number[] = [];
      window.addEventListener(
        "keydown",
        (e) => {
          if (e.key === "Backspace")
            sample.push(history.state?.cubehausWindows ?? 0);
        },
        true,
      );
      return sample;
    });
    await page.keyboard.press("Shift+Slash");
    await page.waitForFunction(
      () => !!document.querySelector('dialog[open][data-part="keys-help"]'),
      null,
      { polling: 2 },
    );
    await page.keyboard.press("Backspace");
    await page.waitForTimeout(175);
    await expect(newest).toHaveAttribute("aria-setsize", "160");
    expect(await level.jsonValue()).toEqual([0]);
  });
});
