import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

// When a part of the page comes in after its placeholder was on show, React keeps it back
// for the rest of 300 ms, on a timer it sets with a bound function. One it takes back
// again held nothing up, nor did one that ends with nothing to show: the code was still on
// its way (React looks again whenever another file comes in). None may end with a part of
// the page that it kept back.
async function countWaits(page: Page) {
  await page.addInitScript(() => {
    const waits: number[] = [];
    (window as unknown as { waits: number[] }).waits = waits;
    const own = window.setTimeout;
    window.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) =>
      own(
        typeof run === "function" &&
          run.name.startsWith("bound ") &&
          ms !== undefined &&
          ms > 10 &&
          ms <= 300
          ? () => {
              const before = document.body.innerHTML;
              run();
              if (document.body.innerHTML !== before) waits.push(ms);
            }
          : run,
        ms,
        ...rest,
      )) as typeof window.setTimeout;
  });
}

for (const [route, sign] of [
  ["#/competition", "main"],
  ["#/profile", "main"],
  ["#/people", "main"],
  ["#/rooms", "main"],
  ["#/train/paste", "main"],
  ["#/train/pll/learn", "main"],
  ["#/trainers", "main"],
  ["#/trainers/pll/practice/recognise", '[data-part="tr-task"]'],
  ["#/trainers/pll/practice/cube", '[data-phase]:not([data-phase="loading"])'],
  ["#/today", "main"],
  ["#/progress", "main"],
  ["#/settings", "main"],
] as const)
  test(`${route} opens as soon as its code is here`, async ({ page }) => {
    await countWaits(page);
    await page.goto("/");
    await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
    );
    await page.evaluate((to) => {
      location.hash = to;
    }, route);
    await expect(
      page.locator('[data-part="screen-layer"]').locator(sign).first(),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => (window as unknown as { waits: number[] }).waits,
      ),
    ).toEqual([]);
  });

for (const moves of [true, false])
  test(`with everything here a screen begins to come in within 300 ms of the press${moves ? "" : ", with reduced motion"}`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    if (!moves) await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/?state=session&algorithms=1");
    await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
    );
    await page.waitForLoadState("networkidle");
    for (const route of [
      "#/trainers",
      "#/train/pll/learn",
      "#/trainers/pll/practice/recognise",
      "#/progress",
      "#/today",
      "#/settings",
      "#/people",
      "#/competition",
      "#/rooms",
    ]) {
      const times: number[] = [];
      // The first time brings what it needs; the best of the next three is the app's own
      // pace, whatever else the machine is doing.
      for (let turn = 0; turn < 4; turn++) {
        const after = await page.evaluate(async (to) => {
          const start = performance.now();
          location.hash = to;
          for (;;) {
            await new Promise(requestAnimationFrame);
            const now = performance.now() - start;
            const over = document.querySelector('[data-part="screen-layer"]');
            if (
              now > 5000 ||
              (over?.querySelector("main") &&
                over.getBoundingClientRect().left < innerWidth - 1 &&
                getComputedStyle(over).opacity !== "0")
            )
              return now;
          }
        }, route);
        if (turn > 0) times.push(after);
        await page.waitForFunction(() => !document.documentElement.dataset.nav);
        await page.goBack();
        await expect(page.locator('[data-part="screen-layer"]')).toHaveCount(0);
        await page.waitForFunction(() => !document.documentElement.dataset.nav);
      }
      expect(Math.min(...times), route).toBeLessThan(300);
    }
  });

test("a browser that never says it is idle has the screens' code by three seconds after the page opened, not after the history did", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "webkit", "Only WebKit has no word for idle.");
  await page.goto("/?seed=1000&history=heavy");
  const newest = page.locator('[data-part="file"] li[data-newest]');
  await expect(newest).toBeVisible({ timeout: 30_000 });
  // The history answers two and a half seconds late.
  await page.addInitScript(() => {
    const Real = Worker;
    window.Worker = class extends Real {
      postMessage(
        message: unknown,
        options?: StructuredSerializeOptions | Transferable[],
      ) {
        const wait = 2500 - performance.now();
        if (wait <= 0)
          super.postMessage(message, options as StructuredSerializeOptions);
        else
          setTimeout(
            () =>
              super.postMessage(message, options as StructuredSerializeOptions),
            wait,
          );
      }
    } as typeof Worker;
  });
  await page.goto("/");
  await expect(newest).toBeVisible({ timeout: 30_000 });
  const asked = () =>
    page.evaluate(
      () =>
        performance
          .getEntriesByType("resource")
          .find((entry) => /\/assets\/Settings-.*\.js$/.test(entry.name))
          ?.startTime ?? 0,
    );
  await expect.poll(asked, { timeout: 15_000 }).toBeGreaterThan(0);
  // The history cannot be here before 2,500: counted from it, this would be past 5,500.
  expect(await asked()).toBeLessThan(5000);
});

