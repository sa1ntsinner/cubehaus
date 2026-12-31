import { expect, type Page, test, webkit } from "@playwright/test";
import { test as stored } from "./fixtures";
import { choose, sessionButton, still, timerCardCapacity } from "./helpers";

// Keep a single fresh WebKit process for this file. After a long run the
// shared process can take seconds per keyboard event or layout measurement.
test.use({
  browser: async ({ browserName, browser }, use) => {
    if (browserName !== "webkit") return use(browser);
    const fresh = await webkit.launch();
    try {
      await use(fresh);
    } finally {
      await fresh.close();
    }
  },
});

const scrambleSelector = 'main > [data-part="scramble"]';
const solveListSelector = '[data-part="solves"]';
const mobile = { hasTouch: true, isMobile: true };
const desktop = { width: 1440, height: 900 };
const events = ["333", "333bf", "pyram", "fto", "sq1", "444bf", "555bf", "666"];
const scrambleTimeout = 15_000;

/**
 * Waits for the scramble after `previous`. If none comes, the failure carries the app's
 * own account of the steps (App.tsx, `traceScramble`): whether the press was taken, the
 * step asked, and whether its scramble came, was dropped or failed.
 */
async function nextScramble(page: Page, previous: string | null) {
  const scramble = page.locator(scrambleSelector);
  try {
    await expect
      .poll(
        () =>
          scramble.evaluate(
            (element, before) =>
              element.dataset.ready === "true" &&
              element.textContent !== before,
            previous,
          ),
        { message: "Wait for a different scramble", timeout: scrambleTimeout },
      )
      .toBe(true);
  } catch (error) {
    const trace = await page
      .evaluate(() => ({
        steps: (window as unknown as { cubehausScrambleTrace?: string[] })
          .cubehausScrambleTrace,
        asked: (window as unknown as { cubehausScrambles?: string[] })
          .cubehausScrambles,
        phase: document.querySelector("main")?.getAttribute("data-phase"),
        focus: document.activeElement?.tagName,
        now: Math.round(performance.now()),
      }))
      .catch((failure: unknown) => String(failure));
    await test.info().attach("scramble trace", {
      body: JSON.stringify(trace, null, 1),
      contentType: "application/json",
    });
    throw error;
  }
}

for (const { name, viewport, touch } of [
  {
    name: "phone 390×844",
    viewport: { width: 390, height: 844 },
    touch: mobile,
  },
  { name: "desktop 1440×900", viewport: desktop, touch: {} },
]) {
  test.describe(name, () => {
    test.describe.configure({ mode: "default", timeout: 120_000 });
    // The scramble's line breaks are the font's: WebKit's own check is the phone.
    test.skip(
      ({ browserName }) => browserName === "webkit" && !("hasTouch" in touch),
      "WebKit checks the phone",
    );
    let page: Page;

    // Seeded states use an in-memory database, including on WebKit.
    test.beforeAll(async ({ browser }, testInfo) => {
      const { baseURL } = testInfo.project.use;
      if (!baseURL) throw new Error("The layout tests require a base URL");
      page = await browser.newPage({
        baseURL,
        viewport,
        ...touch,
      });
    });

    test.afterAll(async () => {
      await page?.close();
    });

    for (const event of events) {
      test(`${event} scramble stays at its reserved height`, async () => {
        await page.goto(`/?state=event-${event}`);
        const scramble = page.locator(scrambleSelector);
        await expect(scramble.locator("[data-move]").first()).toBeVisible({
          timeout: scrambleTimeout,
        });
        await expect(scramble).toHaveAttribute("data-event", event);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));

        for (let sample = 1; sample <= 3; sample++) {
          const { height, minHeight, previousText } = await scramble.evaluate(
            (element) => ({
              height: element.getBoundingClientRect().height,
              minHeight: getComputedStyle(element).minHeight,
              previousText: element.textContent,
            }),
          );
          expect(
            Math.abs(height - Number.parseFloat(minHeight)),
            `Scramble ${sample} measured ${height}px with min-height ${minHeight}`,
          ).toBeLessThanOrEqual(1);

          await page.keyboard.press("ArrowRight");
          await nextScramble(page, previousText);
        }
      });
    }
  });
}

