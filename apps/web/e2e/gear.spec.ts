import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { choose } from "./helpers";

// The gear guide (DESIGN.md section 14j): three short pages reached from Settings, and the
// person's own cube, which the set-up starts from.

const action = (page: Page, name: string) =>
  page.locator(`[data-action="${name}"]`);
const step = (page: Page, place: string) =>
  page.locator(`[data-part="gear-step"][data-place="${place}"]`);
const at = (state: string, route: string, lang = "en") =>
  `/?state=${state}&lang=${lang}&theme=dark${route}`;

const door = (page: Page) => page.locator('[data-setting="myCube"] a');

test("Cubes and lube in Settings opens the guide by click or Enter and Escape returns there", async ({
  page,
}) => {
  await page.goto(at("session", "#/settings/timer"));
  await expect(door(page)).toHaveAccessibleName("Cubes and lube");
  await expect(door(page).locator('[data-part="row-value"]')).toHaveCount(0);
  await door(page).click();
  await expect(page.locator('main[data-part="gear"] h1')).toHaveText(
    "Cubes and lube",
  );
  // Nothing is known of the person's cube: what to buy comes first.
  await expect(
    page.locator('[data-page="buy"][role="tabpanel"]'),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/settings\/timer$/);
  await expect(door(page)).toBeVisible();
  await door(page).press("Enter");
  await expect(page.locator('#gear-page[data-page="buy"]')).toBeVisible();
  await page.keyboard.press("2");
  await expect(step(page, "core")).toBeVisible();
  await page.keyboard.press("?");
  await expect(page.locator('[data-part="keys-help"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-part="keys-help"]')).toHaveCount(0);
  await expect(step(page, "core")).toBeVisible();
});

// Start each visit on its own screen. A hash change alone would push Progress over Settings.
for (const [from, query] of [
  ["#/settings/timer", "смазка"],
  ["#/progress", "lube"],
  ["#/", "gear"],
] as const)
  test(`Find from ${from} opens the guide above Settings`, async ({ page }) => {
    await page.goto(at("gear-gan16", from, "ru"));
    if (from === "#/settings/timer")
      await action(page, "settings-search").click();
    else {
      await expect(
        page.locator(
          from === "#/"
            ? '[data-action="session-switch"]'
            : 'main[data-part="progress"] h1',
        ),
      ).toBeVisible();
      await page.keyboard.press("ControlOrMeta+KeyK");
    }
    await page.locator('[data-part="palette-query"]').fill(query);
    const result = page.locator('[data-action-id="setting.myCube"]');
    await expect(result).toContainText("Кубы и смазка");
    await result.click();
    await expect(page.locator('#gear-page[data-page="setup"]')).toBeVisible();
    await action(page, "gear-close").click();
    await expect(page).toHaveURL(/#\/settings\/timer$/);
    await expect(door(page)).toContainText("GAN 16 MagLev");
  });

test("the cube told is kept, and the set-up starts from it", async ({
  page,
}) => {
  await page.goto("/#/gear/mine");
  await action(page, "gear-cube").click();
  await page.locator('[data-part="case-search"]').fill("gan 16 maglev");
  await page.locator('[data-action="gear-item"][data-id="gan-16"]').click();
  await expect(action(page, "gear-cube")).toHaveText("GAN 16 MagLev");
  await expect(action(page, "gear-cube")).toBeFocused();
  await choose(page.locator("#gear-force"), "8");
  await choose(page.locator("#gear-magnets"), "strong");
  await expect(page.locator('[data-part="gear-mine"]')).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await page.reload();
  await expect(page.locator("#gear-force")).toHaveAttribute("data-value", "8");
  await page.goto("/#/gear/setup");
  await page.locator('[data-part="gear-goal"] [data-value="control"]').click();
  await expect(step(page, "tension")).toContainText("8 → 9 of 12");
  // Its magnets are the strongest already, and MagLev has no springs to lube.
  await expect(step(page, "magnets")).toHaveCount(0);
  await expect(step(page, "core")).toHaveCount(0);
  await expect(step(page, "tracks")).toBeVisible();
});

test("a cube the list does not have is kept by its name", async ({ page }) => {
  await page.goto(at("learn-fast", "#/gear/mine"));
  await action(page, "gear-cube").click();
  await page.locator('[data-part="case-search"]').fill("Grandpa's 3x3");
  await action(page, "gear-name").click();
  await expect(action(page, "gear-cube")).toHaveText("Grandpa's 3x3");
  await expect(page.locator("#gear-feel")).toBeVisible();
  await expect(page.locator("#gear-force")).toHaveCount(0);
});

test("the way back closes the list of cubes first", async ({ page }) => {
  await page.goto(at("gear-gan16", "#/gear"));
  await action(page, "gear-mine").click();
  await action(page, "gear-cube").click();
  await expect(page.locator('[data-part="case-search"]')).toBeVisible();
  // The window has its entry in the history a moment after it opens.
  await expect
    .poll(() => page.evaluate(() => history.state?.cubehausWindows))
    .toBe(1);
  await page.goBack();
  await expect(page.locator('dialog[data-for="gear"]')).toHaveCount(0);
  await expect(page.locator('[data-part="gear-mine"]')).toBeVisible();
  await page.goBack();
  await expect(page.locator("#gear-page")).toBeVisible();
});

test("a solver's set-up has its source, and asks nothing of the network", async ({
  page,
  baseURL,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (!request.url().startsWith(baseURL ?? "")) asked.push(request.url());
  });
  await page.goto(at("gear-gan16", "#/gear/pros/leo-borromeo"));
  await expect(step(page, "core")).toContainText("Silicone Lube Weight 5");
  await expect(step(page, "pieces")).toContainText("Silk");
  const source = page.locator('[data-part="gear-source"]');
  await expect(source).toHaveAttribute(
    "href",
    "https://www.thecubicle.com/products/leos-gan-11-m-pro-3x3",
  );
  await expect(source).toHaveAttribute("rel", /noopener/);
  expect(asked.filter((url) => url.startsWith("http"))).toEqual([]);
});

