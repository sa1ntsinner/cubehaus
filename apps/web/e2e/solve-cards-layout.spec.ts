import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { arrived, still } from "./helpers";

// The session as cards (DESIGN.md section 8, *Past solves*): three in a row on a phone,
// each result whole, a penalty said in words as well as in colour, no averages; the row of
// three on the timer is the same cards, and becomes the list's first three as it opens.

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

/** `[ms, penalty, comment]` as another timer's file has them, the newest first. */
type Made = readonly [number, (0 | 2000 | -1)?, string?];

async function open(page: Page, solves: readonly Made[]) {
  await page.addInitScript(() => {
    localStorage.setItem("cubehaus.welcome", "seen");
  });
  await page.goto("/");
  await expect(page.locator('[data-action="session-switch"]')).toBeEnabled();
  await page.goto("/#/settings/data");
  const input = page.locator('[data-action="import-file"] input');
  await expect(input).toBeEnabled();
  // No one has chosen a file before Settings stands. Opened on the way in, the preview put
  // WebKit's place on the page off by its own height, and the press on Import missed.
  await arrived(page);
  const newest = Math.floor(new Date(2025, 5, 14, 20).getTime() / 1000);
  const rows = solves.map(([ms, penalty = 0, comment = ""], index) => [
    [penalty, ms],
    "R2 U' F2 D L2 B' R U2 F' D2 L B2 U R' D' F L' U B",
    comment,
    // Five to a day at first, then fifty.
    newest -
      Math.floor(index < 10 ? index / 5 : index / 50 + 2) * 86_400 -
      index,
  ]);
  await input.setInputFiles({
    name: "solves.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      JSON.stringify({
        session1: rows.reverse(),
        properties: {
          sessionData: JSON.stringify({
            1: { name: "Cards", opt: {}, rank: 1 },
          }),
        },
      }),
    ),
  });
  await page.locator('[data-action="import-confirm"]').click();
  await expect(page.locator('[data-part="data-result"]')).toHaveText(/^Added/);
  await page.goto("/#/");
  await expect(
    page.locator('main > [data-part="file"] li[data-newest]'),
  ).toBeVisible();
}

const heads: readonly Made[] = [
  [9_990],
  [62_450],
  [10_860, 2000],
  [13_240, -1, "Lockup"],
  [602_450],
];
const many = (count: number): Made[] => [
  ...heads,
  ...Array.from(
    { length: count - heads.length },
    (_, index): Made => [
      9_000 + ((index * 7_919) % 11_000),
      index % 29 === 0 ? 2000 : index % 41 === 0 ? -1 : 0,
    ],
  ),
];

const list = (page: Page) => page.locator('dialog[data-part="solve-history"]');
const share = (page: Page) =>
  list(page).evaluate((element) => element.style.getPropertyValue("--p"));
const press = (page: Page) =>
  page.locator('main > [data-part="file"] li[data-solve-id]').nth(1).tap();

/** Every card in view, with whether its words are whole and inside it. */
const cards = (page: Page) =>
  list(page)
    .locator("li[data-solve-id]")
    .evaluateAll((all) =>
      all.map((card) => {
        const box = card.getBoundingClientRect();
        const words = [
          ...card.querySelectorAll('[data-part="card-text"] > span'),
        ];
        return {
          left: Math.round(box.left),
          right: box.right,
          top: Math.round(box.top),
          text: words.map((word) => word.textContent),
          size: Number.parseFloat(
            getComputedStyle(words[0] as Element).fontSize,
          ),
          whole: words.every((word) => {
            const inner = word.getBoundingClientRect();
            return (
              inner.left >= box.left + 4 &&
              inner.right <= box.right - 4 &&
              inner.top >= box.top &&
              inner.bottom <= box.bottom &&
              getComputedStyle(word).textOverflow !== "ellipsis"
            );
          }),
        };
      }),
    );

