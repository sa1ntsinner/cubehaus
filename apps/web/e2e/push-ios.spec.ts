import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, tourSeen } from "./helpers";

// A screen opened over another (DESIGN.md section 15a): it slides in opaque and whole, the
// screen under it is never seen through it, beside it at the end, or without its styles.
// Named `-ios` so WebKit runs it too.

let opened: BrowserContext | undefined;
test.afterEach(async () => {
  await opened?.close();
  opened = undefined;
});

type Watched = HTMLElement & { seenInside?: ShadowRoot };
type Hooks = {
  /** Moves are held where they begin, to be looked at frame by frame. */
  holdMoves?: boolean;
  bare: string[];
};

async function phone(
  browser: Browser,
  address: string,
  slowStyles = 0,
  trainers?: Promise<void>,
) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: "block",
  });
  opened = context;
  await tourSeen(context);
  if (trainers)
    await context.route(/\/Trainers-[\w-]+\.js/, async (route) => {
      await trainers;
      await route.continue().catch(() => {});
    });
  if (slowStyles)
    await context.route(/\.css(\?|$)/, async (route) => {
      await new Promise((done) => setTimeout(done, slowStyles));
      await route.continue().catch(() => {});
    });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { value: true });
    const hooks = window as unknown as Hooks;
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init) {
      const root = attach.call(this, init);
      (this as unknown as Watched).seenInside = root;
      return root;
    };
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...given) {
      const move = animate.apply(this, given);
      if (hooks.holdMoves) move.pause();
      return move;
    };
    // Every frame: an icon as wide as the screen, or a link as a browser draws it bare.
    hooks.bare = [];
    const look = () => {
      requestAnimationFrame(look);
      const copy = document.querySelector("still-copy") as Watched | null;
      for (const [where, root] of [
        ["page", document],
        ["copy", copy?.seenInside],
      ] as const) {
        if (!root) continue;
        for (const svg of root.querySelectorAll("svg")) {
          const box = svg.viewBox.baseVal;
          // An icon's grid begins at 0 and is 10 to 24 wide; a cube's picture has its own.
          if (box.x !== 0 || box.y !== 0 || box.width < 10 || box.width > 24)
            continue;
          const { width } = svg.getBoundingClientRect();
          if (width > 64)
            hooks.bare.push(`${where}: icon ${Math.round(width)} px`);
        }
        for (const link of root.querySelectorAll("a[href]"))
          if (
            link.getBoundingClientRect().width > 0 &&
            getComputedStyle(link).textDecorationLine.includes("underline")
          )
            hooks.bare.push(`${where}: link ${link.textContent?.slice(0, 30)}`);
      }
    };
    requestAnimationFrame(look);
  });
  const page = await context.newPage();
  await page.goto(`/?state=session&algorithms=1&lang=en${address}`);
  return page;
}
const bare = (page: Page) =>
  page.evaluate(() => [...new Set((window as unknown as Hooks).bare)]);
const still = (page: Page) =>
  page.waitForFunction(
    () =>
      !document.documentElement.dataset.nav &&
      !document.querySelector("still-copy"),
  );

test("no screen is ever drawn before its styles, however late they come", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const page = await phone(browser, "", 500);
  await expect(action(page, "session-switch")).toBeEnabled({ timeout: 30_000 });
  for (const address of [
    "#/trainers/learn",
    "#/trainers/exercises",
    "#/train/pll/learn",
    "#/trainers/pll/practice/recognise",
    "#/trainers/slow/practice",
    "#/trainers/oll/guide",
    "#/train/paste",
    "#/progress",
    "#/today",
    "#/gear",
    "#/gear/mine",
    "#/competition",
    "#/rooms",
    "#/rooms/practice",
    "#/profile",
    "#/people",
    "#/settings/timer",
    "#/settings/data",
  ]) {
    await page.evaluate((hash) => {
      location.hash = hash;
    }, address);
    await expect(
      page.locator('[data-part="screen-layer"] main').first(),
    ).toBeVisible({ timeout: 30_000 });
    await still(page);
    expect(await bare(page), address).toEqual([]);
  }
});

test("a copy of the screen under is shown with its styles or not at all", async ({
  browser,
}) => {
  const page = await phone(browser, "#/train/pll/learn");
  const row = page.locator('[data-part="train-case-list"] li button').first();
  await expect(row).toBeVisible();
  // An engine that keeps no styles given to a shadow root before it is on the page.
  await page.evaluate(() => {
    const own = Object.getOwnPropertyDescriptor(
      ShadowRoot.prototype,
      "adoptedStyleSheets",
    ) as PropertyDescriptor;
    Object.defineProperty(ShadowRoot.prototype, "adoptedStyleSheets", {
      ...own,
      set(sheets) {
        if (this.isConnected) own.set?.call(this, sheets);
      },
    });
  });
  await row.tap();
  await expect(page.locator("still-copy")).toBeAttached();
  await still(page);
  expect(await bare(page)).toEqual([]);
});

