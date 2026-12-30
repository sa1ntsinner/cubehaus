import fixture from "../../../packages/importers/src/fixtures/cstimer-small.json" with {
  type: "json",
};
import { expect, test } from "./fixtures";
import { keyboardSolve, still } from "./helpers";

for (const theme of ["light", "dark"])
  test(`new F2L pictures are distinct from known and learning in ${theme}`, async ({
    page,
  }) => {
    await page.goto(
      `/?state=learn-ten&algorithms=1&theme=${theme}#/train/f2l/learn`,
    );
    const picture = (state: string) =>
      page
        .locator(
          `[data-part="train-case-list"] button[data-know="${state}"] > [data-part="know-picture"]`,
        )
        .first();
    await expect(picture("known")).toHaveCSS("opacity", "1");
    await expect(picture("learning")).toHaveCSS("outline-style", "solid");
    expect(
      await picture("new").evaluate((e) => Number(getComputedStyle(e).opacity)),
    ).toBeLessThanOrEqual(0.65);
  });

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [1280, 800],
] as const)
  test(`Analysis fills the same plate at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?state=recon&lang=en");
    const dialog = page.locator('dialog[data-part="solve-window"]');
    const plate = dialog.locator('[data-part="solve-plate"]');
    const open = plate.locator('[data-action="advice-open"]');
    await expect(open).toBeVisible();
    await still(page);
    const boxes = async () => [
      await dialog.boundingBox(),
      await plate.boundingBox(),
    ];
    const before = await boxes();
    await open.click();
    const back = plate.locator('[data-action="analysis-back"]');
    await expect(back).toBeVisible();
    await still(page);
    expect(await boxes()).toEqual(before);
    const last = plate.locator('[data-part="advice-lines"] > li').last();
    await last.scrollIntoViewIfNeeded();
    expect(
      await last.evaluate((row) =>
        Math.abs(
          row.getBoundingClientRect().bottom -
            (row.closest('[data-part="solve-plate"]')?.getBoundingClientRect()
              .bottom ?? 0),
        ),
      ),
    ).toBeLessThan(3);
    await back.click();
    await expect(open).toBeVisible();
    await still(page);
    expect(await boxes()).toEqual(before);
  });

for (const [width, height] of [
  [1280, 800],
  [390, 844],
] as const)
  test(`Analysis keeps the plate through a one-pixel resize at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?state=recon&lang=en");
    const plate = page.locator('[data-part="solve-plate"]');
    await expect(plate.locator('[data-part="solve-advice"]')).toHaveAttribute(
      "data-state",
      "review",
    );
    await still(page);
    // The dialog itself moves with the viewport. Check the plate inside it too.
    const top = () =>
      plate.evaluate(
        (el) =>
          el.getBoundingClientRect().top -
          (el.closest("dialog")?.getBoundingClientRect().top ?? 0),
      );
    const front = await plate.boundingBox();
    const offset = await top();
    await plate.locator('[data-action="advice-open"]').click();
    await expect(plate.locator('[data-action="advice-row"]')).toHaveCount(2);
    await still(page);
    expect(await plate.boundingBox()).toEqual(front);
    await page.setViewportSize({ width, height: height - 1 });
    await still(page);
    expect((await plate.boundingBox())?.height).toBe(front?.height);
    expect(await top()).toBe(offset);
    await page.setViewportSize({ width, height });
    await still(page);
    expect(await plate.boundingBox()).toEqual(front);
  });

