import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { sessionButton } from "./helpers";

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

// The timer waits on nothing: with every worker (the history, its statistics, the
// scrambles) and the network silent, a start and a stop show on the next frame, and the
// result is the difference of the two keys' own times, however late the page got to them.
type Host = Window & {
  stalled: boolean;
  marks: { type: string; at: number }[];
  frames: number;
  shownAfter: number | null;
};

async function open(page: Page) {
  await page.addInitScript(() => {
    const host = window as unknown as Host;
    host.stalled = false;
    host.marks = [];
    const Real = Worker;
    window.Worker = class extends Real {
      postMessage(
        message: unknown,
        options?: StructuredSerializeOptions | Transferable[],
      ) {
        // Never answered: not late, gone.
        if (host.stalled) return;
        super.postMessage(message, options as StructuredSerializeOptions);
      }
    } as typeof Worker;
    const fetched = window.fetch;
    window.fetch = (...args) =>
      host.stalled ? new Promise<Response>(() => {}) : fetched(...args);
    for (const type of ["keydown", "keyup"])
      addEventListener(
        type,
        (event) => {
          if ((event as KeyboardEvent).code === "Space")
            host.marks.push({ type, at: event.timeStamp });
        },
        true,
      );
  });
  await page.goto("/?seed=1000&history=heavy");
  await expect(page.locator('[data-part="file"] li[data-newest]')).toBeVisible({
    timeout: 30_000,
  });
  await expect(sessionButton(page)).toBeEnabled();
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.waitForTimeout(1500);
}

/** Frames between the next key of this kind and the phase that answers it. */
const frames = (page: Page, type: string, phase: string) =>
  page.evaluate(
    ([type, phase]) => {
      const host = window as unknown as Host;
      host.shownAfter = null;
      addEventListener(
        type as string,
        () => {
          let count = 0;
          const look = () => {
            count++;
            if (document.querySelector(`main[data-phase="${phase}"]`))
              host.shownAfter = count;
            else requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        },
        { capture: true, once: true },
      );
    },
    [type, phase],
  );
const answered = (page: Page) =>
  page
    .waitForFunction(() => (window as unknown as Host).shownAfter)
    .then((handle) => handle.jsonValue());

const between = (page: Page) =>
  page.evaluate(() => {
    const { marks } = window as unknown as Host;
    const stop = marks.findLast(({ type }) => type === "keydown")?.at ?? 0;
    const start =
      marks.findLast(({ type, at }) => type === "keyup" && at < stop)?.at ?? 0;
    return stop - start;
  });

const shown = async (page: Page) =>
  Number(await page.locator('main > output[data-part="time"]').textContent()) *
  1000;

test("with the history, the statistics, the scrambles and the network silent, a solve starts and stops on the next frame", async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    (window as unknown as Host).stalled = true;
  });
  await page.keyboard.down("Space");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "ready");
  await frames(page, "keyup", "running");
  await page.keyboard.up("Space");
  expect(await answered(page)).toBe(1);
  await page.waitForTimeout(700);
  await frames(page, "keydown", "stopped");
  await page.keyboard.down("Space");
  expect(await answered(page)).toBe(1);
  const real = await between(page);
  // Hundredths are cut, not rounded.
  expect(Math.abs((await shown(page)) - real)).toBeLessThanOrEqual(11);
  await page.keyboard.up("Space");
});

test("a page that was busy when the keys came still times them by when they were pressed", async ({
  page,
  browserName,
}) => {
  // Only Chromium can be handed a key with the time it was pressed.
  test.skip(browserName !== "chromium", "needs the key's own time");
  await open(page);
  const browser = await page.context().newCDPSession(page);
  await page.keyboard.down("Space");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(300);
  const busy = page.evaluate(() => {
    const until = performance.now() + 600;
    while (performance.now() < until);
    return performance.now();
  });
  await new Promise((later) => setTimeout(later, 100));
  const key = { code: "Space", key: " ", windowsVirtualKeyCode: 32 };
  const pressing = browser.send("Input.dispatchKeyEvent", {
    ...key,
    type: "rawKeyDown",
    timestamp: Date.now() / 1000,
  });
  const freed = await busy;
  await pressing;
  await expect(page.locator("main")).toHaveAttribute("data-phase", "stopped");
  const { real, pressed } = await page.evaluate(() => {
    const { marks } = window as unknown as Host;
    const stop = marks.findLast(({ type }) => type === "keydown")?.at ?? 0;
    const start =
      marks.findLast(({ type, at }) => type === "keyup" && at < stop)?.at ?? 0;
    return { real: stop - start, pressed: stop };
  });
  // Pressed well before the page could take it.
  expect(pressed).toBeLessThan(freed - 200);
  expect(Math.abs((await shown(page)) - real)).toBeLessThanOrEqual(11);
  await browser.send("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
});
