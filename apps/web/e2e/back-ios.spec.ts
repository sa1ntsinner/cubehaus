import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, arrived, chooseExercise, tourSeen } from "./helpers";

// The way back (DESIGN.md section 17c, *The way back*): one control on every screen, and
// the system's Back, the browser's swipe, the way back and a swipe from the left edge all
// lead to the same place, one level up. Named `-ios` so WebKit runs it too.

const url = "/?state=session&algorithms=1&lang=en";

// Closed after each test, one skipped or failed half way too. A phone left open stays in
// the browser every later test shares, and each of those has WebKit film it once more: some
// 150 tests on, that browser took tens of seconds to open the pairing page (pad-ios).
let opened: BrowserContext | undefined;
test.afterEach(async () => {
  await opened?.close();
  opened = undefined;
});

async function phone(browser: Browser, owns = false) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  opened = context;
  await tourSeen(context);
  // A Home Screen web app owns its left edge, as the iPhone app does (main.tsx).
  if (owns)
    await context.addInitScript(() =>
      Object.defineProperty(navigator, "standalone", { value: true }),
    );
  const page = await context.newPage();
  await page.goto(url);
  await expect(action(page, "session-switch")).toBeEnabled();
  return page;
}

const go = (page: Page, hash: string) =>
  page.evaluate((to) => {
    location.hash = to;
  }, hash);

const caseView = (page: Page) =>
  page.locator('[data-part="train-learn"][data-open]');
const cases = (page: Page) => page.locator('[data-part="train-cases"]');
/** The screen's way back, or on a place's first screen the timer in the row at the foot. */
const wayBack = (page: Page) =>
  page.locator(
    '[data-part="screen-layer"] main [data-look="back"]:visible, html:has([data-part="screen-layer"] main h1):not(:has([data-part="screen-layer"] main [data-look="back"])) [data-part="bar"] [data-place="timer"]:visible',
  );
const onTimer = (page: Page) =>
  expect(page.locator('[data-part="screen-layer"] main')).toHaveCount(0);

const onPractice = (page: Page) =>
  expect(page.locator('main[data-part="practice"]')).toBeVisible();

