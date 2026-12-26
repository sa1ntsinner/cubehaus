import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { keyboardSolve } from "./helpers";

// From the press that begins an attempt until its stop, every touch is the timer's
// (DESIGN.md section 18a): nothing opens, is picked, moves or changes, wherever the finger
// lands and whatever it does, and the solve starts and stops. The finger is the run of
// events iOS sends, on the element first touched, then a click on what lies under it at
// the end, so the same steps drive WebKit and Chromium.

declare global {
  interface Window {
    finger: {
      down(id: number, x: number, y: number): void;
      move(id: number, x: number, y: number): void;
      up(id: number): void;
      /** The system takes the touch away. */
      cancel(id: number): void;
      /** The touch is gone and the page is never told. */
      lose(id: number): void;
    };
  }
}

const install = () => {
  interface Finger {
    id: number;
    x: number;
    y: number;
    target: Element;
    first: boolean;
    moved: boolean;
  }
  const held = new Map<number, Finger>();
  const contact = ({ id, x, y, target }: Finger) => ({
    identifier: id,
    clientX: x,
    clientY: y,
    target,
  });
  const touch = (type: string, finger: Finger) => {
    const event = new Event(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
    });
    const all = [...held.values()].map(contact);
    Object.defineProperties(event, {
      touches: { value: all },
      targetTouches: { value: all },
      changedTouches: { value: [contact(finger)] },
    });
    finger.target.dispatchEvent(event);
  };
  const pointer = (type: string, finger: Finger) =>
    finger.target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: finger.id,
        pointerType: "touch",
        isPrimary: finger.first,
        button: type === "pointermove" ? -1 : 0,
        buttons: type === "pointerup" ? 0 : 1,
        clientX: finger.x,
        clientY: finger.y,
      }),
    );
  const get = (id: number) => {
    const finger = held.get(id);
    if (!finger) throw new Error(`finger ${id} is not down`);
    return finger;
  };
  window.finger = {
    down(id, x, y) {
      const target = document.elementFromPoint(x, y) ?? document.body;
      const finger = { id, x, y, target, first: held.size === 0, moved: false };
      held.set(id, finger);
      pointer("pointerdown", finger);
      touch("touchstart", finger);
    },
    move(id, x, y) {
      const finger = Object.assign(get(id), { x, y, moved: true });
      pointer("pointermove", finger);
      touch("touchmove", finger);
    },
    up(id) {
      const finger = get(id);
      pointer("pointerup", finger);
      held.delete(id);
      touch("touchend", finger);
      if (finger.moved) return;
      document.elementFromPoint(finger.x, finger.y)?.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          composed: true,
          detail: 1,
          clientX: finger.x,
          clientY: finger.y,
        }),
      );
    },
    cancel(id) {
      const finger = get(id);
      pointer("pointercancel", finger);
      held.delete(id);
      touch("touchcancel", finger);
    },
    lose(id) {
      held.delete(id);
    },
  };
};

interface Point {
  x: number;
  y: number;
}
interface Stroke {
  dx?: number;
  dy?: number;
  /** How long the finger stays before it moves or lifts. */
  rest?: number;
  id?: number;
  /** How long the page is given to show what the touch may have opened. */
  after?: number;
  /** Lifts once the hold has armed, however late a busy page gets to it. */
  armed?: boolean;
}

const down = (page: Page, { x, y }: Point, id = 7) =>
  page.evaluate(([id, x, y]) => window.finger.down(id, x, y), [
    id,
    x,
    y,
  ] as const);
const up = (page: Page, id = 7) =>
  page.evaluate((id) => window.finger.up(id), id);
const cancel = (page: Page, id = 7) =>
  page.evaluate((id) => window.finger.cancel(id), id);
const lose = (page: Page, id = 7) =>
  page.evaluate((id) => window.finger.lose(id), id);

