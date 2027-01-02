import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, enlarge, setResultEntry, still } from "./helpers";

// Small parts of the timer that stand where they belong, and stay there.

const ready = async (page: Page, query: string) => {
  await page.goto(`/?${query}`);
  await expect(page.locator('main > [data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.evaluate(() => document.fonts.ready);
};

test("an achievement is said only while its solve stands", async ({ page }) => {
  await ready(page, "state=event-333&rows=60&bulk=60&lang=en");
  await setResultEntry(page, "typing");
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("cubehaus.achievements.seen")),
    )
    .not.toBeNull();
  const field = page.locator('[data-part="entry-input"]');
  await field.fill("4.90");
  await field.press("Enter");
  const said = page
    .locator('[data-part="notice"]')
    .filter({ hasText: /sub-5/ });
  await expect(said).toBeVisible();
  await action(page, "penalty-dnf").click();
  // Well before its four seconds are over.
  await expect(said).toHaveCount(0, { timeout: 1500 });
  await action(page, "undo").click();
  await expect(said).toBeVisible();
});

for (const [width, height] of [
  [1440, 900],
  [1024, 768],
  [768, 1024],
  [900, 600],
] as const)
  test(`at ${width}×${height} the keyboard's start button covers no result`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await ready(page, "state=event-333&rows=40");
    const start = action(page, "timer-activate");
    await page.keyboard.press("Tab");
    await start.focus();
    await expect(start).toBeInViewport({ ratio: 1 });
    const under = await start.evaluate((button) => {
      const box = button.getBoundingClientRect();
      return [
        ...document.querySelectorAll(
          'main > output, main > [data-part="stats"], main > [data-part="scramble-picture"] svg, main li[data-card], main > [data-part="scramble"], main > footer > *',
        ),
      ]
        .filter((part) => {
          const at = part.getBoundingClientRect();
          return (
            at.width > 0 &&
            at.left < box.right &&
            at.right > box.left &&
            at.top < box.bottom &&
            at.bottom > box.top
          );
        })
        .map((part) => part.outerHTML.slice(0, 60));
    });
    expect(under).toEqual([]);
  });

for (const [width, height] of [
  [1440, 900],
  [1024, 768],
] as const)
  test(`at ${width}×${height} the scramble's steps stand on its middle at every size`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await ready(page, "state=event-333&rows=40&test-seed=7");
    const apart = () =>
      page.evaluate(() => {
        const middle = (boxes: DOMRect[]) =>
          (Math.min(...boxes.map(({ top }) => top)) +
            Math.max(...boxes.map(({ bottom }) => bottom))) /
          2;
        const line = middle(
          [
            ...document.querySelectorAll(
              'main > [data-part="scramble"] [data-move]',
            ),
          ].map((move) => move.getBoundingClientRect()),
        );
        return Math.max(
          ...["previous", "next"].map((way) => {
            const step = document.querySelector(
              `[data-action="scramble-${way}"]`,
            );
            if (!step) throw new Error("Missing step");
            return Math.abs(middle([step.getBoundingClientRect()]) - line);
          }),
        );
      });
    await page
      .locator('main > [data-part="scramble"]')
      .hover({ position: { x: 60, y: 10 } });
    for (let size = 100; size <= 150; size += 10) {
      await expect.poll(apart, { message: `${size} %` }).toBeLessThan(4);
      await page.keyboard.press("+");
      await still(page);
    }
  });