for (const width of [320, 390, 430])
  test(`at ${width}px three cards stand in a row, with whole results and a penalty in words`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await open(page, many(60));
    await press(page);
    await expect.poll(() => share(page)).toBe("1");
    const all = await cards(page);
    expect(all.every(({ whole }) => whole)).toBe(true);
    expect(all.every(({ size }) => size >= 16)).toBe(true);
    expect(new Set(all.map(({ left }) => left)).size).toBe(3);
    expect(all.slice(0, 3).every(({ top }) => top === all[0]?.top)).toBe(true);
    expect(Math.max(...all.map(({ right }) => right))).toBeLessThanOrEqual(
      width - 15,
    );
    expect(all.slice(0, 4).map(({ text }) => text)).toEqual([
      ["9.99"],
      ["1:02.45"],
      ["12.86", "+2"],
      ["DNF", "13.24"],
    ]);
    await expect(list(page)).not.toContainText(/ao5|ao12/);
    // Each is said with its date; the comment's mark is on the fourth.
    const said = list(page).locator('[data-action="history-show"]');
    await expect(said.nth(2)).toHaveAccessibleName("12.86, +2, 14 June 2025");
    await expect(said.nth(3)).toHaveAccessibleName(
      "DNF, 13.24, 14 June 2025, Lockup",
    );
    await expect(list(page).locator('[data-part="card-comment"]')).toHaveCount(
      1,
    );
    // A day starts a row under its date.
    await expect(
      list(page).locator('[data-part="history-day"]').first(),
    ).toHaveText("14 Jun 2025");
    expect(all[5]?.left).toBe(all[0]?.left);
  });