// + and − resize the part under the pointer; Settings does the same; the
// sizes are kept per device.
stored.describe("sizes", () => {
  stored.use({ viewport: desktop });

  stored(
    "the scramble and the time resize by key and by setting and stay after a reload",
    async ({ page }) => {
      await page.goto("/");
      await expect(sessionButton(page)).toBeEnabled();
      const scramble = page.locator(scrambleSelector);
      await expect(scramble).toHaveAttribute("data-ready", "true", {
        timeout: scrambleTimeout,
      });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const fontSize = async () =>
        Number.parseFloat(
          await scramble.evaluate(
            (element) => getComputedStyle(element).fontSize,
          ),
        );
      const before = await fontSize();
      await scramble.hover();
      await page.keyboard.press("Shift+Equal");
      await page.keyboard.press("Equal");
      await expect(scramble).toHaveAttribute("data-size", "120");
      await expect(page.locator('[data-part="notice"]')).toHaveText(
        "Scramble 120 %",
      );
      await expect(page.locator('[data-size-part="picture"]')).toHaveAttribute(
        "data-size",
        "100",
      );
      expect(await fontSize()).toBeGreaterThan(before * 1.1);

      await page.goto("/#/settings/look/sizes");
      await choose(page.locator('[data-size-control="time"]'), "130");
      await expect(page.locator('[data-action="reset-sizes"]')).toBeVisible();
      await page.goto("/#/");
      await expect(page.locator('output[data-part="time"]')).toHaveAttribute(
        "data-size",
        "130",
      );

      await page.reload();
      await expect(scramble).toHaveAttribute("data-size", "120");
      await expect(page.locator('output[data-part="time"]')).toHaveAttribute(
        "data-size",
        "130",
      );
      await page.goto("/#/settings/look/sizes");
      await page.locator('[data-action="reset-sizes"]').click();
      await page.goto("/#/");
      await expect(scramble).toHaveAttribute("data-size", "100");
    },
  );

  stored(
    "a larger list still scrolls to the first of 100,000 solves",
    async ({ page, browserName }) => {
      stored.skip(
        browserName !== "chromium",
        "The 100k fixture runs in Chromium",
      );
      // Writing the 100,000 solves into the page's own database is the fixture, not the
      // test: 40 to 47 s alone on the PC, 60 to 75 s beside a full run's other browsers
      // (each 5,000 costs more than the last, 0.9 s at first and 3.1 s at the end). It
      // gets its own wait; the list then has the usual time to show.
      stored.setTimeout(240_000);
      await page.goto("/?seed=100000");
      await expect
        .poll(
          () =>
            page.evaluate(() =>
              sessionStorage.getItem("cubehaus.test.seed.v1.100000"),
            ),
          { timeout: 180_000, intervals: [500] },
        )
        .toBe("ready");
      const list = page.locator(solveListSelector);
      await expect(list.locator('[data-part="solve-no"]').first()).toHaveText(
        "100000",
        { timeout: 15_000 },
      );
      // The plates stay 44px high. It is the figures on them that grow.
      const cards = list.locator("li[data-solve-id]");
      const figureSize = () =>
        cards
          .first()
          .locator('[data-part="solve-time"]')
          .evaluate((time) =>
            Number.parseFloat(getComputedStyle(time).fontSize),
          );
      const small = await figureSize();
      await list.hover();
      for (let step = 0; step < 6; step++) await page.keyboard.press("Equal");
      await expect(page.locator('[data-part="file"]')).toHaveAttribute(
        "data-size",
        "150",
      );
      await expect.poll(figureSize).toBeGreaterThan(small * 1.3);

      // Newest first, so the oldest card is at the bottom of the grid.
      await list.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      const oldest = list.locator('li[data-solve-id][value="1"]');
      await expect(oldest).toBeInViewport({ ratio: 1, timeout: 30_000 });
      await expect(oldest).toHaveAttribute("aria-posinset", "100000");
      await expect(oldest.locator('[data-part="solve-time"]')).toBeInViewport({
        ratio: 1,
      });
      expect(await cards.count()).toBeLessThanOrEqual(
        await timerCardCapacity(list),
      );

      // Nothing in the larger list is cut off at the window's edge.
      const width = page.viewportSize()?.width ?? 0;
      for (const control of await page
        .locator('[data-part="file"] button:visible')
        .all()) {
        const box = await control.boundingBox();
        if (!box) continue;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }

      await oldest.locator('[data-action="solve-show"]').press("Enter");
      await expect(page.locator('[data-part="solve-window-no"]')).toHaveText(
        "1",
      );
    },
  );
});

