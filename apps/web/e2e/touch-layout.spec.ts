import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  arrived,
  chooseDataFile,
  renameCurrentSession,
  still,
} from "./helpers";

// On a touch phone, in Russian (the longer words), every screen of Settings, the session
// switcher and Progress fit the screen, and a segmented value or a stepper's step is a
// 44 px target though its plate stands 2 px inside the track (DESIGN 17c, touch targets),
// and every picture shown has loaded (an empty disc where a picture should be, 2026-12-08).
test.use({
  hasTouch: true,
  isMobile: ({ browserName }, use) => use(browserName === "chromium"),
});

const sizes = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
];
const screens: [state: string, hash: string][] = [
  ["switch", ""],
  ["settings", "#/settings/timer"],
  ["settings", "#/settings/look"],
  ["settings", "#/settings/look/shown"],
  ["settings", "#/settings/look/sizes"],
  ["settings-data", "#/settings/data"],
  ["settings", "#/settings/data/about"],
  ["progress", "#/progress"],
];

/** Controls whose hit area is shorter than 44 px at their middle, by hit test. */
function shortTargets(page: Page) {
  return page.evaluate(() => {
    const short: string[] = [];
    const targets = document.querySelectorAll<HTMLElement>(
      '[data-look="segmented"] [data-part="plate-option"], [data-look="stepper"] > [data-step]',
    );
    for (const el of targets) {
      if (el.closest("[hidden],[inert]") || !el.getClientRects().length)
        continue;
      el.scrollIntoView({ block: "center", inline: "nearest" });
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      // Only what a finger can reach: the timer's solve actions under a sheet are not.
      const top = document.elementFromPoint(x, y);
      if (!top || !(top === el || el.contains(top))) continue;
      for (const dy of [-21, 21]) {
        const hit = document.elementFromPoint(x, y + dy);
        if (!hit || !(hit === el || el.contains(hit))) {
          short.push(
            `${el.dataset.value ?? el.dataset.step ?? el.textContent} ${Math.round(r.height)}px`,
          );
          break;
        }
      }
    }
    scrollTo(0, 0);
    return short;
  });
}

/** Pictures on the screen that did not load: none may stand as an empty box. Waits up
 *  to 5 s for those still on their way. */
function unloadedImages(page: Page) {
  return page.evaluate(async () => {
    const shown = () =>
      [...document.images].filter(
        (img) =>
          img.getClientRects().length > 0 &&
          !img.closest("[hidden],[inert]") &&
          // A lazy picture out of view is not asked for yet.
          !(
            img.loading === "lazy" &&
            img.getBoundingClientRect().top > innerHeight
          ),
      );
    const until = performance.now() + 5_000;
    while (shown().some((img) => !img.complete) && performance.now() < until)
      await new Promise((done) => setTimeout(done, 100));
    return shown()
      .filter((img) => !img.complete || img.naturalWidth === 0)
      .map((img) => img.currentSrc || img.alt || img.outerHTML.slice(0, 80));
  });
}

for (const size of sizes) {
  test(`at ${size.width}×${size.height} in Russian, the screens fit and their choices are 44 px to a finger`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(size);
    for (const [state, hash] of screens) {
      await page.goto(`/?state=${state}&lang=ru${hash}`);
      await expect(page.locator("html")).toHaveAttribute("lang", "ru");
      await expect(
        page.locator(hash ? 'main[data-look="page"]' : '[data-part="switch"]'),
      ).toBeVisible();
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      expect(
        wide,
        `${state}${hash} is wider than the screen`,
      ).toBeLessThanOrEqual(1);
      expect(await shortTargets(page), `${state}${hash}`).toEqual([]);
      expect(
        await unloadedImages(page),
        `${state}${hash}: pictures that did not load`,
      ).toEqual([]);
    }
  });
}