test("the labelled bar never returns over the timer after leaving Practice", async ({
  browser,
}) => {
  const page = await phone(browser, true);
  await page.locator('[data-phone-nav] [data-place="practice"]').tap();
  await onPractice(page);
  await page.locator('[data-part="timer-layer"][data-hidden]').waitFor({
    state: "attached",
  });

  const watch = await page.evaluateHandle(() => {
    const seen = { settled: false, flashes: [] as number[], done: false };
    const visible = (selector: string) => {
      const node = document.querySelector(selector);
      const checks = { opacityProperty: true, visibilityProperty: true };
      if (!node?.checkVisibility(checks)) return;
      const box = node.getBoundingClientRect();
      if (
        box.width &&
        box.height &&
        box.right > 0 &&
        box.left < innerWidth &&
        box.bottom > 0 &&
        box.top < innerHeight
      )
        return box;
    };
    const start = () => {
      const since = performance.now();
      let alone: number | undefined;
      const look = (now: number) => {
        const labelled = visible('[data-part="bar"]');
        // The last icon is the last part of the timer's row to come into view.
        const gear = visible('[data-phone-nav] [data-place="settings"] svg');
        const screen = visible('[data-part="screen-layer"]');
        if (!labelled && gear && (!screen || screen.left >= gear.right)) {
          alone ??= now;
          if (now - alone >= 100) seen.settled = true;
        } else alone = undefined;
        if (seen.settled && labelled) seen.flashes.push(now - since);
        if (now - since >= 1500) seen.done = true;
        else requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    };
    document.addEventListener("touchstart", start, {
      capture: true,
      once: true,
    });
    return seen;
  });
  await wayBack(page).tap();
  await page.waitForFunction((seen) => seen.done, watch);
  await onTimer(page);
  expect(await watch.jsonValue()).toEqual({
    settled: true,
    flashes: [],
    done: true,
  });
});

/** A finger along `xs`, a move a frame, also where the engine builds no Touch by hand. */
const finger = (page: Page, xs: number[]) =>
  page.evaluate(async (xs) => {
    const target = document.elementFromPoint(8, 400) as Element;
    const fire = (type: string, x: number) => {
      const at = { identifier: 7, target, clientX: x, clientY: 400 };
      const lists = (touch: unknown) => ({
        touches: type === "touchend" ? [] : [touch],
        changedTouches: [touch],
      });
      const how = { bubbles: true, cancelable: true };
      let event: Event;
      try {
        event = new TouchEvent(type, {
          ...how,
          ...(lists(new Touch(at)) as TouchEventInit),
        });
      } catch {
        event = Object.assign(new Event(type, how), lists(at));
      }
      target.dispatchEvent(event);
    };
    const [first = 0, ...rest] = xs;
    fire("touchstart", first);
    for (const x of rest) {
      await new Promise(requestAnimationFrame);
      fire("touchmove", x);
    }
    fire("touchend", rest.at(-1) ?? first);
  }, xs);
const path = (to: number, moves: number) =>
  Array.from({ length: moves + 1 }, (_, i) => 8 + ((to - 8) * i) / moves);

/** Every frame of a move: where the screen and the labelled bar are drawn, if they are. */
const watchBar = (page: Page) =>
  page.evaluateHandle(() => {
    const seen: { nav: string; screen: number | null; bar: number | null }[] =
      [];
    const left = (name: string) => {
      const node = document.querySelector(`[data-part="${name}"]`);
      return node?.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
      })
        ? node.getBoundingClientRect().left
        : null;
    };
    const look = () => {
      // WebKit's clock can tick between two reads of one frame. The screen is read on both
      // sides of the bar, and the bar is held to the nearer reading.
      const before = left("screen-layer");
      const bar = left("bar");
      const after = left("screen-layer");
      const nearer =
        before !== null &&
        after !== null &&
        bar !== null &&
        Math.abs(after - bar) < Math.abs(before - bar);
      seen.push({
        nav: document.documentElement.dataset.nav ?? "",
        screen: nearer ? after : before,
        bar,
      });
      requestAnimationFrame(look);
    };
    look();
    return seen;
  });

const LEAVES = {
  "a tap on Timer": (page: Page) => wayBack(page).tap(),
  "the browser's Back": (page: Page) => page.goBack().then(() => {}),
  Backquote: (page: Page) => page.keyboard.press("Backquote"),
  "a slow swipe": (page: Page) => finger(page, path(300, 24)),
  "a flick": (page: Page) => finger(page, path(140, 4)),
  "a cancelled swipe": (page: Page) =>
    finger(page, [...path(120, 12), ...Array(8).fill(120)]),
};
for (const [name, leave] of Object.entries(LEAVES))
  test(`the labelled bar moves with its screen on every frame: ${name}`, async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const page = await phone(browser, true);
    const cancelled = name === "a cancelled swipe";
    for (const place of cancelled
      ? ["practice"]
      : ["practice", "progress", "compete", "settings"]) {
      const coming = await watchBar(page);
      await page.locator(`[data-phone-nav] [data-place="${place}"]`).tap();
      await page
        .locator('[data-part="timer-layer"][data-hidden]')
        .waitFor({ state: "attached" });
      await arrived(page);
      const opening = await coming.jsonValue();
      const going = await watchBar(page);
      await leave(page);
      if (cancelled) {
        await arrived(page);
        await onPractice(page);
      } else await onTimer(page);
      await page.waitForTimeout(100);
      const leaving = await going.jsonValue();

      for (const [way, frames] of [
        ["in", opening],
        ["out", leaving],
      ] as const) {
        const where = `${place}, ${way}`;
        const sliding = frames.filter(
          ({ nav, screen }) => nav && screen !== null,
        );
        // A key changes the screen at once (DESIGN.md section 15): nothing slides.
        if (way === "in" || name !== "Backquote")
          expect(
            sliding.filter(({ screen }) => Number(screen) > 1).length,
            where,
          ).toBeGreaterThan(3);
        for (const { screen, bar } of sliding) {
          expect(bar, where).not.toBeNull();
          expect(
            Math.abs(Number(bar) - Number(screen)),
            where,
          ).toBeLessThanOrEqual(1);
        }
        // Without its screen it is never drawn, before the move or after it.
        expect(
          frames.filter(
            ({ screen, bar }) =>
              bar !== null && (screen === null || Math.abs(bar - screen) > 1),
          ),
          where,
        ).toEqual([]);
        if (way === "in" || cancelled)
          expect(frames.at(-1), where).toEqual({ nav: "", screen: 0, bar: 0 });
        else expect(frames.at(-1)?.bar, where).toBeNull();
      }
    }
  });