test("with no network the guide is whole and its sources wait", async ({
  page,
  context,
}) => {
  await page.goto(at("gear-gan16", "#/gear/pros"));
  await expect(step(page, "tension")).toBeVisible();
  await context.setOffline(true);
  const source = page.locator('[data-part="gear-source"]').first();
  await expect(source).toHaveAttribute("aria-disabled", "true");
  await expect(source).not.toHaveAttribute("href");
  await page.keyboard.press("2");
  await expect(step(page, "pieces").first()).toBeVisible();
  await context.setOffline(false);
  await expect(
    page.locator('[data-part="gear-source"]').first(),
  ).toHaveAttribute("href", /^https:/);
});

for (const [width, height] of [
  [320, 568],
  [360, 740],
  [390, 844],
  [844, 390],
  [768, 1024],
  [1440, 900],
] as const)
  test(`no page of it runs out of ${width}x${height}, in Russian`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const [state, route] of [
      ["learn-fast", "#/gear/buy"],
      ["gear-gan16", "#/gear/buy"],
      ["gear-own-name", "#/gear/setup"],
      ["gear-gan16", "#/gear/pros"],
      ["gear-own-name", "#/gear/mine"],
    ] as const) {
      await page.goto(at(state, route, "ru"));
      await expect(page.locator('main[data-part="gear"] h1')).toBeVisible();
      await expect(
        page.locator('#gear-page, [data-part="gear-mine"]').first(),
      ).toBeVisible();
      const out = await page.evaluate(() =>
        [
          ...document.querySelectorAll<HTMLElement>(
            'main[data-part="gear"] :is(a, button, p, h1, h2, svg)',
          ),
        ]
          .filter((each) => !each.closest('[data-look="segmented"]'))
          .filter((each) => {
            const box = each.getBoundingClientRect();
            return box.width > 0 && (box.left < 0 || box.right > innerWidth);
          })
          .map((each) => each.textContent),
      );
      expect(out, `${state} ${route}`).toEqual([]);
      // The rows of tabs and choices show every word whole; only a solver's cubes may scroll.
      const cut = await page.evaluate(() =>
        [
          ...document.querySelectorAll<HTMLElement>(
            ':is([data-part="gear-pages"], [data-part="gear-shelf"], [data-part="gear-goal"]) [data-part="plate-option"]',
          ),
        ]
          .filter((each) => {
            const box = each.getBoundingClientRect();
            const row = each
              .closest('[data-look="segmented"]')
              ?.getBoundingClientRect();
            return (
              !row ||
              box.left < row.left - 1 ||
              box.right > row.right + 1 ||
              box.right > innerWidth ||
              each.scrollWidth > each.clientWidth + 1
            );
          })
          .map((each) => each.textContent),
      );
      expect(cut, `${state} ${route}`).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
        `${state} ${route}`,
      ).toBeLessThanOrEqual(0);
    }
  });

