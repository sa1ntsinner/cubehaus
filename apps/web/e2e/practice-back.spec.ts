import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, unfold } from "./helpers";

/**
 * Back from a case (DESIGN.md section 17c, *The way back*): one step to the screen the
 * person left, at its place, from every way in there is. On a phone and beside the list.
 */
const at = (state: string, hash = "") =>
  `/?state=${state}&algorithms=1&lang=en&theme=dark${hash}`;
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const caseOpen = (page: Page) => part(page, "train-case").locator("h2");
const scrolled = (page: Page) =>
  page.evaluate(() => Math.round(document.scrollingElement?.scrollTop ?? 0));
const openPractice = async (page: Page, state: string, section = "learn") => {
  await page.goto(at(state));
  await action(page, "trainers").click();
  await expect(part(page, "practice")).toHaveAttribute("data-for", /./);
  await page.locator(`[role="tab"][data-section="${section}"]`).click();
};
/** Nothing moves: the screen has slid in and the copy under it has gone. */
const still = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        // A slide begins some frames after its press, when the next screen is there: a
        // look before that finds nothing moving. So nothing moves for a while on end.
        let quiet = performance.now();
        const look = () => {
          const now = performance.now();
          const moving =
            document.documentElement.dataset.nav !== undefined ||
            document
              .getAnimations()
              .some(
                (each) =>
                  each.playState === "running" &&
                  Number.isFinite(
                    Number(each.effect?.getComputedTiming().endTime),
                  ),
              );
          if (moving) quiet = now;
          if (now - quiet > 250) done();
          else requestAnimationFrame(look);
        };
        look();
      }),
  );
/** Well down a list, and where that is. */
async function down(page: Page, tile: string) {
  await expect(page.locator(tile)).toBeVisible();
  await still(page);
  await page
    .locator(tile)
    .evaluate((each) => each.scrollIntoView({ block: "center" }));
  await expect.poll(() => scrolled(page)).toBeGreaterThan(100);
  // The browser tells of a scroll with the next frame.
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
  return scrolled(page);
}

