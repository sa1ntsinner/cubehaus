import type { Browser, CDPSession, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, still, tourSeen } from "./helpers";

// Every state of every exercise fits a phone's screen: nothing scrolls the page, and the
// one next step is a full plate at the foot, in the same place all the way through
// (owner, 2026-12-22). And a finger drawn over the timing surface is never held there.

type Size = { width: number; height: number };

async function phone(
  browser: Browser,
  size: Size,
  { lang = "en", type = "", state = "train-mastery" } = {},
) {
  const context = await browser.newContext({
    viewport: size,
    hasTouch: true,
    isMobile: true,
  });
  await tourSeen(context);
  await context.addInitScript(() => {
    addEventListener(
      "pointerdown",
      ({ timeStamp }) => {
        (window as unknown as { pressedAt: number }).pressedAt = timeStamp;
      },
      true,
    );
  });
  const page = await context.newPage();
  await page.goto(
    `/?state=${state}&algorithms=1&lang=${lang}&now=2026-11-22T12:00${type && `&type=${type}`}`,
  );
  await expect(action(page, "session-switch")).toBeEnabled();
  return { context, page };
}

const go = (page: Page, hash: string) =>
  page.evaluate((to) => {
    location.hash = to;
  }, hash);

async function toTimer(page: Page) {
  await go(page, "#/");
  await expect(page.locator('[data-part="screen-layer"] main')).toHaveCount(0);
}

const primary = (page: Page) =>
  page.locator('main [data-weight="primary"]:visible');

// The header can appear before the exercise. A drill also needs its first
// case before its start plate can take a tap.
async function waitForRound(page: Page) {
  await page.waitForFunction(
    () => {
      const set = document.querySelector('main[data-part="run"]');
      if (set)
        // A set opens on a case shown, on a try with the clock, or, for a step proved in
        // the cross trainer and never tried here, on a try without it.
        return !!set.querySelector(
          '[data-action="case-try"], [data-action="case-start"], [data-action="case-done"]',
        );
      const screen = document.querySelector('main[data-part="train"]');
      const task = screen?.querySelector('[data-part="tr-task"]');
      if (task) return task.getAttribute("data-phase") !== "loading";
      const drill = screen?.querySelector(
        '[data-part="train-drill"][data-case-id]',
      );
      return (
        !!drill &&
        !drill.querySelector('[data-part="train-scramble"][data-ready="false"]')
      );
    },
    undefined,
    { timeout: 15_000 },
  );
}

// Give the tap a paint, then measure at the end of the layout transitions.
async function settled(page: Page) {
  await page.evaluate(async () => {
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
    await document.fonts.ready;
    await Promise.allSettled(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.playState === "running" &&
            animation.effect?.getComputedTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished),
    );
  });
}

/**
 * Where an exercise stands: its parts, phases, buttons and words. Not a clock's digits nor a
 * scramble, which change without any press.
 */
const stands = (page: Page) =>
  page.evaluate(() => {
    const main = document
      .querySelector('[data-part="screen-layer"] main')
      ?.cloneNode(true) as HTMLElement | undefined;
    for (const own of main?.querySelectorAll(
      '[data-part$="setup"], [data-part$="scramble"], [data-action="train-setup"]',
    ) ?? [])
      own.remove();
    const parts = [...(main?.querySelectorAll<HTMLElement>("*") ?? [])]
      .map(({ dataset }) =>
        [dataset.part, dataset.phase, dataset.state, dataset.action].join("."),
      )
      .filter((each) => each !== "...");
    return `${parts.join(" ")}\n${main?.textContent?.replace(/[\d.:]+/g, "")}`;
  });

/**
 * A tap that comes right after another is the second half of a double one, and the
 * exercises rightly do not hear it (input/double-press.ts): the last one is long over.
 */
const apart = (page: Page) =>
  page.waitForFunction(() => {
    const at = (window as unknown as { pressedAt?: number }).pressedAt;
    return at === undefined || performance.now() - at > 450;
  });

/** Where there is no plate the answers are the next step, and one can be pressed. */
const ANSWERS =
  '[data-action="rec-pick"]:enabled, [data-action="tr-answer"]:enabled, [data-action="tr-predict"]:enabled, [data-action="f2l-pick"]:enabled';
async function answers(page: Page, name: string, size: Size) {
  const first = page.locator(`main :is(${ANSWERS})`).first();
  await expect(first, `${name}: no next step`).toBeVisible();
  const box = await first.boundingBox();
  expect(box?.height ?? 0, `${name}: a full answer`).toBeGreaterThanOrEqual(44);
  expect(
    (box?.y ?? size.height) + (box?.height ?? 0),
    `${name}: an answer on the screen`,
  ).toBeLessThanOrEqual(size.height);
}