for (const [width, height, touch] of [
  [1440, 900, false],
  [768, 1024, true],
  [390, 844, true],
] as const)
  test.describe(`a card at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch });
    test("a comment moves no result in its card and covers none", async ({
      page,
    }) => {
      await ready(page, "state=event-333&rows=40");
      const card = page.locator("main li[data-card][data-newest]");
      const read = () =>
        card.evaluate((li) => {
          const words = (part: Element | null | undefined) => {
            if (!part?.textContent) return null;
            const range = document.createRange();
            range.selectNodeContents(part);
            const box = range.getBoundingClientRect();
            return {
              top: box.top,
              bottom: box.bottom,
              middle: (box.top + box.bottom) / 2,
            };
          };
          const at = li.getBoundingClientRect();
          const text =
            li.querySelector('[data-part="card-text"]') ??
            li.querySelector('[data-part="file-figures"]');
          const figures = text?.firstElementChild ?? text;
          return {
            top: at.top,
            bottom: at.bottom,
            size: figures ? getComputedStyle(figures).fontSize : "",
            text: words(text),
            mark: words(li.querySelector('[data-part="solve-marks"]')),
          };
        });
      const comment = async (words: string) => {
        await page.keyboard.press("c");
        await page.locator('[data-part="time-comment-input"]').fill(words);
        await page.keyboard.press("Enter");
        await expect(card.locator('[data-part="solve-marks"]')).toHaveCount(
          words ? 1 : 0,
        );
        await still(page);
      };
      for (const penalty of ["", "2", "d"]) {
        if (penalty) await page.keyboard.press(penalty);
        await still(page);
        const plain = await read();
        await comment("pair");
        const marked = await read();
        expect(marked.size, penalty).toBe(plain.size);
        expect(
          Math.abs((marked.text?.middle ?? 0) - (plain.text?.middle ?? 99)),
          penalty,
        ).toBeLessThan(penalty ? 4 : 1);
        // Inside its card, with air over it.
        expect((marked.text?.top ?? 0) - marked.top).toBeGreaterThan(3);
        expect(marked.mark?.bottom ?? 999).toBeLessThanOrEqual(
          marked.bottom + 1,
        );
        await comment("");
      }
    });
  });

test("the pointer on the session's plate changes its ground alone", async ({
  page,
}) => {
  await ready(page, "state=event-333&rows=40");
  const plate = action(page, "session-switch");
  const drawn = () =>
    plate.evaluate((button) => {
      const { boxShadow, borderRadius, backgroundColor } =
        getComputedStyle(button);
      const { x, y, width, height } = button.getBoundingClientRect();
      return {
        edge: [boxShadow, borderRadius, x, y, width, height].join(" "),
        backgroundColor,
      };
    });
  await page.mouse.move(700, 300);
  const rest = await drawn();
  await plate.hover();
  await expect
    .poll(async () => (await drawn()).backgroundColor)
    .not.toBe(rest.backgroundColor);
  await page.waitForTimeout(250);
  expect((await drawn()).edge).toBe(rest.edge);
});

for (const [width, height] of [
  [1440, 900],
  [768, 1024],
] as const)
  test(`at ${width}×${height} a +2 and a comment together leave the time and the averages still`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await ready(page, "state=event-333&rows=40");
    const places = () =>
      page.evaluate(() =>
        ["main > output", 'main > [data-part="stats"]'].map((part) =>
          Math.round(
            document.querySelector(part)?.getBoundingClientRect().top ?? 0,
          ),
        ),
      );
    const before = await places();
    await page.keyboard.press("2");
    await expect(page.locator('[data-part="time-note"]')).toBeVisible();
    expect(await places()).toEqual(before);
    for (const words of [
      "pair",
      "lost the last pair, then looked for it in every slot but the right one, a pity",
    ]) {
      await page.keyboard.press("c");
      await page.locator('[data-part="time-comment-input"]').fill(words);
      await page.keyboard.press("Enter");
      const comment = page.locator('[data-part="time-comment"]');
      await expect(comment).toContainText(words);
      expect(await places()).toEqual(before);
      // Beside what the penalty added, clear of the cards.
      const [note, said, cards] = await Promise.all([
        page.locator('[data-part="time-note"]').boundingBox(),
        comment.boundingBox(),
        page.locator("main li[data-card]").first().boundingBox(),
      ]);
      expect(said?.x ?? 0).toBeGreaterThan((note?.x ?? 0) + (note?.width ?? 0));
      expect((said?.x ?? 0) + (said?.width ?? 0)).toBeLessThan(cards?.x ?? 0);
    }
  });

test("the menu of a session's card hangs from its own button", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=switch&lang=ru");
  const cards = page.locator('[data-part="switch"] li[data-tile="session"]');
  const menu = page.locator('[data-part="switch-menu"]');
  await expect(cards.nth(4)).toBeVisible();
  // The right card of the first row has some pixels too few under it in the popover.
  const at = 1;
  const more = cards.nth(at).locator('[data-action="switch-more"]');
  await cards.nth(at).hover();
  await more.click();
  await expect(menu).toBeVisible();
  await still(page);
  const [button, card, box] = [
    await more.boundingBox(),
    await cards.nth(at).boundingBox(),
    await menu.boundingBox(),
  ];
  if (!button || !card || !box) throw new Error("No card or no menu");
  // Under its card and over no other card's column, whole in the window.
  expect(box.y - (card.y + card.height)).toBeGreaterThanOrEqual(0);
  expect(box.y - (card.y + card.height)).toBeLessThan(12);
  expect(box.x).toBeGreaterThanOrEqual(card.x - 1);
  expect(box.x).toBeLessThan(button.x + button.width);
  expect(box.y + box.height).toBeLessThanOrEqual(900);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
});

for (const [width, height] of [
  [1440, 900],
  [1280, 800],
] as const)
  test(`at ${width}×${height} no card's menu leaves the sessions' popover or lies on the session button`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const state of ["switch", "switch-few"]) {
      await page.goto(`/?state=${state}&lang=ru`);
      const popover = page.locator('dialog[data-part="switch"]');
      const cards = popover.locator('li[data-tile="session"]');
      const menu = page.locator('[data-part="switch-menu"]');
      await expect(cards.nth(1)).toBeVisible();
      await still(page);
      for (let at = 0; at < (await cards.count()); at++) {
        await cards.nth(at).hover();
        await cards.nth(at).locator('[data-action="switch-more"]').click();
        await expect(menu).toBeVisible();
        await still(page);
        const [around, box, button] = await Promise.all([
          popover.boundingBox(),
          menu.boundingBox(),
          page.locator('[data-action="session-switch"]').boundingBox(),
        ]);
        if (!around || !box || !button) throw new Error("Nothing to measure");
        const foot = box.y + box.height;
        expect(foot).toBeLessThanOrEqual(around.y + around.height);
        // One lower than the menu lends it the window over it.
        if (around.height > box.height + 16)
          expect(box.y).toBeGreaterThanOrEqual(around.y);
        expect(foot).toBeLessThanOrEqual(button.y);
        await page.keyboard.press("Escape");
        await expect(menu).toHaveCount(0);
      }
    }
  });

for (const [width, height] of [
  [1280, 800],
  [768, 1024],
] as const)
  test(`at ${width}×${height} and large text a +2 and its comment leave the averages still`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await enlarge(page);
    await ready(page, "state=event-333&rows=40");
    const top = () =>
      page
        .locator('main > [data-part="stats"]')
        .evaluate((it) => it.getBoundingClientRect().top);
    const before = await top();
    await page.keyboard.press("2");
    await expect(page.locator('[data-part="time-note"]')).toBeVisible();
    await still(page);
    expect(Math.abs((await top()) - before)).toBeLessThan(0.6);
    await page.keyboard.press("c");
    await page.locator('[data-part="time-comment-input"]').fill("lost a pair");
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-part="time-comment"]')).toBeVisible();
    await still(page);
    expect(Math.abs((await top()) - before)).toBeLessThan(0.6);
  });
