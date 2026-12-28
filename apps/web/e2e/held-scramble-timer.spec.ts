import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { inspectionOff } from "./helpers";

// → pressed faster than scrambles are made, then a hold at once: the scramble that comes
// during the hold waits, so what is solved is what was on screen and what is saved.

const moves = 'main > [data-part="scramble"] [data-part="scramble-moves"]';
const read = (page: Page) =>
  page.evaluate(
    (at) => document.querySelector(at)?.textContent?.replace(/\s+/g, "") ?? "",
    moves,
  );

/** The timer with every worker's answer `ms` later than it would be, once asked to. */
async function open(page: Page) {
  await page.addInitScript(() => {
    const host = window as unknown as { slower: number };
    host.slower = 0;
    const Real = Worker;
    window.Worker = class extends Real {
      postMessage(
        message: unknown,
        options?: StructuredSerializeOptions | Transferable[],
      ) {
        const send = () =>
          super.postMessage(message, options as StructuredSerializeOptions);
        if (host.slower > 0) setTimeout(send, host.slower);
        else send();
      }
    } as typeof Worker;
  });
  await page.goto("/");
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await inspectionOff(page);
}

/** → five times, then the hold; the scramble on screen as it begins. */
async function hurryAndHold(page: Page) {
  await page.evaluate(() => {
    (window as unknown as { slower: number }).slower = 500;
  });
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await page.evaluate((at) => {
    const host = window as unknown as { held: string; changed: string[] };
    host.changed = [];
    addEventListener(
      "keydown",
      (event: KeyboardEvent) => {
        if (event.code !== "Space" || event.repeat || host.held) return;
        const now = () =>
          document.querySelector(at)?.textContent?.replace(/\s+/g, "") ?? "";
        host.held = now();
        let ran = false;
        const look = () => {
          const phase = document.querySelector("main")?.dataset.phase;
          ran ||= phase === "running";
          if (ran && phase !== "running") return;
          if (now() !== host.held) host.changed.push(`${phase}: ${now()}`);
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      },
      { capture: true },
    );
  }, moves);
  await page.keyboard.down("Space");
  return page.evaluate(() => (window as unknown as { held: string }).held);
}

test("the scramble on screen as a hold begins is the one solved and saved", async ({
  page,
}) => {
  await open(page);
  const held = await hurryAndHold(page);
  expect(held).not.toBe("");
  const timer = page.locator("main");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  // The next scramble is made and comes while the key is down.
  await page.waitForTimeout(1200);
  await page.keyboard.up("Space");
  await expect(timer).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(150);
  await page.keyboard.press("Space");
  await expect(page.locator('[data-part="solve-time"]')).toHaveCount(1);
  expect(
    await page.evaluate(
      () => (window as unknown as { changed: string[] }).changed,
    ),
  ).toEqual([]);
  // The one that came meanwhile is next.
  await expect.poll(() => read(page)).not.toBe(held);
  // What opens stays shut for a moment after a stop.
  await page.waitForTimeout(1100);
  await page
    .locator('main [data-part="solves"] [data-action="solve-show"]')
    .first()
    .press("Enter");
  const saved = page.locator('[data-part="solve-window-scramble"]');
  await expect(saved).toBeVisible();
  expect(((await saved.textContent()) ?? "").replace(/\s+/g, "")).toContain(
    held,
  );
});

test("a hold let go too soon shows the scramble that came during it", async ({
  page,
}) => {
  await open(page);
  const held = await hurryAndHold(page);
  await page.waitForTimeout(1200);
  expect(await read(page)).toBe(held);
  await page.keyboard.press("Escape");
  await page.keyboard.up("Space");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  await expect.poll(() => read(page)).not.toBe(held);
});

/** Two solves with the live scramble after them; storage slow from here on. */
async function slowAfterTwo(page: Page) {
  await open(page);
  const solves = page.locator(
    'main [data-part="solves"] [data-action="solve-show"]',
  );
  const timer = page.locator("main");
  for (let i = 1; i <= 2; i++) {
    const before = await read(page);
    await page.keyboard.down("Space");
    await expect(timer).toHaveAttribute("data-phase", "ready");
    await page.keyboard.up("Space");
    await expect(timer).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(150);
    await page.keyboard.press("Space");
    await expect(solves).toHaveCount(i);
    await expect.poll(() => read(page)).not.toBe(before);
    await expect.poll(() => read(page)).not.toBe("");
    await page.waitForTimeout(1100);
  }
  const live = await read(page);
  // Each scramble that stands there: a hold may begin at any moment.
  await page.evaluate((at) => {
    const host = window as unknown as { stood: string[]; slower: number };
    host.stood = [];
    new MutationObserver(() => {
      const now =
        document.querySelector(at)?.textContent?.replace(/\s+/g, "") ?? "";
      if (now && host.stood.at(-1) !== now) host.stood.push(now);
    }).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    host.slower = 400;
  }, moves);
  return {
    solves,
    /** Every scramble but the live one that stood on the timer meanwhile. */
    others: async () => {
      const stood = await page.evaluate(
        () => (window as unknown as { stood: string[] }).stood,
      );
      return stood.filter((each) => each !== live);
    },
  };
}

test("a solve's window closed over a slow write never leaves its scramble on the timer", async ({
  page,
}) => {
  const { solves, others } = await slowAfterTwo(page);
  const opened = page.locator('[data-part="solve-window-scramble"]');
  await solves.nth(1).press("Enter");
  await expect(opened).toBeVisible();
  await page.keyboard.press("Digit2");
  await page.keyboard.press("Escape");
  await expect(opened).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(await others()).toEqual([]);
});

for (const then of ["Escape", "another solve"])
  test(`a solve asked for and given up for ${then} never leaves its scramble on the timer`, async ({
    page,
  }) => {
    const { solves, others } = await slowAfterTwo(page);
    await solves.nth(1).press("Enter");
    await expect(page.locator("main")).toHaveAttribute("data-modal", "solve");
    // A write in between: what puts the timer back has to wait for it.
    await page.keyboard.press("Digit2");
    if (then === "Escape") await page.keyboard.press("Escape");
    else {
      await solves.nth(0).press("Enter");
      await page.keyboard.press("Escape");
    }
    await page.waitForTimeout(2000);
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    expect(await others()).toEqual([]);
  });
