import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

/** Holds back what is asked of the workers whose address matches, as on a slow line. */
async function hold(page: Page, which: string) {
  await page.addInitScript((which) => {
    const waiting: (() => void)[] = [];
    let held = true;
    const Real = Worker;
    window.Worker = class extends Real {
      #late: boolean;
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.#late = new RegExp(which).test(String(url));
      }
      postMessage(
        message: unknown,
        options?: StructuredSerializeOptions | Transferable[],
      ) {
        const send = () =>
          super.postMessage(message, options as StructuredSerializeOptions);
        if (held && this.#late) waiting.push(send);
        else send();
      }
    } as typeof Worker;
    Object.assign(window, {
      release() {
        held = false;
        for (const send of waiting) send();
      },
    });
  }, which);
}

const release = (page: Page) =>
  page.evaluate(() => (window as unknown as { release(): void }).release());

for (const [who, seed] of [
  ["someone new", "/"],
  ["someone with solves", "/?seed=1000&history=heavy"],
] as const)
  test(`nothing the first scramble does not need is fetched before it, for ${who}`, async ({
    page,
  }) => {
    const newest = page.locator('[data-part="file"] li[data-newest]');
    if (seed !== "/") {
      await page.goto(seed);
      await expect(newest).toBeVisible({ timeout: 30_000 });
    }
    // The history answers; the scramble does not come yet.
    await hold(page, seed === "/" ? "." : "search-worker");
    // None kept from the visit before, either.
    await page.addInitScript(() =>
      localStorage.removeItem("cubehaus.scrambles-ahead"),
    );
    await page.goto("/");
    await expect(page.locator('main [data-part="time"]').first()).toBeVisible();
    if (seed !== "/") await expect(newest).toBeVisible({ timeout: 30_000 });
    // Longer than the three seconds a browser without a word for idle waits.
    await page.waitForTimeout(4000);
    await expect(
      page.locator('[data-part="scramble"] [data-move]'),
    ).toHaveCount(0);
    const asked = () =>
      page.evaluate(() =>
        performance
          .getEntriesByType("resource")
          .map((entry) => new URL(entry.name).pathname.replace("/assets/", "")),
      );
    const early = await asked();
    await release(page);
    expect(
      early.filter((path) =>
        /^(SessionGrid|SessionSwitch|SolveWindow|SolveHistory|AverageWindow|Settings|Progress|Today|Help|Palette)-/.test(
          path,
        ),
      ),
    ).toEqual([]);
    // No stylesheet is read a second time meanwhile, for the screens' moves.
    const sheets = early.filter((path) => path.endsWith(".css"));
    expect(sheets.length).toBeGreaterThan(0);
    expect(sheets).toEqual([...new Set(sheets)]);
    // And then it all comes.
    await expect(
      page.locator('[data-part="scramble"] [data-move]').first(),
    ).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(async () =>
        (await asked()).some((path) => path.startsWith("SessionGrid-")),
      )
      .toBe(true);
  });

test("a window whose stylesheet was lost on the way has its look at the next press", async ({
  page,
}) => {
  let lost = 0;
  await page.route(/\/assets\/SolveHistory-.*\.css$/, (route) =>
    lost++ === 0 ? route.abort() : route.continue(),
  );
  await page.goto("/?seed=1000&history=heavy");
  const newest = page.locator('main > [data-part="file"] li[data-newest]');
  await expect(newest).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => lost, { timeout: 15_000 }).toBeGreaterThan(0);
  await page.waitForLoadState("networkidle");
  await newest.tap({ position: { x: 30, y: 10 } });
  await expect(
    page.locator('[data-part="history-scroll"] li').first(),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      // A dead link counts as a sheet too, of no rules anyone can read.
      [...document.styleSheets].some((sheet) => {
        if (!/\/SolveHistory-.*\.css$/.test(sheet.href ?? "")) return false;
        try {
          return sheet.cssRules.length > 0;
        } catch {
          return false;
        }
      }),
    ),
  ).toBe(true);
});