async function touch(page: Page, at: Point, stroke: Stroke = {}) {
  const {
    dx = 0,
    dy = 0,
    rest = 30,
    id = 7,
    after = 400,
    armed = false,
  } = stroke;
  await page.evaluate(
    async ({ x, y, dx, dy, rest, id, armed }) => {
      const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
      window.finger.down(id, x, y);
      await wait(rest);
      const main = document.querySelector<HTMLElement>("main[data-phase]");
      const until = performance.now() + 5000;
      while (
        armed &&
        main?.dataset.phase !== "ready" &&
        performance.now() < until
      )
        await wait(10);
      for (let step = 1; step <= 6 && (dx || dy); step++) {
        window.finger.move(id, x + (dx * step) / 6, y + (dy * step) / 6);
        await wait(12);
      }
      window.finger.up(id);
    },
    { ...at, dx, dy, rest, id, armed },
  );
  // Long enough for a late opening, or a list pulled a little, to show itself.
  await page.waitForTimeout(after);
}

/** Everything a stray touch could have opened, picked or changed. */
const seen = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector<HTMLElement>("main[data-phase]");
    const count = (selector: string) =>
      document.querySelectorAll(selector).length;
    return {
      open: count(
        'dialog[open], [role="menu"], [data-part="stat-picker"], [data-part="swipe-word"]',
      ),
      modal: main?.dataset.modal,
      picked: count("li[data-selected]"),
      session: document.querySelector<HTMLElement>(
        '[data-action="session-switch"]',
      )?.dataset.id,
      solves: document
        .querySelector('[data-part="solves"] li[data-solve-id]')
        ?.getAttribute("aria-setsize"),
      hash: location.hash,
    };
  });

const phase = (page: Page) =>
  page.locator("main[data-phase]").getAttribute("data-phase");
const GROUND: Point = { x: 60, y: 330 };

async function inspect(page: Page) {
  const main = page.locator("main[data-phase]");
  await touch(page, GROUND, { after: 0 });
  await expect(main).toHaveAttribute("data-inspecting", "true");
}

async function centre(page: Page, selector: string): Promise<Point> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`${selector} has no box`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const LINES = 'main > [data-part="file"] [data-action="solve-show"]';

