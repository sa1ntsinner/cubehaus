import { expect, type Page, test } from "@playwright/test";
import { PLL_BOOK } from "../src/trainers/pll-book";

/** What stands on Practice's pages has the room it needs, on the smallest phone and on a wide window. */
const open = (page: Page, route: string, lang = "ru") =>
  page.goto(`/?state=learn-fast&lang=${lang}&test-seed=7${route}`);

test.describe("the smallest phone, in Russian", () => {
  test.use({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
    isMobile: true,
  });

  test("the two sections of Practice stand whole", async ({ page }) => {
    await open(page, "#/trainers");
    const tabs = page.locator('[data-part="practice-sections"]');
    await expect(tabs.locator('[data-part="plate-option"]')).toHaveCount(2);
    await page.evaluate(() => document.fonts.ready);
    expect(
      await tabs.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });

  test("the sets and the exercises begin at the page's edge, their names unbroken", async ({
    page,
  }) => {
    for (const route of ["learn", "exercises"]) {
      await open(page, `#/trainers/${route}`);
      const tiles = page.locator("main ul[data-row] > li");
      await expect(tiles.first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const seen = await page
        .locator("main")
        .last()
        .evaluate((main) => {
          const left = main.querySelector("h1")?.getBoundingClientRect().left;
          const rows = [...main.querySelectorAll("ul[data-row]")];
          return {
            off: rows.filter(
              (row) =>
                Math.abs(
                  (row.firstElementChild?.getBoundingClientRect().left ?? 0) -
                    (left ?? 0),
                ) > 1 || getComputedStyle(row).listStyleType !== "none",
            ).length,
            broken: [
              ...main.querySelectorAll('[data-part="cell-word"] > span'),
            ].flatMap((word) => {
              const letters = document.createRange();
              letters.selectNodeContents(word);
              const lines = new Set(
                [...letters.getClientRects()].map((box) => Math.round(box.top)),
              );
              return lines.size > 1 ? [word.textContent] : [];
            }),
          };
        });
      expect(seen, route).toEqual({ off: 0, broken: [] });
    }
  });

  test("the mark of a word over the cases stands on the word's line, before it", async ({
    page,
  }) => {
    await open(page, "#/train/coll/learn");
    const words = page.locator('[data-part="know-filter"] [data-know]');
    await expect(words.first()).toBeVisible();
    for (const as of ["new", "learning", "known"]) {
      const word = page.locator(
        `[data-part="know-filter"] [data-know="${as}"]`,
      );
      const said = await word.evaluate((button) => {
        const text = document.createRange();
        text.selectNodeContents(button);
        const mark = getComputedStyle(button, "::before");
        return {
          room:
            text.getBoundingClientRect().left -
            button.getBoundingClientRect().left,
          // The space over the word is the finger's, as in every such row.
          finger: mark.position,
          drawn: getComputedStyle(button).backgroundImage !== "none",
        };
      });
      // The mark ends 15 to 18 px in, and the word begins clear of it.
      expect(said.room, as).toBeGreaterThan(21);
      expect(said.finger, as).toBe("absolute");
      expect(said.drawn, as).toBe(true);
    }
  });

  test("the words of a lesson's buttons stay inside them", async ({ page }) => {
    test.skip(!PLL_BOOK, "The book is not shown yet (trainers/pll-book.ts)");
    for (const look of ["edges", "lights-opposite", "block-near"]) {
      await open(page, `#/trainers/pll/guide/${look}`);
      const foot = page.locator('[data-part="look-foot"]');
      await expect(foot).toBeVisible();
      for (const plate of await foot.locator('[data-look="plate"]').all())
        expect(
          await plate.evaluate((el) => {
            const words = document.createRange();
            words.selectNodeContents(el);
            const box = el.getBoundingClientRect();
            const said = words.getBoundingClientRect();
            return (
              said.left >= box.left &&
              said.right <= box.right &&
              said.top >= box.top &&
              said.bottom <= box.bottom
            );
          }),
          look,
        ).toBe(true);
    }
  });

  test("the name of an exercise is whole", async ({ page }) => {
    for (const route of ["cross/practice/cross", "pair/practice"]) {
      await open(page, `#/trainers/${route}`);
      const name = page.locator('[data-part="trainers-head"] > h1');
      await expect(
        page.locator('[data-part="tr-task"]:not([data-phase="loading"])'),
      ).toBeVisible({ timeout: 20_000 });
      await page.evaluate(() => document.fonts.ready);
      expect(
        await name.evaluate((el) => el.scrollWidth - el.clientWidth),
        route,
      ).toBeLessThanOrEqual(1);
    }
  });

  test("the first pair to follow has its question and both drawings on the screen", async ({
    page,
  }) => {
    await open(page, "#/trainers/pair/practice");
    const task = page.locator('[data-trainer="pair"][data-phase="plan"]');
    await expect(task).toBeVisible({ timeout: 20_000 });
    await expect(task.locator('[data-part="tr-how"]')).toBeVisible();
    // The names under the drawings are the last of it, over the button.
    const names = task.locator('[data-part="tr-layer"]');
    await expect(names).toHaveCount(2);
    const button = await task
      .locator('[data-part="tr-actions"] [data-weight="primary"]')
      .boundingBox();
    for (const box of [
      await names.nth(0).boundingBox(),
      await names.nth(1).boundingBox(),
    ])
      expect((box?.y ?? 999) + (box?.height ?? 0)).toBeLessThanOrEqual(
        button?.y ?? 0,
      );
  });
});

for (const [width, height] of [
  [844, 390],
  [390, 844],
  [320, 568],
] as const)
  test(`the four parts have their names over the button at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?state=train-learn&lang=ru#/trainers/learn");
    const names = page.locator('[data-solve-part] > [data-part="cell-word"]');
    await expect(names).toHaveCount(4);
    const go = await page.locator('[data-action="practice-go"]').boundingBox();
    for (const name of await names.all()) {
      const box = await name.boundingBox();
      expect((box?.y ?? 999) + (box?.height ?? 0)).toBeLessThanOrEqual(
        go?.y ?? 0,
      );
    }
  });

test("on a phone's side the X-cross's answers keep clear of the buttons", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await open(page, "#/trainers/xcross/practice");
  const task = page.locator('[data-part="tr-task"][data-trainer="xcross"]');
  const next = task.locator('[data-part="tr-actions"] [data-weight="primary"]');
  await expect(task).toHaveAttribute("data-phase", "ready", {
    timeout: 20_000,
  });
  await next.click();
  await expect(task).toHaveAttribute("data-phase", "plan");
  await next.click();
  await expect(task).toHaveAttribute("data-phase", "revealed");
  const plate = await next.boundingBox();
  const answers = await task.locator('[data-part="tr-aside"]').boundingBox();
  expect((plate?.x ?? 0) + (plate?.width ?? 0)).toBeLessThanOrEqual(
    answers?.x ?? 0,
  );
});

test.describe("a wide window", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the parts of the solve stand together from the left", async ({
    page,
  }) => {
    await page.goto(
      "/?state=learn-fast&algorithms=1&lang=en#/trainers/exercises",
    );
    const all = page.locator('[data-section="f2l"] [data-row] > li');
    await expect(all.nth(1)).toBeVisible();
    const [first, second] = [
      await all.nth(0).boundingBox(),
      await all.nth(1).boundingBox(),
    ];
    expect((second?.x ?? 0) - (first?.x ?? 0)).toBeLessThan(160);
  });

  test("no button at a set's foot is wider than its main one", async ({
    page,
  }) => {
    await open(page, "#/train/pll/learn");
    const plates = page.locator(
      '[data-part="part-foot"] > [data-look="plate"]',
    );
    await expect(plates.first()).toBeVisible();
    const wide = await plates.evaluateAll((all) =>
      all.map((each) => ({
        main: each.getAttribute("data-weight") === "primary",
        width: each.getBoundingClientRect().width,
      })),
    );
    const main = wide.find((each) => each.main)?.width ?? 420;
    for (const { width } of wide) expect(width).toBeLessThanOrEqual(main + 1);
  });
});

test("the main button of Practice and of a set stands at the foot of the page", async ({
  page,
}) => {
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    const at: number[] = [];
    for (const route of ["#/trainers/learn", "#/train/pll/learn"]) {
      await open(page, route);
      const go = page.locator(
        'main [data-part="part-foot"] > [data-weight="primary"]',
      );
      await expect(go).toBeVisible();
      const box = await go.boundingBox();
      // Over the row of places on a phone, over the window's edge on a computer.
      const row = page.locator('[data-part="bar"]');
      const foot =
        width < 700 ? ((await row.boundingBox())?.y ?? Number.NaN) : height;
      at.push(Math.round(foot - (box?.y ?? 0) - (box?.height ?? 0)));
    }
    expect(at[0], `${width}`).toBe(at[1]);
    expect(at[0], `${width}`).toBeLessThanOrEqual(24);
  }
});

test("an exercise says its set once", async ({ page }) => {
  await open(page, "#/trainers/pll/practice/predict", "en");
  await expect(page.locator('[data-part="trainers-head"] > h1')).toHaveText(
    "Predict PLL",
  );
});

test("the steps of a guide are numbered", async ({ page }) => {
  await open(page, "#/trainers/cross/guide", "en");
  const step = page.locator('[data-part="tr-guide"] > ol > li').first();
  await expect(step).toBeVisible();
  expect(await step.evaluate((el) => getComputedStyle(el).listStyleType)).toBe(
    "decimal",
  );
});