for (const [where, use] of [
  ["on a phone", { viewport: { width: 390, height: 844 }, hasTouch: true }],
  ["on a desktop", { viewport: { width: 1440, height: 900 } }],
] as const)
  test.describe(where, () => {
    test.use(use);

    test("from a set beside the four parts: the set, then Practice", async ({
      page,
    }) => {
      await openPractice(page, "learn-fast");
      await page.locator('[data-entry="coll"]').click();
      await expect(part(page, "part-title").locator("h1")).toHaveText("COLL");
      await still(page);
      await page.goBack();
      await expect(part(page, "practice-puzzles")).toBeVisible();
      await still(page);
      await page.goBack();
      await expect(part(page, "practice")).toHaveCount(0);
      await expect(page).not.toHaveURL(/#\/tr/);
    });

    test("from a part's page: the list where it was, then Practice, then the timer", async ({
      page,
    }) => {
      await openPractice(page, "learn-fast");
      await page.locator('[data-solve-part="oll"]').click();
      await expect(part(page, "part-title").locator("h1")).toHaveText("OLL");
      const tile = '[data-part="train-cases"] li[data-case-id="oll-20"] button';
      const id = await part(page, "train-cases")
        .locator("li[data-case-id]")
        .nth(45)
        .getAttribute("data-case-id");
      const wanted = tile.replace("oll-20", id as string);
      const left = await down(page, wanted);
      await page.locator(wanted).click();
      await expect(caseOpen(page)).toBeVisible();
      await still(page);
      if (use.viewport.width < 900) {
        await page.goBack();
        await expect(part(page, "train-case")).toHaveCount(0);
        await expect.poll(() => scrolled(page)).toBe(left);
        await still(page);
        expect(await scrolled(page)).toBe(left);
      }
      // Beside the list a case is no screen of its own: Back leaves the page.
      await page.goBack();
      await expect(page).toHaveURL(/#\/trainers(\/learn)?$/);
      await expect(part(page, "practice-puzzles")).toBeVisible();
      await still(page);
      await page.goBack();
      await expect(part(page, "practice")).toHaveCount(0);
    });

    // A case gives the list its place back itself (learn/Part.tsx). Another screen opened
    // from the list does not: this place is feel/page-return.ts's alone.
    test("from a part's page to another screen: the list where it was, and it stays there", async ({
      page,
    }) => {
      await openPractice(page, "learn-fast");
      await page.locator('[data-solve-part="oll"]').click();
      await expect(part(page, "part-title").locator("h1")).toHaveText("OLL");
      const id = await part(page, "train-cases")
        .locator("li[data-case-id]")
        .nth(45)
        .getAttribute("data-case-id");
      const left = await down(page, `li[data-case-id="${id}"] button`);
      await page
        .locator('a[href="#/train/paste"]')
        .first()
        .evaluate((link: HTMLElement) => link.click());
      await expect(page).toHaveURL(/#\/train\/paste/);
      await still(page);
      await page.goBack();
      await expect(part(page, "part-title").locator("h1")).toHaveText("OLL");
      await expect.poll(() => scrolled(page)).toBe(left);
      await still(page);
      expect(await scrolled(page)).toBe(left);
    });

    test("from Find: what was looked for is still there", async ({ page }) => {
      await openPractice(page, "learn-fast");
      await action(page, "practice-find").click();
      const field = part(page, "everything-field");
      await field.fill("sune");
      const found = page.locator('[data-section="cases"] a');
      await expect(found.first()).toBeVisible();
      const names = await found.allTextContents();
      await found.first().click();
      await expect(caseOpen(page)).toBeVisible();
      await still(page);
      await page.goBack();
      await expect(field).toHaveValue("sune");
      await expect(found).toHaveText(names);
      await still(page);
      // Opened anew it asks anew.
      await page.goBack();
      await expect(part(page, "practice-puzzles")).toBeVisible();
      await still(page);
      await action(page, "practice-find").click();
      await expect(field).toHaveValue("");
    });

    test("from Practice through a set of groups: each level back at its place", async ({
      page,
    }) => {
      await openPractice(page, "learn-fast");
      await unfold(page);
      await still(page);
      const set = '[data-part="practice-puzzles"] a[data-set="zbll"]';
      // Its row is near the top: a little of the page is enough to tell its place by.
      await page.evaluate(() => scrollTo(0, 60));
      await page.waitForTimeout(100);
      const find = await scrolled(page);
      await page.locator(set).click();
      await still(page);
      await page.locator('[data-group="pi"] button').click();
      await expect(part(page, "part-title").locator("h1")).toHaveText("Pi");
      const id = await part(page, "train-cases")
        .locator("li[data-case-id]")
        .nth(50)
        .getAttribute("data-case-id");
      const tile = `li[data-case-id="${id}"] button`;
      const left = await down(page, tile);
      await page.locator(tile).click();
      await expect(caseOpen(page)).toBeVisible();
      await still(page);
      if (use.viewport.width < 900) {
        await page.goBack();
        await expect(part(page, "train-case")).toHaveCount(0);
        await expect.poll(() => scrolled(page)).toBe(left);
        await still(page);
        expect(await scrolled(page)).toBe(left);
      }
      await page.goBack();
      await expect(page.locator('[data-group="pi"]')).toBeVisible();
      await still(page);
      await page.goBack();
      await expect(part(page, "practice-puzzles")).toBeVisible();
      await expect.poll(() => scrolled(page)).toBe(find);
      await still(page);
      expect(await scrolled(page)).toBe(find);
    });

    test("a case looked up in a set goes back to the set as it stood", async ({
      page,
    }) => {
      await page.goto(at("learn-pairs"));
      await expect(action(page, "trainers")).toBeVisible();
      await action(page, "trainers").click();
      await action(page, "practice-go").click();
      const progress = part(page, "run-progress");
      await expect(progress).toHaveAttribute("aria-valuenow", "0");
      const yes = async () => {
        if (await action(page, "case-try").isVisible())
          await action(page, "case-try").click();
        await action(page, "case-done").click();
        await page.waitForTimeout(400);
        await action(page, "case-worked").click();
      };
      await yes();
      await expect(progress).toHaveAttribute("aria-valuenow", "1");
      const door = action(page, "run-case");
      const name = await door.textContent();
      await door.click();
      await expect(caseOpen(page)).toContainText(name as string);
      // The word said there holds in the set.
      await part(page, "train-case")
        .locator('[data-action="know"][data-know="learning"]')
        .click();
      await still(page);
      await page.goBack();
      await expect(progress).toHaveAttribute("aria-valuenow", "1");
      await expect(door).toHaveText(name as string);
      await still(page);
      await page.goBack();
      await expect(part(page, "run-progress")).toHaveCount(0);
      await expect(part(page, "practice")).toBeVisible();
    });
  });

test("a set not on the path keeps its place too, and an algorithm chosen on the case's page is the one it asks for", async ({
  page,
}) => {
  await page.goto(at("learn-fast", "#/train/zbll/drill/t"));
  const door = action(page, "run-case");
  await expect(door).toBeVisible();
  const name = await door.textContent();
  const moves = part(page, "play-moves");
  const was = ((await moves.textContent()) ?? "").trim();
  await door.click();
  const other = part(page, "train-case")
    .locator('[data-part="train-alg-list"] [aria-checked="false"]')
    .first();
  await other.click();
  await page.goBack();
  await expect(door).toHaveText(name as string);
  await expect
    .poll(async () => ((await moves.textContent()) ?? "").trim())
    .not.toBe(was);
});

test("an address of an older build opens what it named, one step from where that stands", async ({
  page,
}) => {
  await page.goto(at("learn-ten", "#/train/pll/learn"));
  const id = await part(page, "train-cases")
    .locator("li[data-case-id]")
    .nth(8)
    .getAttribute("data-case-id");
  for (const [old, now, over] of [
    ["#/train", "#/trainers", null],
    ["#/train/an-old-name", "#/trainers", null],
    ["#/train/pll", "#/train/pll/learn", "#/trainers/learn"],
    ["#/train/f2l", "#/train/f2l/learn", "#/trainers/learn"],
    ["#/train/coll", "#/train/coll/learn", "#/trainers/learn"],
    ["#/train/oll/learn", "#/train/oll/learn", "#/trainers/learn"],
    ["#/train/zbll/learn/t", "#/train/zbll/learn/t", "#/train/zbll/learn"],
    ["#/train/zbll/drill/t", "#/train/zbll/drill/t", "#/train/zbll/learn/t"],
    ["#/train/oll/drill", "#/train/oll/drill", "#/trainers/learn"],
    ["#/train/oll/review", "#/train/oll/review", "#/trainers/learn"],
    [`#/train/pll/learn/c/${id}`, null, "#/train/pll/learn"],
    [`#/train/pll/drill/c/${id}`, null, "#/train/pll/learn"],
    [
      "#/trainers/xcross/practice",
      "#/trainers/xcross/practice",
      "#/trainers/exercises",
    ],
    [
      "#/trainers/cross/guide",
      "#/trainers/cross/guide",
      "#/trainers/exercises",
    ],
    ["#/trainers/oll/guide", "#/trainers/oll/guide", "#/trainers/review/oll"],
    ["#/trainers/review/pll", "#/trainers/review/pll", "#/train/pll/learn"],
  ] as const) {
    await page.goto("about:blank");
    await page.goto(at("learn-ten", old));
    const hash = () => page.evaluate(() => location.hash);
    await expect
      .poll(hash, { message: old })
      .toBe(now ?? `#/train/pll/learn/c/${id}`);
    await expect(page.locator("main").last()).toBeVisible();
    if (!now) await expect(caseOpen(page)).toBeVisible();
    if (!over) {
      // Practice itself stands on nothing here.
      await expect(part(page, "practice")).toHaveAttribute("data-for", /./);
      await page.goBack();
      expect(page.url(), `Back from ${old}`).toBe("about:blank");
      continue;
    }
    // The steps under an address opened cold are laid after its first paint; what a Back
    // before that does is the next check's.
    await page.waitForFunction(
      () => (history.state?.cubehausSteps?.length ?? 0) > 0,
    );
    await page.goBack();
    await expect.poll(hash, { message: `Back from ${old}` }).toBe(over);
  }
});

test("Back pressed as soon as a page opened by its address is seen goes one step up, not out of the app", async ({
  page,
}) => {
  await page.goto("about:blank");
  // A slow device: what React leaves for after the first frame comes a second after it.
  await page.addInitScript(() => {
    const post = MessagePort.prototype.postMessage;
    let seen = 0;
    MessagePort.prototype.postMessage = function (...message: unknown[]) {
      if (!seen && document.querySelector("main")) seen = performance.now();
      const send = () => Reflect.apply(post, this, message);
      const left = seen + 1000 - performance.now();
      if (seen && left > 0) setTimeout(send, left);
      else send();
    };
  });
  await page.goto(at("learn-ten", "#/train/pll/learn"));
  await expect(page.locator("main")).toBeVisible();
  await page.goBack();
  await expect
    .poll(() => page.evaluate(() => location.hash || location.href))
    .toBe("#/trainers/learn");
});

test.describe("the first shortcut on return", () => {
  test.use({ hasTouch: true, reducedMotion: "no-preference" });

  for (const [width, height, key, change] of [
    [390, 800, "/"],
    [768, 1024, "/"],
    [390, 800, "4"],
    [390, 800, "/", "marking the case"],
    [768, 1024, "/", "marking the case"],
    [390, 800, "/", "moving 24 cases left"],
    [768, 1024, "/", "moving 24 cases left"],
  ] as const)
    test(`the restored list hears ${key} at ${width} × ${height}${change ? ` after ${change}` : ""}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openPractice(page, "learn-fast");
      await page.locator('[data-solve-part="oll"]').tap();
      const tile = part(page, "train-cases")
        .locator("li[data-case-id] button")
        .nth(45);
      await expect(tile).toBeVisible();
      await still(page);
      await tile.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const top = await scrolled(page);
      await tile.tap();
      await expect(caseOpen(page)).toBeVisible();
      await still(page);
      if (change === "marking the case") {
        await page.keyboard.press("2");
        await expect(
          part(page, "know-choice").locator('[aria-checked="true"]'),
        ).toHaveAttribute("data-know", "learning");
        await still(page);
      } else if (change === "moving 24 cases left") {
        const first = page.url();
        for (let i = 0; i < 24; i++) await page.keyboard.press("ArrowLeft");
        await expect(page).not.toHaveURL(first);
        await still(page);
      }
      const back = page
        .locator('[data-part="screen-layer"] a[data-back]:visible')
        .first();
      if (key === "4") {
        await back.tap();
        await expect(caseOpen(page)).toHaveCount(0);
        await still(page);
      }
      // Send the key in the first restored frame. A round trip to the keyboard
      // can miss the frame where the live list still has a copy over it.
      await page.evaluate(
        ({ key, top }) => {
          // After moving between cases the list centres the last tile, then
          // restores the saved scroll before the next animation frame.
          const watch = top === null ? new MutationObserver(press) : null;
          function press() {
            const layer = document.querySelector<HTMLElement>(
              '[data-part="screen-layer"]',
            );
            const ready =
              key === "/"
                ? layer?.querySelector('[data-part="train-cases"]') &&
                  (top === null || Math.abs(scrollY - top) <= 1)
                : layer?.querySelector('[data-part="practice-puzzles"]');
            if (
              !ready ||
              layer?.inert ||
              document.documentElement.dataset.nav ||
              layer?.querySelector('[data-part="train-case"]')
            ) {
              if (!watch) requestAnimationFrame(press);
              return;
            }
            watch?.disconnect();
            const code = key === "/" ? "Slash" : "Digit4";
            (document.activeElement ?? document.body).dispatchEvent(
              new KeyboardEvent("keydown", {
                key,
                code,
                bubbles: true,
                cancelable: true,
              }),
            );
          }
          if (watch)
            watch.observe(document.documentElement, {
              childList: true,
              attributes: true,
              subtree: true,
            });
          else requestAnimationFrame(press);
        },
        { key, top: change === "moving 24 cases left" ? null : top },
      );
      await back.tap();
      await expect(page).toHaveURL(
        key === "/" ? /#\/trainers\/all/ : /#\/train\/pll/,
      );
    });
});

// Capture before the app's window listener can stop the event. The runner may
// hear about a key after the very cover that protected it has gone.
type BackKey = {
  key: string;
  nav: string | null;
  front: boolean;
  inert: boolean | undefined;
};
type BackWindow = Window & { backKey?: BackKey };

async function recordBackKeys({ page }: { page: Page }) {
  await page.addInitScript(() => {
    window.addEventListener(
      "keydown",
      (event) => {
        (window as BackWindow).backKey = {
          key: event.code === "Backquote" ? event.code : event.key,
          nav: document.documentElement.getAttribute("data-nav"),
          front: !!document.querySelector("still-copy[front]"),
          inert: document.querySelector<HTMLElement>(
            '[data-part="timer-layer"]',
          )?.inert,
        };
      },
      true,
    );
  });
}

async function duringBack(
  page: Page,
  start: () => Promise<void>,
  front = false,
) {
  const edge = await page.evaluateHandle((front) => {
    const ready = new Promise<void>((resolve) => {
      const observer = new MutationObserver(() => {
        if (
          front
            ? document.querySelector("still-copy[front]")
            : document.documentElement.dataset.nav === "back"
        ) {
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(document.documentElement, {
        subtree: true,
        attributeFilter: ["front", "data-nav"],
      });
    });
    return { ready };
  }, front);
  await start();
  await edge.evaluate((edge) => edge.ready);
}

async function pressDuringBack(page: Page, key: string, front = false) {
  await page.keyboard.press(key);
  expect(await page.evaluate(() => (window as BackWindow).backKey)).toEqual({
    key,
    front,
    nav: front ? null : "back",
    inert: true,
  });
}

test.describe("changing destination during Back", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  test.beforeEach(recordBackKeys);
  const back = (page: Page, front = false) =>
    duringBack(
      page,
      () =>
        page.locator('[data-part="screen-layer"] a[data-back]:visible').tap(),
      front,
    );

  const bar = (page: Page, place: string) =>
    page.locator(`[data-part="bar"] a[data-place="${place}"]`);

  async function holdProgress(page: Page) {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/Progress-.*\.js$/, async (route) => {
      await gate;
      await route.continue();
    });
    return release;
  }

  async function openList(page: Page) {
    if (await bar(page, "practice").isVisible())
      await bar(page, "practice").tap();
    else await action(page, "trainers").first().tap();
    // A tap on a screen that is still sliding in is dropped: wait for each.
    const find = action(page, "practice-find");
    await expect(find).toBeVisible();
    await still(page);
    await find.tap();
    await part(page, "everything-field").fill("oll");
    const oll = page.locator('main a[href="#/train/oll/learn"]');
    await expect(oll).toBeVisible();
    await still(page);
    await oll.tap();
    await expect(page).toHaveURL(/#\/train\/oll\/learn$/);
    const tile = part(page, "train-case-list").locator("button").first();
    await expect(tile).toBeVisible();
    await still(page);
    return tile;
  }

  async function leaveFor(page: Page, place: string, during = false) {
    await back(page);
    await bar(page, place).tap();
    if (during) await pressDuringBack(page, "3");
    await expect(page).toHaveURL(new RegExp(`#/${place}(/|$)`));
  }

  function holdTraversal(page: Page) {
    return page.evaluateHandle(() => {
      const go = history.go.bind(history);
      let step: number | undefined;
      history.go = (by) => {
        step = by;
      };
      return () => {
        history.go = go;
        if (step === undefined) throw Error("No Back step to release");
        go(step);
      };
    });
  }

  for (const destination of ["progress", "practice"])
    test(`a stalled step to ${destination} gives the case its keys back`, async ({
      page,
    }) => {
      await page.goto(at("session"));
      const tile = await openList(page);
      await tile.tap();
      await expect(caseOpen(page)).toBeVisible();
      await still(page);
      const source = page.url();
      const release = await holdTraversal(page);
      await back(page);
      await bar(page, destination).tap();
      const cover = page.locator("still-copy[front]");
      await expect(cover).toBeAttached();
      await expect(part(page, "screen-layer")).toHaveAttribute("inert", "");
      await expect(cover).toHaveCount(0, { timeout: 5000 });
      await expect(page).toHaveURL(source);
      await expect(part(page, "screen-layer")).not.toHaveAttribute("inert");
      await page.keyboard.press("2");
      await expect(
        part(page, "train-case").locator(
          '[aria-checked="true"][data-know="learning"]',
        ),
      ).toBeVisible();
      await release.evaluate((go) => go());
      await expect(caseOpen(page)).toHaveCount(0);
      await still(page);
      await expect(page).not.toHaveURL(/#\/progress/);
    });

  test("one Backquote during touch Back goes straight to Timer", async ({
    page,
  }) => {
    await page.goto(at("session"));
    const timer = page.url();
    const tile = await openList(page);
    await tile.tap();
    await expect(caseOpen(page)).toBeVisible();
    await still(page);
    await back(page);
    await pressDuringBack(page, "Backquote");
    await still(page);
    await expect(page).toHaveURL(timer);
    await expect(part(page, "timer-layer")).not.toHaveAttribute("inert");
  });

  for (const delayed of [false, true])
    test(`a plain Back protects a known case ${delayed ? "while history is slow" : "during the slide"}`, async ({
      page,
    }) => {
      await openPractice(page, "learn-fast");
      await page.locator('[data-solve-part="oll"]').tap();
      const tile = part(page, "train-cases")
        .locator("li[data-case-id] button")
        .nth(45);
      await expect(tile).toHaveAttribute("data-know", "known");
      await still(page);
      await tile.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await tile.tap();
      await expect(caseOpen(page)).toBeVisible();
      await still(page);
      const release = delayed ? await holdTraversal(page) : null;
      await back(page, delayed);
      // Keep the browser step pending beyond the 300 ms traversal fallback.
      if (release) await page.waitForTimeout(590);
      await pressDuringBack(page, "2", delayed);
      if (release) await release.evaluate((go) => go());
      await expect(caseOpen(page)).toHaveCount(0);
      await still(page);
      await expect(tile).toHaveAttribute("data-know", "known");
    });

  test("a key on a plain Back cover cannot mark the hidden case", async ({
    page,
  }) => {
    await page.goto(at("session"));
    const tile = await openList(page);
    await expect(tile).toHaveAttribute("data-know", "new");
    await tile.tap();
    await expect(caseOpen(page)).toBeVisible();
    await still(page);
    const release = await holdTraversal(page);
    const heard = await page.evaluateHandle(() => {
      const keys: string[] = [];
      window.addEventListener("keyup", ({ code }) => keys.push(code));
      return keys;
    });
    await back(page, true);
    await pressDuringBack(page, "3", true);
    await release.evaluate((go) => go());
    expect.soft(await heard.jsonValue()).not.toContain("Digit3");
    await expect(part(page, "train-case")).toHaveCount(0);
    await still(page);
    await expect(tile).toHaveAttribute("data-know", "new");
  });

  test("Backspace under the copy cannot take a second history step", async ({
    page,
  }) => {
    await page.goto(at("session"));
    const tile = await openList(page);
    const list = page.url();
    await tile.tap();
    await expect(caseOpen(page)).toBeVisible();
    await still(page);
    const current = page.url();
    const release = await holdTraversal(page);
    await back(page, true);
    await pressDuringBack(page, "Backspace", true);
    await still(page);
    expect.soft(page.url()).toBe(current);
    await release.evaluate((go) => go());
    await expect(caseOpen(page)).toHaveCount(0);
    await still(page);
    await expect(page).toHaveURL(list);
  });

  test("one Escape during Back cancels queued Progress", async ({ page }) => {
    const release = await holdProgress(page);
    const choice = part(page, "train-case").locator(
      '[data-part="know-choice"] [aria-checked="true"]',
    );
    let tile: Locator;
    try {
      await page.goto(at("session"));
      tile = await openList(page);
      await tile.tap();
      await expect(caseOpen(page)).toBeVisible();
      await still(page);
      await page.keyboard.press("3");
      await expect(choice).toHaveAttribute("data-know", "known");
      await back(page);
      await bar(page, "progress").tap();
      expect(await page.locator("html").getAttribute("data-nav")).toBe("back");
      await page.keyboard.press("Escape");
      await page.keyboard.press("2");
      await still(page);
      await expect(page).toHaveURL(/#\/train\/oll\/learn$/);
      await expect(tile).toBeVisible();
    } finally {
      release();
      await page.unrouteAll({ behavior: "wait" });
    }
    await still(page);
    await expect(page).toHaveURL(/#\/train\/oll\/learn$/);
    await expect(page.locator("still-copy[front]")).toHaveCount(0);
    await tile.tap();
    await expect(choice).toHaveAttribute("data-know", "known");
  });

  for (const during of [true, false])
    test(`a key cannot mark a departed case ${during ? "during" : "after"} the slide to Progress`, async ({
      page,
    }) => {
      const release = await holdProgress(page);
      try {
        await page.goto(at("session"));
        const tile = await openList(page);
        await expect(tile).toHaveAttribute("data-know", "new");
        await tile.tap();
        const choice = part(page, "train-case").locator(
          '[data-part="know-choice"] [aria-checked="true"]',
        );
        await expect(choice).toHaveAttribute("data-know", "new");
        await still(page);
        // A case also listens on the window for undo with a modifier.
        const heard = await page.evaluateHandle(() => {
          const keys: string[] = [];
          window.addEventListener("keydown", ({ code }) => keys.push(code));
          return keys;
        });
        await leaveFor(page, "progress", during);
        await expect(page.locator("still-copy[front]")).toBeAttached();
        if (!during) await pressDuringBack(page, "3", true);
        await still(page);
        expect(await choice.getAttribute("data-know")).toBe("new");
        await page.keyboard.press("Control+z");
        expect(await heard.jsonValue()).not.toContain("KeyZ");
        await expect(page).toHaveURL(/#\/progress$/);
      } finally {
        release();
      }
      await expect(part(page, "progress")).toBeVisible();
    });

  for (const replace of [true, false])
    test(`Sizes keeps its parent when ${replace ? "replacing Progress" : "chosen during Back"}`, async ({
      page,
    }) => {
      const release = await holdProgress(page);
      try {
        await page.goto(at("session"));
        await action(page, "settings").first().tap();
        await page.locator("#settings-tab-look").tap();
        await page.locator('main a[href="#/settings/look/sizes"]').tap();
        const sizes = page.locator('[data-size-control="time"]');
        await expect(sizes).toBeVisible();
        await still(page);
        await openList(page);
        await leaveFor(page, replace ? "progress" : "settings");
        if (replace) {
          await expect(page.locator("still-copy[front]")).toBeAttached();
          await bar(page, "settings").tap();
        }
        await expect(sizes).toBeVisible();
        await still(page);
        await page.goBack();
        await expect(page).toHaveURL(/#\/settings\/look$/);
      } finally {
        release();
      }
    });

  test("Progress restores its scroll when chosen during Back", async ({
    page,
  }) => {
    await page.goto(at("session"));
    await action(page, "progress").first().tap();
    await expect(part(page, "progress")).toBeVisible();
    await still(page);
    await page.evaluate(() => scrollTo(0, 300));
    await expect.poll(() => scrolled(page)).toBe(300);
    await openList(page);
    await leaveFor(page, "progress");
    await expect(part(page, "progress")).toBeVisible();
    await expect.poll(() => scrolled(page)).toBe(300);
  });

  for (const destination of ["progress", "timer", "practice"])
    test(`a slow destination keeps Find in view and the departing cases inert until ${destination}`, async ({
      page,
    }) => {
      const release = await holdProgress(page);
      try {
        await page.goto(at("session"));
        const tile = await openList(page);
        await still(page);
        const target = await tile.evaluate((e) => {
          const r = e.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        });
        await leaveFor(page, "progress");
        await expect(page).toHaveURL(/#\/progress$/);
        const cover = page.locator("still-copy[front]");
        await expect(cover).toBeAttached();
        if (destination === "progress") {
          await page.touchscreen.tap(target.x, target.y);
          // The old four-second fallback must not expose the cases either.
          await page.waitForTimeout(5100);
          expect(await cover.count()).toBe(1);
          await page.touchscreen.tap(target.x, target.y);
          await still(page);
          await expect(page).toHaveURL(/#\/progress$/);
        } else {
          await page
            .locator(`[data-part="bar"] a[data-place="${destination}"]`)
            .tap();
          await expect(page.locator("still-copy")).toHaveCount(0);
          await expect(part(page, "train-case-list")).toHaveCount(0);
        }
      } finally {
        release();
      }
      await expect(page.locator("still-copy")).toHaveCount(0);
      await still(page);
      if (destination === "timer")
        await expect(
          page.locator('[data-part="timer-layer"]:not([inert])'),
        ).toBeVisible();
      else {
        await expect(part(page, destination)).toBeVisible();
        await expect(part(page, "screen-layer")).not.toHaveAttribute("inert");
        if (destination === "progress") {
          await part(page, "progress-tabs")
            .locator('[data-section="days"]')
            .tap();
          await expect(page).toHaveURL(/#\/progress\/days$/);
        }
      }
    });
});

for (const [width, height] of [
  [390, 800],
  [768, 1024],
] as const)
  test.describe(`returning to the timer at ${width} × ${height}`, () => {
    test.use({ hasTouch: true, viewport: { width, height } });

    test.beforeEach(recordBackKeys);
    for (const via of ["Escape", "browser Back"])
      for (const key of ["Backspace", "2", "d"])
        test(`${via} keeps the covered solve safe until the slide ends (${key})`, async ({
          page,
        }) => {
          await page.goto(at("learn-fast"));
          const timer = part(page, "timer-layer");
          const newest = timer.locator("li[data-newest]");
          await expect(newest).toHaveAttribute("aria-setsize", "160");
          const penalty = await newest.getAttribute("data-penalty");
          await still(page);
          await action(page, "trainers").first().tap();
          await expect(part(page, "practice-puzzles")).toBeVisible();
          await still(page);
          await duringBack(page, () =>
            via === "Escape"
              ? page.keyboard.press("Escape")
              : page.evaluate(() => history.back()),
          );
          await pressDuringBack(page, key);
          await still(page);
          expect(await newest.getAttribute("aria-setsize")).toBe("160");
          expect(await newest.getAttribute("data-penalty")).toBe(penalty);
          await page.keyboard.press("Backspace");
          await expect(newest).toHaveAttribute("aria-setsize", "159");
        });
  });

// A sheet of an exercise was no level of the history: Back took the whole exercise away.
test("Back closes the sheet in front of an exercise, one at a time, and then leaves it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    "/?state=train-mastery&algorithms=1&lang=en&test-seed=7#/trainers",
  );
  await expect(page.locator('main[data-part="practice"]')).toBeVisible({
    timeout: 15_000,
  });
  const route = "#/trainers/coll/practice";
  await page.evaluate((route) => {
    location.hash = route;
  }, route);
  await expect(part(page, "train-time")).toBeVisible({ timeout: 15_000 });
  const settings = part(page, "tr-setup-panel");
  const hash = () => page.evaluate(() => location.hash);
  const levels = () => page.evaluate(() => history.state?.cubehausWindows ?? 0);
  for (const [name, sheet] of [
    ["tr-cases", page.locator('dialog[data-part="case-picker"]')],
    ["train-results", page.locator('dialog[data-part="train-results"]')],
  ] as const) {
    await action(page, "tr-setup").click();
    await expect(settings).toBeVisible();
    await expect.poll(levels).toBe(1);
    await settings.locator(`[data-action="${name}"]`).click();
    await expect(sheet).toBeVisible();
    await expect.poll(levels, name).toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(300);
    await page.goBack();
    await expect(sheet).toHaveCount(0);
    expect(await hash(), name).toBe(route);
    await page.waitForTimeout(300);
    if (await settings.count()) await page.goBack();
    await expect(settings).toHaveCount(0);
    await expect.poll(levels).toBe(0);
    expect(await hash(), name).toBe(route);
  }
  await page.goBack();
  await expect.poll(hash).toBe("#/trainers");
});