for (const [way, width, height] of [
  ["upright", 390, 844],
  ["on its side", 844, 390],
] as const)
  test(`${way}, on its way open, every card is whole and the first three never leave the hand`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page, many(120));
    const three = page.locator('main > [data-part="file"] li[data-solve-id]');
    const from = await three.evaluateAll((all) =>
      all.map((card) => {
        const { x, y, width, height } = card.getBoundingClientRect();
        return { x, y, width, height };
      }),
    );
    const frames = await page.evaluate(
      () =>
        new Promise<
          {
            p: number;
            first: { x: number; y: number; width: number; height: number }[];
            cut: string[];
          }[]
        >((done) => {
          const seen: Parameters<typeof done>[0] = [];
          const button = document.querySelectorAll<HTMLElement>(
            'main > [data-part="file"] li[data-solve-id] button',
          )[1];
          const look = () => {
            const dialog = document.querySelector<HTMLElement>(
              'dialog[data-part="solve-history"]',
            );
            if (dialog) {
              const cut: string[] = [];
              // What a part is cut by: any box between it and the sheet that clips.
              for (const part of dialog.querySelectorAll(
                'li[data-solve-id], [data-part="card-text"], [data-part="history-find"], [data-part="history-find"] > input, [data-part="history-day"], [data-action="dialog-close"]',
              )) {
                const box = part.getBoundingClientRect();
                if (box.top > innerHeight || box.width === 0) continue;
                if (box.left < 0 || box.right > innerWidth)
                  cut.push(`${part.tagName} leaves the screen`);
                for (
                  let around = part.parentElement;
                  around && around !== dialog;
                  around = around.parentElement
                ) {
                  const style = getComputedStyle(around);
                  if (style.clipPath !== "none") cut.push("a clip path");
                  if (style.overflowX === "visible") continue;
                  const edge = around.getBoundingClientRect();
                  if (
                    box.left < edge.left - 0.5 ||
                    box.right > edge.right + 0.5 ||
                    box.top < edge.top - 0.5 ||
                    // Under the foot of the screen there is nobody to see it.
                    (box.bottom > edge.bottom + 0.5 &&
                      edge.bottom < innerHeight - 0.5)
                  )
                    cut.push(`${part.tagName} by ${around.tagName}`);
                }
              }
              seen.push({
                p: Number(dialog.style.getPropertyValue("--p")),
                first: [0, 1, 2].map((index) => {
                  const { x, y, width, height } = (
                    dialog.querySelector(`li[data-index="${index}"]`) as Element
                  ).getBoundingClientRect();
                  return { x, y, width, height };
                }),
                cut,
              });
              if (seen.at(-1)?.p === 1 && seen.length > 1) {
                done(seen);
                return;
              }
            }
            requestAnimationFrame(look);
          };
          button?.dispatchEvent(
            new MouseEvent("click", { bubbles: true, detail: 1 }),
          );
          look();
        }),
    );
    expect(frames.length).toBeGreaterThan(3);
    if (width > height) {
      const last = frames.at(-1)?.first[0];
      const previous = frames.at(-2)?.first[0];
      if (!last || !previous) throw new Error("missing final frames");
      expect(Math.abs(last.x - previous.x)).toBeLessThan(1);
    }
    for (const { p, cut } of frames) expect(cut, `at ${p}`).toEqual([]);
    // It starts on the timer's three cards, to the pixel, and only grows from there.
    const start = frames[0];
    if (start?.p === 0)
      for (const [index, box] of start.first.entries())
        for (const side of ["x", "y", "width", "height"] as const)
          expect(
            Math.abs(box[side] - (from[index]?.[side] ?? Number.NaN)),
            `${side} of ${index}`,
          ).toBeLessThan(1);
    for (let index = 1; index < frames.length; index++)
      expect(frames[index]?.first[0]?.width ?? 0).toBeGreaterThanOrEqual(
        (frames[index - 1]?.first[0]?.width ?? 0) - 0.5,
      );
  });

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [844, 390],
] as const)
  test(`opening at ${width}×${height}, a solve with a comment keeps its time and its mark where the timer had them`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page, [
      [10_690, 0, "Cross"],
      [15_020, 2000, "Inspection"],
      [11_060],
      [12_340],
    ]);
    await still(page);
    // Its frames are drawn here one at a time, so that none is missed.
    const seen = await page.evaluate(async () => {
      const file = 'main > [data-part="file"]';
      const wide =
        document.querySelector(`${file} li[data-card]`)?.getBoundingClientRect()
          .width ?? Number.NaN;
      const read = (cards: Iterable<Element>) =>
        [...cards].slice(0, 3).flatMap((card) => {
          const plate = card.getBoundingClientRect();
          return [
            ...card.querySelectorAll(
              '[data-part="card-text"] > :first-child, [data-part="solve-noted"], [data-part="card-comment"]',
            ),
          ].map((part) => {
            const box = part.getBoundingClientRect();
            return {
              // As on a card of the timer's own width: the plate grows on the way.
              x: ((box.x + box.width / 2 - plate.x) / plate.width - 0.5) * wide,
              y: box.y + box.height / 2 - plate.y - plate.height / 2,
              height: box.height,
            };
          });
        });
      const timer = read(document.querySelectorAll(`${file} li[data-card]`));
      let waiting: FrameRequestCallback[] = [];
      let now = performance.now();
      performance.now = () => now;
      window.requestAnimationFrame = (call) => waiting.push(call);
      window.cancelAnimationFrame = () => {
        waiting = [];
      };
      document
        .querySelector(`${file} li[data-solve-id] button`)
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      const frames: { p: number; parts: ReturnType<typeof read> }[] = [];
      for (let turn = 0; turn < 400 && frames.at(-1)?.p !== 1; turn++) {
        await new Promise((next) => setTimeout(next));
        const dialog = document.querySelector<HTMLElement>(
          'dialog[data-part="solve-history"]',
        );
        if (dialog)
          frames.push({
            p: Number(dialog.style.getPropertyValue("--p")),
            parts: read(dialog.querySelectorAll("li[data-index]")),
          });
        now += 4;
        const calls = waiting;
        waiting = [];
        for (const call of calls) call(now);
      }
      return { timer, frames };
    });
    const [first] = seen.frames;
    const last = seen.frames.at(-1);
    expect(first?.p).toBe(0);
    expect(last?.p).toBe(1);
    expect(seen.timer).toHaveLength(5);
    const same = (
      one: typeof seen.timer | undefined,
      other: typeof seen.timer | undefined,
      said: string,
    ) => {
      expect(one).toHaveLength(5);
      for (const [index, part] of (one ?? []).entries())
        for (const side of ["x", "y", "height"] as const)
          expect(
            Math.abs(part[side] - (other?.[index]?.[side] ?? Number.NaN)),
            `${side} of ${index}, ${said}`,
          ).toBeLessThan(1.5);
    };
    same(first?.parts, seen.timer, "as it leaves the timer");
    for (const [index, frame] of seen.frames.entries())
      if (index > 0)
        same(frame.parts, seen.frames[index - 1]?.parts, `at ${frame.p}`);
  });