test("at 320 px in Russian, every section of Settings is in sight and whole", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const section of ["timer", "look", "data"]) {
    await page.goto(`/?state=settings&lang=ru#/settings/${section}`);
    const row = page.locator('[data-part="settings-sections"]');
    const chosen = row.locator('[role="tab"][aria-selected="true"]');
    await expect(chosen).toHaveAttribute("data-section", section);
    // The row may still be sliding to the chosen word once the fonts are in.
    await expect
      .poll(
        () =>
          chosen.evaluate((tab) => {
            const strip = tab.closest('[data-part="settings-sections"]');
            if (!strip) throw new Error("no row");
            return [...strip.querySelectorAll('[role="tab"]')].every((each) => {
              const own = each.getBoundingClientRect();
              return own.left >= -0.5 && own.right <= innerWidth + 0.5;
            });
          }),
        { message: section },
      )
      .toBe(true);
  }
});

test("on a touch phone the device's own input is called Screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?state=settings&lang=ru#/settings/timer");
  await expect(page.locator("#setting-timerInput")).toHaveText("Экран");
});

// Progress on a phone on its side (DESIGN.md section 14): the controls in a column at the
// left, the plot at the right from the top to the screen's foot, the rest under both.
// Upright it is one column as before.
for (const { width, height } of [
  { width: 844, height: 390 },
  { width: 667, height: 375 },
  { width: 390, height: 844 },
]) {
  test(`Progress at ${width}×${height}: ${width > height ? "the plot beside the controls, the whole height" : "one column, the plot under the average"}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?state=progress-day&lang=ru#/progress");
    const trend = page.locator('[data-part="progress-trend"]');
    await expect(trend).toBeVisible({ timeout: 20_000 });
    const touch = await page.evaluate(
      () => matchMedia("(hover: none) and (pointer: coarse)").matches,
    );
    test.skip(!touch, "this browser does not report a touch screen");
    const box = async (part: string) => {
      const found = await page.locator(`[data-part="${part}"]`).boundingBox();
      if (!found) throw new Error(`no ${part}`);
      return found;
    };
    // Its size settles once the chart has measured itself.
    await expect
      .poll(async () => (await box("progress-trend")).height)
      .toBeGreaterThan(200);
    const plot = await box("progress-trend");
    const now = await box("progress-now");
    const range = await box("progress-range");
    const bests = await box("progress-bests");
    if (width > height) {
      expect(plot.x).toBeGreaterThanOrEqual(now.x + now.width);
      expect(plot.y).toBeLessThan(now.y);
      expect(plot.height).toBeGreaterThan(height * 0.85);
      expect(plot.y + plot.height).toBeLessThanOrEqual(height);
      // Every control of the column is on the first screen.
      expect(range.y + range.height).toBeLessThanOrEqual(height);
      expect(bests.y).toBeGreaterThanOrEqual(plot.y + plot.height);
    } else {
      expect(plot.y).toBeGreaterThan(now.y + now.height);
      expect(plot.x).toBeLessThan(now.x + now.width);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}

// A phone has no row of stages: the one plate of the header names the exercise and opens
// the others, and it stands whole beside the way back.
test("at 320 px in Russian, the name of the exercise is in sight and whole", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const route of [
    "cross/practice",
    "pair/practice",
    "f2l/practice/keyhole",
    "pll/practice/recognise",
    "pll/practice/attack",
    "slow/practice",
  ]) {
    await page.goto(`/?state=train-learn&lang=ru#/trainers/${route}`);
    // Only the part after # differs, so each exercise slides in over the last one.
    await arrived(page);
    const plate = page.locator('[data-part="trainers-head"] > h1');
    expect(
      await plate.evaluate((el) => el.scrollWidth - el.clientWidth),
      route,
    ).toBeLessThanOrEqual(0);
    await expect(plate, route).toBeInViewport({ ratio: 1 });
    const { back, box } = await plate.evaluate((element) => ({
      back: [
        ...document.querySelectorAll<HTMLElement>(
          '[data-action="train-close"]',
        ),
      ]
        .find((way) => way.checkVisibility({ visibilityProperty: true }))
        ?.getBoundingClientRect().right,
      box: element.getBoundingClientRect().left,
    }));
    expect(back, route).toBeDefined();
    expect(box, route).toBeGreaterThanOrEqual(back as number);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

// Where the solves are kept is said a moment after the timer is there: what a person is
// already looking at stays where it is, and the line stands clear of it.
for (const [width, height] of [
  [320, 568],
  [390, 844],
  [430, 932],
  [844, 390],
] as const)
  for (const lang of ["en", "ru"])
    test(`at ${width}×${height} in ${lang} the line about where solves are kept moves nothing`, async ({
      browser,
      browserName,
    }) => {
      const context = await browser.newContext({
        viewport: { width, height },
        hasTouch: true,
        ...(browserName === "chromium" && { isMobile: true }),
      });
      const page = await context.newPage();
      // Where every part stands in each frame: in the last one before the line, and now.
      await page.addInitScript(() => {
        const places: Record<"before" | "now", string> = {
          before: "",
          now: "",
        };
        Object.assign(window, { places });
        const look = () => {
          const main = document.querySelector("main");
          if (
            main?.querySelector(':scope > [data-part="stats"]') &&
            document.fonts.status === "loaded"
          ) {
            places.now = ["time", "stats", "file", "scramble-picture"]
              .map((name) => {
                const box = main
                  .querySelector(`:scope > [data-part="${name}"]`)
                  ?.getBoundingClientRect();
                return `${name} ${box && Math.round(box.top)}`;
              })
              .join(", ");
            if (!main.querySelector('[data-part="db-state"]'))
              places.before = places.now;
          }
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      await page.goto(`/?state=event-333&bulk=150&rows=12&lang=${lang}`);
      const line = page.locator('[data-part="db-state"][data-kind="copy"]');
      await expect(line).toBeVisible({ timeout: 15_000 });
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      );
      const { before, now } = await page.evaluate(
        () =>
          (window as unknown as { places: { before: string; now: string } })
            .places,
      );
      expect(before).toMatch(/^time \d+, stats \d+/);
      expect(now).toBe(before);
      // Whole on the screen, and clear of the scramble and the time.
      const [box, time, scramble] = await Promise.all([
        line.boundingBox(),
        page.locator('main > output[data-part="time"]').boundingBox(),
        page.locator('main > [data-part="scramble"]').boundingBox(),
      ]);
      if (!box || !time || !scramble) throw new Error("A part is gone");
      expect(box.y + box.height).toBeLessThanOrEqual(height - 4);
      expect(box.y).toBeGreaterThanOrEqual(scramble.y + scramble.height);
      expect(
        box.y + box.height <= time.y || box.y >= time.y + time.height,
      ).toBe(true);
      await context.close();
    });

test("a line about where solves are kept that finds no room waits, and does not count as said", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const line = page.locator('[data-part="db-state"][data-kind="copy"]');
  const said = () =>
    page.evaluate(() => localStorage.getItem("cubehaus.safety.offered"));
  // Seven lines of a 7×7 scramble leave none over the time.
  await page.goto("/?state=event-777&bulk=150&rows=12&lang=en");
  await expect(line).toBeAttached({ timeout: 15_000 });
  await page.waitForTimeout(300);
  await expect(line).toBeHidden();
  expect(await said()).toBeNull();
  await page.goto("/?state=event-333&bulk=150&rows=12&lang=en");
  await expect(line).toBeVisible({ timeout: 15_000 });
  await expect.poll(said).not.toBeNull();
});

/** The line, the time and what is said under it: where each stands, or null out of sight. */
function standing(page: Page, kind = "copy") {
  return page.evaluate((kind) => {
    const box = (selector: string) => {
      const part = document.querySelector<HTMLElement>(selector);
      if (!part || getComputedStyle(part).visibility === "hidden") return null;
      const { top, bottom, left, right } = part.getBoundingClientRect();
      return bottom > top ? { top, bottom, left, right } : null;
    };
    return {
      // A line may be there twice, with its plate and without: one is shown.
      line:
        box(`[data-part="db-state"][data-kind="${kind}"][data-stands]`) ??
        box(`[data-part="db-state"][data-kind="${kind}"]`),
      time: box('main > output[data-part="time"]'),
      under: box('main > [data-part="time-under"]'),
      plate: box('[data-action="session-switch"]'),
      scramble: box('main > [data-part="scramble"]'),
      picture: box('main > [data-part="scramble-picture"]'),
      file: box('main > [data-part="file"]'),
      stats: box('main > [data-part="stats"]'),
      nav: box("footer > nav[data-phone-nav]"),
    };
  }, kind);
}
type Box = NonNullable<Awaited<ReturnType<typeof standing>>["line"]>;
const apart = (a: Box, b: Box | null) =>
  !b ||
  a.bottom <= b.top + 0.5 ||
  a.top >= b.bottom - 0.5 ||
  a.right <= b.left + 0.5 ||
  a.left >= b.right - 0.5;

test("the line about where solves are kept follows the phone turned and back, and its bars", async ({
  page,
}) => {
  const line = page.locator('[data-part="db-state"][data-kind="copy"]');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=event-333&bulk=150&rows=12&lang=en");
  await expect(line).toBeVisible({ timeout: 15_000 });
  for (const [width, height] of [
    [844, 390],
    [390, 844],
    [390, 664],
    [390, 745],
    [390, 664],
  ] as const) {
    await page.setViewportSize({ width, height });
    const where = `${width}×${height}`;
    await expect(line, where).toBeVisible();
    await expect
      .poll(
        async () => {
          const { line, time } = await standing(page);
          return !!line && !!time && apart(line, time);
        },
        { message: where },
      )
      .toBe(true);
  }
  // Over the time again, as close to it as at first.
  const { line: box, time } = await standing(page);
  expect((time?.top ?? 0) - (box?.bottom ?? 0)).toBeCloseTo(16, 0);
});

// A check for each size: the four addresses are four visits.
for (const [width, height] of [
  [568, 320],
  [667, 331],
  [844, 390],
] as const)
  test(`at ${width}×${height} the line about where solves are kept covers neither words nor plates`, async ({
    page,
  }) => {
    const line = page.locator('[data-part="db-state"][data-kind="copy"]');
    // It is offered once in 14 days: every address here is a first visit. And only where the
    // browser does not promise to keep the solves, which Chromium does after a few visits.
    await page.addInitScript(() => {
      localStorage.removeItem("cubehaus.safety.offered");
      const no = async () => false;
      if (navigator.storage)
        Object.assign(navigator.storage, { persisted: no, persist: no });
    });
    for (const address of [
      "state=browsing&bulk=150",
      "state=browsing&bulk=150&type=1.35",
      "state=stopped-plus2&bulk=150&type=1.35",
      "state=event-minx&bulk=150&rows=12",
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto(`/?${address}&lang=ru`);
      const where = `${width}×${height} ${address}`;
      await expect(line).toBeAttached({ timeout: 15_000 });
      // All that takes ground from it has come.
      await expect(
        page.locator('main > [data-part="scramble"]'),
      ).toHaveAttribute("data-ready", "true", { timeout: 15_000 });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      // The widest of these has room for it at every address; on the others it may wait.
      if (width === 844)
        await expect(line, `the line, ${where}`).toHaveAttribute(
          "data-stands",
          "",
        );
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      );
      const { line: box, time, under, plate } = await standing(page);
      if (!box) continue;
      expect(apart(box, time), `the time, ${where}`).toBe(true);
      expect(apart(box, under), `the words under it, ${where}`).toBe(true);
      expect(apart(box, plate), `the session, ${where}`).toBe(true);
    }
  });

// What just happened is said in the middle of the row: a long name gives way to it for
// those seconds, and has its whole plate back when it goes.
for (const [width, height] of [
  [568, 320],
  [667, 375],
  [844, 390],
] as const)
  for (const [lang, name] of [
    ["en", "Evening practice at the club on Thursdays"],
    ["ru", "Вечерние сборки в клубе по четвергам"],
  ] as const)
    test(`at ${width}×${height} in ${lang} a passing notice and a long session name leave each other alone`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(
        `/?state=event-333&bulk=150&rows=12&lang=${lang}&algorithms=1`,
      );
      await renameCurrentSession(page, name);
      await page.setViewportSize({ width, height });
      const session = page.locator('[data-action="session-switch"]');
      const notice = page.locator(
        'main > [data-part="message-place"]:not([data-standing]) > [data-part="notice"]',
      );
      const wide = async () => (await session.boundingBox())?.width ?? 0;
      const before = await wide();
      expect(before).toBeGreaterThan(180);
      // A solve thrown away: the notice with a button of its own.
      const timer = page.locator("main");
      await page.keyboard.press("Space");
      await expect(timer).toHaveAttribute("data-inspecting", /./);
      await page.keyboard.down("Space");
      await expect(timer).toHaveAttribute("data-phase", "ready");
      await page.keyboard.up("Space");
      await expect(timer).toHaveAttribute("data-phase", "running");
      // Long enough for a solve: one of a moment is nothing to bring back.
      await expect(page.locator('main > output[data-part="time"]')).toHaveText(
        /^(0\.[2-9]|[1-9])/,
      );
      await page.keyboard.press("Escape");
      await expect(notice).toBeVisible();
      await expect(session).toBeVisible();
      const at = await page.evaluate(() => {
        const box = (selector: string) =>
          document.querySelector(selector)?.getBoundingClientRect().toJSON() ??
          null;
        const undo = box('[data-action="undo-discard"]');
        const under =
          undo &&
          document.elementFromPoint(
            undo.left + undo.width / 2,
            undo.top + undo.height / 2,
          );
        const label = document.querySelector(
          '[data-action="session-switch"] [data-part="session-name"]',
        );
        return {
          notice: box(
            'main > [data-part="message-place"] > [data-part="notice"]',
          ),
          undo,
          hit: !!under?.closest('[data-action="undo-discard"]'),
          plate: box('[data-action="session-switch"]'),
          nav: box("footer > nav[data-phone-nav]"),
          time: box('main > output[data-part="time"]'),
          cut:
            !!label &&
            getComputedStyle(label).textOverflow === "ellipsis" &&
            label.scrollWidth > label.clientWidth,
          wide: document.documentElement.scrollWidth - innerWidth,
        };
      });
      for (const said of [at.notice, at.undo]) {
        expect(apart(said, at.plate), "the session's name").toBe(true);
        expect(apart(said, at.nav), "the pictures").toBe(true);
        expect(apart(said, at.time), "the time").toBe(true);
        expect(said.bottom, "on the screen").toBeLessThanOrEqual(height);
      }
      expect(at.hit, "Undo takes the touch").toBe(true);
      expect(at.cut, "the name ends in an ellipsis").toBe(true);
      expect(at.wide).toBeLessThanOrEqual(0);
      // The end of the name still opens the sessions.
      expect(at.plate.width).toBeGreaterThan(100);
      await page.touchscreen.tap(
        at.plate.right - 6,
        (at.plate.top + at.plate.bottom) / 2,
      );
      const sheet = page.locator('dialog[data-part="switch"]');
      await expect(sheet).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(notice).toHaveCount(0, { timeout: 10_000 });
      await expect.poll(wide).toBe(before);
    });

test("under a long scramble the line about where solves are kept stands under the time", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/?state=event-777&bulk=150&rows=12&lang=ru");
  await expect(
    page.locator('[data-part="db-state"][data-kind="copy"]'),
  ).toBeVisible({ timeout: 15_000 });
  const { line, time } = await standing(page);
  const file = await page.locator('main > [data-part="file"]').boundingBox();
  if (!line || !time || !file) throw new Error("A part is gone");
  expect(line.top).toBeGreaterThanOrEqual(time.bottom);
  expect(line.bottom).toBeLessThanOrEqual(file.y);
});

/** Notes every change of the line on the screen. */
const watchLines = (page: Page) =>
  page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    const look = () => {
      const now =
        [...document.querySelectorAll<HTMLElement>('[data-part="db-state"]')]
          .filter((line) => getComputedStyle(line).visibility !== "hidden")
          .map((line) => line.dataset.kind)
          .join("+") || "none";
      if (now !== seen.at(-1)) seen.push(now);
    };
    // After every change of the page: a line put up and taken down between two frames, over
    // and over, is missed by looking at the frames alone.
    new MutationObserver(look).observe(document, {
      attributes: true,
      childList: true,
      subtree: true,
    });
  });