// Every size from 70 to 150 % on the narrow phones: nothing overlaps, nothing is cut, and the
// actions and the status line stay on the screen. Each part takes either end of the scale, so
// the 32 combinations hold every extreme a person can reach (the steps between change
// sizes monotonically).
test.describe("sizes on a phone", () => {
  test.describe.configure({ timeout: 240_000 });
  const parts = ["scramble", "picture", "time", "averages", "times"] as const;
  const combinations = Array.from({ length: 2 ** parts.length }, (_, mask) =>
    parts.map((_, bit) => ((mask >> bit) & 1 ? 150 : 70)),
  );

  // The smallest phone, and a common Android size whose height lets the file show; WebKit
  // takes the smallest only. 360×640 and 390×844 fall between the two.
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 360, height: 800 },
  ]) {
    test(`${viewport.width}×${viewport.height} fits every combination of extremes`, async ({
      browser,
      browserName,
    }, testInfo) => {
      test.skip(
        browserName === "webkit" && viewport.width !== 320,
        "WebKit checks the smallest phone",
      );
      const { baseURL } = testInfo.project.use;
      if (!baseURL) throw new Error("The layout tests require a base URL");
      const page = await browser.newPage({
        baseURL,
        viewport,
        ...mobile,
      });
      const problems: string[] = [];
      for (const lang of ["ru", "en"]) {
        for (const sizes of combinations) {
          await page.goto(
            `/?state=sizes-large&lang=${lang}&sizes=${sizes.join(",")}`,
          );
          await expect(page.locator(scrambleSelector)).toHaveAttribute(
            "data-ready",
            "true",
            { timeout: scrambleTimeout },
          );
          await expect(
            page.locator('main > [data-part="file"]'),
          ).toHaveAttribute("data-size", String(sizes[4]));
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          // The file fits itself to its room after a frame.
          await page.evaluate(
            () =>
              new Promise((done) =>
                requestAnimationFrame(() => requestAnimationFrame(done)),
              ),
          );
          const found = await page.evaluate(() => {
            const out: string[] = [];
            const width = window.innerWidth;
            const height = window.innerHeight;
            const shown = (element: Element | null): element is HTMLElement => {
              if (!(element instanceof HTMLElement)) return false;
              for (
                let at: Element | null = element;
                at;
                at = at.parentElement
              ) {
                const style = getComputedStyle(at);
                if (
                  style.display === "none" ||
                  (at.matches('[data-part="last-actions"]') &&
                    style.clipPath !== "none") ||
                  style.visibility === "hidden" ||
                  style.opacity === "0"
                )
                  return false;
              }
              const box = element.getBoundingClientRect();
              return box.width > 0 && box.height > 0;
            };
            const box = (element: Element) => element.getBoundingClientRect();
            const q = (selector: string) => document.querySelector(selector);
            const all = (selector: string) =>
              [...document.querySelectorAll(selector)].filter(shown);

            if (document.documentElement.scrollWidth > width)
              out.push(
                `the page scrolls sideways (${document.documentElement.scrollWidth})`,
              );

            // Every word on the screen and in the actions stays whole on the screen.
            for (const selector of [
              'main > [data-part="scramble"] [data-move]',
              'main > output[data-part="time"]',
              '[data-part="stats-now"] [data-slot]',
              'main > [data-part="last-actions"] button',
              'footer[data-part="status-line"] button',
            ])
              for (const element of all(selector)) {
                const rect = box(element);
                if (
                  rect.left < -0.5 ||
                  rect.right > width + 0.5 ||
                  rect.top < -0.5 ||
                  rect.bottom > height + 0.5
                )
                  out.push(
                    `${selector} leaves the screen (${Math.round(rect.top)}–${Math.round(rect.bottom)}, ${Math.round(rect.left)}–${Math.round(rect.right)})`,
                  );
              }
            const actions = all('main > [data-part="last-actions"] button');
            for (const button of actions)
              if (box(button).height < 44)
                out.push(`${button.textContent} is under 44 px tall`);
            if (
              all(
                'footer[data-part="status-line"] [data-action="session-switch"]',
              ).length === 0
            )
              out.push("no session name in the status line");

            // The scramble, then the time, then the foot: the picture on the left, the
            // last times over ao5 and ao12 on the right (2026-12-05). Nothing touches.
            const scrambleBlock = q('main > [data-part="scramble"]');
            const time = q('main > output[data-part="time"]');
            const slots = all('[data-part="stats-now"] [data-slot]');
            const picture = q('main > [data-part="scramble-picture"]');
            const fileBlock = q('main > [data-part="file"]');
            const name = (element: HTMLElement) =>
              element.dataset.part ?? element.dataset.slot;
            if (shown(scrambleBlock) && shown(time)) {
              const overlap = box(scrambleBlock).bottom - box(time).top;
              if (overlap > 0.5)
                out.push(`time runs into scramble by ${overlap.toFixed(1)} px`);
            }
            const foot = [...slots, picture, fileBlock].filter(shown);
            if (shown(time))
              for (const part of foot) {
                const overlap = box(time).bottom - box(part).top;
                if (overlap > 0.5)
                  out.push(
                    `${name(part)} runs into time by ${overlap.toFixed(1)} px`,
                  );
              }
            const apart = (a: DOMRect, b: DOMRect) =>
              a.right <= b.left + 0.5 ||
              b.right <= a.left + 0.5 ||
              a.bottom <= b.top + 0.5 ||
              b.bottom <= a.top + 0.5;
            if (shown(picture))
              for (const part of [...slots, fileBlock].filter(shown))
                if (!apart(box(picture), box(part)))
                  out.push(`scramble-picture runs into ${name(part)}`);
            const slotsTop = Math.min(...slots.map((slot) => box(slot).top));
            const slotsBottom = Math.max(
              ...slots.map((slot) => box(slot).bottom),
            );
            const file = q('main > [data-part="file"]');
            const status = q('footer[data-part="status-line"]');
            const controlsTop = Math.min(
              ...actions.map((button) => box(button).top),
              status ? box(status).top : Number.POSITIVE_INFINITY,
            );
            if (shown(file)) {
              const fileBox = box(file);
              if (fileBox.bottom > slotsTop + 0.5)
                out.push(
                  `the file runs into the averages by ${(fileBox.bottom - slotsTop).toFixed(1)} px`,
                );
              // The newest line, when the list shows, is whole inside it.
              const list = q('[data-part="solves"]');
              if (shown(list)) {
                const listBox = box(list);
                const newest = list.querySelector('li[aria-posinset="1"]');
                if (newest) {
                  const rect = box(newest);
                  if (
                    rect.top < listBox.top - 0.5 ||
                    rect.bottom > listBox.bottom + 0.5
                  )
                    out.push(
                      `the newest line is cut (${Math.round(rect.top)}–${Math.round(rect.bottom)} in ${Math.round(listBox.top)}–${Math.round(listBox.bottom)})`,
                    );
                }
              }
              for (const total of all('[data-part="stats-totals"] > li')) {
                const rect = box(total);
                if (
                  rect.top < fileBox.top - 0.5 ||
                  rect.bottom > fileBox.bottom + 0.5
                )
                  out.push(
                    `a total leaves the file (${Math.round(rect.top)}–${Math.round(rect.bottom)} in ${Math.round(fileBox.top)}–${Math.round(fileBox.bottom)})`,
                  );
              }
            }
            if (slotsBottom > controlsTop + 0.5)
              out.push("the averages run into the footer controls");
            if (shown(picture) && box(picture).bottom > controlsTop + 0.5)
              out.push("the picture runs into the footer controls");
            return out;
          });
          for (const problem of found)
            problems.push(`${lang} sizes ${sizes.join(",")}: ${problem}`);
        }
      }
      await page.close();
      expect(problems, problems.slice(0, 40).join("\n")).toEqual([]);
    });
  }
});

