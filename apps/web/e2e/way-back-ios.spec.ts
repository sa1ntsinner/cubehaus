import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, tourSeen } from "./helpers";

// The way back (DESIGN.md section 17c, *The way back*): it leads to the screen the person
// came from, whatever opened it; held, it lists the levels above; and the screen it leads
// to is drawn in every frame of the move. Named `-ios` so WebKit runs it too.

const url = "/?state=session&algorithms=1&lang=en";

let opened: BrowserContext | undefined;
test.afterEach(async () => {
  await opened?.close();
  opened = undefined;
});

async function phone(browser: Browser, address = "") {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  opened = context;
  await tourSeen(context);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { value: true });
    // The still copy is closed to the page: only this watch keeps a way into it.
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init) {
      const root = attach.call(this, init);
      (this as unknown as { seenInside: ShadowRoot }).seenInside = root;
      return root;
    };
  });
  const page = await context.newPage();
  await page.goto(url + address);
  if (!address) await expect(action(page, "session-switch")).toBeEnabled();
  return page;
}

/** What leads out of the screen in view: its way back, or on a place's first screen the
 * timer in the row at the foot, which has no second way beside it. The row is there before
 * a screen is: the screen has to have come with its title. */
const back = (page: Page) =>
  page.locator(
    '[data-part="screen-layer"] main a[data-back]:visible, html:has([data-part="screen-layer"] main h1):not(:has([data-part="screen-layer"] main a[data-back])) [data-part="bar"] [data-place="timer"]:visible',
  );
const still = (page: Page) =>
  page.waitForFunction(
    () =>
      !document.documentElement.dataset.nav &&
      // A screen can already have its header while waiting offscreen for its body.
      !document.querySelector('[data-part="screen-layer"][data-moving]') &&
      !document.querySelector("still-copy"),
  );
const onTimer = async (page: Page) => {
  await expect(page.locator('[data-part="screen-layer"]')).toHaveCount(0);
  await still(page);
};
const entries = (page: Page) => page.evaluate(() => history.length);

const ENTRIES = ["trainers", "progress", "settings"];
for (const entry of ENTRIES)
  test(`${entry}, opened from the timer, goes back to the timer`, async ({
    browser,
  }) => {
    const page = await phone(browser);
    const before = await entries(page);
    await action(page, entry).tap();
    await expect(back(page)).toHaveText("Timer");
    await still(page);
    // One screen, one entry: no screen in between that nobody opened.
    expect(await entries(page)).toBe(before + 1);
    await back(page).tap();
    await onTimer(page);
    // The browser's own buttons walk the same two.
    await page.goForward();
    await expect(back(page)).toHaveText("Timer");
    await page.goBack();
    await onTimer(page);
    await page.goForward();
    await expect(back(page)).toHaveText("Timer");
    await page.keyboard.press("Escape");
    await onTimer(page);
    expect(await entries(page)).toBe(before + 1);
  });

/** Steps down, each a press, and what the way back says at every depth. */
const PATHS: Record<string, [selector: string, says: string][]> = {
  "Practice, a part and a case": [
    ['[data-action="trainers"]', "Timer"],
    ['[data-solve-part="pll"]', "Practice"],
    ['[data-part="train-case-list"] li button[aria-label^="Ga,"]', "PLL"],
  ],
  "Settings and the smart cube": [
    ['[data-action="settings"]', "Timer"],
    ['a[href="#/rooms/practice"]', "Settings"],
  ],
  "Settings and the account": [
    ['[data-action="settings"]', "Timer"],
    ['a[href="#/settings/account"]', "Settings"],
  ],
};
for (const [name, steps] of Object.entries(PATHS))
  test(`one level at a time: ${name}`, async ({ browser }) => {
    const page = await phone(browser);
    const down = async () => {
      for (const [selector, says] of steps) {
        await page.locator(`${selector}:visible`).first().tap();
        await expect(back(page)).toHaveText(says);
        await still(page);
      }
    };
    const up = steps
      .slice(0, -1)
      .map(([, says]) => says)
      .reverse();
    await down();
    for (const says of up) {
      await back(page).tap();
      await expect(back(page)).toHaveText(says);
      await still(page);
    }
    await back(page).tap();
    await onTimer(page);
    await down();
    // A reload in the depths keeps the steps.
    await page.reload();
    await expect(back(page)).toHaveText(steps.at(-1)?.[1] ?? "");
    for (const says of up) {
      await page.goBack();
      await expect(back(page)).toHaveText(says);
    }
    await page.goBack();
    await onTimer(page);
  });