/** Of the pixels in `clip`, how many are the colour the screen under was painted. */
async function ofTheOld(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
) {
  if (clip.width <= 0) return 0;
  const shot = (await page.screenshot({ clip })).toString("base64");
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const pen = canvas.getContext("2d") as CanvasRenderingContext2D;
    pen.drawImage(image, 0, 0);
    const { data: all } = pen.getImageData(0, 0, image.width, image.height);
    let found = 0;
    for (let i = 0; i < all.length; i += 4)
      if (
        (all[i] ?? 0) > 150 &&
        (all[i + 1] ?? 0) < 90 &&
        (all[i + 2] ?? 0) > 150
      )
        found++;
    return found;
  }, shot);
}

for (const way of ["in", "back"] as const)
  test(`${way === "in" ? "a screen slides in" : "a screen goes back"} whole: nothing of the one under it shows through it, nor beside it at the end`, async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const page = await phone(browser, "#/train/pll/learn");
    const row = page.locator('[data-part="train-case-list"] li button').first();
    await expect(row).toBeVisible();
    const hold = (on: boolean) =>
      page.evaluate((on) => {
        (window as unknown as Hooks).holdMoves = on;
      }, on);
    if (way === "back") {
      await row.tap();
      await expect(page.locator("main a[data-back]:visible")).toHaveText("PLL");
      await still(page);
    }
    await hold(true);
    if (way === "in") await row.tap();
    else await page.locator("main a[data-back]:visible").tap();
    const over = page.locator('[data-part="screen-layer"]');
    await page.waitForFunction(() =>
      document
        .querySelector('[data-part="screen-layer"]')
        ?.getAnimations()
        .some((move) => move.playState === "paused"),
    );
    // The screen under, painted: whatever of it is seen is seen in this colour.
    await page.evaluate(() => {
      const copy = document.querySelector("still-copy") as Watched;
      copy.style.background = "rgb(255, 0, 255)";
      const paint = document.createElement("style");
      paint.textContent =
        "* { background: rgb(255, 0, 255) !important; color: rgb(255, 0, 255) !important }";
      copy.seenInside?.append(paint);
    });
    const length = await over.evaluate(
      (each) =>
        each.getAnimations()[0]?.effect?.getComputedTiming().duration as number,
    );
    const steps = way === "in" ? [0.1, 0.3, 0.5, 0.7, 0.9] : [0.1, 0.3, 0.5];
    for (const step of steps) {
      await page.evaluate((at) => {
        for (const move of document.getAnimations()) move.currentTime = at;
      }, length * step);
      const x = await over.evaluate((each) => each.getBoundingClientRect().x);
      const inside = Math.max(0, Math.ceil(x));
      expect(
        await ofTheOld(page, {
          x: inside,
          y: 0,
          width: 390 - inside,
          height: 844,
        }),
        `through it at ${step}`,
      ).toBe(0);
      const beside = await ofTheOld(page, {
        x: 0,
        y: 0,
        width: inside,
        height: 844,
      });
      if (x > 12) expect(beside, `under it at ${step}`).toBeGreaterThan(0);
      if (x <= 8) expect(beside, `a strip at ${step}`).toBe(0);
    }
    await hold(false);
    await page.evaluate(() => {
      for (const move of document.getAnimations()) move.finish();
    });
    await still(page);
    expect(await ofTheOld(page, { x: 0, y: 0, width: 390, height: 844 })).toBe(
      0,
    );
  });

test("a screen that waits for its code leaves the one under it whole", async ({
  browser,
}) => {
  // Practice can prefetch the exercises while it slides in. Hold that request too.
  let release!: () => void;
  const trainers = new Promise<void>((resolve) => {
    release = resolve;
  });
  const page = await phone(browser, "#/trainers/exercises", 0, trainers);
  await expect(page.locator("main a").first()).toBeVisible();
  await expect(
    page.locator('[data-part="screen-layer"] main a').first(),
  ).toBeVisible();
  await still(page);
  await page.route(/\.js(\?|$)/, async (route) => {
    await new Promise((done) => setTimeout(done, 400));
    await route.continue().catch(() => {});
  });
  await page.evaluate(() => {
    const seen = { before: [] as number[], out: [] as number[] };
    Object.assign(window, { seen });
    const look = () => {
      requestAnimationFrame(look);
      const over = document.querySelector('[data-part="screen-layer"]');
      if (!over) return;
      const { x } = over.getBoundingClientRect();
      // Until its code is here the one it was opened from is the page itself.
      if (!over.querySelector('[data-part="train"]')) seen.before.push(x);
      else if (
        document.documentElement.dataset.nav === "forward" &&
        over.getAnimations().length === 0
      )
        seen.out.push(x);
    };
    look();
  });
  await page.locator('main a[href*="/xcross/"]:visible').first().tap();
  setTimeout(release, 400);
  await expect(page).toHaveURL(/cross/);
  await expect(page.locator('[data-part="train"]')).toBeInViewport();
  await still(page);
  const seen = await page.evaluate(
    () =>
      (window as unknown as { seen: { before: number[]; out: number[] } }).seen,
  );
  expect(seen.before.length).toBeGreaterThan(10);
  for (const x of seen.before) expect(x).toBe(0);
  // Its ground begins 8 px before its edge.
  for (const x of seen.out) expect(x).toBeGreaterThanOrEqual(398);
});