// A second tap comes while the first place is still on its way in. Its name lies where the
// timer's own row has the same glyph, so the thumb goes there and not after the moving one.
for (const [name, place, main] of [
  ["Progress", "progress", "progress"],
  ["Settings", "settings", "settings"],
  ["Timer", "timer", null],
] as const)
  for (const ms of [40, 200])
    test(`${name} tapped in the bar ${ms} ms into Practice's way in is opened`, async ({
      browser,
    }) => {
      const page = await phone(browser, true);
      // Where each name stands once the bar is at rest.
      await page.locator('[data-phone-nav] [data-place="practice"]').tap();
      await page
        .locator('[data-part="timer-layer"][data-hidden]')
        .waitFor({ state: "attached" });
      await arrived(page);
      const spot = await page
        .locator(`[data-part="bar"] [data-place="${place}"]`)
        .evaluate((el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x: x + width / 2, y: y + height / 2 };
        });
      await wayBack(page).tap();
      await onTimer(page);
      await page.waitForTimeout(400);

      const seen = await watchBar(page);
      // Whether that move runs to its own end is asked of the move, not of the frames drawn.
      const whole = page.evaluateHandle(
        (ms) =>
          new Promise<{ whole?: boolean }>((done) => {
            const look = () => {
              const move = document
                .querySelector('[data-part="screen-layer"]')
                ?.getAnimations()
                .find((each) => !(each instanceof CSSTransition));
              if (
                move &&
                document.documentElement.dataset.nav === "forward" &&
                Number(move.currentTime) >= ms
              ) {
                const way: { whole?: boolean } = {};
                move.finished.then(
                  () => {
                    way.whole = true;
                  },
                  () => {
                    way.whole = false;
                  },
                );
                done(way);
              } else requestAnimationFrame(look);
            };
            look();
          }),
        ms,
      );
      await page.locator('[data-phone-nav] [data-place="practice"]').tap();
      const way = await whole;
      await page.touchscreen.tap(spot.x, spot.y);
      if (main) {
        await expect(
          page.locator(`[data-part="screen-layer"] main[data-part="${main}"]`),
        ).toBeVisible();
        await arrived(page);
      } else await onTimer(page);
      await page.waitForTimeout(150);
      const frames = await seen.jsonValue();

      // The bar is drawn where its screen is, on every frame and never without it.
      expect(
        frames.filter(
          ({ screen, bar }) =>
            bar !== null && (screen === null || Math.abs(bar - screen) > 1),
        ),
      ).toEqual([]);
      const moving = frames.flatMap(({ nav, screen }) =>
        nav && screen !== null ? [screen] : [],
      );
      if (main) {
        // The way in is one move: never back, and to its end before the next place stands.
        expect((await way.jsonValue()).whole).toBe(true);
        for (const [i, x] of moving.entries())
          expect(x).toBeLessThanOrEqual((moving[i - 1] ?? Infinity) + 1);
        expect(frames.at(-1)).toEqual({ nav: "", screen: 0, bar: 0 });
      } else expect(frames.at(-1)?.bar).toBeNull();
    });