// No text is drawn under 11 px, whatever the sizes: at 70 % the small words (line numbers,
// stat names, totals, notes) stop at the floor.
test.describe("smallest sizes on a phone", () => {
  test.describe.configure({ timeout: 180_000 });
  // A computed font size: the same in every engine.
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "one engine is enough",
  );
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
  ]) {
    test(`${viewport.width}×${viewport.height} draws no text under 11 px at 70 %`, async ({
      browser,
    }, testInfo) => {
      const { baseURL } = testInfo.project.use;
      if (!baseURL) throw new Error("The layout tests require a base URL");
      const page = await browser.newPage({ baseURL, viewport, ...mobile });
      const problems: string[] = [];
      for (const state of [
        "sizes-small",
        "stopped-dnf",
        "stopped-plus2",
        "browsing",
        "comment",
        "repeat",
        "selection",
        "today",
        "layout-times",
        "empty",
        "event-333mbf",
        "event-777",
        "mbld",
      ]) {
        for (const lang of ["en", "ru"]) {
          await page.goto(`/?state=${state}&lang=${lang}&sizes=70,70,70,70,70`);
          await expect(page.locator(scrambleSelector)).toHaveAttribute(
            "data-ready",
            "true",
            { timeout: scrambleTimeout },
          );
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          const small = await page.evaluate(() => {
            const out: string[] = [];
            const walker = document.createTreeWalker(
              document.body,
              NodeFilter.SHOW_TEXT,
            );
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (!node.textContent?.trim()) continue;
              const element = node.parentElement;
              if (!element || element.closest("[hidden], [aria-hidden='true']"))
                continue;
              const range = document.createRange();
              range.selectNodeContents(node);
              const rect = range.getBoundingClientRect();
              if (rect.width === 0 || rect.height === 0) continue;
              let seen = true;
              for (
                let at: Element | null = element;
                at;
                at = at.parentElement
              ) {
                const style = getComputedStyle(at);
                if (
                  style.display === "none" ||
                  style.visibility === "hidden" ||
                  style.opacity === "0"
                )
                  seen = false;
              }
              if (!seen) continue;
              const size = Number.parseFloat(
                getComputedStyle(element).fontSize,
              );
              if (size < 10.95)
                out.push(
                  `${element.dataset.part ?? element.tagName.toLowerCase()} “${node.textContent.trim().slice(0, 16)}” ${size.toFixed(1)} px`,
                );
            }
            return out;
          });
          for (const line of small) problems.push(`${state} ${lang}: ${line}`);
        }
      }
      await page.close();
      expect(problems, problems.slice(0, 40).join("\n")).toEqual([]);
    });
  }
});

