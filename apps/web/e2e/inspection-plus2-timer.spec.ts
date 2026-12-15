import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { sessionButton } from "./helpers";

// A +2 earned in inspection belongs to the time from the stop on: its colour and mark
// show in the same frame as the stop, not once the solve is written and listed.

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);

async function space(page: Page, type: "keydown" | "keyup") {
  // The reducer reads the event's stamp; a native key's stamp ignores the paused clock.
  await page.evaluate((type) => {
    const event = new KeyboardEvent(type, {
      key: " ",
      code: "Space",
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(event, "timeStamp", { value: performance.now() });
    (document.activeElement ?? document.body).dispatchEvent(event);
  }, type);
}

test("a +2 from inspection shows on the time in the frame the solve stops", async ({
  page,
}) => {
  const time = new Date("2026-11-18T12:00:00Z");
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 60_000));
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await expect(part(page, "scramble")).toHaveAttribute("data-ready", "true");

  // The time as it stands in the first change that shows the timer stopped.
  await page.evaluate(() => {
    const main = document.querySelector("main");
    if (!main) throw new Error("no main");
    const seen = new MutationObserver(() => {
      if (main.getAttribute("data-phase") !== "stopped") return;
      const output = main.querySelector('output[data-part="time"]');
      Object.assign(window, {
        atStop: {
          penalty: output?.getAttribute("data-penalty") ?? null,
          plus2: output?.getAttribute("data-plus2") ?? null,
          text: output?.textContent ?? "",
          colour: output ? getComputedStyle(output).color : "",
        },
      });
      seen.disconnect();
    });
    seen.observe(main, { attributes: true, childList: true, subtree: true });
  });

  await space(page, "keydown");
  await space(page, "keyup");
  await expect(
    page.locator('[data-part="time"][data-phase="inspecting"]'),
  ).toBeVisible();
  await page.clock.fastForward(15_000 - 400);
  await space(page, "keydown");
  await page.clock.fastForward(400);
  await expect(page.locator("main")).toHaveAttribute("data-phase", "ready");
  await space(page, "keyup");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "running");
  await page.clock.fastForward(1234);
  await space(page, "keydown");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "stopped");
  await space(page, "keyup");

  const atStop = await page.evaluate(
    () =>
      (
        window as unknown as {
          atStop: {
            penalty: string;
            plus2: string;
            text: string;
            colour: string;
          };
        }
      ).atStop,
  );
  expect(atStop.penalty).toBe("plus2");
  expect(atStop.plus2).toBe("1");
  expect(atStop.text).toMatch(/\+$/);

  // Written and listed, the time reads and looks the same as at the stop.
  const solve = part(page, "solves").locator("[data-solve-id]").first();
  await expect(solve).toHaveAttribute("data-penalty", "plus2");
  const output = page.locator('main output[data-part="time"]');
  await expect(output).toHaveAttribute("data-penalty", "plus2");
  await expect(output).toHaveText(atStop.text);
  await expect(output).toHaveCSS("color", atStop.colour);
});
