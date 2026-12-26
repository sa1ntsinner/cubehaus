import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, createSession } from "./helpers";

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);

// A locked phone sleeps, and the clock that input events are stamped by stands still in
// that time while the wall clock goes on (input/slept.ts).

/** The page hidden, the device asleep for `ms`, the page shown again. */
async function sleep(page: Page, ms: number) {
  await page.evaluate((ms) => {
    const show = (hidden: boolean) => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: hidden,
      });
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: hidden ? "hidden" : "visible",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    show(true);
    const real = Date.now;
    Date.now = () => real() + ms;
    show(false);
  }, ms);
}

test("a solve that runs through a locked phone keeps the time it slept", async ({
  page,
}) => {
  await page.goto("/?lang=en");
  await expect(part(page, "scramble")).toHaveAttribute("data-ready", "true");
  const main = page.locator("main[data-timer-surface]");
  await page.keyboard.press("Space");
  await expect(main).toHaveAttribute("data-phase", "inspecting");
  await page.keyboard.down("Space");
  await expect(main).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(main).toHaveAttribute("data-phase", "running");
  await sleep(page, 60_000);
  await page.keyboard.press("Space");
  await expect(part(page, "time")).toHaveText(/^1:0\d\.\d\d$/);
});

test("the Fewest Moves hour goes on while the phone sleeps", async ({
  page,
}) => {
  await page.goto("/?lang=en");
  await createSession(page, "333fm", "333fm");
  await action(page, "fm-start").click();
  await sleep(page, 30 * 60_000);
  await expect(part(page, "fm-clock")).toHaveText(/^(29|30):\d\d$/);
});