for (const [width, height] of [
  [768, 1024],
  [1440, 900],
] as const)
  test(`the cubes to buy stand on one line across ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(at("learn-fast", "#/gear/buy"));
    const picks = page.locator('[data-part="gear-picks"] > li');
    await expect(picks).toHaveCount(3);
    const boxes = await picks.evaluateAll((all) =>
      all.map((each) => {
        const { top, right } = each.getBoundingClientRect();
        return { top: Math.round(top), right };
      }),
    );
    expect(new Set(boxes.map(({ top }) => top)).size).toBe(1);
    // The line is filled, not left half empty.
    expect(boxes[2]?.right).toBeGreaterThan(width * 0.9);
  });

test("C is local to the guide and an unknown name in the address is put right", async ({
  page,
}) => {
  await page.goto(at("learn-fast", "#/trainers"));
  await expect(page.locator('main[data-part="practice"]')).toBeVisible();
  await expect(page.locator('main a[href^="#/gear"]')).toHaveCount(0);
  await page.keyboard.press("c");
  await page.keyboard.press("?");
  const keys = page.locator('[data-part="keys-help"]');
  await expect(keys).toBeVisible();
  await expect(keys).not.toContainText("Gear");
  await expect(keys).not.toContainText("Cubes and lube");
  await page.goto(at("session", "#/settings/timer"));
  await expect(door(page)).toBeVisible();
  await page.keyboard.down("c");
  await door(page).press("Enter");
  await expect(page.locator('#gear-page[data-page="buy"]')).toBeVisible();
  await page.keyboard.down("c");
  await page.keyboard.up("c");
  await expect(page.locator('main[data-part="gear"] h1')).toHaveText(
    "Cubes and lube",
  );
  await page.keyboard.press("c");
  await expect(action(page, "gear-cube")).toBeVisible();
  await page.goto(at("learn-fast", "#/gear/pros/nobody"));
  await expect(page.locator("#gear-setup")).toBeVisible();
  await expect.poll(() => new URL(page.url()).hash).toBe("#/gear/pros");
});

test("a screen reader hears the cube with its field, and whose set-up it is", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(at("gear-gan16", "#/gear/mine"));
  await expect(
    page.getByRole("button", { name: "Cube GAN 16 MagLev" }),
  ).toBeVisible();
  await page.goto(at("learn-fast", "#/gear/pros/leo-borromeo"));
  await expect(
    page.getByRole("tabpanel", { name: "Leo Borromeo" }),
  ).toBeVisible();
});

test("the ring of the last plate stands whole inside its row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(at("learn-fast", "#/gear/buy", "ru"));
  const row = page.locator('[data-part="gear-shelf"]');
  await row.locator('[data-value="smart"]').click();
  // Where the ring is told to stand, whatever part of a pixel the words' widths end on.
  const past = await row.evaluate(async (each) => {
    const plates = each.querySelector<HTMLElement>('[data-part="plate-list"]');
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    const seen: string[] = [];
    for (let pad = 6; pad < 9; pad += 0.1) {
      each.style.setProperty("--opt-pad", `${pad.toFixed(1)}px`);
      for (const option of each.querySelectorAll<HTMLElement>(
        '[data-part="plate-option"]',
      ))
        option.style.setProperty("--opt-pad", `${pad.toFixed(1)}px`);
      await frame();
      await frame();
      const right = plates?.style.getPropertyValue("--plate-r") ?? "";
      if (right.startsWith("-")) seen.push(`${pad.toFixed(1)}: ${right}`);
    }
    return seen;
  });
  expect(past).toEqual([]);
});

test("the guide says who published a set-up, whose lubes a recipe names, and when it was read", async ({
  page,
}) => {
  await page.goto(at("learn-fast", "#/gear/pros"));
  const guide = page.locator("#gear-page");
  await expect(guide).toContainText("From GAN and shops");
  await expect(guide).toContainText("Checked December 2026.");
  await page.goto(at("learn-fast", "#/gear/setup"));
  await expect(guide).toContainText(
    "The shop's own lubes: LUBEST PRO, Adheron.",
  );
  await expect(step(page, "pieces")).toHaveCount(1);
  await expect(step(page, "pieces")).toContainText("DNM-37");
  await page.goto(at("learn-fast", "#/gear/buy"));
  await expect(guide).toContainText("Checked December 2026.");
  // No page about a smart cube was opened: what is said of them is the timer's own.
  await page.locator('[data-value="smart"]').click();
  await expect(page.locator('[data-part="gear-picks"] > li')).toHaveCount(2);
  await expect(page.locator('[data-part="gear-source"]')).toHaveCount(0);
  await expect(guide).not.toContainText("Checked");
});

test("the row above Smart cube has the whole label and the chosen name on a phone", async ({
  page,
}) => {
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto(at("gear-gan16", "#/settings/timer", "ru"));
    await expect(door(page)).toHaveAccessibleName(
      "Кубы и смазка GAN 16 MagLev",
    );
    const smart = page.locator(
      '[data-setting="myCube"] + [data-setting="smartCube"] a',
    );
    await expect(smart).toBeVisible();
    const left = async (row: ReturnType<typeof door>) =>
      (await row.locator("span").first().boundingBox())?.x;
    expect(await left(door(page))).toBe(await left(smart));
    await page.goto(at("gear-own-name", "#/settings/timer", "ru"));
    const value = door(page).locator('[data-part="row-value"]');
    await expect(value).toContainText("2016");
    expect(
      await door(page).evaluate((row) => row.scrollWidth - row.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
});

test("what is said of the links stands clear of them", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ["buy", "setup", "pros"]) {
    await page.goto(at("learn-fast", `#/gear/${route}`));
    const note = page.locator('[data-part="gear-after"]').last();
    await expect(note).toBeVisible();
    const gap = await note.evaluate((each) => {
      const links = [...document.querySelectorAll('[data-part="gear-source"]')];
      return (
        each.getBoundingClientRect().top -
        Math.max(...links.map((link) => link.getBoundingClientRect().bottom))
      );
    });
    expect(gap, route).toBeGreaterThanOrEqual(12);
  }
});