test("Practice tapped again as the set it was left on slides in opens its first screen", async ({
  browser,
}) => {
  const page = await phone(browser, true);
  const practice = page.locator('[data-phone-nav] [data-place="practice"]');
  await go(page, "#/train/pll/learn");
  await page
    .locator('[data-part="timer-layer"][data-hidden]')
    .waitFor({ state: "attached" });
  await arrived(page);
  const box = await page
    .locator('[data-part="bar"] [data-place="practice"]')
    .boundingBox();
  if (!box) throw new Error("No bar");
  await page.locator('[data-part="bar"] [data-place="timer"]').tap();
  await onTimer(page);
  await arrived(page);

  const slides = await page.evaluateHandle(() => {
    const seen: string[] = [];
    new MutationObserver(() => {
      const { nav } = document.documentElement.dataset;
      if (nav && nav !== seen.at(-1)) seen.push(nav);
    }).observe(document.documentElement, { attributeFilter: ["data-nav"] });
    return seen;
  });
  await practice.tap();
  await page.waitForFunction(
    () => document.documentElement.dataset.nav === "forward",
  );
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await onPractice(page);
  await arrived(page);
  // The set comes in and gives its place to the first screen: nothing slides off for it.
  expect(await slides.jsonValue()).toEqual(["forward"]);
});

test("a place tapped in the bar while a set slides in over Practice is opened", async ({
  browser,
}) => {
  const page = await phone(browser, true);
  await go(page, "#/trainers");
  await onPractice(page);
  await page
    .locator('[data-part="timer-layer"][data-hidden]')
    .waitFor({ state: "attached" });
  await arrived(page);
  await page.evaluate(() => {
    const look = () => {
      const move = document
        .querySelector('[data-part="screen-layer"]')
        ?.getAnimations()[0];
      if (document.documentElement.dataset.nav === "forward" && move) {
        move.pause();
        move.currentTime = 120;
      } else requestAnimationFrame(look);
    };
    look();
    location.hash = "#/train/oll/learn";
  });
  await page.waitForFunction(
    () => document.documentElement.dataset.nav === "forward",
  );
  const box = await page
    .locator('[data-part="bar"] [data-place="progress"]')
    .boundingBox();
  if (!box) throw new Error("No bar");
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.evaluate(() => {
    for (const move of document
      .querySelector('[data-part="screen-layer"]')
      ?.getAnimations() ?? [])
      move.play();
  });
  await expect(
    page.locator('[data-part="screen-layer"] main[data-part="progress"]'),
  ).toBeVisible();
  await page.goBack();
  await onTimer(page);
});

test("the bar keeps its place lit while the browser's Back slides it off", async ({
  browser,
}) => {
  const page = await phone(browser, true);
  await page.locator('[data-phone-nav] [data-place="progress"]').tap();
  await page
    .locator('[data-part="timer-layer"][data-hidden]')
    .waitFor({ state: "attached" });
  await arrived(page);
  const lit = await page.evaluateHandle(() => {
    const seen = new Set<string | undefined>();
    const look = () => {
      const on = document.querySelector<HTMLElement>(
        '[data-part="bar"] [aria-current]',
      );
      if (on) seen.add(on.dataset.place);
      requestAnimationFrame(look);
    };
    look();
    return seen;
  });
  await page.goBack();
  await onTimer(page);
  expect(await lit.evaluate((seen) => [...seen])).toEqual(["progress"]);
});

async function openCase(page: Page, name = "Ga") {
  await page
    .locator(`[data-part="train-case-list"] li button[aria-label^="${name},"]`)
    .click();
  await expect(caseView(page)).toBeVisible();
}

/** A finger from the left edge across half the screen, as touch events. */
async function edgeSwipe(page: Page) {
  await page.waitForFunction(() => !document.documentElement.dataset.nav);
  await page.evaluate(async () => {
    const target =
      document.elementFromPoint(8, 400) ??
      document.querySelector('[data-part="screen-layer"] main');
    if (!target) throw new Error("nothing under the edge");
    const touch = (x: number) =>
      new Touch({ identifier: 7, target, clientX: x, clientY: 400 });
    const fire = (type: string, x: number) => {
      const at = touch(x);
      target.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches: type === "touchend" ? [] : [at],
          changedTouches: [at],
        }),
      );
    };
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    fire("touchstart", 8);
    for (let x = 30; x <= 330; x += 30) {
      await wait(12);
      fire("touchmove", x);
    }
    fire("touchend", 330);
  });
}