const linesSeen = (page: Page) =>
  page.evaluate(() => [...(window as unknown as { seen: string[] }).seen]);

/** The line stands clear of every other part of the timer, whole on the screen. */
async function clear(page: Page, kind: string, where: string) {
  const { line, ...parts } = await standing(page, kind);
  const size = page.viewportSize();
  if (!line || !size) return false;
  for (const [name, part] of Object.entries(parts))
    expect(apart(line, part), `${name}, ${where}`).toBe(true);
  expect(line.top, where).toBeGreaterThanOrEqual(0);
  expect(line.left, where).toBeGreaterThanOrEqual(0);
  expect(line.bottom, where).toBeLessThanOrEqual(size.height);
  expect(line.right, where).toBeLessThanOrEqual(size.width);
  return true;
}

test.describe("in Safari on an iPhone", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
  });

  for (const [width, height] of [
    [320, 568],
    [375, 553],
    [390, 844],
  ] as const)
    for (const lang of ["en", "ru"])
      test(`at ${width}×${height} in ${lang} the Home Screen hint is said, upright and on its side, and covers nothing`, async ({
        page,
      }) => {
        await watchLines(page);
        const said = () =>
          page.evaluate(() => localStorage.getItem("cubehaus.safety.home"));
        const stands = page.locator('[data-kind="home"][data-stands]');
        await page.setViewportSize({ width, height });
        await page.goto(`/?state=event-333&bulk=30&rows=12&lang=${lang}`);
        await expect(stands).toBeVisible({ timeout: 15_000 });
        await still(page);
        expect(await clear(page, "home", "upright")).toBe(true);
        await expect.poll(said).toBe("1");
        const lines = await linesSeen(page);
        expect(lines.filter((line) => line === "home")).toHaveLength(1);
        expect(lines.at(-1)).toBe("home");

        await page.evaluate(() => localStorage.clear());
        await page.setViewportSize({ width: height, height: width });
        await page.goto(`/?state=event-333&bulk=30&rows=12&lang=${lang}`);
        await expect(page.locator('[data-kind="home"]').first()).toBeAttached({
          timeout: 15_000,
        });
        await page.waitForTimeout(400);
        const seen = await clear(page, "home", "on its side");
        // The smallest phone may have no room on its side: then it is not said yet.
        if (width !== 320) expect(seen).toBe(true);
        expect(await said()).toBe(seen ? "1" : null);
      });

  test("a Home Screen hint with no room gives way to the backup", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 568, height: 320 });
    // The hint is as tall as the screen, whatever this engine's letters measure.
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(
          '[data-part="message-place"] > [data-kind="home"] { min-height: 100vh }',
        );
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      });
    });
    await page.goto("/?state=event-333&bulk=150&rows=12&lang=ru");
    await expect(page.locator('[data-kind="copy"][data-stands]')).toBeVisible({
      timeout: 15_000,
    });
    await still(page);
    expect(await clear(page, "copy", "on its side")).toBe(true);
    const marks = await page.evaluate(() => [
      localStorage.getItem("cubehaus.safety.home"),
      localStorage.getItem("cubehaus.safety.offered") !== null,
    ]);
    expect(marks).toEqual([null, true]);
  });
});