test("on a phone on its side two steps beside each other have their titles on one line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(at("learn-fast", "#/gear/setup", "ru"));
  const titles = page.locator('[data-part="gear-step"] h2');
  await expect(titles).toHaveCount(4);
  const tops = await titles.evaluateAll((all) =>
    all.map((each) => Math.round(each.getBoundingClientRect().top)),
  );
  expect(tops[0]).toBe(tops[1]);
  expect(tops[2]).toBe(tops[3]);
});

test("whoever has the second lube on is still told to put it on over the first", async ({
  page,
}) => {
  await page.goto(at("gear-gan16", "#/gear/mine"));
  await action(page, "gear-pieces").click();
  await page.locator('[data-action="gear-item"][data-id="dnm-37"]').click();
  await expect(action(page, "gear-pieces")).toHaveText("DNM-37");
  await page.goBack();
  await page.goto(at("gear-gan16", "#/gear/setup"));
  await expect(step(page, "pieces")).toContainText("Once the first lube");
});

test("the catalogue loads only on the way from Settings into the guide", async ({
  page,
}) => {
  const chunks: string[] = [];
  page.on("request", (request) => {
    if (/\/Gear-[\w-]+\.js$/.test(request.url())) chunks.push(request.url());
  });
  await page.goto(at("gear-gan16", "#/settings/timer"));
  await expect(door(page)).toContainText("GAN 16 MagLev");
  expect(chunks).toEqual([]);
  await door(page).click();
  await expect(step(page, "pieces")).toBeVisible();
  expect(chunks).toHaveLength(1);
});

test("the fields of My cube start level with its heading", async ({ page }) => {
  await page.goto(at("gear-gan16", "#/gear/mine"));
  const heading = page.locator('main[data-part="gear"] h1');
  const labels = page.locator('[data-part="gear-mine"] label');
  await expect(labels.first()).toBeVisible();
  const edge = await heading.evaluate((el) => el.getBoundingClientRect().left);
  for (const x of await labels.evaluateAll((rows) =>
    rows.map((row) => row.getBoundingClientRect().left),
  ))
    expect(x).toBeCloseTo(edge, 0);
});

test("a cube entered by name can be forgotten too", async ({ page }) => {
  await page.goto("/#/gear/mine");
  const cube = action(page, "gear-cube");
  await cube.click();
  const search = page.locator('[data-part="case-search"]');
  await search.fill("Home cube");
  await search.press("Enter");
  await expect(cube).toHaveText("Home cube");
  await cube.click();
  const clear = action(page, "gear-clear");
  await expect(clear).toBeVisible();
  await clear.click();
  await expect(page.locator("#gear-feel")).toHaveCount(0);
  await expect(page.locator('[data-part="gear-mine"]')).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await page.reload();
  await expect(cube).not.toHaveText("Home cube");
  await expect(page.locator("#gear-feel")).toHaveCount(0);
});
