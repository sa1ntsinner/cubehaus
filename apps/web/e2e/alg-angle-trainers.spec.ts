import type { Page } from "@playwright/test";
import { test as base, expect } from "./fixtures";
import { enableAlgorithms, sessionButton } from "./helpers";

// A case stands where the person's algorithm starts (DESIGN.md section 14a, 2026-12-15):
// the turn of the top before it is the picture's, not written, and not counted.
const test = base.extend({
  page: async ({ page }, use) => {
    await enableAlgorithms(page);
    await use(page);
  },
});

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);

async function openCase(page: Page, set: string, label: string) {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto(`/#/train/${set}/learn`);
  await page
    .locator(`[data-part="train-case-list"] li button[aria-label^="${label},"]`)
    .click();
  await expect(part(page, "train-case")).toBeVisible();
}

const mine = (page: Page) =>
  page.locator('[data-action="train-alg"][aria-checked="true"]');
const casePicture = (page: Page) =>
  page.locator('[data-part="train-case"] [data-part="case-stage"] svg');

test("2×2 PBL 4: the J perm through R' F R F' leads, its U' drawn in the picture", async ({
  page,
}) => {
  await openCase(page, "two-pbl", "PBL 4");
  await expect(mine(page).locator('[data-part="train-moves"]')).toHaveText(
    "R' F R F' R U2 R' U R U2 R'",
  );
  await expect(mine(page).locator('[data-part="train-auf"]')).toHaveCount(0);
  await expect(mine(page).locator('[data-part="train-count"]')).toHaveText(
    "11 moves",
  );
  // Each side whole, folded out from the top, in the list and in the open case alike.
  await expect(casePicture(page)).toHaveAttribute("data-shape", "two-net");
  await expect(
    page.locator(
      '[data-part="train-case-list"] li[data-case-id="two-pbl-0312456700000000"] svg',
    ),
  ).toHaveAttribute("data-shape", "two-net");
});

test("PLL Ja: choosing an algorithm with a turn before it turns the picture and its words", async ({
  page,
}) => {
  await openCase(page, "pll", "Ja");
  // Known, so its picture is in colour and not a line drawing.
  await page
    .locator('[data-part="train-case"] [data-action="know"][data-know="known"]')
    .click();
  const before = await casePicture(page).innerHTML();
  // The bar stands where the default algorithm starts from: on the left or in front, a
  // quarter turn of the top apart. The data decides which.
  const left = "A bar on the left; a pair in front next to the left side.";
  const front = "A bar in front; a pair on the right next to the front.";
  const words = await part(page, "train-recognise").textContent();
  expect([left, front]).toContain(words);
  // The listed algorithm that wants that turn from the picture as it stands names it
  // first.
  const other = page
    .locator('[data-action="train-alg"]')
    .filter({
      has: page.locator('[data-part="train-auf"]', {
        hasText: words === left ? /^U'$/ : /^U$/,
      }),
    })
    .first();
  const line =
    (await other.locator('[data-part="train-moves"]').textContent()) ?? "";
  // The list holds each unit of moves together with no-break spaces: read as spaces. In
  // use, its turn of the top is in the picture and not in the line.
  const moves = line.replace(/\s+/g, " ").trim().replace(/^U'? /, "");
  await other.click();
  await expect
    .poll(async () =>
      (await mine(page).locator('[data-part="train-moves"]').textContent())
        ?.replace(/\s+/g, " ")
        .trim(),
    )
    .toBe(moves);
  await expect(mine(page).locator('[data-part="train-auf"]')).toHaveCount(0);
  await expect.poll(() => casePicture(page).innerHTML()).not.toBe(before);
  // The bar goes with the turn, and the words say so.
  await expect(part(page, "train-recognise")).toHaveText(
    words === left ? front : left,
  );
  // The tile in the list stands as the open case does: the same stickers.
  const fills = (svg: ReturnType<Page["locator"]>) =>
    svg
      .locator('path[fill^="var(--pz"]')
      .evaluateAll((all) => all.map((each) => each.getAttribute("fill")));
  const tile = page.locator(
    '[data-part="train-case-list"] li button[aria-label^="Ja,"] svg',
  );
  const listed = await fills(tile);
  expect(listed.length).toBeGreaterThan(20);
  expect(listed).toEqual(await fills(casePicture(page)));
});
