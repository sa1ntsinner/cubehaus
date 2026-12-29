import { expect, test } from "@playwright/test";

test.use({
  hasTouch: true,
  viewport: { width: 320, height: 568 },
  reducedMotion: "reduce",
});

test("both set actions keep their words inside the plate", async ({ page }) => {
  await page.goto(
    "/?state=train-mastery&lang=ru&algorithms=1#/train/oh-pll/learn",
  );
  const buttons = page.locator('[data-part="part-foot"] > a');
  await expect(buttons).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready);
  for (const button of await buttons.all()) {
    expect(
      await button.evaluate((el) => {
        const text = document.createRange();
        text.selectNodeContents(el);
        const b = el.getBoundingClientRect();
        return Array.from(text.getClientRects()).every(
          (r) =>
            r.left >= b.left &&
            r.right <= b.right &&
            r.top >= b.top &&
            r.bottom <= b.bottom,
        );
      }),
    ).toBe(true);
  }
});

for (const state of ["drill-cross", "db-memory", "db-failed"]) {
  test(`${state} clears the session and navigation row`, async ({ page }) => {
    await page.goto(`/?state=${state}&lang=ru`);
    const message = page.locator(
      state === "drill-cross"
        ? '[data-part="notice"]'
        : 'footer [data-part="db-state"]',
    );
    await expect(message).toBeVisible();
    await expect
      .poll(() =>
        message.evaluate((el) => {
          const foot = document.querySelector('[data-part="sessions"]');
          return (
            (foot?.getBoundingClientRect().top ?? 0) -
            el.getBoundingClientRect().bottom
          );
        }),
      )
      .toBeGreaterThanOrEqual(12);
  });
}

test("average header leaves the same margins as the solve list", async ({
  page,
}) => {
  await page.goto("/?state=average-full&lang=ru");
  await page.getByText(/^ao5/).first().click();
  const box = page.locator(
    '[data-part="average-window"] [data-part="solve-window-box"]',
  );
  await expect(box).toBeVisible();
  expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});

test("the editor keeps both metrics together and the step readable", async ({
  page,
}) => {
  await page.goto("/?state=recon-partial&lang=ru");
  const foot = page.locator('[data-part="recon-foot"]');
  const metric = foot.locator('[data-action="recon-metric"]');
  await expect(metric).toBeVisible();
  expect(
    await metric.evaluate((el) => {
      const tps = el.nextElementSibling?.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return tps && tps.top < box.bottom && tps.left >= box.right;
    }),
  ).toBe(true);
  expect(
    await foot
      .locator('[data-part="choice-value"]')
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBe(0);
});

for (const [path, part] of [
  ["oll/practice/attack", "atk-cases"],
  ["pair/practice", "tr-pickers"],
] as const) {
  test(`${path} fits the full task above the action`, async ({ page }) => {
    await page.goto(
      `/?state=train-mastery&algorithms=1&lang=ru#/trainers/${path}`,
    );
    const task = page.locator(`[data-part="${part}"]`);
    await expect(task).toBeVisible({ timeout: 15000 });
    await expect
      .poll(() =>
        task.evaluate((el) => {
          const bottom = el.getBoundingClientRect().bottom;
          for (
            let parent: Element | null = el;
            parent;
            parent = parent.parentElement
          ) {
            if (
              getComputedStyle(parent).overflowY !== "visible" &&
              (parent.getBoundingClientRect().bottom < bottom - 1 ||
                (parent === el && el.scrollHeight > el.clientHeight + 1))
            )
              return false;
          }
          return bottom <= innerHeight;
        }),
      )
      .toBe(true);
  });
}

test("the mistake menu leaves the solve header clear", async ({ page }) => {
  await page.goto("/?state=solve-window&lang=ru");
  await page.locator('[data-action="solve-mark"]').click();
  const menu = page.locator('[data-part="solve-mark-place"] [role="menu"]');
  await expect(menu).toBeVisible();
  const header = page.locator('[data-part="solve-window-head"]');
  const edge = await header.evaluate((el) => el.getBoundingClientRect().bottom);
  await expect
    .poll(() => menu.evaluate((el) => el.getBoundingClientRect().top))
    .toBeGreaterThanOrEqual(edge);
});

test("Find labels fit their own tiles", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=train-mastery&lang=en&algorithms=1#/trainers/all");
  await page.locator("input:visible").first().fill("pll");
  const word = page
    .locator('[data-part="cell-word"]')
    .filter({ hasText: "PLL left hand" })
    .first();
  await expect(word).toBeVisible();
  expect(
    await word.evaluate((el) => {
      const b = el.getBoundingClientRect();
      const link = el.closest("a")?.getBoundingClientRect();
      return link && b.left >= link.left - 1 && b.right <= link.right + 1;
    }),
  ).toBe(true);
});