test("thousands of solves scroll with only the cards round the view built", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await open(page, many(3000));
  await press(page);
  await expect.poll(() => share(page)).toBe("1");
  const scroller = list(page).locator('[data-part="history-scroll"]');
  const built = () => list(page).locator("li[data-solve-id]").count();
  const end = await scroller.evaluate((element) => element.scrollHeight);
  expect(end).toBeGreaterThan(60_000);
  for (const at of [0.2, 0.5, 0.8, 1]) {
    await scroller.evaluate((element, share) => {
      element.scrollTop = element.scrollHeight * share;
    }, at);
    // Cards stand in the middle of the screen wherever it was thrown to.
    await expect
      .poll(() =>
        page.evaluate(() =>
          [300, 330, 360, 390].some((y) =>
            document.elementFromPoint(70, y)?.closest("li[data-solve-id]"),
          ),
        ),
      )
      .toBe(true);
    expect(await built()).toBeLessThan(130);
  }
  await expect(list(page).locator('li[aria-posinset="3000"]')).toBeInViewport();
  // Pressed there, it folds back onto the newest three.
  await list(page).locator('[data-action="dialog-close"]').tap();
  await expect(list(page)).toHaveCount(0);
  await expect(
    page.locator('main > [data-part="file"] li[data-newest]'),
  ).toContainText("9.99");
});

test("the row of cards moves nothing on the timer, however many there are", async ({
  page,
}) => {
  await open(page, [[12_000]]);
  const parts = () =>
    page.evaluate(() =>
      [
        'output[data-part="time"]',
        '[data-part="stats"]',
        '[data-part="scramble-picture"]',
        'footer[data-part="status-line"]',
      ].map((part) => {
        const box = document
          .querySelector(`main > ${part}`)
          ?.getBoundingClientRect();
        // A time's own width is its figures'.
        return part.startsWith("output")
          ? [box?.y, box?.height]
          : [box?.x, box?.y, box?.width, box?.height];
      }),
    );
  const row = page.locator('main > [data-part="file"]');
  const one = await row.boundingBox();
  const before = await parts();
  await expect(row.locator("li")).toHaveCount(1);
  for (const [from, to] of [
    [320, 568],
    [430, 932],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width: from, height: to });
    const [box, time, picture] = await Promise.all([
      row.boundingBox(),
      page.locator('main > output[data-part="time"]').boundingBox(),
      page.locator('main > [data-part="scramble-picture"]').boundingBox(),
    ]);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.y ?? 0).toBeGreaterThanOrEqual(
      (time?.y ?? 0) + (time?.height ?? 0),
    );
    expect(box?.x ?? 0).toBeGreaterThan(
      (picture?.x ?? 0) + (picture?.width ?? 0),
    );
  }
  expect(await parts()).toEqual(before);
  expect(await row.boundingBox()).toEqual(one);
});

for (const [width, height] of [
  [375, 548],
  [320, 568],
  [568, 320],
  [844, 390],
] as const)
  test(`at ${width}×${height} a penalty and comment leave the enlarged time and cards in place`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?state=stopped&sizes=150,150,150,150,150");
    const time = page.locator('main > output[data-part="time"]');
    const row = page.locator('main > [data-part="file"]');
    const cards = row.locator("[data-card]");
    await expect(cards).toHaveCount(3);
    await still(page);
    const before = await time.boundingBox();
    const file = await row.boundingBox();
    if (!before || !file) throw Error("missing time or cards");
    await page.keyboard.press("Digit2");
    await expect(page.locator('[data-part="time-note"]')).toContainText("+ 2");
    await still(page);
    expect(await time.boundingBox()).toEqual(before);
    await page.keyboard.press("KeyC");
    const field = page.locator('[data-part="time-comment-input"]');
    await field.fill("Late inspection\nRecovered on the last pair");
    await field.press("Enter");
    const comment = page.locator('[data-part="time-comment"]');
    await expect(comment).toContainText("Recovered");
    await still(page);
    expect(await time.boundingBox()).toEqual(before);
    expect(await row.boundingBox()).toEqual(file);
    expect(
      await cards.evaluateAll((all) =>
        all.map((card) => card.getBoundingClientRect().height),
      ),
    ).toEqual([44, 44, 44]);
    const saved = await comment.boundingBox();
    const footer = await page.locator("main > footer").boundingBox();
    if (!saved || !footer) throw Error("missing comment or footer");
    expect(saved.y + saved.height).toBeLessThan(footer.y);
    if (height > width) expect(saved.y + saved.height).toBeLessThan(file.y);
    else expect(saved.x + saved.width).toBeLessThan(file.x);
  });

