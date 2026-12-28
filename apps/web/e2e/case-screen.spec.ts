import { cubeState } from "@cubehaus/cube";
import type { Browser, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, stubClipboard, tourSeen } from "./helpers";

// An open case (DESIGN.md sections 14a and 14c): every algorithm of the case on one list,
// the one in use first, and in the try its setup in their place. The picture and the
// chosen algorithm, then the setup, are on the first screen of any phone, and the next
// step stands under them.

async function phone(
  browser: Browser,
  viewport: { width: number; height: number },
  { lang = "en", type = "", set = "pll" } = {},
) {
  const context = await browser.newContext({
    viewport,
    hasTouch: true,
    isMobile: true,
    ...(browser.browserType().name() === "chromium"
      ? { permissions: ["clipboard-read", "clipboard-write"] }
      : {}),
  });
  if (browser.browserType().name() === "webkit") await stubClipboard(context);
  await tourSeen(context);
  const page = await context.newPage();
  await page.goto(
    `/?state=session&algorithms=1&lang=${lang}${type && `&type=${type}`}#/train/${set}/learn`,
  );
  await page
    .locator('[data-part="train-case-list"] > li[data-case-id]')
    .nth(5)
    .locator("button")
    .first()
    .tap();
  await expect(chosen(page)).toBeVisible();
  return { context, page };
}

const setup = (page: Page) => action(page, "train-setup");
const algs = (page: Page) => action(page, "train-alg");
const chosen = (page: Page) =>
  page.locator('[data-action="train-alg"][aria-checked="true"]');

for (const [width, height] of [
  [320, 568],
  [375, 667],
  [390, 844],
  [430, 932],
] as const)
  for (const [lang, type] of [
    ["ru", "1.35"],
    ["en", ""],
  ] as const)
    test(`the chosen algorithm, then the setup, are on the first screen at ${width} × ${height}, ${lang}`, async ({
      browser,
    }) => {
      for (const set of ["f2l", "pll"]) {
        const { context, page } = await phone(
          browser,
          { width, height },
          { lang, type, set },
        );
        const next = action(page, "case-try");
        const foot = await next.boundingBox();
        expect(foot?.height, set).toBeGreaterThanOrEqual(44);
        expect((foot?.y ?? 0) + (foot?.height ?? 0)).toBeLessThanOrEqual(
          height,
        );
        for (const part of [chosen(page), setup(page)]) {
          if ((await part.count()) === 0) await next.tap();
          await expect(part).toBeVisible();
          const box = await part.boundingBox();
          expect(box?.height, set).toBeGreaterThanOrEqual(44);
          expect((box?.y ?? 0) + (box?.height ?? 0), set).toBeLessThanOrEqual(
            foot?.y ?? 0,
          );
        }
        expect(
          await page.evaluate(
            () => (document.scrollingElement?.scrollHeight ?? 0) - innerHeight,
          ),
          set,
        ).toBeLessThanOrEqual(1);
        await context.close();
      }
    });

test("a case's setup and algorithms are one table: the same columns and breaks in every row", async ({
  browser,
}) => {
  const { context, page } = await phone(browser, { width: 390, height: 844 });
  for (const at of [
    "coll/learn/c/coll-01230012",
    "f2l/learn/c/f2l-0011",
    "f2l/learn/c/f2l-0131",
    "pll/learn/c/pll-03210321",
    "pll/learn/c/pll-03210132",
  ]) {
    await page.goto("about:blank");
    await page.goto(`/?algorithms=1&lang=en#/train/${at}`);
    await expect(algs(page).nth(5)).toBeVisible();
    const more = action(page, "train-alg-more");
    if (await more.isVisible()) await more.tap();
    const rows = await page
      .locator('[data-part="train-case"] [data-cells]')
      .evaluateAll((all) =>
        all.map((row) => {
          const cells = [...row.children].map((c) => c.getBoundingClientRect());
          const top = cells[0]?.top;
          return {
            left: Math.round(cells[0]?.left ?? 0),
            columns: [...new Set(cells.map((c) => Math.round(c.left)))].sort(
              (a, b) => a - b,
            ),
            first: cells.filter((c) => c.top === top).length,
            moves: cells.length,
          };
        }),
      );
    const longest = rows.reduce((a, b) =>
      b.columns.length > a.columns.length ? b : a,
    );
    for (const row of rows) {
      expect(row.left).toBe(longest.left);
      expect(row.columns).toEqual(longest.columns.slice(0, row.columns.length));
      expect(row.first).toBe(Math.min(row.moves, longest.columns.length));
    }
  }
  await context.close();
});

