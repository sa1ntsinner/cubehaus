import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Paste algorithms (paste/Paste.tsx; DESIGN.md section 8c): a messy block from a sheet,
// each line sorted into its case in the paste worker, two kept and then in their cases'
// algorithm lists.
const AA = "x R' U R' D2 R U' R' D2 R2 x' U x R2 D2 R U R' D2 R U' R x'";
const GD =
  "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R U R2 U R' U R' U' R U' R2 D U' R' U R D'";
const BLOCK = [
  "PLL from my sheet",
  `1. Aa (alt): ${AA}`,
  `2) Gd: ${GD}`,
  "T perm - (R U R' U') R' F R2 U' R' U' R U R' F'",
  "T again: R U R' U' R' F R2 U' R' U' R U R' F'",
  "Ua: M2 U M U2 M' U M2 // the M one",
  "",
  "// OLL",
  "Sune: R U R' U R U2 R'",
  "27 - R U R' U R U2 R'",
  "R U X Q",
  "(R U R' U')x2",
  "R U R' U' R",
  "Jb: R U R' F' R U R' U' R' F R2 U' R'",
  "   ",
  "Y: F R U' R' U' R U R' F' R U R' U' R' F R F'",
  "H: M2 U M2 U2 M2 U M2",
  "",
  "not an algorithm at all",
  "// end",
].join("\n");
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const rowOf = (page: Page, line: number) =>
  page.locator(`[data-part="paste-row"][data-line="${line}"]`);

test("a messy pasted block: each line in its case, two kept and in their lists", async ({
  page,
}) => {
  await page.goto("/#/train/pll/learn");
  await page.locator('[data-action="train-paste"]').click();
  await expect(page.locator("h1")).toHaveText("Paste algorithms");
  const field = page.getByLabel("Algorithms, one per line");
  await field.fill(BLOCK);
  // The keyboard reads it, from the field itself.
  await field.press("ControlOrMeta+Enter");
  await expect(rowOf(page, 19)).toBeVisible();
  await expect(part(page, "paste-progress")).toHaveCount(0);

  // PLL first, then OLL and F2L, the lines that are no case last.
  const sets = await page
    .locator('[data-part="paste-group"]')
    .evaluateAll((all) => all.map((g) => g.getAttribute("data-set")));
  expect(sets).toEqual(["pll", "oll", "f2l", "other"]);
  // Blank lines and comments are no rows; numbers, names, brackets and comments go.
  await expect(page.locator('[data-part="paste-row"]')).toHaveCount(15);
  await expect(rowOf(page, 2)).toContainText("Aa");
  await expect(rowOf(page, 2)).toContainText("new variant");
  // T as pasted is the case's main already: no plate to make it so.
  await expect(rowOf(page, 4)).toContainText("your main now");
  await expect(
    rowOf(page, 4).locator('[data-action="paste-main"]'),
  ).toHaveCount(0);
  await expect(rowOf(page, 4)).toContainText("best");
  await expect(rowOf(page, 5)).toContainText("Same as line 4");
  await expect(rowOf(page, 10)).toContainText("Same as line 9");
  await expect(rowOf(page, 11)).toContainText("Unrecognised moves");
  await expect(rowOf(page, 13)).toContainText("Unknown case");
  await expect(rowOf(page, 19)).toContainText("Unrecognised moves");
  // Sune shows as OLL; its quiet second choice moves the row to COLL, and back.
  const also = rowOf(page, 9).locator(
    '[data-action="paste-also"][data-set="coll"]',
  );
  await expect(also).toContainText("also COLL");
  await also.focus();
  await page.keyboard.press("Enter");
  await expect(
    page
      .locator('[data-part="paste-group"][data-set="coll"]')
      .locator('[data-part="paste-row"][data-line="9"]'),
  ).toBeVisible();
  await expect(rowOf(page, 10)).toContainText("Same as line 9");
  await rowOf(page, 9)
    .locator('[data-action="paste-also"][data-set="oll"]')
    .click();
  await expect(
    page
      .locator('[data-part="paste-group"][data-set="oll"]')
      .locator('[data-part="paste-row"][data-line="9"]'),
  ).toBeVisible();

  // Ticked from the start: the two new ways. Anything else ticked is unticked.
  const ticked = page.locator('[data-action="paste-pick"]:checked');
  for (const box of await ticked.all()) {
    const line = await box
      .locator("xpath=ancestor::li[1]")
      .getAttribute("data-line");
    if (line !== "2" && line !== "3") await box.uncheck();
  }
  await expect(
    rowOf(page, 2).locator('[data-action="paste-pick"]'),
  ).toBeChecked();
  await expect(
    rowOf(page, 3).locator('[data-action="paste-pick"]'),
  ).toBeChecked();
  await page.locator('[data-action="paste-keep"]').click();
  await expect(part(page, "paste-status")).toContainText("2 algorithms kept");
  await expect(rowOf(page, 2)).toContainText("already yours");

  // In Aa's algorithm list, marked as the person's own.
  await page.locator('[data-action="paste-close"]').click();
  await page
    .locator('[data-part="train-case-list"] li button[aria-label^="Aa,"]')
    .click();
  const algOf = (moves: string) =>
    page.locator(`[data-action="train-alg"][data-value="${moves}"]`);
  await expect(algOf(AA)).toBeVisible();
  await expect(page.locator('[data-action="train-own-remove"]')).toHaveCount(1);
  await expect(page.locator('[data-action="train-own-add"]')).toBeVisible();
  await page
    .locator('[data-part="train-case-list"] li button[aria-label^="Gd,"]')
    .click();
  const gd = algOf(GD);
  await expect(gd).toBeVisible();

  // Removed on its own line, not the main, with a few seconds to put it back.
  await page.locator('[data-action="train-own-remove"]').click();
  await expect(page.locator('[data-part="train-own-undo"]')).toContainText(
    "Removed from your algorithms.",
  );
  await expect(gd).toHaveCount(0);
  await page.locator('[data-action="train-own-undo"]').click();
  await expect(page.locator('[data-part="train-own-undo"]')).toHaveCount(0);
  await expect(gd).toBeVisible();
});

test("in Russian a pasted algorithm's seconds have a point, as every time has", async ({
  page,
}) => {
  await page.goto("/?state=learn-known&algorithms=1&lang=ru#/train/pll/learn");
  await page.locator('[data-action="train-paste"]').click();
  const field = page.locator("main textarea");
  await field.fill(BLOCK);
  await field.press("ControlOrMeta+Enter");
  await expect(rowOf(page, 19)).toBeVisible();
  const rows = page.locator('[data-part="paste-row"]');
  await expect(rows.filter({ hasText: /\d\.\d\d\sс/ }).first()).toBeVisible();
  await expect(rows.filter({ hasText: /\d,\d/ })).toHaveCount(0);
});