// In Russian: its offer is the wider one.
test.describe("with an account to offer", () => {
  test.use({ locale: "ru-RU" });
  for (const [event, size, steps] of [
    ["fto", [844, 390], 0],
    ["333", [844, 390], 2],
    ["333", [932, 430], 0],
  ] as const)
    test(`on its side at ${size.join("×")} with a wide picture (${event}, ${100 + steps * 10} %) the account's offer never comes and goes`, async ({
      page,
    }) => {
      const [width, height] = size;
      await watchLines(page);
      await page.addInitScript(
        (first) => {
          localStorage.setItem(
            "cubehaus.account.offer",
            JSON.stringify({ first, offered: [], refused: [] }),
          );
        },
        Date.now() - 3 * 86_400_000,
      );
      await page.setViewportSize({ width, height });
      await page.goto("/#/settings/look/sizes");
      const picture = page.locator('[data-size-control="picture"]');
      await expect(picture.locator('[data-step="up"]')).toBeEnabled();
      for (let step = 1; step <= steps; step++) {
        await picture.locator('[data-step="up"]').click();
        await expect(picture).toHaveAttribute(
          "data-value",
          `${100 + step * 10}`,
        );
      }
      await page.goto("/#/settings/data");
      const rows = Array.from({ length: 60 }, (_, i) => [
        [0, 10_000 + i * 37],
        "R U R' U'",
        "",
        1_700_000_000 + i * 60,
      ]);
      await chooseDataFile(page, {
        name: "cstimer.txt",
        mimeType: "text/plain",
        buffer: Buffer.from(
          JSON.stringify({
            session1: rows,
            properties: {
              sessionData: JSON.stringify({
                1: { name: "Wide", opt: { scrType: event } },
              }),
            },
          }),
        ),
      });
      await page.goto("/#/");
      await expect(
        page.locator(`main > [data-part="scramble"][data-event="${event}"]`),
      ).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
      await expect(page.locator('[data-kind="account"]')).toBeAttached({
        timeout: 10_000,
      });
      await page.waitForTimeout(500);
      const before = await linesSeen(page);
      await page.waitForTimeout(1500);
      expect(await linesSeen(page)).toEqual(before);
      expect(before.filter((line) => line === "account").length).toBeLessThan(
        2,
      );
      expect(before.at(-1)).toBe("account");
      expect(await clear(page, "account", `${event} ${width}×${height}`)).toBe(
        true,
      );
    });
});