for (const mobile of [true, false])
  for (const delay of [0, 300, 2000])
    test(`cold addresses always have a screen on ${mobile ? "phone" : "desktop"} with ${delay} ms of delay`, async ({
      browser,
    }) => {
      test.setTimeout(90000);
      for (const [hash, file, body] of [
        ["#/trainers", "learn", 'main[data-part="practice"][data-for]'],
        ["#/progress", "Progress", 'main[data-part="progress"]'],
        ["#/settings", "Settings", 'main[data-part="settings"]'],
        [
          "#/train/pll/learn/c/pll-03210132",
          "learn",
          '[data-part="train-case"]',
        ],
        [
          "#/trainers/xcross/practice",
          "Trainers",
          '[data-trainer="xcross"]:not([data-phase="loading"])',
        ],
      ] as const) {
        const context = await browser.newContext({
          viewport: mobile
            ? { width: 390, height: 844 }
            : { width: 1280, height: 800 },
          hasTouch: mobile,
          isMobile: mobile,
          serviceWorkers: "block",
        });
        opened = context;
        await tourSeen(context);
        let asked = false;
        await context.route(
          new RegExp(`/${file}-[\\w-]+\\.js(?:\\?|$)`),
          async (route) => {
            asked = true;
            await new Promise((done) => setTimeout(done, delay));
            await route.continue().catch(() => {});
          },
        );
        const page = await context.newPage();
        await page.addInitScript(
          ({ body, hash }) => {
            const frames = { empty: 0, liveTimer: 0, seen: 0 };
            Object.assign(window, { framesSeen: frames });
            const drawn = (el: Element | null) => {
              if (!el) return false;
              const box = el.getBoundingClientRect();
              if (
                !box.width ||
                !box.height ||
                box.right <= 0 ||
                box.left >= innerWidth ||
                box.bottom <= 0 ||
                box.top >= innerHeight
              )
                return false;
              for (
                let part: Element | null = el;
                part;
                part = part.parentElement
              ) {
                const style = getComputedStyle(part);
                if (
                  style.visibility === "hidden" ||
                  style.opacity === "0" ||
                  style.display === "none"
                )
                  return false;
              }
              return true;
            };
            const look = () => {
              requestAnimationFrame(look);
              const timer = document.querySelector('[data-part="timer-layer"]');
              if (!timer) return;
              frames.seen++;
              if (!timer.hasAttribute("inert")) frames.liveTimer++;
              const over = document.querySelector('[data-part="screen-layer"]');
              const content = over?.querySelector(body);
              const arrived =
                content &&
                drawn(content) &&
                [
                  ...content.querySelectorAll("button,a,output,p,li,svg,h2"),
                ].some((el) => !el.closest("header,[data-back]") && drawn(el));
              // X-cross can already be drawn with its preparation line while
              // the worker makes the first scramble. A header alone is empty.
              const line =
                hash === "#/trainers/xcross/practice" &&
                over?.querySelector(
                  'main [data-trainer="xcross"][data-phase="loading"] > [data-part="tr-note"]:not([data-late])',
                );
              const preparing =
                line &&
                location.hash === hash &&
                line.textContent === "Preparing a scramble…" &&
                drawn(over?.querySelector("main h1") ?? null) &&
                drawn(line);
              if (
                !arrived &&
                !preparing &&
                (!drawn(timer.querySelector('output[data-part="time"]')) ||
                  (drawn(over) &&
                    over &&
                    over.getBoundingClientRect().left <= 0 &&
                    getComputedStyle(over).backgroundColor !==
                      "rgba(0, 0, 0, 0)"))
              )
                frames.empty++;
            };
            requestAnimationFrame(look);
          },
          { body, hash },
        );
        await page.goto(`/?state=session&algorithms=1&lang=en${hash}`);
        const over = page.locator('[data-part="screen-layer"]');
        await expect(over.locator(body)).toBeInViewport({ timeout: 15000 });
        await still(page);
        await expect(page.locator('[data-part="timer-layer"]')).toBeHidden();
        await expect(page.getByRole("main")).toHaveCount(1);
        await expect(over.locator("main")).toHaveCount(1);
        expect(await page.evaluate(() => location.hash)).toBe(hash);
        expect(asked, hash).toBe(true);
        const frames = await page.evaluate(
          () =>
            (
              window as unknown as {
                framesSeen: { empty: number; liveTimer: number; seen: number };
              }
            ).framesSeen,
        );
        expect(frames.seen).toBeGreaterThan(0);
        expect.soft(frames.empty, hash).toBe(0);
        expect.soft(frames.liveTimer, hash).toBe(0);
        await context.close();
        opened = undefined;
      }
    });