/** What the screen shows is on the screen. Returns where the next step's foot stands. */
async function whole(page: Page, name: string, size: Size) {
  await expect
    .poll(
      () =>
        page.evaluate(
          () => (document.scrollingElement?.scrollHeight ?? 0) - innerHeight,
        ),
      { message: `${name}: the page scrolls` },
    )
    .toBeLessThanOrEqual(1);
  expect(
    await page.evaluate(
      () => (document.scrollingElement?.scrollWidth ?? 0) - innerWidth,
    ),
    `${name}: wider than the screen`,
  ).toBeLessThanOrEqual(1);
  const plates = primary(page);
  if ((await plates.count()) === 0) return null;
  const box = await plates.first().boundingBox();
  expect(box, name).not.toBeNull();
  if (!box) return null;
  expect(box.height, `${name}: a full plate`).toBeGreaterThanOrEqual(44);
  const foot = box.y + box.height;
  expect(foot, `${name}: on the screen`).toBeLessThanOrEqual(size.height);
  expect(foot, `${name}: under the thumb`).toBeGreaterThan(size.height - 48);
  return foot;
}

/** The finger goes to the plate; while a clock runs the whole screen takes it. */
async function next(page: Page) {
  const plate = primary(page).first();
  await expect(plate).toBeVisible();
  const box = await plate.boundingBox();
  if (!box) throw new Error("no next step");
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}
/** An answer given by a press on the first plate of its kind. */
const press = (selector: string) => (page: Page) =>
  page.locator(selector).first().tap();
const wrongCase = (page: Page) =>
  page
    .locator('[data-action="rec-pick"]:enabled, [data-action="tr-answer"]')
    .first()
    .tap();

/** Each exercise and the presses that lead through its states. */
const ROUNDS: [string, string, ((page: Page) => Promise<unknown>)[]][] = [
  ["cross", "#/trainers/cross/practice/cross", [next, next, next, next]],
  [
    "cross and pair",
    "#/trainers/cross/practice/pair",
    [next, next, next, next],
  ],
  [
    "x-cross",
    "#/trainers/xcross/practice",
    [next, press('[data-action="tr-enter"]')],
  ],
  ["x-cross shown", "#/trainers/xcross/practice", [next, next]],
  ["first pair", "#/trainers/pair/practice", [next]],
  [
    "f2l first",
    "#/trainers/f2l/practice/first",
    [press('[data-action="f2l-pick"]:enabled')],
  ],
  ["f2l keyhole", "#/trainers/f2l/practice/keyhole", [next]],
  ["f2l free", "#/trainers/f2l/practice/free", [next]],
  ["f2l cases", "#/trainers/f2l/practice/cases", [next]],
  ["pll at a look", "#/trainers/pll/practice/recognise", [wrongCase]],
  ["oll at a look", "#/trainers/oll/practice/recognise", [wrongCase]],
  [
    "pll predicted",
    "#/trainers/pll/practice/predict",
    [press('[data-action="tr-predict"]')],
  ],
  ["pll on the cube", "#/trainers/pll/practice/cube", [next, next]],
  ["coll on the cube", "#/trainers/coll/practice", [next, next]],
  ["a set of pll", "#/train/pll/drill", [next, next, next]],
  ["a set of f2l", "#/train/f2l/drill", [next, next, next]],
  ["an idea of f2l", "#/train/f2l/learn/i/join", [next, next, next]],
  ["a step of the cross", "#/train/cross/drill/cross-3", [next, next, next]],
  ["pll in a row", "#/trainers/pll/practice/attack", [next, next]],
  ["slow turning", "#/trainers/slow/practice", [next, next]],
];