for (const [width, height] of [
  [320, 568],
  [390, 844],
] as const)
  test.describe(`the averages on a ${width}×${height} phone`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });
    test("take a finger in the free ground over and under them", async ({
      page,
    }) => {
      await page.goto("/?state=session&bulk=60");
      const slots = page.locator('[data-part="stats-now"] > button[data-slot]');
      await expect(slots).toHaveCount(2);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const tall = () =>
        slots.evaluateAll((buttons) =>
          buttons.map((button) => {
            const box = button.getBoundingClientRect();
            const x = box.left + box.width / 2;
            let height = 0;
            for (let y = box.top - 24; y < box.bottom + 24; y++)
              if (button.contains(document.elementFromPoint(x, y))) height++;
            return height;
          }),
        );
      await expect
        .poll(async () => Math.min(...(await tall())))
        .toBeGreaterThanOrEqual(35);
      // The list's card over them and the buttons under them keep every pixel of their own.
      expect(
        await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              'main > [data-part="file"], [data-action="session-switch"], main footer nav a',
            ),
          ]
            .filter((part) => part.checkVisibility())
            .flatMap((part) => {
              const box = part.getBoundingClientRect();
              return [box.top + 1, box.bottom - 1]
                .map((y) =>
                  document
                    .elementFromPoint(box.left + box.width / 2, y)
                    ?.closest<HTMLElement>("button[data-slot]"),
                )
                .filter((slot) => slot)
                .map((slot) => slot?.dataset.slot);
            }),
        ),
      ).toEqual([]);
    });
  });
