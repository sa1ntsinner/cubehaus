import type { Page } from "@playwright/test";
import { expect } from "./fixtures";

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
/** Hold Space past the hold time, let go to start, press to stop. */
export async function attempt(page: Page) {
  const drill = part(page, "train-drill");
  await expect(drill).toHaveAttribute("data-phase", "shown");
  await expect(
    part(page, "train-picture").or(
      page.locator('[data-part="train-scramble"][data-ready="true"]'),
    ),
  ).toBeVisible();
  await page.keyboard.down("Space");
  await expect(drill).toHaveAttribute("data-phase", "holding");
  await page.waitForTimeout(400);
  await page.keyboard.up("Space");
  await expect(drill).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(250);
  await page.keyboard.press("Space");
  await expect(drill).toHaveAttribute("data-phase", "stopped");
  await expect(part(page, "train-result")).toBeVisible();
}