test.describe("touch phone timer controls", () => {
  test.use({ ...mobile, viewport: { width: 393, height: 852 } });

  // The scramble's letters at the top, the picture at the foot; on its side the picture
  // stands at the left edge, beside the time (2026-12-05). Upright, a 3×3 scramble is
  // three lines of seven, its ‹ › beside it.
  test("keeps the scramble above the time and the picture below it, or beside it on its side", async ({
    page,
  }) => {
    const fixture = new URLSearchParams({
      state: "event-333",
      algorithms: "1",
      lang: "en",
      "test-scramble": "R U2 F' D R2 B U' L F2 D' R B' L2 U F' R2 D2 B2 L U'",
    });
    await page.goto(`/?${fixture}`);
    const scramble = page.locator(scrambleSelector);
    await expect(scramble.locator("[data-move]").first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    test.skip(
      !(await page.evaluate(
        () => matchMedia("(hover: none) and (pointer: coarse)").matches,
      )),
      "this browser does not report a touch screen",
    );
    const { lines, gaps, centerOffset } = await scramble
      .locator("[data-move]")
      .evaluateAll((moves) => {
        const rows = new Map<number, DOMRect[]>();
        for (const move of moves) {
          const box = move.getBoundingClientRect();
          const line = rows.get(box.top) ?? [];
          line.push(box);
          rows.set(box.top, line);
        }
        return {
          lines: rows.size,
          centerOffset: Math.abs(
            (Math.min(
              ...Array.from(rows.values()).map((row) => row[0]?.left ?? 0),
            ) +
              Math.max(
                ...Array.from(rows.values()).map(
                  (row) => row.at(-1)?.right ?? 0,
                ),
              )) /
              2 -
              innerWidth / 2,
          ),
          gaps: Array.from(rows.values()).flatMap((row) =>
            row
              .slice(1)
              .map((box, index) => box.left - (row[index]?.right ?? 0)),
          ),
        };
      });
    expect(lines).toBe(3);
    expect(centerOffset).toBeLessThan(1);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1);
    const picture = page.locator('main > [data-part="scramble-picture"]');
    const boxes = async () => {
      const time = await page.locator('output[data-part="time"]').boundingBox();
      const moves = await scramble.boundingBox();
      const drawing = await picture.boundingBox();
      if (!time || !moves || !drawing) throw new Error("A part has no box");
      return { time, moves, drawing };
    };
    const apart = (
      a: { x: number; y: number; width: number; height: number },
      b: typeof a,
    ) =>
      a.x + a.width <= b.x ||
      b.x + b.width <= a.x ||
      a.y + a.height <= b.y ||
      b.y + b.height <= a.y;
    const portrait = await boxes();
    expect(portrait.moves.y + portrait.moves.height).toBeLessThan(
      portrait.time.y,
    );
    expect(portrait.time.y + portrait.time.height).toBeLessThan(
      portrait.drawing.y,
    );
    const sessionRow = await sessionButton(page).boundingBox();
    if (!sessionRow) throw new Error("Session has no box");
    for (const name of ["Practice", "Progress", "Settings"]) {
      const link = page.getByRole("link", { name, exact: true });
      await expect(link.locator("svg")).toBeVisible();
      const box = await link.boundingBox();
      if (!box) throw new Error("Phone action has no box");
      // In the dock's track each picture is 48 wide and 44 tall (2026-12-07).
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBe(44);
      expect(box.y + box.height / 2).toBeCloseTo(
        sessionRow.y + sessionRow.height / 2,
        0,
      );
      for (const other of Object.values(portrait))
        expect(apart(box, other)).toBe(true);
    }

    await page.setViewportSize({ width: 852, height: 393 });
    await expect(picture).toBeVisible();
    await expect
      .poll(async () => {
        const side = await boxes();
        return (
          side.drawing.x + side.drawing.width < side.time.x &&
          apart(side.moves, side.drawing) &&
          side.moves.y + side.moves.height <= side.time.y
        );
      })
      .toBe(true);
  });
});

// 320 px wide, Russian too: the account page's form and its two words under it stay in
// the page, and nothing scrolls sideways.
test("the account page fits 320 px in both languages", async ({
  browser,
  browserName,
}, testInfo) => {
  test.skip(browserName !== "chromium", "one engine is enough");
  const { baseURL } = testInfo.project.use;
  if (!baseURL) throw new Error("The layout tests require a base URL");
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 320, height: 640 },
    ...mobile,
  });
  for (const language of ["en", "ru"]) {
    await page.goto("/#/settings/look");
    await choose(page.locator("#setting-language"), language);
    await page.goto("/#/settings/account");
    await expect(page.locator('[data-part="account-form"]')).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const overflow = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth - innerWidth,
      cut: [...document.querySelectorAll('[data-part="provider-title"]')]
        .filter((title) => title.scrollWidth > title.clientWidth)
        .map((title) => title.textContent),
    }));
    expect(overflow, language).toEqual({ page: 0, cut: [] });
  }
  await page.close();
});
// Practice on a phone: no set, case or tile reaches past the screen's edge, so the page
// never scrolls sideways and the timer asleep under the screen never shows at its edge.
const trainSets = [
  "pll",
  "oll",
  "coll",
  "f2l",
  "ls-right",
  "zbll",
  "two-oll",
  "two-pbl",
  "two-cll",
] as const;
const trainModes = ["learn", "drill"] as const;

