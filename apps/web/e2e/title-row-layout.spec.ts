import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The rows at the head of the places' first screens (DESIGN.md section 17h): from one place
// to the next nothing in them moves, and what stands under them has one rhythm.

const places = [
  ["learn-ten", "#/trainers", '[data-action="practice-find"]'],
  ["progress", "#/progress", '[data-action="find"]'],
  ["session", "#/competition", '[data-action="find"]'],
  ["session", "#/settings/timer", '[data-action="settings-search"]'],
] as const;

async function row(page: Page, find: string) {
  return page.evaluate((find) => {
    const title = document.querySelector("main h1")?.getBoundingClientRect();
    const glyph = document
      .querySelector(`main ${find} svg`)
      ?.getBoundingClientRect();
    if (!title || !glyph) throw new Error("no title row");
    return {
      title: title.top + title.height / 2,
      left: title.left,
      glyph: glyph.top + glyph.height / 2,
      right: document.documentElement.clientWidth - glyph.right,
    };
  }, find);
}

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [820, 1180],
  [1280, 800],
] as const)
  test(`at ${width} px the title and the magnifier stand in one place on every first screen`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const rows = [];
    for (const [state, hash, find] of places) {
      // A page of its own each time: only the address changed, it would stand on the last.
      await page.goto("about:blank");
      await page.goto(`/?state=${state}&algorithms=1&lang=ru${hash}`);
      await expect(page.locator(`main ${find} svg`)).toBeVisible();
      rows.push(await row(page, find));
    }
    const [first] = rows;
    if (!first) throw new Error("no rows");
    for (const each of rows) {
      expect(Math.abs(each.glyph - each.title)).toBeLessThanOrEqual(1);
      expect(Math.abs(each.title - first.title)).toBeLessThanOrEqual(1);
      expect(Math.abs(each.right - first.right)).toBeLessThanOrEqual(1);
      // The picture ends as far from the page's edge as the title starts.
      const rail = width >= 700;
      if (!rail)
        expect(Math.abs(each.right - each.left)).toBeLessThanOrEqual(1);
    }
  });

for (const width of [320, 390, 1280])
  test(`search stays in place after a push from the timer at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const rows = [];
    for (const [state, hash, find] of places) {
      await page.goto(`/?state=${state}&algorithms=1&lang=en`);
      await expect(
        page.locator('[data-action="session-switch"]'),
      ).toBeEnabled();
      await page.evaluate((next) => {
        location.hash = next;
      }, hash);
      await expect(page.locator(`main ${find} svg`)).toBeVisible();
      await expect(page.locator("html")).not.toHaveAttribute("data-nav", /./);
      rows.push(await row(page, find));
    }
    const [first] = rows;
    if (!first) throw new Error("no rows");
    for (const each of rows) {
      expect(Math.abs(each.glyph - first.glyph)).toBeLessThanOrEqual(1);
      expect(Math.abs(each.right - first.right)).toBeLessThanOrEqual(1);
    }
  });

for (const lang of ["en", "ru"])
  for (const width of [320, 390])
    test(`on a phone of ${width} px Progress has its sections in the title's line, whole (${lang})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/?state=progress&lang=${lang}#/progress`);
      const tabs = page.locator('[data-part="progress-tabs"]');
      await expect(tabs).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const [title, row, find] = await Promise.all([
        page.locator("main h1").boundingBox(),
        tabs.boundingBox(),
        page.locator('main [data-action="find"]').boundingBox(),
      ]);
      if (!title || !row || !find) throw new Error("no row");
      expect(
        Math.abs(row.y + row.height / 2 - title.y - title.height / 2),
      ).toBeLessThanOrEqual(1);
      expect(row.x).toBeGreaterThanOrEqual(title.x + title.width);
      expect(row.x + row.width).toBeLessThanOrEqual(find.x + 1);
      await expect(tabs).not.toHaveAttribute("data-more-end");
      await expect(tabs).not.toHaveAttribute("data-more-start");
    });

// With one session there is no row of them, with several there is.
for (const state of ["progress", "progress-scopes"])
  for (const width of [390, 1280])
    test(`at ${width} px Days begins as far under what is over it as Overview (${state})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      const under = async (hash: string, what: string) => {
        await page.goto("about:blank");
        await page.goto(`/?state=${state}&lang=en${hash}`);
        const body = page.locator(`[data-part="${what}"]`);
        await expect(body).toBeVisible();
        return body.evaluate((body) => {
          const over =
            document.querySelector('[data-part="progress-bar"]') ??
            document.querySelector('[data-part="progress-heading"]');
          return (
            body.getBoundingClientRect().top -
            (over?.getBoundingClientRect().bottom ?? 0)
          );
        });
      };
      const overview = await under("#/progress", "progress-top");
      const days = await under("#/progress/days", "progress-days");
      expect(Math.abs(days - overview)).toBeLessThanOrEqual(1);
    });

test("a row of plates that all fit is not marked as going on, and one that goes on is cut clean", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?state=session&lang=ru#/people");
  const row = page.locator('main [data-part="settings-sections"]');
  await expect(row).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const cut = await row.evaluate((row) => {
    const last = row.querySelector('[role="tab"]:last-of-type');
    const word = document.createRange();
    if (last) word.selectNodeContents(last);
    return {
      past:
        word.getBoundingClientRect().right - row.getBoundingClientRect().right,
      mask: getComputedStyle(row).maskImage,
    };
  });
  expect(cut.past).toBeLessThanOrEqual(0);
  expect(cut.mask).toBe("none");
});

test("at 1280 px the sessions open over the middle of the name, the time wholly under them", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?state=session&lang=en");
  const name = page.locator('[data-action="session-switch"]');
  await expect(name).toBeEnabled();
  await name.click();
  const sheet = page.locator('dialog[data-part="switch"][data-anchored]');
  await expect(sheet).toBeVisible();
  await sheet.evaluate((it) =>
    Promise.all(it.getAnimations().map(({ finished }) => finished)),
  );
  const [box, plate, time] = await Promise.all([
    sheet.boundingBox(),
    name.boundingBox(),
    page.locator('[data-part="time"]').first().boundingBox(),
  ]);
  if (!box || !plate || !time) throw new Error("no window");
  expect(
    Math.abs(box.x + box.width / 2 - plate.x - plate.width / 2),
  ).toBeLessThanOrEqual(1);
  expect(time.x).toBeGreaterThanOrEqual(box.x);
  expect(time.x + time.width).toBeLessThanOrEqual(box.x + box.width);
  // Nothing of what is timed is seen beside it.
  for (const name of ["scramble", "time", "file"])
    await expect
      .poll(() =>
        page
          .locator(
            `main > [data-part="${name}"], main > :has([data-part="${name}"])`,
          )
          .first()
          .evaluate((it) => getComputedStyle(it).opacity),
      )
      .toBe("0");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('[data-part="time"]').first()).toHaveCSS(
    "opacity",
    "1",
  );
});

test("Settings has its groups in two columns at 1280 px", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const lang of ["en", "ru"]) {
    await page.goto(`/?state=session&lang=${lang}#/settings/timer`);
    const groups = page.locator('main [data-part="settings-group"]');
    await expect(groups.first()).toBeVisible();
    const lefts = await groups.evaluateAll((all) => [
      ...new Set(all.map((each) => Math.round(each.getBoundingClientRect().x))),
    ]);
    expect(lefts).toHaveLength(2);
  }
});
