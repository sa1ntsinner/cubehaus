import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, enlarge, still, tapNewestSolve } from "./helpers";

// Small parts of the phone's timer, its sessions and the solve's window that stand where
// they belong, at the size the screen has room for.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const ready = async (page: Page, query: string) => {
  await page.goto(`/?${query}`);
  await expect(page.locator('main > [data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.evaluate(() => document.fonts.ready);
  await still(page);
};
/** The width of each line a part's words take, top to bottom. */
const lines = (page: Page, part: string) =>
  page
    .locator(part)
    .first()
    .evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const rows = new Map<number, { left: number; right: number }>();
      for (const box of range.getClientRects()) {
        if (!box.width) continue;
        const key = Math.round(box.bottom / 8);
        const row = rows.get(key);
        rows.set(key, {
          left: Math.min(row?.left ?? box.left, box.left),
          right: Math.max(row?.right ?? box.right, box.right),
        });
      }
      return [...rows.values()].map(({ left, right }) => right - left);
    });

test("two cubes' scrambles are read as easily as one, clear of the counts", async ({
  page,
}) => {
  await ready(page, "state=event-333mbf&rows=40&lang=ru&test-seed=42");
  const line = page.locator('main > [data-part="scramble"]');
  expect(
    await line.evaluate((it) =>
      Number.parseFloat(getComputedStyle(it).fontSize),
    ),
  ).toBeGreaterThanOrEqual(18);
  const [moves, entry, time] = [
    await line.boundingBox(),
    await page.locator('main > [data-part="entry"]').boundingBox(),
    await page.locator('main > output[data-part="time"]').boundingBox(),
  ];
  if (!moves || !entry || !time) throw new Error("Missing part");
  expect(moves.x).toBeGreaterThanOrEqual(36);
  expect(moves.x + moves.width).toBeLessThanOrEqual(354);
  expect(moves.y + moves.height).toBeLessThan(entry.y);
  // The time stays on the middle of the screen.
  expect(Math.abs(time.y + time.height / 2 - 422)).toBeLessThan(2);
});

test("the way to read a long scramble part by part starts on the page's margin", async ({
  page,
}) => {
  await ready(page, "state=event-minx&rows=40&lang=ru&test-seed=42");
  expect(
    await action(page, "scramble-read").evaluate(
      (it) =>
        it.getBoundingClientRect().left +
        Number.parseFloat(getComputedStyle(it).paddingInlineStart),
    ),
  ).toBeCloseTo(16, 0);
});