for (const size of [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
])
  for (const [lang, type] of [
    ["ru", "1.35"],
    ["en", ""],
  ] as const)
    test(`every state of every exercise is one screen at ${size.width} × ${size.height}, ${lang}${type ? ", largest text" : ""}`, async ({
      browser,
    }) => {
      test.setTimeout(240_000);
      const { context, page } = await phone(browser, size, { lang, type });
      const feet = new Map<string, number>();
      for (const [name, hash, steps] of ROUNDS) {
        await toTimer(page);
        await go(page, hash);
        await waitForRound(page);
        await expect(
          page.locator('main:is([data-part="train"], [data-part="run"])'),
        ).toBeVisible();
        for (let at = 0; at <= steps.length; at += 1) {
          if (at > 0) {
            // The press leads on: a plate that does nothing is not the next step.
            await apart(page);
            const before = await stands(page);
            await steps[at - 1]?.(page);
            await expect
              .poll(() => stands(page), {
                message: `${name}, press ${at}: nothing came of it`,
              })
              .not.toBe(before);
          }
          await settled(page);
          const foot = await whole(page, `${name}, state ${at + 1}`, size);
          if (foot !== null) feet.set(`${name}, state ${at + 1}`, foot);
          else await answers(page, `${name}, state ${at + 1}`, size);
        }
      }
      // The same place in every one of them.
      const all = [...feet.values()];
      const most = Math.max(...all);
      expect(
        [...feet].filter(([, foot]) => most - foot > 12).map(([name]) => name),
      ).toEqual([]);
      await context.close();
    });

/** A finger drawn from the middle of the screen, as real touch input. */
async function drag(
  cdp: CDPSession,
  size: Size,
  by: number,
  y = size.height / 2 - by / 2,
) {
  const x = size.width / 2;
  const send = (type: string, at: number | null) =>
    cdp.send("Input.dispatchTouchEvent", {
      type: type as "touchStart",
      touchPoints: at === null ? [] : [{ x, y: at }],
    });
  await send("touchStart", y);
  for (let i = 1; i <= 10; i += 1) await send("touchMove", y + (by * i) / 10);
  await send("touchEnd", null);
}

for (const size of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
])
  test(`an F2L case is tried by its plate, and a drag over it starts nothing, at ${size.width} × ${size.height}`, async ({
    browser,
  }) => {
    const { context, page } = await phone(browser, size, { state: "session" });
    const cdp = await context.newCDPSession(page);
    await go(page, "#/train/f2l/learn");
    await page
      .locator('[data-part="train-case-list"] > li button')
      .nth(4)
      .tap();
    await action(page, "case-try").tap();
    const start = action(page, "case-start");
    await expect(start).toBeInViewport({ ratio: 1 });
    await drag(cdp, size, -160);
    await drag(cdp, size, 160);
    await expect(start).toBeInViewport({ ratio: 1 });
    await start.tap();
    await expect(start).toHaveCount(0);
    await page.waitForTimeout(300);
    await drag(cdp, size, -120);
    await expect(primary(page).first()).toBeInViewport({ ratio: 1 });
    await context.close();
  });

test("a tap right after a flick over the timer is a tap", async ({
  browser,
}) => {
  // Chromium took it for the touch that stops a moving page (feel/still-ground.ts).
  const size = { width: 390, height: 844 };
  const { context, page } = await phone(browser, size, { state: "session" });
  const cdp = await context.newCDPSession(page);
  const sessions = action(page, "session-switch");
  await expect(sessions).toBeEnabled();
  await drag(cdp, size, -160);
  await sessions.tap();
  await expect(sessions).toHaveAttribute("aria-expanded", "true");
  await context.close();
});

test("whatever is taller than its room scrolls under a finger on the surface", async ({
  browser,
}) => {
  // A phone on its side with the largest text: the answer cannot all stand on it.
  const size = { width: 480, height: 270 };
  const { context, page } = await phone(browser, size, { type: "1.35" });
  const cdp = await context.newCDPSession(page);
  for (const hash of ["#/train/f2l/drill", "#/trainers/pll/practice/cube"]) {
    await toTimer(page);
    await go(page, hash);
    await next(page);
    await page.waitForTimeout(300);
    await next(page);
    // In the short set the clock runs now, and any touch stops it.
    if (hash.endsWith("/drill")) await page.touchscreen.tap(240, 100);
    const room = page.locator('[data-part="tr-room"], [data-part="run-room"]');
    await expect(room).toBeVisible();
    await still(page);
    const over = await room.evaluate(
      (box) =>
        box.scrollHeight - box.clientHeight > 1 ||
        (document.scrollingElement?.scrollHeight ?? 0) > innerHeight + 1,
    );
    if (over) {
      const seen = () => room.evaluate((box) => box.scrollTop + window.scrollY);
      const was = await seen();
      const box = await room.boundingBox();
      if (!box) throw new Error("the room has no box");
      await drag(cdp, size, -120, box.y + box.height * 0.6);
      await expect.poll(seen).toBeGreaterThan(was);
    }
    await primary(page).first().scrollIntoViewIfNeeded();
    await expect(primary(page).first()).toBeInViewport();
  }
  await context.close();
});