test.describe("resizing an open review", () => {
  test.use({ hasTouch: true });

  for (const [width, height, across, high] of [
    [1280, 800, 568, 320],
    [1280, 800, 700, 320],
    [320, 568, 568, 320],
    [375, 667, 667, 375],
  ] as const)
    test(`Back and Practise stay reachable from ${width} × ${height} to ${across} × ${high}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/?state=recon&lang=en");
      const open = page.locator('[data-action="advice-open"]');
      await expect(open).toBeVisible();
      await still(page);
      if (width < height) {
        await page.keyboard.press("c");
        const comment = page.locator('textarea[name="solve-comment"]');
        await comment.fill("one\ntwo\nthree\nfour");
        await comment.press("Enter");
        await still(page);
      }
      await open.tap();
      const back = page.locator('[data-action="analysis-back"]');
      await expect(back).toBeVisible();
      await still(page);
      await page.setViewportSize({ width: across, height: high });
      await still(page);
      // A button can have its full height but sit above the scrolling body.
      for (const button of [
        back,
        page.locator('[data-action="analysis-train"]'),
      ]) {
        expect(
          await button.evaluate((el) => {
            const box = el.getBoundingClientRect();
            const x = box.left + box.width / 2;
            return Array.from({ length: 44 }, (_, i) =>
              el.contains(document.elementFromPoint(x, box.top + i + 0.5)),
            ).every(Boolean);
          }),
        ).toBe(true);
      }
      await back.tap();
      await expect(open).toBeVisible();
    });
});

test.describe("narrow phone", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 320, height: 568 },
  });
  for (const lang of ["en", "ru"])
    test(`the first temporary solve keeps its place in ${lang}`, async ({
      page,
    }) => {
      await page.goto(`/?state=db-memory&test-seed=5&lang=${lang}`);
      const warning = page.locator('footer [data-kind="memory"]');
      const top = () =>
        page
          .locator('main > [data-part="time"]')
          .evaluate((e) => e.getBoundingClientRect().top);
      await expect(warning).toBeInViewport();
      await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
        "data-ready",
        "true",
      );
      await still(page);
      const before = await top();
      await keyboardSolve(page);
      await expect(warning.locator("button")).toBeVisible();
      await still(page);
      await expect(warning).toBeInViewport({ ratio: 0.99 });
      expect(await top()).toBeCloseTo(before, 0);
    });

  test("the Russian backup action fits one line at 320", async ({ page }) => {
    await page.goto("/?state=db-memory&test-seed=5&lang=ru");
    await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
    );
    await keyboardSolve(page);
    const button = page.locator('footer [data-kind="memory"] button');
    await expect(button).toBeVisible();
    const style = await button.evaluate((e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      return {
        size: parseFloat(getComputedStyle(e).fontSize),
        height: r.getBoundingClientRect().height,
      };
    });
    expect(style.size).toBeGreaterThanOrEqual(15);
    expect(style.height).toBeLessThan(1.6 * style.size);
  });

  test("English import actions retain their side padding", async ({ page }) => {
    await page.goto("/?state=session&lang=en#/settings/data");
    const input = page.locator('[data-action="import-file"] input');
    await expect(input).toBeEnabled();
    await still(page);
    await input.setInputFiles({
      name: "cstimer.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(JSON.stringify(fixture)),
    });
    const actions = page.locator('[data-part="import-actions"] > button');
    await expect(actions).toHaveCount(2);
    await still(page);
    for (const button of await actions.all()) {
      expect(
        await button.evaluate((e) =>
          parseFloat(getComputedStyle(e).paddingLeft),
        ),
      ).toBeGreaterThan(8);
      expect(
        await button.evaluate((e) => {
          const range = document.createRange();
          range.selectNodeContents(e);
          const label = range.getBoundingClientRect();
          const box = e.getBoundingClientRect();
          return (
            box.right <= innerWidth &&
            label.left > box.left + 8 &&
            label.right < box.right - 8
          );
        }),
      ).toBe(true);
    }
  });
});

test("Russian Find lines up the one-handed sets with 4×4", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=train-mastery&algorithms=1&lang=ru#/trainers/all");
  await page.locator('[data-part="everything-field"]').fill("pll");
  const left = (set: string) =>
    page
      .locator(`[data-set^="${set}"] [data-part="cell-picture"]`)
      .first()
      .evaluate((e) => e.getBoundingClientRect().left);
  await still(page);
  expect(await left("oh-")).toEqual(await left("four-"));
});

test("desktop PLL shows the next row and shares group spacing with OLL and Parity", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const gaps = new Set<string>();
  for (const set of ["pll", "oll", "four-parity"]) {
    await page.goto(
      `/?state=train-mastery&algorithms=1&lang=en#/train/${set}/learn`,
    );
    const groups = page.locator('[data-part="train-group"][data-named]');
    await expect(groups.first()).toBeVisible();
    await still(page);
    for (const group of (await groups.all()).slice(1))
      gaps.add(await group.evaluate((e) => getComputedStyle(e).marginTop));
    if (set === "pll") {
      const foot = await page
        .locator('[data-part="part-foot"] > :first-child')
        .boundingBox();
      const tiles = await groups
        .locator('[data-part="train-case-list"] [data-part="know-picture"]')
        .evaluateAll((all) => all.map((e) => e.getBoundingClientRect()));
      expect
        .soft(
          tiles.some(
            (t) => t.top < (foot?.y ?? 0) - 12 && t.bottom > (foot?.y ?? 0),
          ),
        )
        .toBe(true);
    }
  }
  expect([...gaps]).toHaveLength(1);
});