for (const width of [320, 393, 430]) {
  stored.describe(`practice at ${width} px`, () => {
    stored.use({
      viewport: { width, height: 852 },
      hasTouch: true,
      isMobile: true,
    });

    stored(
      "every set stays inside the screen",
      async ({ page, browserName }) => {
        test.skip(
          browserName === "webkit" && width !== 393,
          "WebKit checks the common phone",
        );
        test.setTimeout(120_000);
        const problems: string[] = [];
        for (const lang of ["en", "ru"]) {
          // Both modes seed the same cases. Only the route changes between
          // screens, so keep the database open until the language changes.
          const url = `/?state=train-learn&lang=${lang}&theme=light&test-turn=0`;
          for (const set of trainSets) {
            for (const mode of trainModes) {
              await page.goto(`${url}#/train/${set}/${mode}`);
              // Modes alternate. Wait for the new contents as well as the header.
              await page.waitForFunction(
                (mode) =>
                  document.querySelector(
                    mode === "learn"
                      ? '[data-part="train-case-list"] li'
                      : '[data-part="run-see"], [data-part="lesson"], [data-action="case-start"]',
                  ) !== null,
                mode,
                { timeout: 5000 },
              );
              // And until it stands: a set opened from its list slides in over it.
              await page.waitForFunction(
                () =>
                  !document.documentElement.dataset.nav &&
                  !document.querySelector("still-copy"),
              );
              await page.evaluate(() =>
                document.fonts.ready.then(() => undefined),
              );
              const found = await page.evaluate(() => {
                const out: string[] = [];
                const width = window.innerWidth;
                const scroller = document.scrollingElement;
                if (scroller && scroller.scrollWidth > width)
                  out.push(`the page is ${scroller.scrollWidth} px wide`);
                const screen = document.querySelector(
                  'main:is([data-part="train"], [data-part="run"])',
                );
                if (!screen) return ["no screen"];
                // A part inside its own sideways scroller may run past the edge; that one
                // scrolls, not the page.
                const scrolls = (element: Element) => {
                  for (
                    let at = element.parentElement;
                    at && at !== screen;
                    at = at.parentElement
                  ) {
                    const x = getComputedStyle(at).overflowX;
                    if (
                      x === "auto" ||
                      x === "scroll" ||
                      x === "hidden" ||
                      x === "clip"
                    )
                      return true;
                  }
                  return false;
                };
                for (const element of screen.querySelectorAll(
                  "h1, h2, button, a, li, [data-part]",
                )) {
                  const style = getComputedStyle(element);
                  if (style.visibility === "hidden" || style.display === "none")
                    continue;
                  const box = element.getBoundingClientRect();
                  if (box.width === 0 || box.height === 0) continue;
                  if (box.right > width + 0.5 && !scrolls(element))
                    out.push(
                      `${element.tagName.toLowerCase()}${
                        element.getAttribute("data-part")
                          ? `[${element.getAttribute("data-part")}]`
                          : ""
                      } "${(element.textContent ?? "").trim().slice(0, 20)}" ends at ${Math.round(box.right)}`,
                    );
                }
                return out;
              });
              for (const problem of found.slice(0, 3))
                problems.push(`${lang} ${set} ${mode}: ${problem}`);
            }
          }
        }
        expect(problems).toEqual([]);
      },
    );
  });
}

// A very wide window keeps the stage at most the width of a 16:9 screen as tall as the
// window (at least 1920 px), centred: the file stands near the time, not at the far edge.
for (const viewport of [
  { width: 2560, height: 1080 },
  { width: 3440, height: 1440 },
]) {
  test(`the file stays near the time at ${viewport.width}×${viewport.height}`, async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "One engine is enough");
    const page = await browser.newPage({ viewport });
    await page.goto("/?state=stopped");
    const time = page.locator('[data-part="time"]');
    const file = page.locator('[data-part="solves"]');
    await expect(file).toBeVisible();
    const [timeBox, fileBox] = await Promise.all([
      time.boundingBox(),
      file.boundingBox(),
    ]);
    if (!timeBox || !fileBox) throw new Error("No time or file on screen");
    const gap = fileBox.x - (timeBox.x + timeBox.width);
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThanOrEqual(viewport.width * 0.2);
    const stage = Math.max(1920, (viewport.height * 16) / 9);
    expect(fileBox.x + fileBox.width).toBeLessThanOrEqual(
      (viewport.width + stage) / 2,
    );
    await page.close();
  });
}

// On touch the session's name is at least 44 × 44 however short, and a file line is the
// time's target across its whole width (its 26-27 px pitch stays, DESIGN.md section 4).
for (const viewport of [
  { width: 393, height: 852 },
  { width: 1180, height: 820 },
]) {
  test(`touch targets at ${viewport.width}×${viewport.height}`, async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "One engine is enough");
    const page = await browser.newPage({
      viewport,
      hasTouch: true,
      isMobile: true,
    });
    await page.goto("/?state=event-333&rows=12");
    await expect(
      page.locator('[data-part="solves"] > li').first(),
    ).toBeAttached();
    const session = await sessionButton(page).boundingBox();
    if (!session) throw new Error("No session name on screen");
    expect(session.width).toBeGreaterThanOrEqual(44);
    expect(session.height).toBeGreaterThanOrEqual(44);
    const hits = await page.evaluate(() => {
      const out: string[] = [];
      let checked = 0;
      for (const line of document.querySelectorAll<HTMLElement>(
        '[data-part="solves"] > li',
      )) {
        const box = line.getBoundingClientRect();
        if (box.top < 0 || box.bottom > innerHeight || box.height === 0)
          continue;
        const list = line.parentElement?.getBoundingClientRect();
        if (!list || box.top < list.top || box.bottom > list.bottom) continue;
        checked++;
        for (const x of [
          box.left + 4,
          box.left + box.width / 2,
          box.right - 4,
        ]) {
          const at = document.elementFromPoint(x, box.top + box.height / 2);
          const action = at?.closest("button")?.getAttribute("data-action");
          if (action !== "solve-show")
            out.push(
              `${line.getAttribute("value")} at ${Math.round(x)}: ${action}`,
            );
        }
      }
      return { out, checked };
    });
    expect(hits.checked).toBeGreaterThan(0);
    expect(hits.out).toEqual([]);
    await page.close();
  });
}

