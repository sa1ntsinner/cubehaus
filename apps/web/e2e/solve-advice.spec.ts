import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Better options after a 3×3 solve (advice/SolveAdvice.tsx; DESIGN.md section 8b): the
// base's way from the solve's own positions, worked out off the page's thread.
const at = (state: string, lang = "en") =>
  `/?state=${state}&lang=${lang}&theme=dark&now=2026-11-22T12:00`;
const advice = (page: Page) => page.locator('[data-part="solve-advice"]');
const line = (page: Page, step: string) =>
  advice(page).locator(`[data-part="advice-lines"] > li[data-step="${step}"]`);
const fold = (page: Page) =>
  advice(page).locator('[data-action="advice-open"]');
const summary = (page: Page) =>
  advice(page).locator('[data-part="advice-summary"]');
/** Opens the lines, closed at first. */
async function openLines(page: Page) {
  await expect(fold(page)).toHaveAttribute("aria-expanded", "false");
  await fold(page).click();
  await expect(fold(page)).toHaveAttribute("aria-expanded", "true");
}

/** The advice held back 2.5 s, so the window is seen while it works. */
async function holdAdvice(page: Page) {
  await page.addInitScript(() => {
    const Real = window.Worker;
    window.Worker = class extends Real {
      slow = false;
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.slow = String(url).includes("advice");
      }
      addEventListener(
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions,
      ) {
        if (!this.slow || type !== "message" || typeof listener !== "function")
          return super.addEventListener(type, listener, options);
        super.addEventListener(
          type,
          (event) => setTimeout(() => listener.call(this, event), 2500),
          options,
        );
      }
    } as typeof Worker;
  });
}
/** The window grown into place: it opens with a scale. */
const settled = (page: Page) =>
  page
    .locator("dialog[open]")
    .evaluate((element) =>
      Promise.all(
        element
          .getAnimations({ subtree: true })
          .map((animation) => animation.finished.catch(() => undefined)),
      ),
    );

test("a typed solve: only the steps the base would have made quicker", async ({
  page,
}) => {
  await page.goto(at("recon"));
  await expect(advice(page)).toHaveAttribute("data-state", "review");
  // Closed: one line, its title and the steps that have a line.
  await expect(advice(page).locator('[data-part="advice-title"]')).toHaveText(
    "Analysis",
  );
  await expect(summary(page)).toHaveText("cross, PLL");
  await expect(advice(page).locator('[data-part="advice-lines"]')).toHaveCount(
    0,
  );
  await openLines(page);
  await expect(
    advice(page).locator('[data-part="advice-lines"] > li'),
  ).toHaveCount(2);
  // The cross: a turn shorter on the same white cross, green in front.
  await expect(line(page, "cross")).toContainText("Cross, green in front");
  await expect(line(page, "cross")).toContainText("D2 L' D2 F' D");
  await expect(line(page, "cross")).toContainText("5 moves");
  await expect(line(page, "cross")).toContainText("yours 6 moves");
  // PLL: the same case by a quicker algorithm; the pairs and OLL were fine.
  await expect(line(page, "pll")).toContainText("M2 U M U2 M' U M2");
  await expect(line(page, "pair")).toHaveCount(0);
  await expect(line(page, "oll")).toHaveCount(0);
});

test("a solve as the base would make it is a clean solve", async ({ page }) => {
  await page.goto(at("clean-solve"));
  await expect(advice(page)).toHaveAttribute("data-state", "review");
  // Nothing to open: the line says so, and is no control.
  await expect(summary(page)).toHaveText("Clean solve");
  await expect(fold(page)).toHaveCount(0);
});

test("without a reconstruction: the cross and the first two pairs", async ({
  page,
}) => {
  await page.goto(at("solve-window", "ru"));
  await expect(advice(page)).toHaveAttribute("data-state", "plan");
  await expect(advice(page).locator('[data-part="advice-title"]')).toHaveText(
    "Разбор",
  );
  await expect(summary(page)).toHaveText("крест, икс-крест, пары");
  await openLines(page);
  await expect(line(page, "cross")).toContainText("крест,");
  await expect(line(page, "cross")).toContainText("спереди");
  await expect(line(page, "pair")).toContainText("Первая пара");
  await expect(line(page, "then")).toContainText("Затем");
});

test("closed, the line keeps one height while it works and when it is done; once opened it stays open, from the keyboard too", async ({
  page,
}) => {
  await holdAdvice(page);
  await page.goto(at("recon"));
  const plate = page.locator('dialog[open] [data-action="solve-mark"]');
  await expect(advice(page)).toHaveAttribute("data-state", "working");
  await expect(summary(page)).toHaveText("Looking…");
  await settled(page);
  await expect(advice(page)).toHaveAttribute("data-state", "working");
  const before = await advice(page).boundingBox();
  const plateBefore = await plate.boundingBox();
  await expect(advice(page)).toHaveAttribute("data-state", "review");
  const after = await advice(page).boundingBox();
  expect(after?.height).toBe(before?.height);
  expect((await plate.boundingBox())?.y).toBe(plateBefore?.y);
  // Enter on the line opens it; the next solve's window has it open as well.
  await fold(page).focus();
  await page.keyboard.press("Enter");
  await expect(fold(page)).toHaveAttribute("aria-expanded", "true");
  await expect(line(page, "pll")).toBeVisible();
  await page.locator('dialog[open] [data-action="solve-earlier"]').click();
  await expect(advice(page)).toHaveAttribute("data-state", "plan");
  await expect(fold(page)).toHaveAttribute("aria-expanded", "true");
  await expect(line(page, "cross")).toBeVisible();
  // Closed again, it stays closed.
  await fold(page).click();
  await expect(advice(page).locator('[data-part="advice-lines"]')).toHaveCount(
    0,
  );
});

test("with the largest text on a 320 px phone in Russian, the closed line is two lines from the start, and its words are never cut", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await holdAdvice(page);
  await page.goto(`${at("recon", "ru")}&type=1.35`);
  await expect(advice(page)).toHaveAttribute("data-state", "working");
  await settled(page);
  await expect(advice(page)).toHaveAttribute("data-state", "working");
  await expect(advice(page)).toHaveAttribute("data-lines", /^[2-4]$/);
  const before = await advice(page).boundingBox();
  await expect(advice(page)).toHaveAttribute("data-state", "review");
  await expect(advice(page)).toHaveAttribute("data-lines", /^[2-4]$/);
  expect((await advice(page).boundingBox())?.height).toBe(before?.height);
  const whole = await summary(page).evaluate(
    (element) =>
      element.scrollWidth <= element.clientWidth + 1 &&
      element.getBoundingClientRect().right <=
        (element.closest("h2")?.getBoundingClientRect().right ?? 0) + 1,
  );
  expect(whole).toBe(true);
});
