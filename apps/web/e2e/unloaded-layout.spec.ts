import { readFile } from "node:fs/promises";
import type { BrowserContext, Page, Route } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, keyboardSolve, sessionButton } from "./helpers";

// A screen whose code does not come (screens/Unloaded.tsx), one file at a time. Named to
// end in `layout.spec.ts`, so WebKit runs it too (playwright.config.ts).

const body = (page: Page) => page.locator('[data-part="unloaded"]');
const again = (page: Page) => action(page, "unloaded-again");

/** Files of the build that do not arrive until `back` is called. */
async function lose(page: Page, files: RegExp) {
  const lost: string[] = [];
  const drop = (route: Route) => {
    lost.push(route.request().url());
    return route.abort("internetdisconnected");
  };
  await page.route(files, drop);
  return { lost, back: () => page.unroute(files, drop) };
}
const go = (page: Page, to: string) =>
  page.evaluate((hash) => {
    location.hash = hash;
  }, to);

/**
 * No network from here on, with nothing else on its way: Safari refuses for the whole visit
 * a file that needs one cut off half way, and only the page loaded anew helps then.
 */
async function offline(page: Page, context: BrowserContext) {
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
}

const url = "/?state=history&algorithms=1&lang=en";
for (const [route, file, part] of [
  ["#/trainers", /\/assets\/learn-[^/]+\.js$/, "practice"],
  ["#/trainers/pll/practice", /\/assets\/Trainers-[^/]+\.js$/, "train"],
  ["#/progress", /\/assets\/Progress-[^/]+\.js$/, "progress"],
  ["#/settings", /\/assets\/Settings-[^/]+\.js$/, "settings"],
] as const)
  test(`${route} says that it did not open, and opens when tried again`, async ({
    page,
  }) => {
    const { lost, back } = await lose(page, file);
    await page.goto(url);
    await expect(sessionButton(page)).toBeEnabled();
    await go(page, route);
    await expect(body(page).getByRole("alert")).toHaveText(
      "Could not open this. Check the connection.",
    );
    expect(lost.length).toBeGreaterThan(0);
    // The way back leads to the timer, which still works.
    await action(page, "unloaded-close").click();
    await expect(body(page)).toHaveCount(0);
    await expect(page.locator("main[data-timer-surface]")).toBeVisible();
    await expect(sessionButton(page)).toBeEnabled();
    await go(page, route);
    await expect(again(page)).toBeVisible();
    await back();
    await again(page).click();
    await expect(body(page)).toHaveCount(0);
    await expect(page.locator(`main[data-part="${part}"]`)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${route}`));
  });

test("a screen left before its failure was known opens the next time, once its code has come", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", ({ message }) => errors.push(message));
  let held: Route | undefined;
  const files = /\/assets\/Settings-[^/]+\.js$/;
  await page.route(files, (route) => {
    held = route;
  });
  await page.goto(url);
  await expect(sessionButton(page)).toBeEnabled();
  await go(page, "#/settings");
  await expect.poll(() => held !== undefined).toBe(true);
  await go(page, "#/");
  const failed = page.waitForEvent("requestfailed");
  await held?.abort("internetdisconnected");
  await failed;
  await page.unroute(files);
  // Pointed at, its code is fetched again; opened, the old failure is not shown for it.
  const came = page.waitForResponse(files);
  await page.locator('[data-action="settings"]:visible').first().hover();
  await (await came).finished();
  // A frame for the module to run: the failure must not be met first.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => setTimeout(done))),
  );
  await page.evaluate(() => {
    const seen = window as unknown as { refused?: boolean };
    new MutationObserver(() => {
      if (document.querySelector('[data-part="unloaded"]')) seen.refused = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await go(page, "#/settings");
  await expect(page.locator('main[data-part="settings"]')).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { refused?: boolean }).refused ?? false,
    ),
  ).toBe(false);
  expect(errors).toEqual([]);
});

test("without a network a screen says so, and opens by itself when the network is back", async ({
  page,
  context,
}) => {
  const { back } = await lose(page, /\/assets\/learn-[^/]+\.js$/);
  await page.goto(url);
  await expect(sessionButton(page)).toBeEnabled();
  await page.evaluate(() => {
    document.documentElement.dataset.same = "";
  });
  await context.setOffline(true);
  await go(page, "#/trainers");
  // Tried in vain, and once more: it stays, and the page with it.
  for (let i = 0; i < 2; i++) {
    await again(page).click();
    await expect(body(page)).toBeVisible();
  }
  await back();
  await context.setOffline(false);
  await expect(body(page)).toHaveCount(0);
  await expect(page.locator('main[data-part="practice"]')).toBeVisible();
  await expect(page.locator("html[data-same]")).toHaveCount(1);
});

for (const [at, file, part, home] of [
  ["#/settings", /\/assets\/Settings-[^/]+\.js$/, "settings", url],
  ["#/progress", /\/assets\/Progress-[^/]+\.js$/, "progress", url],
  // A phone beside the timer: the whole page is this one.
  ["", /\/assets\/PadScreen-[^/]+\.js$/, "phone-pad", "/pad?lang=en"],
] as const)
  test(`the network back, the message stays until ${part} is whole`, async ({
    page,
    context,
  }) => {
    const { back } = await lose(page, file);
    await page.goto(home);
    if (at) {
      await expect(sessionButton(page)).toBeEnabled();
      await go(page, at);
    }
    await expect(body(page)).toBeVisible();
    await offline(page, context);
    await back();
    let held: Route | undefined;
    await page.route(file, (route) => {
      held = route;
    });
    // In every frame from here on the message or the screen is there to be seen.
    await page.evaluate((name) => {
      const seen = window as unknown as { empty: number; frames: number };
      seen.empty = 0;
      seen.frames = 0;
      const look = () => {
        seen.frames++;
        const there = document.querySelectorAll(
          `main[data-part="unloaded"], main[data-part="${name}"] :is(p, button, input, svg)`,
        );
        if (![...there].some((each) => each.checkVisibility())) seen.empty++;
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    }, part);
    const frames = () =>
      page.evaluate(() => (window as unknown as { frames: number }).frames);
    await context.setOffline(false);
    await expect.poll(() => held !== undefined).toBe(true);
    const asked = await frames();
    await expect.poll(frames).toBeGreaterThan(asked + 20);
    await expect(body(page)).toBeVisible();
    await held?.continue();
    await expect(body(page)).toHaveCount(0);
    await expect(page.locator(`main[data-part="${part}"]`)).toBeVisible();
    expect(
      await page.evaluate(() => (window as unknown as { empty: number }).empty),
    ).toBe(0);
  });

test("asked for again just before the network is back, it still opens by itself", async ({
  page,
  context,
}) => {
  const files = /\/assets\/Settings-[^/]+\.js$/;
  const { back } = await lose(page, files);
  await page.goto(url);
  await expect(sessionButton(page)).toBeEnabled();
  await go(page, "#/settings");
  await expect(body(page)).toBeVisible();
  await offline(page, context);
  await back();
  let held: Route | undefined;
  // The first is held; what is asked for after it comes.
  await page.route(files, (route) => {
    if (held) return route.continue();
    held = route;
  });
  await again(page).click();
  await expect.poll(() => held !== undefined).toBe(true);
  // Back while that one is on its way, which then fails after all.
  await page.evaluate(() => {
    window.addEventListener("online", () => {
      document.documentElement.dataset.online = "";
    });
  });
  await context.setOffline(false);
  await expect(page.locator("html[data-online]")).toHaveCount(1);
  await held?.abort("internetdisconnected");
  await expect(page.locator('main[data-part="settings"]')).toBeVisible();
  await expect(body(page)).toHaveCount(0);
});

for (const [when, at] of [
  ["a first try", url],
  // The message is up, and the file still on its way.
  ["a try given up as too slow", `${url}&test-load=500`],
] as const)
  test(`${when} that fails after the network is back is followed by another`, async ({
    page,
  }) => {
    const files = /\/assets\/Settings-[^/]+\.js$/;
    let held: Route | undefined;
    await page.route(files, (route) => {
      if (held) return route.continue();
      held = route;
    });
    await page.goto(at);
    await expect(sessionButton(page)).toBeEnabled();
    await go(page, "#/settings");
    await expect.poll(() => held !== undefined).toBe(true);
    if (at !== url) await expect(body(page)).toBeVisible();
    // The word alone: a network really gone would cut off whatever else is on its way.
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await held?.abort("internetdisconnected");
    await expect(page.locator('main[data-part="settings"]')).toBeVisible();
    await expect(body(page)).toHaveCount(0);
  });

for (const lang of ["en", "ru"])
  test(`on the smallest phone in ${lang} it fits, with its button under the words`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await lose(page, /\/assets\/learn-[^/]+\.js$/);
    await page.goto(`/?state=history&algorithms=1&lang=${lang}#/trainers`);
    // Slid in all the way: nothing of the timer is left at its edge.
    await expect.poll(async () => (await body(page).boundingBox())?.x).toBe(0);
    const words = await body(page).getByRole("alert").boundingBox();
    const button = await again(page).boundingBox();
    if (!words || !button) throw new Error("not drawn");
    expect(words.x).toBeGreaterThanOrEqual(16);
    expect(words.x + words.width).toBeLessThanOrEqual(304);
    expect(button.y).toBeGreaterThan(words.y + words.height);
    expect(button.y + button.height).toBeLessThanOrEqual(568);
    expect(button.height).toBeGreaterThanOrEqual(44);
  });

test("the app itself broken says so, and its solves can still be saved", async ({
  page,
}) => {
  await page.goto("/?lang=en");
  await expect(sessionButton(page)).toBeEnabled();
  await keyboardSolve(page);
  await expect(
    page.locator('[data-part="solves"] [data-solve-id]'),
  ).toHaveCount(1);
  // From here on whatever is drawn throws.
  await page.evaluate(() => {
    window.matchMedia = () => {
      throw new Error("broken on purpose");
    };
    location.hash = "#/settings";
  });
  await expect(body(page).getByRole("alert")).toHaveText(
    "cubehaus has stopped. Reload to go on.",
  );
  // One the device had no room for yet: it stands in the browser, not in the history.
  await page.evaluate(() =>
    localStorage.setItem(
      "cubehaus.pending.waiting-1",
      JSON.stringify({
        id: "waiting-1",
        sessionId: "",
        event: "333",
        timeMs: 9990,
        plus2: 0,
        dnf: false,
        scramble: "R U F",
        startedAt: Date.now(),
        inspectionMs: null,
        comment: null,
        input: "keyboard",
      }),
    ),
  );
  const coming = page.waitForEvent("download");
  await action(page, "broken-copy").click();
  const file = await (await coming).path();
  const { tables } = JSON.parse(await readFile(file, "utf8"));
  expect(tables.solve).toHaveLength(2);
  expect(tables.solve).toContainEqual(
    expect.objectContaining({ id: "waiting-1", time_ms: 9990 }),
  );
  await action(page, "broken-reload").click();
  await expect(sessionButton(page)).toBeEnabled({ timeout: 15_000 });
  await expect(
    page.locator('[data-part="solves"] [data-solve-id]'),
  ).toHaveCount(2);
});

test("the app broken in a second tab saves the solves that the first one holds", async ({
  context,
  page,
}) => {
  await page.goto("/?lang=en");
  await expect(sessionButton(page)).toBeEnabled();
  await keyboardSolve(page);
  const second = await context.newPage();
  await second.goto("/?lang=en");
  await expect(
    second.locator('[data-part="solves"] [data-solve-id]'),
  ).toHaveCount(1, { timeout: 15_000 });
  await second.evaluate(() => {
    window.matchMedia = () => {
      throw new Error("broken on purpose");
    };
    location.hash = "#/settings";
  });
  const coming = second.waitForEvent("download");
  await action(second, "broken-copy").click();
  const file = await (await coming).path();
  expect(JSON.parse(await readFile(file, "utf8")).tables.solve).toHaveLength(1);
});

// The file is read ahead as the pointer comes to a place's name. Refused then, the opening
// was replaced by another without end: a thousand requests a second, and the button held.
test("a place whose file was read ahead in vain asks for it once as it opens, not without end", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { lost } = await lose(page, /\/assets\/Settings-[^/]+\.js$/);
  await page.goto(url);
  await expect(sessionButton(page)).toBeEnabled();
  // What the page reads ahead by itself once it is at rest has been refused too.
  await page.waitForTimeout(1500);
  for (let round = 1; round <= 3; round++) {
    const ahead = lost.length;
    await page.locator('nav a[href="#/settings"]:visible').first().hover();
    await expect.poll(() => lost.length).toBeGreaterThan(ahead);
    await page.waitForTimeout(100);
    const before = lost.length;
    await go(page, "#/settings");
    await expect(again(page)).toBeVisible();
    await page.waitForTimeout(500);
    expect(lost.length, `round ${round}`).toBeGreaterThan(before);
    expect(lost.length - before, `round ${round}`).toBeLessThanOrEqual(2);
    await page.mouse.move(640, 400);
    await action(page, "unloaded-close").click();
    await expect(body(page)).toHaveCount(0);
  }
});

test("tried again in vain the page is loaded anew, but not over a solve that is not saved", async ({
  page,
}) => {
  await lose(page, /\/assets\/Settings-[^/]+\.js$/);
  await page.goto(url);
  await expect(sessionButton(page)).toBeEnabled();
  await page.evaluate(() => {
    document.documentElement.dataset.same = "";
    document.documentElement.toggleAttribute("data-protect-reload", true);
  });
  await go(page, "#/settings");
  const lost = () => page.waitForEvent("requestfailed");
  for (let i = 0; i < 3; i++) {
    await expect(again(page)).toBeVisible();
    const failed = lost();
    await again(page).click();
    await failed;
  }
  await expect(page.locator("html[data-same]")).toHaveCount(1);
  await page.evaluate(() =>
    document.documentElement.removeAttribute("data-protect-reload"),
  );
  await again(page).click();
  await expect(page.locator("html[data-same]")).toHaveCount(0);
});