test("picked cards keep their result colours inside an accent ring", async ({
  page,
}) => {
  await open(page, [[10_690], [15_020, 2000], [13_060, -1], ...many(60)]);
  const row = page.locator('main > [data-part="file"] li[data-card]');
  await still(page);
  const colours = () =>
    row.evaluateAll((items) =>
      items.map((card) => getComputedStyle(card).backgroundColor),
    );
  const before = await colours();
  expect(new Set(before).size).toBe(3);
  const first = row.first().locator("button");
  await first.dispatchEvent("pointerdown", { pointerType: "touch" });
  await expect(row.first()).toHaveAttribute("data-selected", "true");
  await first.dispatchEvent("pointerup", { pointerType: "touch" });
  await row.nth(1).tap();
  await row.nth(2).tap();
  await expect(page.locator("li[data-card][data-selected]")).toHaveCount(3);
  await still(page);
  expect(await colours()).toEqual(before);
  const rings = await row.evaluateAll((items) => {
    const probe = document.createElement("i");
    probe.style.boxShadow = "inset 0 0 0 2px var(--accent)";
    document.body.append(probe);
    const ring = getComputedStyle(probe).boxShadow;
    probe.remove();
    return items.map((item) => getComputedStyle(item).boxShadow === ring);
  });
  expect(rings).toEqual([true, true, true]);
});

test("a comment mark clears the figures even with a penalty", async ({
  page,
}) => {
  await open(page, [
    [10_690, 0, "Cross"],
    [15_020, 2000, "Inspection"],
    [13_060, -1, "Lockup"],
  ]);
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await still(page);
    const gaps = await page.locator("main li[data-card]").evaluateAll((items) =>
      items.map((card) => {
        const mark = card.querySelector('[data-part="solve-noted"]');
        const text = card.querySelector('[data-part="card-text"]');
        if (!mark || !text) throw new Error("missing comment or result");
        const gap =
          mark.getBoundingClientRect().top -
          text.getBoundingClientRect().bottom;
        return gap / Number.parseFloat(getComputedStyle(card).fontSize);
      }),
    );
    expect(gaps).toHaveLength(3);
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(0.25);
  }
  await press(page);
  await expect.poll(() => share(page)).toBe("1");
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await still(page);
    const gaps = await list(page)
      .locator('[data-part="card-comment"]')
      .evaluateAll((marks) =>
        marks.flatMap((mark) => {
          const box = mark.getBoundingClientRect();
          const lines = mark.previousElementSibling?.children;
          if (!lines?.length) throw new Error("missing result");
          return [...lines].map((line) => {
            const { right, bottom } = line.getBoundingClientRect();
            const gap = Math.max(box.left - right, box.top - bottom);
            return gap / Number.parseFloat(getComputedStyle(line).fontSize);
          });
        }),
      );
    expect(gaps).toHaveLength(5);
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(0.25);
  }
});

test("a selected penalty keeps its own fill around the result", async ({
  page,
}) => {
  await page.goto("/?state=browsing&bulk=120&lang=en&theme=dark");
  const selected = page.locator(
    '[data-card][data-shown][data-penalty="plus2"]',
  );
  await expect(selected).toBeVisible();
  const result = await selected.evaluate((e) => {
    const card = e.getBoundingClientRect();
    const text = e
      .querySelector('[data-part="card-text"]')
      ?.getBoundingClientRect();
    if (!text) throw Error("Missing card text");
    const style = getComputedStyle(e);
    const sample = document.createElement("span");
    sample.style.backgroundColor = "var(--card-plus)";
    e.append(sample);
    const penalty = getComputedStyle(sample).backgroundColor;
    sample.remove();
    return {
      inside:
        text.left >= card.left &&
        text.right <= card.right &&
        text.top >= card.top &&
        text.bottom <= card.bottom,
      fill: style.backgroundColor,
      penalty,
    };
  });
  expect(result.inside).toBe(true);
  expect(result.fill).toBe(result.penalty);
});