test("an opening group is uncovered by the cards that make way for it", async ({
  page,
}) => {
  await page.goto("/?state=switch-group&lang=ru");
  const group = page.locator(
    '[data-tile="folder"] [data-action="switch-pick"]',
  );
  await expect(group).toBeVisible();
  await still(page);
  await page.evaluate(() => {
    const seen: number[] = [];
    Object.assign(window, { bandSeen: seen });
    const look = () => {
      const band = document.querySelector('[data-part="switch-band"]');
      const next = band?.nextElementSibling;
      if (band && next) {
        const box = band.getBoundingClientRect();
        const cut = /inset\(0(?:px|%)? 0(?:px|%)? ([\d.]+)%/.exec(
          getComputedStyle(band).clipPath,
        );
        const shown = box.bottom - (box.height * Number(cut?.[1] ?? 0)) / 100;
        seen.push(shown - next.getBoundingClientRect().top);
      }
      if (seen.length < 40) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await group.tap();
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, "bandSeen").length))
    .toBe(40);
  expect(
    Math.max(...(await page.evaluate(() => Reflect.get(window, "bandSeen")))),
    // The group's own empty margin, where the cards set out from.
  ).toBeLessThan(5);
});

test("a time over a minute keeps clear of its cube, and +2 and DNF keep their halves", async ({
  page,
}) => {
  await ready(page, "state=event-333&rows=40&final=83450&lang=ru");
  await tapNewestSolve(page);
  const win = page.locator('dialog[data-part="solve-window"]');
  const time = win.locator('[data-part="solve-window-time"]');
  await expect(time).toHaveText("1:23.45");
  await still(page);
  const right = await time.evaluate((it) => {
    const range = document.createRange();
    range.selectNodeContents(it);
    return range.getBoundingClientRect().right;
  });
  const cube = await win
    .locator('[data-part="solve-window-picture"] svg')
    .first()
    .boundingBox();
  expect((cube?.x ?? 0) - right).toBeGreaterThan(20);
  const halves = () =>
    Promise.all(
      ["penalty-plus2", "penalty-dnf"].map(async (name) =>
        Math.round(
          (await win.locator(`[data-action="${name}"]`).boundingBox())?.width ??
            0,
        ),
      ),
    );
  const before = await halves();
  await win.locator('[data-action="penalty-dnf"]').tap();
  await still(page);
  expect(await halves()).toEqual(before);
});

test("a +2 leaves the two penalties their equal halves", async ({ page }) => {
  await ready(page, "state=event-333&rows=40&final=9870&lang=ru");
  await tapNewestSolve(page);
  const win = page.locator('dialog[data-part="solve-window"]');
  const plus2 = win.locator('[data-action="penalty-plus2"]');
  const dnf = win.locator('[data-action="penalty-dnf"]');
  await plus2.tap();
  await expect(plus2).toHaveAttribute("aria-pressed", "true");
  await still(page);
  const [one, other] = [await plus2.boundingBox(), await dnf.boundingBox()];
  expect(Math.abs((one?.width ?? 0) - (other?.width ?? 99))).toBeLessThan(2);
});

for (const final of [19740, 83450])
  test(`a lit DNF of ${final} ms is whole in its half`, async ({ page }) => {
    await ready(page, `state=event-333&rows=40&final=${final}&lang=ru`);
    await tapNewestSolve(page);
    const row = page.locator(
      'dialog[data-part="solve-window"] [data-part="plate-row"][data-wrong]',
    );
    const height = (await row.boundingBox())?.height;
    const dnf = row.locator('[data-action="penalty-dnf"]');
    await dnf.tap();
    await expect(dnf).toHaveAttribute("aria-pressed", "true");
    await still(page);
    const air = await dnf.evaluate((it) => {
      const range = document.createRange();
      range.selectNodeContents(it);
      const [cell, text] = [
        it.getBoundingClientRect(),
        range.getBoundingClientRect(),
      ];
      return Math.min(text.left - cell.left, cell.right - text.right);
    });
    expect(air).toBeGreaterThan(3);
    const plus2 = row.locator('[data-action="penalty-plus2"]');
    const [one, other] = [await plus2.boundingBox(), await dnf.boundingBox()];
    expect(Math.abs((one?.width ?? 0) - (other?.width ?? 99))).toBeLessThan(2);
    expect((await row.boundingBox())?.height).toBe(height);
  });

test("a comment of two lines leaves no word alone on the second", async ({
  page,
}) => {
  await ready(page, "state=event-333&rows=40&lang=ru");
  await page.keyboard.press("c");
  await page
    .locator('[data-part="time-comment-input"]')
    .fill("Хороший крест, но на третьем слоте долго смотрел");
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-part="time-comment"]')).toBeVisible();
  await still(page);
  const [first, second] = await lines(page, '[data-part="time-comment"]');
  expect(second ?? 0).toBeGreaterThan((first ?? 0) * 0.5);
});

test("the word over the Fewest Moves field stands on the middle with the rest", async ({
  page,
}) => {
  await ready(page, "state=event-333fm&rows=40&lang=ru");
  const middle = await page
    .locator('[data-part="entry"]:has([data-part="fm-clock"]) label')
    .evaluate((label) => {
      const range = document.createRange();
      const words = [...label.childNodes].find((it) => it.textContent?.trim());
      if (!words) throw new Error("No word");
      range.selectNode(words);
      const box = range.getBoundingClientRect();
      return box.left + box.width / 2;
    });
  expect(Math.abs(middle - 195)).toBeLessThan(2);
});

test("the message of a history that did not open leaves no word alone", async ({
  page,
}) => {
  await page.goto("/?state=db-failed&lang=ru");
  const message = '[data-part="db-state"][data-kind="failed"]';
  await expect(page.locator(message).first()).toBeVisible();
  const [first, second] = await lines(
    page,
    `${message} [data-part="db-message"], ${message}:not(:has([data-part="db-message"]))`,
  );
  expect(second ?? 999).toBeGreaterThan((first ?? 0) * 0.5);
});

test("large text breaks no session's name with a hyphen", async ({ page }) => {
  await page.goto("/?state=switch-many&lang=ru");
  const name = page.locator('[data-part="switch-label"]').first();
  await expect(name).toBeVisible();
  await page.evaluate(() =>
    document.documentElement.setAttribute("data-large-text", ""),
  );
  expect(await name.evaluate((it) => getComputedStyle(it).hyphens)).toBe(
    "manual",
  );
});

