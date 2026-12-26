import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { keyboardSolve, sessionButton } from "./helpers";

// A new solve stands in the list while its write is under way (app-state.ts, flush).
// Whatever becomes of that write, the solve on show is never lost unsaid: a failed or
// unanswered write is told by the history's failure line, the solve waits in the
// journal, and the next open holds it once, as the line said it would.

const dbState = (page: Page) => page.locator('[data-part="db-state"]');
const failed = (page: Page) =>
  page.locator('[data-part="db-state"][data-kind="failed"]');
const solves = (page: Page) =>
  page.locator('[data-part="solves"] [data-solve-id]');

// What the app was told when the browser refused it a place for the history: the line on
// the page says only that the history is temporary.
test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    const Real = Worker;
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener("message", ({ data }) => {
          if (data?.result?.kind === "memory")
            Object.assign(window, { temporary: data.result.reason });
        });
      }
    };
  }),
);

async function expectPersistent(page: Page) {
  await expect(sessionButton(page)).toBeEnabled({ timeout: 15_000 });
  expect(
    await page.evaluate(
      () => (window as unknown as { temporary?: string }).temporary ?? "kept",
    ),
    "why the history is only temporary",
  ).toBe("kept");
  await expect(dbState(page)).toHaveCount(0, { timeout: 15_000 });
}

async function reloadWithoutHooks(page: Page) {
  await page.evaluate(() => history.replaceState(null, "", "/"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await expectPersistent(page);
}

/** Times one solve and returns its ID, read from the list as it first shows. */
async function solveShown(page: Page) {
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(1);
  return (await solves(page).getAttribute("data-solve-id")) ?? "";
}

for (const fault of ["fail", "hang", "unanswered"] as const) {
  test(`a solve whose write ${fault === "fail" ? "fails" : fault === "hang" ? "never goes" : "goes unanswered"} is told, kept, and held once after reload`, async ({
    page,
  }) => {
    // The wait for an answer is 10 s.
    test.setTimeout(60_000);
    await page.goto(`/?dbWrite=${fault}`);
    await expectPersistent(page);
    const id = await solveShown(page);
    // Told in the history's own failure line, which says the solve waits.
    await expect(failed(page)).toBeVisible({ timeout: 15_000 });
    await expect(failed(page)).toContainText("New solves wait");
    // Still on show, once.
    await expect(solves(page)).toHaveCount(1);
    await expect(solves(page)).toHaveAttribute("data-solve-id", id);

    await reloadWithoutHooks(page);
    await expect(solves(page)).toHaveCount(1);
    await expect(solves(page)).toHaveAttribute("data-solve-id", id);
    // And again: the journal let go of it once it was written.
    await page.reload({ waitUntil: "domcontentloaded" });
    await expectPersistent(page);
    await expect(solves(page)).toHaveCount(1);
  });
}

test("a reload inside the write's window keeps the solve", async ({ page }) => {
  // The write never goes: the reload always lands inside its window.
  await page.goto("/?dbWrite=hang");
  await expectPersistent(page);
  const id = await solveShown(page);
  await expect(failed(page)).toHaveCount(0);
  await reloadWithoutHooks(page);
  await expect(solves(page)).toHaveCount(1);
  await expect(solves(page)).toHaveAttribute("data-solve-id", id);
});

test("a page closed inside the write's window keeps the solve", async ({
  page,
  context,
}) => {
  await page.goto("/?dbWrite=unanswered");
  await expectPersistent(page);
  const id = await solveShown(page);
  // A blank page stays open: WebKit on Linux quits with the last page of a profile kept on
  // disk (e2e/fixtures.ts), and there would be no browser left to look in.
  const next = await context.newPage();
  await page.close();
  await next.goto("/");
  await expectPersistent(next);
  await expect(solves(next)).toHaveCount(1);
  await expect(solves(next)).toHaveAttribute("data-solve-id", id);
});