/** Whether a finger 21 px from the control's middle, on each side, still lands on it. */
// The control is measured where it rests: a sheet still sliding in holds it under the
// screen's foot, where no point finds it.
const fingerSized = async (page: Page, selector: string) => {
  const control = page.locator(selector).first();
  await control.scrollIntoViewIfNeeded();
  return control.evaluate((control) => {
    const box = control.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const misses = [
      { px: x - 21, py: y },
      { px: x + 21, py: y },
      { px: x, py: y - 21 },
      { px: x, py: y + 21 },
    ].flatMap(({ px, py }) => {
      const at = document.elementFromPoint(px, py);
      return at?.closest("button, a") === control
        ? []
        : [
            `${Math.round(px)},${Math.round(py)} on ${at?.tagName.toLowerCase()}[${at?.getAttribute("data-part") ?? at?.getAttribute("data-action") ?? ""}]`,
          ];
    });
    return misses.length === 0
      ? "44"
      : `${Math.round(box.width)}×${Math.round(box.height)}, ${misses.join("; ")}`;
  });
};

// DESIGN.md section 18b: every word a finger presses is a 44 × 44 target. Found in the
// accessibility pass (2026-12-04): the drills' `All` was 16 px wide, the drill line's words
// 32 px tall, and Progress's way to the profile 29 px wide.
stored.describe("a finger's targets", () => {
  stored.use({ viewport: { width: 390, height: 844 }, ...mobile });
  stored(
    "the drill line, the drills' All and None, and the profile are a finger's size on a phone",
    async ({ page }, testInfo) => {
      stored.skip(testInfo.project.name !== "chromium", "One engine is enough");
      for (const lang of ["en", "ru"]) {
        await page.goto(`/?state=drill-line&lang=${lang}`);
        await expect(
          page.locator('[data-action="drill-change"]'),
        ).toBeVisible();
        for (const action of ["drill-change", "drill-solution"])
          expect(
            await fingerSized(page, `[data-action="${action}"]`),
            action,
          ).toBe("44");
        await page.goto(`/?state=drills&lang=${lang}`);
        await expect(
          page.locator('[data-action="training-all"]'),
        ).toBeVisible();
        for (const action of ["training-all", "training-none"])
          expect(
            await fingerSized(page, `[data-action="${action}"]`),
            action,
          ).toBe("44");
        await page.goto(`/?state=progress&lang=${lang}#/settings`);
        await expect(
          page.locator('[data-action="settings-search"]'),
        ).toBeVisible();
        expect(
          await fingerSized(page, '[data-action="settings-search"]'),
          "search",
        ).toBe("44");
      }
    },
  );
});

// A narrow, short window (a small phone on its side, or a laptop at 200 % zoom) gave the
// solve's window a slit between its head and its comment: the time was cut or scrolled
// out of sight inside it (accessibility pass, 2026-12-04). On its side the solve and what is
// written about it stand in two columns (2026-12-22).
for (const { viewport, touch } of [
  { viewport: { width: 568, height: 320 }, touch: true },
  { viewport: { width: 640, height: 400 }, touch: false },
])
  test(`a solve's window shows its whole time at ${viewport.width}×${viewport.height}`, async ({
    browser,
  }) => {
    const page = await browser.newPage({
      viewport,
      ...(touch ? mobile : {}),
    });
    await page.goto("/?state=solve-window");
    const time = page.locator('[data-part="solve-window-time"]');
    await expect(time).toBeVisible();
    await still(page);
    const seen = await time.evaluate((element) => {
      const box = element.getBoundingClientRect();
      let clip = { top: 0, bottom: innerHeight };
      for (let up = element.parentElement; up; up = up.parentElement) {
        if (getComputedStyle(up).overflowY === "visible") continue;
        const b = up.getBoundingClientRect();
        clip = {
          top: Math.max(clip.top, b.top),
          bottom: Math.min(clip.bottom, b.bottom),
        };
      }
      return {
        height: Math.round(box.height),
        visible: Math.round(
          Math.max(
            0,
            Math.min(box.bottom, clip.bottom) - Math.max(box.top, clip.top),
          ),
        ),
      };
    });
    expect(seen.visible).toBe(seen.height);
    // And the parts of the sheet stand clear of each other.
    const overlaps = await page
      .locator('[data-part="solve-window-box"]')
      .evaluate((box) => {
        // The rows in the flow: a heard-only line or a layer laid over them is not one.
        const rows = [...box.children].filter((child) => {
          const style = getComputedStyle(child);
          return (
            style.position !== "absolute" &&
            style.position !== "fixed" &&
            child.getBoundingClientRect().height > 1
          );
        });
        const out: string[] = [];
        const placed: DOMRect[] = [];
        for (const row of rows) {
          const box = row.getBoundingClientRect();
          const name = row.getAttribute("data-part");
          for (const above of placed)
            if (
              box.top < above.bottom - 0.5 &&
              box.bottom > above.top + 0.5 &&
              box.left < above.right - 0.5 &&
              box.right > above.left + 0.5
            )
              out.push(
                `${name} starts ${Math.round(above.bottom - box.top)} px up`,
              );
          // The solve squeezed shorter than what it holds spills over the next row.
          if (
            name === "solve-window-body" &&
            row.scrollHeight > row.clientHeight + 1
          )
            out.push(`${name} spills`);
          placed.push(box);
        }
        return out;
      });
    expect(overlaps).toEqual([]);
    await page.close();
  });