test("a case on a phone is a level: one way back, and Back comes to the list", async ({
  browser,
}) => {
  const page = await phone(browser);
  await go(page, "#/train/pll/learn");
  await openCase(page);
  // One way back at the top, to the list; the timer's is the list's.
  const backs = wayBack(page);
  await expect(backs).toHaveCount(1);
  await expect(backs).toHaveText("PLL");
  // The system's Back closes the case and stays on the list.
  await page.goBack();
  await expect(caseView(page)).toHaveCount(0);
  await expect(cases(page)).toBeVisible();
  await expect(wayBack(page)).toHaveText("Timer");
  // The way back from a case, then the system's Back: no copy of the list in between.
  await openCase(page);
  await backs.click();
  await expect(caseView(page)).toHaveCount(0);
  await page.goBack();
  await onTimer(page);
});

// A list, a case and a try on it: as many steps back as down, whichever way back is taken, and
// Practice only for the one who came through it (owner, 2026-12-22: "When you swipe back, I would like to return to the cases,
// not to the timer").
const trying = (page: Page) =>
  page.locator('[data-part="train-case"][data-act="try"]');
const WAYS = {
  "the browser's Back": (page: Page) => page.goBack().then(() => {}),
  "the way back": (page: Page) => wayBack(page).tap(),
  Escape: (page: Page) => page.keyboard.press("Escape"),
  "the left edge": edgeSwipe,
};
// Every way from the timer, and every start by one way: the two do not meet in the app.
for (const [name, back] of Object.entries(WAYS))
  for (const start of name === "the way back"
    ? ["the timer", "an older link to its drill", "Practice"]
    : ["the timer"])
    test(`each step back from a case being tried is one level: ${name}, from ${start}`, async ({
      browser,
      browserName,
    }) => {
      test.skip(
        back === edgeSwipe && browserName === "webkit",
        "this WebKit builds no Touch by hand; real drags are checked in the simulator",
      );
      const page = await phone(browser, true);
      if (start === "an older link to its drill") {
        await page.goto("about:blank");
        await page.goto(`${url}#/train/f2l/learn`);
        const id = await page
          .locator('[data-part="train-case-list"] > li')
          .nth(20)
          .getAttribute("data-case-id");
        await page.goto("about:blank");
        await page.goto(`${url}#/train/f2l/drill/c/${id}`);
      } else {
        if (start === "Practice") {
          await go(page, "#/trainers");
          await page.locator('[data-solve-part="f2l"]').tap();
        } else await go(page, "#/train/f2l/learn");
        await page
          .locator('[data-part="train-case-list"] > li')
          .nth(20)
          .locator("button")
          .first()
          .tap();
        await page.locator('[data-action="case-try"]').tap();
      }
      await expect(trying(page)).toBeVisible();
      const id = await page
        .locator('[data-part="train-case"]')
        .getAttribute("data-case-id");
      await back(page);
      if (start !== "an older link to its drill") {
        // The try is a level over the case it was begun on; the old link was the try itself.
        await expect(trying(page)).toHaveCount(0);
        await expect(caseView(page)).toBeVisible();
        await expect(page.locator('[data-action="case-try"]')).toBeVisible();
        await back(page);
      }
      await expect(caseView(page)).toHaveCount(0);
      await expect(cases(page)).toBeVisible();
      await expect(
        page.locator(`[data-part="train-case-list"] > [data-case-id="${id}"]`),
      ).toBeInViewport();
      if (
        start === "an older link to its drill" &&
        name === "the browser's Back"
      )
        return;
      await back(page);
      if (start !== "the timer") {
        await onPractice(page);
        await back(page);
      }
      await onTimer(page);
    });