test.describe("an attempt takes every touch", () => {
  test.use({ hasTouch: true, isMobile: true });

  test.beforeEach(async ({ page, browserName }) => {
    test.skip(browserName === "firefox", "no mobile emulation in Playwright");
    await page.addInitScript(install);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/?state=event-333&rows=40&lang=en");
    await expect(page.locator("main[data-touch-phone]")).toHaveAttribute(
      "data-phase",
      /idle|stopped/,
    );
    await expect(page.locator(LINES).first()).toBeVisible();
    // No attempt begins without a scramble on the screen and an open session.
    await expect(page.locator('main > [data-part="scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
      { timeout: 15_000 },
    );
    await expect(page.locator('[data-action="session-switch"]')).toBeEnabled();
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
  });

  test("on the last times in inspection: a tap, a swipe any way and a hold are the timer's", async ({
    page,
  }) => {
    const main = page.locator("main[data-phase]");
    const line = await centre(page, LINES);
    // The line under it.
    const second = { x: line.x, y: line.y + 27 };
    await inspect(page);
    const before = await seen(page);
    expect(before.open).toBe(0);
    for (const stroke of [
      {},
      { dy: -40, rest: 60 },
      { dy: -160 },
      { dy: 110 },
      { dx: -130 },
      { dx: 50 },
    ]) {
      await touch(page, line, stroke);
      expect(await seen(page), JSON.stringify(stroke)).toEqual(before);
      await expect(main).toHaveAttribute("data-inspecting", "true");
    }
    // A thumb that lands sliding and stays: arming all the same.
    await down(page, line);
    await page.waitForTimeout(40);
    await page.evaluate(({ x, y }) => {
      for (let step = 1; step <= 4; step++)
        window.finger.move(7, x, y - step * 8);
    }, line);
    await expect(main).toHaveAttribute("data-phase", "ready");
    expect(await seen(page)).toEqual(before);
    await up(page);
    await expect(main).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(150);
    await touch(page, line);
    await expect(main).toHaveAttribute("data-phase", /idle|stopped/);
    await page.waitForTimeout(450);
    await inspect(page);
    // A thumb that drifts up while it holds, as in the owner's picture: still arming.
    await down(page, second);
    await page.waitForTimeout(400);
    await page.evaluate(({ x, y }) => {
      for (let step = 1; step <= 6; step++)
        window.finger.move(7, x, y - step * 6);
    }, second);
    expect(await phase(page)).toBe("ready");
    await page.waitForTimeout(150);
    expect(await seen(page)).toEqual({ ...before, solves: "41" });
    await up(page);
    await expect(main).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(250);
    await touch(page, second, { rest: 600 });
    await expect(main).toHaveAttribute("data-phase", /idle|stopped/);
    expect(await seen(page)).toEqual({ ...before, solves: "42" });
  });

  test("wherever the hand holds, the solve starts there and stops there", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const main = page.locator("main[data-phase]");
    const parts = [
      LINES,
      'main [data-part="stats-now"] > button[data-slot]',
      '[data-action="session-switch"]',
      '[data-action="trainers"], [data-action="progress"]',
      '[data-action="settings"]',
      'main > [data-part="scramble"]',
      'main > [data-part="scramble-picture"]',
    ];
    const places: Point[] = [];
    for (const part of parts) places.push(await centre(page, part));
    let solves = 40;
    for (const [index, at] of places.entries()) {
      const name = parts[index];
      await inspect(page);
      const before = await seen(page);
      await touch(page, at);
      expect(await seen(page), `${name}: tap`).toEqual(before);
      await touch(page, at, { rest: 500 });
      await expect(main, `${name}: starts`).toHaveAttribute(
        "data-phase",
        "running",
      );
      expect(await seen(page), `${name}: running`).toEqual(before);
      await page.waitForTimeout(150);
      // Stopped with a hand that stays down as long as a long press.
      await touch(page, at, { rest: 520 });
      await expect(main, `${name}: stops`).toHaveAttribute(
        "data-phase",
        /idle|stopped/,
      );
      solves += 1;
      expect(await seen(page), `${name}: stopped`).toEqual({
        ...before,
        solves: String(solves),
      });
      await page.waitForTimeout(420);
    }
  });

  test("a finger already resting on a control when the other hand begins an attempt does nothing", async ({
    page,
  }) => {
    const main = page.locator("main[data-phase]");
    for (const part of [
      LINES,
      'main [data-part="stats-now"] > button[data-slot]',
      '[data-action="session-switch"]',
      '[data-action="trainers"], [data-action="settings"]',
    ]) {
      const before = await seen(page);
      await down(page, await centre(page, part), 3);
      await page.waitForTimeout(100);
      await touch(page, GROUND, { id: 4, rest: 40, after: 0 });
      await expect(main, part).toHaveAttribute("data-inspecting", "true");
      await page.waitForTimeout(450);
      await up(page, 3);
      await page.waitForTimeout(400);
      expect(await seen(page), part).toEqual(before);
      await expect(main).toHaveAttribute("data-inspecting", "true");
      await page.locator('[data-action="inspection-cancel"]').tap();
      await expect(main).not.toHaveAttribute("data-inspecting", /.*/);
      await page.waitForTimeout(750);
    }
  });

  test("a second finger on the last times during a hold, and the other hand after a stop, open nothing", async ({
    page,
  }) => {
    const main = page.locator("main[data-phase]");
    const line = await centre(page, LINES);
    await inspect(page);
    const before = await seen(page);
    await down(page, GROUND, 1);
    await touch(page, line, { id: 2, dy: -60 });
    await touch(page, line, { id: 2, rest: 500 });
    expect(await phase(page)).toBe("ready");
    expect(await seen(page)).toEqual(before);
    await up(page, 1);
    await expect(main).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(250);
    await touch(page, GROUND, { after: 0 });
    // The other hand, a fifth of a second later, on the times that have come back.
    await page.waitForTimeout(100);
    await touch(page, line, { after: 0 });
    await touch(page, line, { rest: 40, dy: -80 });
    expect(await seen(page)).toEqual({ ...before, solves: "41" });
    // And once the result has been seen the times open as they always did.
    await page.waitForTimeout(800);
    await touch(page, line);
    await expect(
      page.locator('dialog[data-part="solve-history"]'),
    ).toBeVisible();
  });

  test("a touch the system takes away leaves the next one free: the session's name opens", async ({
    page,
  }) => {
    const main = page.locator("main[data-phase]");
    const name = await centre(page, '[data-action="session-switch"]');
    const grid = page.locator('dialog[data-part="switch"]');
    const opens = async (what: string) => {
      const before = await phase(page);
      await touch(page, name, { after: 0 });
      await expect(grid, what).toBeVisible();
      expect(await phase(page), what).toBe(before);
      await page.keyboard.press("Escape");
      await expect(grid).toHaveCount(0);
      await page.waitForTimeout(300);
    };
    await page.keyboard.press("KeyI");
    await expect(main).toHaveAttribute("data-inspection", "off");
    await down(page, GROUND);
    await expect(main).toHaveAttribute("data-phase", "ready");
    await cancel(page);
    await opens("cancelled while armed");
    // iOS can lose the end of a touch: no pointerup, no pointercancel, no touchend. The
    // screen still shows the armed timer: the next touch is the timer's and frees it.
    await down(page, GROUND);
    await expect(main).toHaveAttribute("data-phase", "ready");
    await lose(page);
    await touch(page, name, { rest: 60 });
    expect((await seen(page)).open).toBe(0);
    await expect(main).toHaveAttribute("data-phase", "idle");
    await opens("the end of a hold lost");
    await page.keyboard.press("KeyI");
    await expect(main).not.toHaveAttribute("data-inspection", "off");
    await down(page, GROUND);
    await cancel(page);
    await opens("cancelled before inspection");
    // Before inspection the screen is as at rest, so the very next tap is the name's.
    await down(page, GROUND);
    await lose(page);
    await opens("the end of a press before inspection lost");
    await inspect(page);
    await down(page, GROUND);
    await expect(main).toHaveAttribute("data-phase", "ready");
    await cancel(page);
    await expect(main).toHaveAttribute("data-phase", "inspecting");
    await page.locator('[data-action="inspection-cancel"]').tap();
    await expect(main).not.toHaveAttribute("data-inspecting", /.*/);
    await page.waitForTimeout(700);
    await opens("cancelled during inspection");
  });

  test("a long press on an average takes nothing from a later tap there, a lost hold in between included", async ({
    page,
  }) => {
    const slot = await centre(
      page,
      'main [data-part="stats-now"] > button[data-slot]',
    );
    const picker = page.locator('[data-part="stat-picker"]');
    // The finger stirs once the list is open, so no click follows it.
    await touch(page, slot, { rest: 700, dx: 6 });
    await expect(picker).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(picker).toHaveCount(0);
    await page.waitForTimeout(700);
    await down(page, GROUND);
    await page.waitForTimeout(100);
    await lose(page);
    await touch(page, slot);
    expect((await seen(page)).open).toBe(1);
  });

  /**
   * The clock runs; a finger stops it at `at`, stays, lifts, and comes down there again
   * `pause` ms after the lift, all on the page's own clock.
   */
  const stopAndBack = (
    page: Page,
    at: Point,
    stay: number,
    pause: number,
    rest = 400,
  ) =>
    page.evaluate(
      async ({ x, y, stay, pause, rest }) => {
        const wait = (ms: number) =>
          new Promise((done) => setTimeout(done, ms));
        const main = document.querySelector<HTMLElement>("main[data-phase]");
        window.finger.down(7, x, y);
        await wait(stay);
        window.finger.up(7);
        const from = performance.now();
        await wait(pause);
        const late = performance.now() - from;
        window.finger.down(7, x, y);
        await wait(rest);
        const held = main?.dataset.phase;
        window.finger.up(7);
        await wait(50);
        return {
          late,
          held,
          inspecting: main?.dataset.inspecting,
          phase: main?.dataset.phase,
        };
      },
      { ...at, stay, pause, rest },
    );
  const STATS = 'main [data-part="stats-now"] > button[data-slot]';
  const SETTINGS = '[data-phone-nav] [data-action="settings"]';

  for (const inspection of [true, false])
    test(`back on the same place at once, the next attempt begins there (inspection ${inspection ? "on" : "off"})`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      const main = page.locator("main[data-phase]");
      if (!inspection) {
        await page.keyboard.press("KeyI");
        await expect(main).toHaveAttribute("data-inspection", "off");
      }
      const strokes: [string, number, number][] = [];
      // However long the thumb stayed: the time counts from its lift.
      for (const part of [LINES, STATS, '[data-action="session-switch"]'])
        for (const stay of [60, 250, 600])
          for (const pause of stay === 60 ? [500] : [500, 800])
            strokes.push([part, stay, pause]);
      strokes.push(
        [SETTINGS, 250, 500],
        ['[data-phone-nav] [data-action="progress"]', 600, 500],
        ['[data-action="picture-enlarge"]', 250, 500],
      );
      // Without inspection one stroke of each length of stay: all of them are walked with it.
      if (!inspection)
        strokes.splice(
          0,
          strokes.length,
          [LINES, 60, 500],
          [STATS, 250, 800],
          [SETTINGS, 600, 500],
        );
      const places = new Map<string, Point>();
      for (const [part] of strokes)
        if (!places.has(part)) places.set(part, await centre(page, part));
      let solves = 40;
      for (const [part, stay, pause] of strokes) {
        const what = `${part}: stayed ${stay} ms, back after ${pause} ms`;
        const at = places.get(part) ?? GROUND;
        if (inspection) await inspect(page);
        const before = await seen(page);
        await touch(page, GROUND, { armed: true, after: 100 });
        await expect(main, what).toHaveAttribute("data-phase", "running");
        const { late, ...phases } = await stopAndBack(page, at, stay, pause);
        expect(late, `${what}: the machine was slow`).toBeLessThan(995);
        solves += 1;
        expect(phases, what).toEqual(
          inspection
            ? { held: "idle", inspecting: "true", phase: "inspecting" }
            : { held: "ready", inspecting: undefined, phase: "running" },
        );
        await page.waitForTimeout(400);
        expect(await seen(page), what).toEqual({
          ...before,
          solves: String(solves),
        });
        if (inspection)
          await page.locator('[data-action="inspection-cancel"]').tap();
        else {
          await touch(page, GROUND);
          solves += 1;
        }
        await expect(main).toHaveAttribute("data-phase", /idle|stopped/);
        await page.waitForTimeout(100);
      }
    });

  test("later than a second after the thumb has lifted its place answers again", async ({
    page,
  }) => {
    const main = page.locator("main[data-phase]");
    await page.keyboard.press("KeyI");
    await expect(main).toHaveAttribute("data-inspection", "off");
    const begin = async () => {
      await touch(page, GROUND, { armed: true, after: 100 });
      await expect(main).toHaveAttribute("data-phase", "running");
    };
    const line = await centre(page, LINES);
    const settings = await centre(page, SETTINGS);
    await begin();
    await stopAndBack(page, line, 250, 1200, 40);
    const history = page.locator('dialog[data-part="solve-history"]');
    await expect(history).toBeVisible();
    await expect(main).toHaveAttribute("data-phase", /idle|stopped/);
    await page.keyboard.press("Escape");
    await expect(history).toHaveCount(0);
    await page.waitForTimeout(300);
    await begin();
    await stopAndBack(page, settings, 250, 1300, 40);
    await expect.poll(async () => (await seen(page)).hash).toMatch(/settings/);
  });

  test("after a stop by a key there is no thumb: the last time opens half a second later", async ({
    page,
  }) => {
    const line = await centre(page, LINES);
    await keyboardSolve(page);
    await page.waitForTimeout(450);
    await touch(page, line, { after: 0 });
    await expect(
      page.locator('dialog[data-part="solve-history"]'),
    ).toBeVisible();
    await expect(page.locator("main[data-phase]")).not.toHaveAttribute(
      "data-inspecting",
      /.*/,
    );
  });

  test("a swipe on the time is +2 from 700 ms after the stop, however long the thumb stayed", async ({
    page,
  }) => {
    const main = page.locator("main[data-phase]");
    await page.keyboard.press("KeyI");
    await expect(main).toHaveAttribute("data-inspection", "off");
    await touch(page, GROUND, { armed: true, after: 100 });
    await expect(main).toHaveAttribute("data-phase", "running");
    const time = await centre(page, 'main > output[data-part="time"]');
    await page.evaluate(
      async ({ ground, time }) => {
        const wait = (ms: number) =>
          new Promise((done) => setTimeout(done, ms));
        const stop = performance.now();
        window.finger.down(7, ground.x, ground.y);
        await wait(600);
        window.finger.up(7);
        await wait(stop + 850 - performance.now());
        window.finger.down(7, time.x, time.y);
        for (let step = 1; step <= 6; step++) {
          window.finger.move(7, time.x + step * 20, time.y);
          await wait(12);
        }
        window.finger.up(7);
      },
      { ground: GROUND, time },
    );
    await expect(
      page.locator('main > [data-part="file"] li[data-newest]'),
    ).toHaveAttribute("data-penalty", "plus2");
    await expect(main).toHaveAttribute("data-phase", /idle|stopped/);
  });

  test("a session is divided from the solve's own menu, never on the times, and Undo puts it back", async ({
    page,
  }) => {
    const rows = page.locator('main > [data-part="file"] li[data-solve-id]');
    const lines = () =>
      rows.evaluateAll((all) =>
        all.map((line) => [
          line.getAttribute("data-solve-id"),
          line.textContent,
        ]),
      );
    const figures = () =>
      page.locator('main > [data-part="stats"]').textContent();
    const split = page.locator('[data-action="solve-split"]');
    const [timesBefore, statsBefore, before] = [
      await lines(),
      await figures(),
      await seen(page),
    ];
    const second = await centre(page, `${LINES} >> nth=1`);
    await touch(page, second, { rest: 520 });
    expect((await seen(page)).picked).toBe(1);
    await expect(split).toHaveCount(0);
    await touch(page, second);
    expect((await seen(page)).picked).toBe(0);

    await touch(page, second);
    const history = page.locator('dialog[data-part="solve-history"]');
    await expect(history).toHaveAttribute("data-open", "");
    await page.waitForTimeout(500);
    await history.locator('[data-action="history-show"]').nth(1).tap();
    await page.locator('[data-action="solve-more"]').tap();
    await expect(split).toHaveText("Divide session here");
    await split.tap();
    await expect(page.locator('[data-part="notice"]')).toHaveText(
      /^38 earlier solves are now in/,
    );
    await expect(page.locator('[data-part="notice"]')).toBeVisible();
    await expect(history).toHaveCount(0);
    expect(await seen(page)).toEqual({ ...before, solves: "2" });
    await page.locator('[data-action="undo-delete"]').tap();
    await expect(rows.first()).toHaveAttribute("aria-setsize", "40");
    await expect(page.locator('[data-part="notice"]')).toHaveCount(0);
    expect(await lines()).toEqual(timesBefore);
    expect(await figures()).toBe(statsBefore);
    expect(await seen(page)).toEqual(before);
  });
});