test("a deep screen opened from the timer goes back to the timer", async ({
  browser,
}) => {
  const page = await phone(browser);
  await page.evaluate(() => {
    location.hash = "#/trainers/pll/practice/recognise";
  });
  // Its own, not the row's timer, which is no way back out of a deeper screen.
  await expect(
    page.locator('[data-part="screen-layer"] main a[data-back]:visible'),
  ).toHaveText("Timer");
  await back(page).tap();
  await onTimer(page);
});

test("a screen opened by its address goes up its own levels, then to the timer", async ({
  browser,
}) => {
  const page = await phone(browser, "#/trainers/slow/practice");
  await expect(back(page)).toHaveText("Practice");
  await back(page).tap();
  await expect(page.locator('main[data-part="practice"]')).toBeVisible();
  await expect(back(page)).toHaveText("Timer");
  await back(page).tap();
  await onTimer(page);
});

test("held, the way back lists the levels above, the timer last", async ({
  browser,
}) => {
  const page = await phone(browser);
  for (const [selector] of PATHS["Practice, a part and a case"] ?? []) {
    await page.locator(`${selector}:visible`).first().tap();
    await expect(back(page)).toBeVisible();
    await still(page);
  }
  const levels = page.locator('[data-menu="levels"] [role="menuitem"]');
  const hold = async () => {
    const box = await back(page).boundingBox();
    if (!box) throw new Error("no way back");
    await page.mouse.move(box.x + 24, box.y + 20);
    await page.mouse.down();
    await expect(levels).toHaveText(["PLL", "Practice", "Timer"]);
    await page.mouse.up();
  };
  await hold();
  // Letting go neither chooses nor presses the link under it.
  await expect(levels).toHaveCount(3);
  await expect(back(page)).toHaveText("PLL");
  await page.keyboard.press("Escape");
  await expect(levels).toHaveCount(0);
  await expect(back(page)).toHaveText("PLL");
  await hold();
  await levels.filter({ hasText: "Practice" }).tap();
  await expect(
    page.locator('[data-part="screen-layer"] main[data-part="practice"]'),
  ).toBeVisible();
  await expect(back(page)).toHaveText("Timer");
  await still(page);
  // The browser's Forward still knows what was stepped over.
  await page.goForward();
  await expect(back(page)).toHaveText("Practice");
  await back(page).click({ button: "right" });
  await expect(levels).toHaveText(["Practice", "Timer"]);
  // The mouse's menu takes the keys, and gives them to no screen under it.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await onTimer(page);
});

/**
 * Watches every frame of a move: wherever the screen in view stands off its place, what
 * lies in the strip it leaves; and once it is in place, that it has something on it.
 */
