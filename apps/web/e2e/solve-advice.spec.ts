import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Better options after a 3×3 solve (advice/SolveAdvice.tsx; DESIGN.md section 8b): the
// base's way from the solve's own positions, worked out off the page's thread.
const at = (state: string, lang = "en") =>
  `/?state=${state}&lang=${lang}&theme=dark&now=2026-11-22T12:00`;
const advice = (page: Page) => page.locator('[data-part="solve-advice"]');
const line = (page: Page, step: string) =>
  advice(page).locator(`[data-part="advice-lines"] > li[data-step="${step}"]`);

test("a typed solve: only the steps the base would have made quicker", async ({
  page,
}) => {
  await page.goto(at("recon"));
  await expect(advice(page)).toHaveAttribute("data-state", "review");
  await expect(advice(page).locator("h2")).toHaveText("Better options");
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
  await expect(advice(page).locator('[data-part="advice-clean"]')).toHaveText(
    "Clean solve",
  );
});

test("without a reconstruction: the cross and the first two pairs", async ({
  page,
}) => {
  await page.goto(at("solve-window", "ru"));
  await expect(advice(page)).toHaveAttribute("data-state", "plan");
  await expect(advice(page).locator("h2")).toHaveText("Лучше было бы");
  await expect(line(page, "cross")).toContainText("крест,");
  await expect(line(page, "cross")).toContainText("спереди");
  await expect(line(page, "pair")).toContainText("Первая пара");
  await expect(line(page, "then")).toContainText("Затем");
});