test("an algorithm is chosen by a tap, the setup is the same position, and the first one gives it back", async ({
  browser,
}) => {
  const { context, page } = await phone(
    browser,
    { width: 390, height: 844 },
    { set: "f2l" },
  );
  // The pair whose wide-turn answer starts half a turn of the top away from its first.
  await page.goto("/?algorithms=1&lang=en#/train/f2l/learn/c/f2l-0131");
  await expect(page.locator('[data-part="train-case-title"]')).toContainText(
    "F2L 6",
  );
  const first = (await algs(page).first().getAttribute("data-value")) ?? "";
  /**
   * A try's scramble leaves the position the picture shows. This pair's stands a quarter
   * turn of the top before the algorithms of its list, and does so whichever is chosen.
   */
  const setsUp = async (line: string) => {
    await action(page, "case-try").tap();
    await expect(setup(page)).toHaveAttribute("data-value", /\S/);
    const scramble = (await setup(page).getAttribute("data-value")) ?? "";
    const cube = cubeState(3, `${scramble} U ${line}`);
    for (const side of ["F", "R", "B", "L"] as const)
      expect(cube[side].slice(3), scramble).toEqual(Array(6).fill(side));
    return scramble;
  };
  await expect(chosen(page)).toHaveCount(1);
  await expect(chosen(page)).toHaveAttribute("data-value", first);
  await setsUp(first);
  await action(page, "case-show").tap();

  const second = "U2 r U' R' U R U r'";
  const wide = page.locator(
    `[data-part="train-alg-row"]:nth-child(-n + 3) [data-value="${second}"]`,
  );
  await wide.tap();
  await expect(chosen(page)).toHaveAttribute("data-value", second);
  await expect(chosen(page)).toHaveCount(1);
  // No row changes its place under the finger.
  await expect(algs(page).first()).toHaveAttribute("data-value", first);
  // The picture of a pair stands still, whatever solves it, and so does the position.
  await setsUp(second);
  await setup(page).tap();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    await setup(page).getAttribute("data-value"),
  );

  // Shown again: the choice stands.
  await action(page, "case-show").tap();
  await expect(chosen(page)).toHaveAttribute("data-value", second);

  // Back from the try the one in use stands first, and the other one under it.
  await expect(algs(page).first()).toHaveAttribute("data-value", second);
  await page.locator(`[data-action="train-alg"][data-value="${first}"]`).tap();
  await expect(chosen(page)).toHaveCount(1);
  await expect(chosen(page)).toHaveAttribute("data-value", first);
  await setsUp(first);
  await context.close();
});

test("a long list is six rows and a way to the rest, and folds again on the next case", async ({
  browser,
}) => {
  const { context, page } = await phone(
    browser,
    { width: 320, height: 568 },
    { set: "f2l" },
  );
  // The pages beside the open one are not in reach.
  const rows = page.locator('[data-action="train-alg"]:not([inert] *)');
  const more = page.locator('[data-action="train-alg-more"]:not([inert] *)');
  await expect(rows).toHaveCount(6);
  await expect(more).toHaveText("All algorithms");
  const six = await rows.evaluateAll((all) =>
    all.map((row) => row.getAttribute("data-value")),
  );
  await more.tap();
  await expect(more).toHaveCount(0);
  const every = await rows.evaluateAll((all) =>
    all.map((row) => row.getAttribute("data-value")),
  );
  // F2L 6 has 34 distinct lines including the six already in sight.
  expect(every).toHaveLength(34);
  expect(new Set(every).size).toBe(34);
  // Those in sight stay where they were, and the others come under them.
  expect(every.length).toBeGreaterThan(6);
  expect(every.slice(0, 6)).toEqual(six);

  // The last of all, chosen: the next case is folded, and so is this one again, with the
  // choice on it.
  const far = (await rows.last().getAttribute("data-value")) ?? "";
  await rows.last().tap();
  await expect(rows).toHaveCount(every.length);
  await page.keyboard.press("ArrowRight");
  await expect(rows).toHaveCount(6);
  await expect(more).toHaveCount(1);
  await page.keyboard.press("ArrowLeft");
  await expect(rows).toHaveCount(6);
  await expect(rows.first()).toHaveAttribute("data-value", far);
  await expect(rows.first()).toHaveAttribute("aria-checked", "true");
  await expect(rows.nth(1)).toHaveAttribute("data-value", six[0] as string);
  await expect(more).toHaveCount(1);

  await expect(more).toHaveText("All algorithms");

  // A row in sight, chosen, moves none of the others.
  const before = await rows.evaluateAll((all) =>
    all.map((row) => row.getAttribute("data-value")),
  );
  await rows.nth(3).tap();
  await expect(rows.nth(3)).toHaveAttribute("aria-checked", "true");
  expect(
    await rows.evaluateAll((all) =>
      all.map((row) => row.getAttribute("data-value")),
    ),
  ).toEqual(before);
  await context.close();
});