test("turning Analysis keeps a scrolled solve at the same line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto("/?state=recon&splits=steps&lang=en");
  const body = page.locator('[data-part="solve-window-body"]');
  const open = page.locator('[data-action="advice-open"]');
  await expect(open).toBeVisible();
  await still(page);
  const top = await body.evaluate((e) => {
    e.scrollTop = e.scrollHeight;
    return e.scrollTop;
  });
  expect(top).toBeGreaterThan(0);
  const back = page.locator('[data-action="analysis-back"]');
  for (const [control, next] of [
    [open, back],
    [back, open],
  ] as const) {
    await control.click();
    await expect(next).toBeVisible();
    await still(page);
    expect(await body.evaluate((e) => e.scrollTop)).toBe(top);
  }
});

test("two desktop steps leave the unused ground clear", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?state=recon&lang=en");
  await page.locator('[data-action="advice-open"]').click();
  await still(page);
  const rows = page.locator('[data-action="advice-row"]');
  await expect(rows).toHaveCount(2);
  for (const row of await rows.all())
    expect((await row.boundingBox())?.height).toBeLessThanOrEqual(72);
});

test("a short landscape review keeps the solve in place", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/?state=recon&lang=en");
  const open = page.locator('[data-action="advice-open"]');
  await expect(open).toBeVisible();
  await still(page);
  const dialog = page.locator("dialog[open]");
  const before = await dialog.boundingBox();
  await open.click();
  const rows = dialog.locator('[data-action="advice-row"]');
  await expect(rows).toHaveCount(2);
  for (const row of await rows.all()) await expect(row).toBeVisible();
  await still(page);
  expect(await dialog.boundingBox()).toEqual(before);
});

test("expanding a landscape step leaves the cube, scramble and plate in place", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/?state=recon&lang=en");
  await page.locator('[data-action="advice-open"]').click();
  const rows = page.locator('[data-action="advice-row"]');
  await expect(rows).toHaveCount(2);
  await still(page);
  const layout = () =>
    Promise.all(
      ["solve-window-picture", "solve-window-scramble", "solve-plate"].map(
        (name) => page.locator(`[data-part="${name}"]`).boundingBox(),
      ),
    );
  const before = await layout();
  await rows.first().click();
  await expect(page.locator('[data-part="advice-detail"]')).toBeVisible();
  await still(page);
  expect(await layout()).toEqual(before);
  const plate = page.locator('[data-part="solve-plate"]');
  await expect.soft(plate).toHaveAttribute("data-more");
  await rows.last().scrollIntoViewIfNeeded();
  await expect(rows.last()).toBeInViewport({ ratio: 0.99 });
  await expect(plate).not.toHaveAttribute("data-more");
});

test("the desktop comment shrinks with the other cells when +2 hides Analysis", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?state=clean-solve&lang=en");
  const plate = page.locator('[data-part="solve-plate"]');
  const advice = plate.locator('[data-part="solve-advice"]');
  await expect(advice).toHaveAttribute("data-state", "review");
  await still(page);
  await plate.locator('[data-action="penalty-plus2"]').click();
  await expect(advice).toHaveCount(0);
  await still(page);
  const comment = plate.locator('[data-part="solve-window-comment"]');
  const recon = plate.locator('[data-part="solve-recon"]');
  expect(await comment.evaluate((e) => e.clientHeight)).toBe(
    await recon.evaluate((e) => e.clientHeight),
  );
});