/** Every colour that part of the page is painted in. */
async function coloursAt(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
): Promise<string[]> {
  const picture = await page.screenshot({ clip });
  return page.evaluate(
    async (bytes) => {
      const image = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      const canvas = new OffscreenCanvas(image.width, image.height);
      const drawing = canvas.getContext("2d");
      if (!drawing) throw new Error("No canvas");
      drawing.drawImage(image, 0, 0);
      const { data } = drawing.getImageData(0, 0, image.width, image.height);
      const colours = new Set<string>();
      for (let i = 0; i < data.length; i += 4)
        colours.add(data.slice(i, i + 3).join());
      return [...colours];
    },
    [...picture],
  );
}

// A page opened by its address showed the timer for a tenth of a second to a second first.
for (const [name, viewport, touch] of [
  ["a phone", { width: 390, height: 844 }, true],
  ["a computer", { width: 1440, height: 900 }, false],
] as const)
  for (const slow of [false, true])
    test(`a page opened by its address on ${name} stands on its own ground until it is ready${slow ? ", on a slow processor too" : ""}`, async ({
      browser,
      browserName,
    }) => {
      test.skip(slow && browserName !== "chromium", "Only Chromium is slowed");
      test.setTimeout(90_000);
      for (const [hash, file] of [
        ["#/trainers", "learn"],
        ["#/train/pll/learn", "learn"],
        ["#/trainers/pll/practice/cube", "Trainers"],
        ["#/progress", "Progress"],
        ["#/settings", "Settings"],
      ] as const)
        await test.step(hash, async () => {
          const context = await browser.newContext({
            viewport,
            hasTouch: touch,
            serviceWorkers: "block",
            colorScheme: "dark",
          });
          opened = context;
          await tourSeen(context);
          let release = () => {};
          const held = new Promise<void>((done) => {
            release = done;
          });
          await context.route(
            new RegExp(`/${file}-[\\w-]+\\.js(?:\\?|$)`),
            async (route) => {
              await held;
              await route.continue().catch(() => {});
            },
          );
          const page = await context.newPage();
          if (slow) {
            const cdp = await context.newCDPSession(page);
            await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
          }
          await page.addInitScript(() => {
            const seen = { frames: 0, timer: 0 };
            Object.assign(window, { ground: seen });
            const look = () => {
              requestAnimationFrame(look);
              const timer = document.querySelector('[data-part="timer-layer"]');
              if (!timer?.checkVisibility({ visibilityProperty: true })) return;
              seen.frames++;
              const cover = timer.querySelector("[data-ground]");
              if (!cover || getComputedStyle(cover).opacity !== "1")
                seen.timer++;
            };
            requestAnimationFrame(look);
          });
          await page.goto(`/?state=session&lang=en&theme=dark${hash}`);
          const layer = page.locator('[data-part="timer-layer"]');
          await expect(layer).toHaveAttribute("inert");
          await page.waitForTimeout(300);
          // What is painted beside the rail and over the bar is the ground alone.
          const left = touch ? 0 : 80;
          const clip = {
            x: left,
            y: 0,
            width: viewport.width - left,
            height: viewport.height - (touch ? 70 : 0),
          };
          expect(await coloursAt(page, clip)).toEqual(["0,0,0"]);
          const places = page.locator(
            touch ? '[data-part="bar"]' : '[data-part="rail"]',
          );
          // An exercise has a phone's foot to itself.
          if (!touch || !hash.includes("/practice"))
            await expect(places).toBeVisible();
          release();
          await expect(
            page.locator('[data-part="screen-layer"] main h1').first(),
          ).toBeVisible();
          await expect(layer).toBeHidden();
          const seen = await page.evaluate(
            () =>
              (
                window as unknown as {
                  ground: { frames: number; timer: number };
                }
              ).ground,
          );
          expect(seen.frames).toBeGreaterThan(0);
          expect(seen.timer).toBe(0);
          await context.close();
          opened = undefined;
        });
    });
