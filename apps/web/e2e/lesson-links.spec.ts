import { readFileSync } from "node:fs";
import { expect, test } from "./fixtures";

test("every external F2L number opens the matching lesson in each of the four slots", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 320, height: 568 });
  const article = page.locator('[data-part="train-case"]');
  const chosen = article.locator(
    '[data-pair-cards] button[aria-pressed="true"]',
  );
  // Independent setup-state mapping from the December 18 audit.
  const [header, ...rows] = readFileSync(
    new URL("./f2l-links.csv", import.meta.url),
    "utf8",
  )
    .trim()
    .split(/\r?\n/);
  const slots = header?.split(",").slice(2) ?? [];
  expect(slots).toEqual(["FR", "FL", "BL", "BR"]);
  expect(rows).toHaveLength(41);
  for (const row of rows) {
    const [number, , ...ids] = row.split(",");
    expect(ids).toHaveLength(4);
    for (const [index, slot] of slots.entries()) {
      await page.goto(`/#/train/f2l/learn/scdb/${number}/${slot}`);
      await expect(article).toHaveAttribute("data-case-id", ids[index] ?? "");
      await expect(chosen).toHaveAttribute("data-slot", slot.toLowerCase());
      await expect(chosen.locator("svg")).toBeVisible();
      await expect(
        article.locator('[data-part="pair-lesson"] a').first(),
      ).toHaveText(`SpeedCubeDB #${number}`);
    }
  }
});
