import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The drill's count and its results (DESIGN.md section 14a, *Enough for today*).
const at = (state: string, more = "") =>
  `/?state=${state}&lang=en&theme=dark&now=2026-11-22T12:00${more}#/train/pll/drill`;
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`).first();
const action = (page: Page, name: string) =>
  page.locator(`[data-action="${name}"]`).first();
const row = (page: Page, label: string) =>
  page.locator('[data-part="results-table"] tbody tr[data-verdict]').filter({
    has: page.locator(`[data-action="results-open"]`, { hasText: label }),
  });

/** Hold Space past the hold time, let go to start, press to stop. */
async function attempt(page: Page) {
  const drill = part(page, "train-drill");
  await expect(drill).toHaveAttribute("data-phase", "shown");
  await expect(part(page, "train-picture").locator("svg")).toBeVisible();
  await page.keyboard.down("Space");
  await expect(drill).toHaveAttribute("data-phase", "holding");
  await page.waitForTimeout(400);
  await page.keyboard.up("Space");
  await expect(drill).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(600);
  await page.keyboard.press("Space");
  await expect(drill).toHaveAttribute("data-phase", "stopped");
}

test("the results say of each case where it stands and why", async ({
  page,
}) => {
  await page.goto(at("train-mastery"));
  await expect(part(page, "train-picture").locator("svg")).toBeVisible();
  // The pool's count is the way in; R is its key.
  await expect(action(page, "train-results")).toContainText("2 of 6");
  await page.keyboard.press("KeyR");
  const table = part(page, "results-table");
  await expect(table).toBeVisible();

  // Weakest first: what was never drilled, then what is being learnt, then the done.
  const verdicts = await table
    .locator("tbody tr[data-verdict]")
    .evaluateAll((rows) =>
      rows.map((each) => each.getAttribute("data-verdict")),
    );
  expect(verdicts).toEqual([
    "new",
    "learning",
    "learning",
    "learning",
    "today",
    "mastered",
  ]);
  await expect(row(page, "T")).toContainText("Mastered");
  await expect(row(page, "Ua")).toContainText("Done today");
  await expect(row(page, "Aa")).toContainText("2 / 6");

  // The reason, on demand, in words.
  const why = row(page, "Aa").locator('[data-action="results-why"]');
  await expect(why).toHaveAttribute("aria-expanded", "false");
  await why.click();
  await expect(why).toHaveAttribute("aria-expanded", "true");
  await expect(part(page, "results-detail")).toContainText("clean attempts");

  // Another column sorts by its own figure.
  await page
    .locator('[data-action="results-sort"][data-column="median"]')
    .click();
  await expect(table.locator("tbody tr[data-verdict]").first()).toHaveAttribute(
    "data-verdict",
    /./,
  );
  const medians = await table
    .locator('tbody tr[data-verdict] td[data-column="median"]')
    .allTextContents();
  const known = medians.map(Number).filter((each) => !Number.isNaN(each));
  expect(known).toEqual([...known].sort((a, b) => b - a));

  // Space is no drill key while the results are open, and Escape closes them.
  await page.keyboard.press("Escape");
  await expect(table).toBeHidden();
  await expect(part(page, "train-drill")).toHaveAttribute(
    "data-phase",
    "shown",
  );

  // A row opens its case in Learn.
  await page.keyboard.press("KeyR");
  await row(page, "T").locator('[data-action="results-open"]').click();
  await expect(page).toHaveURL(/#\/train\/pll\/learn/);
  await expect(part(page, "train-case").locator("h2")).toHaveText("T");
});

test("the drill asks only for what is not done, and says when the pool is", async ({
  page,
}) => {
  await page.goto(at("train-mastery-last"));
  await expect(action(page, "train-results")).toContainText("5 of 6");
  const drill = part(page, "train-drill");
  // Only H is left; the drill asks for nothing else until it has had its count.
  let done = false;
  for (let i = 0; i < 12 && !done; i++) {
    await attempt(page);
    await page.keyboard.press("Space");
    done = await Promise.race([
      part(page, "train-empty")
        .waitFor({ state: "visible" })
        .then(() => true),
      drill
        .and(page.locator('[data-phase="shown"]'))
        .waitFor({ state: "visible" })
        .then(() => false),
    ]);
  }
  expect(done).toBe(true);
  const end = page.locator('[data-part="train-empty"][data-done]');
  await expect(end).toContainText("Every case is done for today");

  await end.locator('[data-action="train-results"]').click();
  await expect(row(page, "H")).toHaveAttribute("data-verdict", "today");
  // Nothing but H was asked for: the others stand where they stood.
  for (const label of ["Ua", "Aa", "Jb", "Y"])
    await expect(
      row(page, label).locator('td[data-column="attempts"]'),
    ).toHaveText(/^8 \/ /);
  await expect(row(page, "T").locator('td[data-column="attempts"]')).toHaveText(
    /^0 \/ /,
  );
  await page.keyboard.press("Escape");

  // Keep drilling goes on past the count.
  await end.locator('[data-action="train-keep"]').click();
  await expect(drill).toHaveAttribute("data-phase", "shown");
});
