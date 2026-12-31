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