/** The workers' answers can be put off until a moment of the page's clock (`late`). */
async function lateHistory(page: Page) {
  await page.addInitScript(() => {
    const host = window as unknown as { late: number };
    host.late = 0;
    const Real = Worker;
    window.Worker = class extends Real {
      postMessage(
        message: unknown,
        options?: StructuredSerializeOptions | Transferable[],
      ) {
        const send = () =>
          super.postMessage(message, options as StructuredSerializeOptions);
        // All wait for the same moment, so they keep their order.
        const wait = host.late - performance.now();
        if (wait > 0) setTimeout(send, wait);
        else send();
      }
    } as typeof Worker;
  });
}

test("Practice does not slide in empty when the history answers late", async ({
  page,
}) => {
  await lateHistory(page);
  await page.goto("/?seed=1000&history=heavy");
  await expect(page.locator('[data-part="file"] li[data-newest]')).toBeVisible({
    timeout: 30_000,
  });
  const came = await page.evaluate(async () => {
    const seen = { moving: 0, empty: 0 };
    const start = performance.now();
    (window as unknown as { late: number }).late = start + 250;
    location.hash = "#/trainers";
    while (performance.now() - start < 2000) {
      await new Promise(requestAnimationFrame);
      const over = document.querySelector('[data-part="screen-layer"]');
      const left = over?.getBoundingClientRect().left ?? 0;
      if (!over || left < 1 || left > innerWidth - 1) continue;
      seen.moving++;
      const body = [...over.querySelectorAll("main :is(p, h2, svg, canvas)")];
      if (!body.some((each) => !each.closest("header"))) seen.empty++;
    }
    return seen;
  });
  expect(came.moving).toBeGreaterThan(0);
  expect(came.empty).toBe(0);
});

for (const [answer, ms] of [
  ["answers after two seconds", 2000],
  ["does not answer", 60_000],
] as const)
  test(`Practice whose history ${answer} leaves the timer in view until there is something to bring in`, async ({
    page,
  }) => {
    await lateHistory(page);
    await page.goto("/?seed=1000&history=heavy");
    await expect(
      page.locator('[data-part="file"] li[data-newest]'),
    ).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState("networkidle");
    const seen = await page.evaluate(async (ms) => {
      const start = performance.now();
      (window as unknown as { late: number }).late = start + ms;
      location.hash = "#/trainers";
      while (performance.now() - start < 11_000) {
        await new Promise(requestAnimationFrame);
        const over = document.querySelector('[data-part="screen-layer"]');
        if (!over?.querySelector("main")) continue;
        const { left } = over.getBoundingClientRect();
        if (left < innerWidth - 1)
          return {
            after: performance.now() - start,
            whole:
              over.querySelector('[data-part="practice-puzzles"]') !== null,
            said: over.querySelector('[data-part="unloaded"]') !== null,
          };
      }
      return null;
    }, ms);
    if (ms < 8000) {
      // As soon as the history has answered, and with it.
      expect(seen).toMatchObject({ whole: true, said: false });
      expect(seen?.after).toBeGreaterThan(ms - 50);
      expect(seen?.after).toBeLessThan(ms + 500);
    } else {
      // Eight seconds from the press the page says that it did not open.
      expect(seen).toMatchObject({ whole: false, said: true });
      expect(seen?.after).toBeGreaterThan(7900);
      expect(seen?.after).toBeLessThan(9000);
    }
  });

test("an exercise still working out its first task comes in at once, saying so", async ({
  page,
}) => {
  await lateHistory(page);
  await page.goto("/?state=session&algorithms=1#/trainers/exercises");
  await expect(page.locator("a[data-exercise]").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  const seen = await page.evaluate(async () => {
    const start = performance.now();
    // The scramble is worked out in a worker: it answers four seconds late.
    (window as unknown as { late: number }).late = start + 4000;
    location.hash = "#/trainers/cross/practice";
    while (performance.now() - start < 8000) {
      await new Promise(requestAnimationFrame);
      const over = document.querySelector('[data-part="screen-layer"]');
      if (!over?.querySelector('[data-part="train"]')) continue;
      if (over.getBoundingClientRect().left < innerWidth - 1)
        return {
          after: performance.now() - start,
          says: over.querySelector('[data-phase="loading"] > [data-part]')
            ?.textContent,
        };
    }
    return null;
  });
  expect(seen?.says).toMatch(/…$/);
  expect(seen?.after).toBeLessThan(1000);
});