// A comment of more than a line ran over Analysis and under the penalty on a phone on its
// side, and a scramble of three lines pushed the averages out (2026-12-22).
test("on its side a long comment and a long scramble push nothing out of a solve's window", async ({
  browser,
}) => {
  const page = await browser.newPage({
    viewport: { width: 568, height: 320 },
    ...mobile,
  });
  await page.goto("/?state=solve-window");
  const field = page.locator('textarea[name="solve-comment"]');
  await expect(field).toBeVisible();
  // Another system's letters are a hair wider: the scramble takes a third line, or a fourth.
  const scramble = page.locator('[data-part="solve-window-scramble"]');
  await scramble.evaluate((line) => {
    line.style.letterSpacing = "0.6px";
  });
  await expect
    .poll(() =>
      scramble.evaluate((line) =>
        Math.round(
          line.getBoundingClientRect().height /
            Number.parseFloat(getComputedStyle(line).lineHeight),
        ),
      ),
    )
    .toBeGreaterThanOrEqual(3);
  const laid = () =>
    page.locator('[data-part="solve-window-box"]').evaluate((box) => {
      const get = (selector: string) => {
        const found = box.querySelector<HTMLElement>(selector);
        if (!found) throw new Error(selector);
        return found;
      };
      const rect = (selector: string) => get(selector).getBoundingClientRect();
      const text = get('textarea[name="solve-comment"]');
      const style = getComputedStyle(text);
      const lines =
        (text.clientHeight -
          Number.parseFloat(style.paddingTop) -
          Number.parseFloat(style.paddingBottom)) /
        Number.parseFloat(style.lineHeight);
      const body = get('[data-part="solve-window-body"]');
      const comment = rect('[data-part="solve-window-comment"]');
      const advice = rect('[data-part="solve-advice"]');
      const plate = rect('[data-part="solve-plate"]');
      const wrong = rect('[data-part="plate-row"][data-wrong]');
      const time = rect('[data-part="solve-window-time"]');
      const picture = rect('[data-part="solve-window-picture"] svg');
      const out: string[] = [];
      if (body.scrollHeight > body.clientHeight + 1) out.push("solve spills");
      // Its empty foot may lie a pixel over the hairline: the lines are whole ones.
      if (text.getBoundingClientRect().bottom > comment.bottom + 1.01)
        out.push("comment leaves its field");
      if (comment.bottom > advice.top + 0.5) out.push("comment over Analysis");
      if (wrong.bottom > comment.top + 0.5)
        out.push("the penalty over the comment");
      if (advice.bottom > plate.bottom) out.push("Analysis out of its plate");
      if (plate.bottom > innerHeight) out.push("the plate under the edge");
      if (time.left < box.getBoundingClientRect().left) out.push("time cut");
      if (time.right > picture.left) out.push("time over the picture");
      if (Math.abs(lines - Math.round(lines)) > 0.06)
        out.push(`${lines} lines of the comment`);
      return out;
    });
  for (const comment of [
    "Lost the last pair",
    "Lost the last pair, found it again in the back slot",
    "Lost the last pair, found it again in the back slot, then a slow OLL. ".repeat(
      4,
    ),
  ]) {
    await field.fill(comment);
    // Open, it has the plate to itself.
    const penalty = page.locator('dialog [data-action="penalty-dnf"]');
    await expect(penalty).toBeHidden();
    await field.press("Enter");
    await expect(penalty).toBeVisible();
    await expect.poll(laid).toEqual([]);
  }
  await expect(
    page.locator('[data-part="solve-window-comment"]'),
  ).toHaveAttribute("data-more", "");
  await page.close();
});

stored(
  "a compact desktop keeps the session clear of the rail and of the penalty controls",
  async ({ page }) => {
    for (const width of [700, 760, 900, 1024, 1280]) {
      await page.setViewportSize({ width, height: 560 });
      await page.goto("/?state=session&lang=ru&algorithms=1");
      const nav = page.locator('[data-action="session-switch"]');
      const actions = page.locator('[data-part="last-actions"]');
      await expect(nav).toBeVisible();
      await expect(actions).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const dock = await nav.boundingBox();
      const penalty = await actions.boundingBox();
      if (!dock || !penalty) throw new Error("Missing timer controls");
      expect(dock.x + dock.width, String(width)).toBeLessThanOrEqual(penalty.x);
      expect(dock.x, String(width)).toBeGreaterThanOrEqual(80);
    }
  },
);