test("New session is the same plate for a few sessions, for many and in a group", async ({
  page,
}) => {
  const forms: string[] = [];
  for (const state of ["switch-few", "switch-groups", "switch-crowd"]) {
    await page.goto(`/?state=${state}&lang=ru`);
    const plate = page
      .locator(
        '[data-action="switch-new"], [data-tile="add"] > [data-action="switch-pick"], [data-action="switch-new-foot"]',
      )
      .last();
    await expect(plate).toBeInViewport({ ratio: 1 });
    await expect(plate).toContainText("Новая сессия");
    await still(page);
    forms.push(
      await plate.evaluate((button) => {
        const { height } = button.getBoundingClientRect();
        const plus = button.querySelector("svg")?.getBoundingClientRect();
        const { borderRadius, fontSize } = getComputedStyle(
          button.querySelector('[data-part="switch-label"]') ?? button,
        );
        return [
          Math.round(height),
          Math.round(plus?.width ?? 0),
          fontSize,
          getComputedStyle(button).borderRadius || borderRadius,
        ].join(" ");
      }),
    );
  }
  expect(new Set(forms).size, forms.join(", ")).toBe(1);
});

for (const [width, height] of [
  [320, 568],
  [390, 844],
] as const)
  test(`at ${width} px and large text New session in a group is whole inside its outline`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await enlarge(page);
    await page.goto("/?state=switch-group&lang=ru");
    await page
      .locator('[data-tile="folder"] [data-action="switch-pick"]')
      .first()
      .tap();
    const plate = page.locator('[data-action="switch-new-foot"]');
    await expect(plate).toBeVisible();
    await still(page);
    const air = await plate.evaluate((it) => {
      const range = document.createRange();
      range.selectNodeContents(it);
      const [cell, text, plus] = [
        it.getBoundingClientRect(),
        range.getBoundingClientRect(),
        it.querySelector("svg")?.getBoundingClientRect(),
      ];
      return Math.min(
        (plus?.left ?? 0) - cell.left,
        text.left - cell.left,
        cell.right - text.right,
      );
    });
    expect(air).toBeGreaterThan(5);
    await expect(plate).toBeInViewport({ ratio: 1 });
  });

test("the picker of a new session opens at its top from a scrolled list", async ({
  page,
}) => {
  await page.goto("/?state=switch-crowd&lang=ru");
  const plate = page.locator('[data-action="switch-new-foot"]');
  await expect(plate).toBeVisible();
  const sheet = page.locator('dialog[data-part="switch"]');
  await sheet.evaluate((it) => it.scrollTo({ top: 200 }));
  await still(page);
  await plate.tap();
  await expect(sheet).toHaveAttribute("data-view", "new");
  expect(await sheet.evaluate((it) => it.scrollTop)).toBe(0);
});

for (const [width, height, large] of [
  [320, 568, false],
  [320, 568, true],
  [390, 844, true],
  [844, 390, false],
  [768, 1024, false],
  [1280, 800, true],
] as const)
  for (const final of [19740, 83450])
    test(`a lit penalty of ${final} ms is whole in an equal half at ${width}×${height}${large ? " and large text" : ""}`, async ({
      page,
    }) => {
      // Opened upright, then turned.
      const turned = height < 500;
      await page.setViewportSize(
        turned ? { width: height, height: width } : { width, height },
      );
      if (large) await enlarge(page);
      await ready(page, `state=event-333&rows=40&final=${final}&lang=ru`);
      const win = page.locator('dialog[data-part="solve-window"]');
      if (width < 700 || turned) await tapNewestSolve(page);
      else await page.locator("main li[data-newest] button").first().tap();
      await expect(win).toBeVisible();
      if (turned) await page.setViewportSize({ width, height });
      const cell = (name: string) =>
        win.locator(`[data-action="penalty-${name}"]`);
      for (const name of ["plus2", "dnf"]) {
        await cell(name).tap();
        await expect(cell(name)).toHaveAttribute("aria-pressed", "true");
        await still(page);
        const [plus2, dnf] = await Promise.all(
          ["plus2", "dnf"].map((each) =>
            cell(each).evaluate((it) => {
              const range = document.createRange();
              range.selectNodeContents(
                it.querySelector('[data-part="cell-name"]') ?? it,
              );
              const [box, text] = [
                it.getBoundingClientRect(),
                range.getBoundingClientRect(),
              ];
              return {
                width: box.width,
                air: Math.min(text.left - box.left, box.right - text.right),
                over: Math.min(text.top - box.top, box.bottom - text.bottom),
              };
            }),
          ),
        );
        if (!plus2 || !dnf) throw new Error("No penalties");
        expect(Math.abs(plus2.width - dnf.width)).toBeLessThan(2);
        for (const { air, over } of [plus2, dnf]) {
          expect(air).toBeGreaterThan(3);
          expect(over).toBeGreaterThanOrEqual(0);
        }
      }
    });