async function bareFrames(
  page: Page,
  move: () => Promise<void>,
  destination: string,
) {
  await page.evaluate((destination) => {
    const seen: { bare: string[]; moving: number; done: boolean } = {
      bare: [],
      moving: 0,
      done: false,
    };
    (window as unknown as { seen: typeof seen }).seen = seen;
    const drawn = (root: Element | null, until: number, expected = false) => {
      if (!root) return 0;
      const style = getComputedStyle(root);
      if (style.visibility === "hidden" || style.opacity === "0") return 0;
      let count = 0;
      const inside =
        (root as unknown as { seenInside?: ShadowRoot }).seenInside ?? root;
      const screen = expected ? inside.querySelector(destination) : inside;
      if (!screen) return 0;
      for (const each of screen.querySelectorAll(
        "button, a, h1, h2, output, svg",
      )) {
        const box = each.getBoundingClientRect();
        if (
          box.width > 0 &&
          box.height > 0 &&
          box.right > 0 &&
          box.left < until &&
          box.bottom > 0 &&
          box.top < innerHeight &&
          getComputedStyle(each).visibility !== "hidden"
        )
          count++;
      }
      return count;
    };
    const look = () => {
      const over = document.querySelector('[data-part="screen-layer"]');
      const under =
        document.querySelector("still-copy") ??
        document.querySelector('[data-part="timer-layer"]');
      const left = over ? over.getBoundingClientRect().left : innerWidth;
      const at = `${Math.round(left)} px`;
      // Back hides the departing layer before history unmounts it. The timer
      // must already fill the frame while that layer has a zero-sized box.
      if (over && !over.getBoundingClientRect().width) {
        if (drawn(under, innerWidth, true) === 0)
          seen.bare.push("after departure");
      } else if (left > 1) {
        seen.moving++;
        if (
          !drawn(under, innerWidth, true) ||
          (left > 60 && !drawn(under, left, true))
        )
          seen.bare.push(`under ${at}`);
      } else if (under?.matches("[front]")) {
        if (!drawn(under, innerWidth, true)) seen.bare.push("front copy");
      } else if (!over?.querySelector("main")) {
        // Not here yet: the timer is still what is seen, through nothing.
        const ground = over && getComputedStyle(over).backgroundColor;
        if (
          drawn(under, innerWidth, true) === 0 ||
          ground !== "rgba(0, 0, 0, 0)"
        )
          seen.bare.push("not here yet");
      } else if (drawn(over, innerWidth) === 0) seen.bare.push("in place");
      if (!seen.done) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, destination);
  await move();
  await still(page);
  return page.evaluate(async () => {
    const { seen } = window as unknown as {
      seen: { bare: string[]; moving: number; done: boolean };
    };
    await new Promise((done) => setTimeout(done, 120));
    seen.done = true;
    return { bare: seen.bare, moved: seen.moving > 3 };
  });
}

test("no frame of a way back is without the screen it leads to", async ({
  browser,
}) => {
  const page = await phone(browser);
  // Each opener identifies the screen we must see again, including in a still copy.
  const screen = (selector: string, says: string) =>
    says === "Timer" ? "main[data-timer-surface]" : `main:has(${selector})`;
  for (const steps of Object.values(PATHS)) {
    for (const [selector, says] of steps) {
      expect(
        await bareFrames(
          page,
          async () => {
            await page.locator(`${selector}:visible`).first().tap();
            await expect(back(page)).toHaveText(says);
          },
          screen(selector, says),
        ),
        `to ${selector}`,
      ).toEqual({ bare: [], moved: true });
    }
    for (const [selector, says] of [...steps].reverse()) {
      expect(
        await bareFrames(
          page,
          async () => {
            await back(page).tap();
            if (says === "Timer") await onTimer(page);
            else await expect(back(page)).not.toHaveText(says);
          },
          screen(selector, says),
        ),
        `back from ${selector}`,
      ).toEqual({ bare: [], moved: true });
    }
  }
});

test("a screen comes in with something on it, not as an empty ground", async ({
  browser,
}) => {
  const page = await phone(browser);
  await action(page, "trainers").tap();
  await expect(back(page)).toHaveText("Timer");
  // Practice can have its header while still offscreen waiting for its list.
  // Start measuring the next slide only after Practice has arrived.
  const layer = page.locator('[data-part="screen-layer"]');
  await expect(layer.locator('main[data-part="practice"]')).toHaveAttribute(
    "data-for",
    /./,
  );
  await expect(layer).not.toHaveAttribute("data-moving", "");
  await still(page);
  for (const route of ["#/trainers/cross/guide", "#/trainers/f2l/practice"]) {
    const came = await page.evaluate(async (hash) => {
      const seen = { moving: 0, empty: 0 };
      location.hash = hash;
      const start = performance.now();
      while (performance.now() - start < 1500) {
        await new Promise(requestAnimationFrame);
        const over = document.querySelector('[data-part="screen-layer"]');
        const left = over?.getBoundingClientRect().left ?? 0;
        // Off to the right it is not seen yet; the screen under it is.
        if (!over || left < 1 || left > innerWidth - 1) continue;
        seen.moving++;
        const body = [...over.querySelectorAll("main :is(p, h2, svg, button)")];
        if (!body.some((each) => !each.closest("header"))) seen.empty++;
      }
      return seen;
    }, route);
    expect(came.moving, route).toBeGreaterThan(3);
    expect(came.empty, route).toBe(0);
    await back(page).tap();
    await expect(back(page)).toHaveText("Timer");
    await still(page);
  }
});

test("the still copy is no second screen: nothing finds it, and it is gone when nothing moves", async ({
  browser,
}) => {
  const page = await phone(browser);
  await action(page, "settings").tap();
  await expect(back(page)).toHaveText("Timer");
  await still(page);
  const watch = (move: () => Promise<unknown>) =>
    page
      .evaluate(() => {
        const seen = { copies: 0, screens: 0, ids: 0, reached: 0, done: false };
        (window as unknown as { twice: typeof seen }).twice = seen;
        const look = () => {
          const copy = document.querySelector("still-copy");
          if (copy) {
            seen.copies++;
            if (copy.shadowRoot || copy.childNodes.length > 0) seen.reached++;
            if (!(copy as HTMLElement).inert) seen.reached++;
            if (copy.getAttribute("aria-hidden") !== "true") seen.reached++;
            if (document.activeElement === copy) seen.reached++;
          }
          seen.screens = Math.max(
            seen.screens,
            document.querySelectorAll('[data-part="screen-layer"] main').length,
            document.querySelectorAll('main[data-part="settings"]').length,
          );
          const ids = [...document.querySelectorAll("[id]")].map(
            ({ id }) => id,
          );
          seen.ids = Math.max(seen.ids, ids.length - new Set(ids).size);
          if (!seen.done) requestAnimationFrame(look);
        };
        look();
      })
      .then(move)
      .then(() => still(page))
      .then(() =>
        page.evaluate(() => {
          const { twice } = window as unknown as {
            twice: {
              copies: number;
              screens: number;
              ids: number;
              reached: number;
              done: boolean;
            };
          };
          twice.done = true;
          return twice;
        }),
      );
  for (const move of [
    async () => {
      await page.locator('a[href="#/settings/timer/device"]').tap();
      await expect(back(page)).toHaveText("Settings");
    },
    async () => {
      await back(page).tap();
      await expect(back(page)).toHaveText("Timer");
    },
  ]) {
    const seen = await watch(move);
    expect(seen.copies).toBeGreaterThan(0);
    expect(seen).toMatchObject({ screens: 1, ids: 0, reached: 0 });
    await page.waitForTimeout(300);
    await expect(page.locator("still-copy")).toHaveCount(0);
  }
});

test("the still copy looks as the screen did: its words' sizes and its cube", async ({
  browser,
}) => {
  const page = await phone(browser, "#/progress");
  await expect(back(page)).toHaveText("Timer");
  // The sheets are read once the page is idle.
  await page.waitForTimeout(800);
  const words = await page.evaluate(async () => {
    const look = (root: ParentNode) =>
      [...root.querySelectorAll("main *")]
        .filter((each) => !each.closest("dialog"))
        .map((each) => {
          const { fontSize, fontWeight, lineHeight } = getComputedStyle(each);
          return `${each.tagName} ${fontSize} ${fontWeight} ${lineHeight}`;
        });
    const screen = document.querySelector('[data-part="screen-layer"]');
    const was = screen ? look(screen) : [];
    location.hash = "#/profile";
    for (;;) {
      await new Promise(requestAnimationFrame);
      const copy = document.querySelector("still-copy") as unknown as {
        seenInside: ShadowRoot;
      } | null;
      if (copy) return { was, is: look(copy.seenInside) };
    }
  });
  expect(words.was.length).toBeGreaterThan(50);
  expect(words.is).toEqual(words.was);
  await still(page);
  await page.goto("about:blank");
  await page.goto(`${url}#/trainers/cross/practice`);
  await expect(page.locator("canvas[data-renderer]").last()).toBeVisible();
  await page.waitForTimeout(500);
  const drawn = await page.evaluate(async () => {
    location.hash = "#/today";
    for (;;) {
      await new Promise(requestAnimationFrame);
      const copy = document.querySelector("still-copy") as unknown as {
        seenInside: ShadowRoot;
      } | null;
      const canvas = copy?.seenInside.querySelector("canvas");
      if (!canvas) continue;
      const { data } = canvas
        .getContext("2d")
        ?.getImageData(0, 0, canvas.width, canvas.height) ?? { data: [] };
      return data.some((value) => value > 0);
    }
  });
  expect(drawn).toBe(true);
});

test("the watch over the frames tells a missing screen from a drawn one", async ({
  browser,
}) => {
  const page = await phone(browser);
  await action(page, "trainers").tap();
  await expect(back(page)).toHaveText("Timer");
  await still(page);
  await page.locator('[data-solve-part="pll"]').tap();
  await expect(back(page)).toHaveText("Practice");
  await still(page);
  await page.locator('[data-part="train-case-list"] li button').first().tap();
  await expect(back(page)).toHaveText("PLL");
  await still(page);
  // The screen under the one that leaves is taken away, as if it had never been drawn.
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("still-copy { visibility: hidden !important; }");
    document.adoptedStyleSheets.push(sheet);
  });
  const { bare } = await bareFrames(
    page,
    async () => {
      await back(page).tap();
      await expect(back(page)).toHaveText("Practice");
    },
    'main:has([data-part="train-case-list"])',
  );
  expect(bare.length).toBeGreaterThan(0);
});

test("a step back returns to the place on the page it left", async ({
  browser,
}) => {
  const page = await phone(browser);
  await action(page, "trainers").tap();
  await expect(back(page)).toHaveText("Timer");
  await still(page);
  await page.locator('[data-solve-part="pll"]').tap();
  await expect(back(page)).toHaveText("Practice");
  await still(page);
  // As high as Safari leaves it with its bars: without the row of a way back the page is
  // shorter, and the whole screen leaves it under 200 px to scroll.
  await page.setViewportSize({ width: 390, height: 664 });
  await page.evaluate(() => window.scrollTo(0, 400));
  const top = () => page.evaluate(() => Math.round(window.scrollY));
  await expect.poll(top).toBeGreaterThan(200);
  const left = await top();
  await page
    .locator('[data-part="train-case-list"] li button[aria-label^="Ga,"]')
    .tap();
  await expect(back(page)).toHaveText("PLL");
  await still(page);
  await back(page).tap();
  await expect(back(page)).toHaveText("Practice");
  await still(page);
  expect(await top()).toBe(left);
});