test("the desktop scramble arrows stay inside the window", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=fm&lang=en");
  const arrow = page.locator('[data-action="scramble-next"]').first();
  await expect(arrow).toBeVisible();
  await expect
    .poll(() => arrow.evaluate((el) => el.getBoundingClientRect().right))
    .toBeLessThanOrEqual(1440);
});

test("the two rows of the solve plate share a divider", async ({ page }) => {
  await page.goto("/?state=solve-window&lang=ru");
  const mark = page.locator('[data-part="solve-mark-place"]');
  await expect(mark).toBeVisible();
  expect(
    await mark.evaluate((el) => {
      const row = el.parentElement?.getBoundingClientRect();
      return (
        row &&
        Math.abs(el.getBoundingClientRect().left - row.left - row.width / 2)
      );
    }),
  ).toBeLessThanOrEqual(1);
});

test.describe("desktop case panel", () => {
  test.use({ hasTouch: false, viewport: { width: 1440, height: 900 } });
  for (const path of [
    "pll/learn/c/pll-03210132",
    "vls/learn/ub-ul/c/vls-0110-1020",
  ]) {
    test(`the sticky header cannot cover the ${path} panel`, async ({
      page,
    }) => {
      await page.goto(
        `/?state=train-mastery&algorithms=1&lang=ru#/train/${path}`,
      );
      const panel = page.locator('[data-part="train-case-room"]');
      await expect(panel).toBeVisible();
      const header = page.locator('[data-part="part-way"]').first();
      const left = await panel.evaluate(
        (el) => el.getBoundingClientRect().left,
      );
      expect(
        await header.evaluate((el) => el.getBoundingClientRect().right),
      ).toBeLessThanOrEqual(left);
    });
  }
});

for (const [state, width, height] of [
  ["recon-edit", 390, 844],
  ["recon-seven", 390, 844],
  ["recon-edit", 320, 568],
  ["recon-seven", 320, 568],
] as const) {
  test(`${state} keeps short step comments with their moves at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(`/?state=${state}&lang=en`);
    const scroll = page.locator('[data-part="recon-scroll"]');
    await expect(scroll).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(
      await scroll.evaluate((el) => {
        const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
        const rows = el.querySelectorAll('[data-part="recon-line"]');
        const count = el.getBoundingClientRect().height / lineHeight;
        return (
          rows.length > 0 &&
          Array.from(rows).every(
            (row) => row.getBoundingClientRect().height <= lineHeight + 1,
          ) &&
          Math.abs(Math.round(count) - count) < 0.05
        );
      }),
    ).toBe(true);
  });
}
test("the mistake menu leaves no sliver of the cube above it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=solve-window&lang=en");
  await page.locator('[data-action="solve-mark"]').click();
  const menu = page.locator('[data-part="solve-mark-place"] [role="menu"]');
  await expect(menu).toBeVisible();
  await expect
    .poll(() =>
      menu.evaluate((el) => {
        const cube = document.querySelector(
          '[data-part="solve-window-picture"]',
        );
        if (!cube) return false;
        const visible =
          el.getBoundingClientRect().top - cube.getBoundingClientRect().top;
        return visible <= 0 || visible >= 12;
      }),
    )
    .toBe(true);
});
test("the first tour card clears the timer on a short phone", async ({
  page,
}) => {
  await page.goto("/?state=session&lang=ru#/tour");
  const card = page.locator('[data-part="tour-card"]');
  await expect(card).toBeVisible();
  await expect
    .poll(() =>
      card.evaluate((el) => {
        const time = document
          .querySelector('output[data-part="time"]')
          ?.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        return time && Math.max(time.top - box.bottom, box.top - time.bottom);
      }),
    )
    .toBeGreaterThanOrEqual(8);
});

for (const width of [320, 390]) {
  test(`Metronome centres the moves between two full targets at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.goto(
      "/?state=train-mastery&algorithms=1&test-seed=5#/trainers/slow/practice",
    );
    const line = page.locator('[data-part="slow-scramble"]');
    const next = line.locator('[data-action="scramble-next"]');
    await expect(next).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const step of [0, 1]) {
      if (step) await next.click();
      const previous = line.locator('[data-action="scramble-previous"]');
      await expect(previous).toBeInViewport({ ratio: 1 });
      await expect(next).toBeInViewport({ ratio: 1 });
      const margin = await line.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return Math.abs(box.left + box.right - innerWidth);
      });
      expect(margin).toBeLessThanOrEqual(1);
    }
  });
}

test("the learning frame clears the side stickers", async ({ page }) => {
  await page.goto("/?state=train-mastery&algorithms=1#/train/pll/learn");
  const picture = page
    .locator(
      '[data-part="train-case-list"] [data-know="learning"] > [data-part="know-picture"]',
    )
    .first();
  await expect(picture).toBeVisible();
  expect(
    await picture.evaluate((el) =>
      parseFloat(getComputedStyle(el).outlineOffset),
    ),
  ).toBeGreaterThan(0);
});