test("a link to a case stands on its list, an exercise on Practice", async ({
  browser,
}) => {
  const page = await phone(browser);
  await page.goto("about:blank");
  await page.goto(`${url}#/train/f2l/learn/scdb/3`);
  await expect(caseView(page)).toBeVisible();
  // A reload adds no steps.
  await page.reload();
  await expect(caseView(page)).toBeVisible();
  await page.goBack();
  await expect(caseView(page)).toHaveCount(0);
  await expect(cases(page)).toBeVisible();
  await page.goto("about:blank");
  await page.goto(`${url}#/trainers/slow/practice`);
  await expect(wayBack(page)).toHaveText("Practice");
  await page.goBack();
  await onPractice(page);
  await wayBack(page).click();
  await onTimer(page);
});

test("a set opened from Today leads back to Today", async ({ browser }) => {
  const page = await phone(browser);
  await go(page, "#/today");
  await expect(page.locator('main[data-part="today"]')).toBeVisible();
  await go(page, "#/train/pll/learn");
  await expect(cases(page)).toBeVisible();
  await expect(wayBack(page)).toHaveText("Today");
  await wayBack(page).click();
  await expect(page).toHaveURL(/#\/today$/);
});

test("a drill chosen on its set's page goes back there, and its guide to the drill", async ({
  browser,
}) => {
  const page = await phone(browser);
  await go(page, "#/train/oll/learn");
  await go(page, "#/trainers/review/oll");
  await page.locator('[data-exercise="cube"]').tap();
  await expect(page).toHaveURL(/#\/trainers\/oll\/practice\/cube$/);
  // Its book is pressed once the drill is in view, as a hand does. Pressed before that, the
  // finger lands on the set's page, and the drill is given up.
  await expect(page.locator("main[data-trainers]")).toBeInViewport();
  await arrived(page);
  await chooseExercise(page, "guide");
  await expect(page.locator('[data-part="tr-guide"]')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/trainers\/oll\/practice\/cube$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/trainers\/review\/oll$/);
  await page.goBack();
  await expect(cases(page)).toBeVisible();
});

test("Account goes back to where it was opened: the timer, or Settings", async ({
  browser,
}) => {
  const page = await phone(browser);
  await go(page, "#/settings/account");
  const back = page.locator('main[data-screen="account"] [data-look="back"]');
  await expect(back).toHaveText("Timer");
  await page.goBack();
  await onTimer(page);
  await go(page, "#/settings");
  await expect(page.locator('main[data-part="settings"]')).toBeVisible();
  await go(page, "#/settings/account");
  await expect(back).toHaveText("Settings");
  await back.click();
  await expect(page).toHaveURL(/#\/settings(\/timer)?$/);
  await page.locator('[data-place="timer"]').click();
  await onTimer(page);
});

test("a swipe from the left edge goes where the way back goes", async ({
  browser,
}) => {
  const page = await phone(browser, true);
  test.skip(
    !(await page.evaluate(() => {
      try {
        return Boolean(new Touch({ identifier: 1, target: document.body }));
      } catch {
        return false;
      }
    })),
    "no touch events to send in this browser",
  );
  await go(page, "#/train/pll/learn");
  await openCase(page);
  // From the case: the list, not the timer.
  await edgeSwipe(page);
  await expect(caseView(page)).toHaveCount(0);
  await expect(cases(page)).toBeVisible();
  await page.waitForFunction(() => !document.documentElement.dataset.nav);
  await expect(page.locator('[data-part="screen-layer"]')).not.toHaveAttribute(
    "style",
    /translate/,
  );
  // From the list: the timer, where it was opened.
  await edgeSwipe(page);
  await onTimer(page);
  // From Settings › Account: Settings.
  await go(page, "#/settings");
  await expect(page.locator('main[data-part="settings"]')).toBeVisible();
  await go(page, "#/settings/account");
  await expect(page.locator('main[data-screen="account"]')).toBeVisible();
  await edgeSwipe(page);
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(page.locator('main[data-part="settings"]')).toBeVisible();
});

// With Practice opened by its address nothing of the app lies under it: the step to the
// place went one too far and left the site.
for (const [name, hash] of [
  ["settings", /^#\/settings/],
  ["timer", /^(#\/)?$/],
] as const)
  test(`${name} tapped in the rail while an exercise is still opening never leaves the app`, async ({
    browser,
  }) => {
    const page = await phone(browser);
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto("about:blank");
    await page.goto(`${url}#/trainers`);
    await onPractice(page);
    await page.waitForTimeout(400);
    const box = await page
      .locator(`[data-part="rail"] [data-place="${name}"]`)
      .boundingBox();
    if (!box) throw new Error("No rail");
    await go(page, "#/trainers/cross/practice");
    await page.waitForTimeout(40);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    const at = () =>
      page.evaluate(() => `${location.protocol}${location.hash || "#/"}`);
    await expect.poll(at).toMatch(new RegExp(`^http:${hash.source.slice(1)}`));
    await page.waitForTimeout(800);
    expect(await at()).toMatch(new RegExp(`^http:${hash.source.slice(1)}`));
  });

// The finger came down beside the settings, which then went from under it: the screen never
// heard it go up and stayed where the finger had pulled it.
for (const [width, height] of [
  [320, 568],
  [390, 844],
] as const)
  test(`a swipe from the left edge takes the settings of an exercise off, then the exercise, at ${width}×${height}`, async ({
    browser,
  }) => {
    const page = await phone(browser, true);
    test.skip(
      !(await page.evaluate(() => {
        try {
          return Boolean(new Touch({ identifier: 1, target: document.body }));
        } catch {
          return false;
        }
      })),
      "no touch events to send in this browser",
    );
    await page.setViewportSize({ width, height });
    await go(page, "#/trainers");
    await onPractice(page);
    await go(page, "#/trainers/pll/practice/cube");
    await expect(action(page, "tr-setup")).toBeVisible();
    await page.waitForFunction(() => !document.documentElement.dataset.nav);
    await action(page, "tr-setup").tap();
    const settings = page.locator('[data-part="tr-setup-panel"]');
    await expect(settings).toBeVisible();
    await page.waitForTimeout(400);
    await edgeSwipe(page);
    await expect(settings).toHaveCount(0);
    await page.waitForTimeout(800);
    expect(
      await page.evaluate(() => [
        location.hash,
        document.documentElement.dataset.nav ?? "",
        document
          .querySelector('[data-part="screen-layer"]')
          ?.getBoundingClientRect().x,
      ]),
    ).toEqual(["#/trainers/pll/practice/cube", "", 0]);
    await edgeSwipe(page);
    await onPractice(page);
  });

test("the results of a drill follow a finger from the left edge, and a short pull leaves them", async ({
  browser,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "only Chromium takes real touches here",
  );
  const page = await phone(browser, true);
  await page.goto(
    "/?state=train-mastery&algorithms=1&lang=en&test-seed=7#/trainers/pll/practice/cube",
  );
  await action(page, "tr-setup").tap();
  await action(page, "train-results").tap();
  const results = page.locator('dialog[data-part="train-results"]');
  await expect(results).toBeVisible();
  await page.waitForTimeout(500);
  const hand = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0) =>
    hand.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y: 500, id: 1 }],
    });
  const pull = async (to: number, ms: number) => {
    await touch("touchStart", 8);
    for (let x = 20; x <= to; x += 10) {
      await page.waitForTimeout(ms);
      await touch("touchMove", x);
    }
  };
  const left = () => results.evaluate((box) => box.getBoundingClientRect().x);
  await pull(100, 40);
  expect(await left()).toBeGreaterThan(50);
  await touch("touchEnd");
  await page.waitForTimeout(900);
  await expect(results).toBeVisible();
  expect(await left()).toBe(0);
  await pull(300, 12);
  await touch("touchEnd");
  await expect(results).toHaveCount(0);
  expect(new URL(page.url()).hash).toBe("#/trainers/pll/practice/cube");
});

for (const [name, hash] of [
  ["Progress", "#/progress"],
  ["the gear guide", "#/gear"],
  ["Settings", "#/settings"],
] as const)
  test(`${name} slides in whole from its first frame`, async ({ browser }) => {
    const page = await phone(browser);
    // Its styles have come by then, in the order they load in.
    await go(page, hash);
    await arrived(page);
    await go(page, "#/");
    await onTimer(page);
    const faintest = await page.evaluate(
      (to) =>
        new Promise<number>((done) => {
          let least = 1;
          let slid = false;
          const look = () => {
            const layer = document.querySelector('[data-part="screen-layer"]');
            const main = layer?.querySelector("main");
            const slides = layer?.hasAttribute("data-moving") === true;
            if (slid && !slides) return done(least);
            if (slides && main) {
              slid = true;
              least = Math.min(least, Number(getComputedStyle(main).opacity));
            }
            requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
          location.hash = to;
        }),
      hash,
    );
    expect(faintest).toBe(1);
  });

// What slid off was the set alone: it uncovered Practice, whole, which then gave its place
// to the timer in one step.
for (const how of ["the bar", "the timer's key"])
  for (const ms of [60, 200])
    test(`Timer asked for by ${how} ${ms} ms into a set's way in over Practice is all that comes in view`, async ({
      browser,
    }) => {
      const page = await phone(browser, true);
      await go(page, "#/trainers");
      await onPractice(page);
      await page
        .locator('[data-part="timer-layer"][data-hidden]')
        .waitFor({ state: "attached" });
      await arrived(page);
      const box = await page
        .locator('[data-part="bar"] [data-place="timer"]')
        .boundingBox();
      if (!box) throw new Error("No bar");
      const frames = await page.evaluateHandle(() => {
        type Frame = {
          nav: string;
          screen: number | null;
          bar: number | null;
          copy: boolean;
          timer: boolean;
        };
        const seen: Frame[] = [];
        const left = (part: string) => {
          const at = document.querySelector(`[data-part="${part}"]`);
          return at?.checkVisibility({ visibilityProperty: true })
            ? at.getBoundingClientRect().left
            : null;
        };
        const look = () => {
          const timer = document.querySelector('[data-part="timer-layer"]');
          seen.push({
            nav: document.documentElement.dataset.nav ?? "",
            screen: left("screen-layer"),
            bar: left("bar"),
            copy: document.querySelector("still-copy") !== null,
            timer: timer !== null && !timer.hasAttribute("data-hidden"),
          });
          requestAnimationFrame(look);
        };
        look();
        return seen;
      });
      await page.evaluate((ms) => {
        location.hash = "#/train/oll/learn";
        return new Promise<void>((done) => {
          const look = () => {
            const move = document
              .querySelector('[data-part="screen-layer"]')
              ?.getAnimations()
              .find((each) => !(each instanceof CSSTransition));
            if (
              move &&
              document.documentElement.dataset.nav === "forward" &&
              Number(move.currentTime) >= ms
            )
              done();
            else requestAnimationFrame(look);
          };
          look();
        });
      }, ms);
      if (how === "the bar")
        await page.touchscreen.tap(
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
      else await page.keyboard.press("Backquote");
      await onTimer(page);
      await page.waitForTimeout(300);
      const seen = await frames.jsonValue();
      const turned = seen.findIndex(({ nav }) => nav === "back");
      expect(turned).toBeGreaterThan(0);
      // From the turn on the timer is what lies under the set, and nothing else is drawn.
      const after = seen.slice(turned);
      expect(after.filter(({ copy, timer }) => copy || !timer)).toEqual([]);
      // The set and the bar go one way, off the screen.
      for (const part of ["screen", "bar"] as const) {
        const xs = after.flatMap((frame) => frame[part] ?? []);
        for (const [i, x] of xs.entries())
          expect(x, part).toBeGreaterThanOrEqual((xs[i - 1] ?? 0) - 1);
      }
      expect(after.at(-1)).toMatchObject({ nav: "", screen: null, bar: null });
    });
