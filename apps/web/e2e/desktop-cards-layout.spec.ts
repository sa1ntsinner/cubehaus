import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  choose,
  keyboardSolve,
  setResultEntry,
  still,
  timerCardCapacity,
} from "./helpers";

const file = (page: Page) => page.locator('main > [data-part="file"]');
const cards = (page: Page) => file(page).locator("li[data-card]");
const list = (page: Page) => file(page).locator('[data-part="solves"]');
const history = (page: Page) =>
  page.locator('dialog[data-part="solve-history"]');
const chevron = (page: Page) =>
  file(page).locator("[data-action=solves-history]");
const solveWindow = (page: Page) =>
  page.locator('dialog[data-part="solve-window"]');

async function ready(page: Page, query: string) {
  await page.goto(`/?${query}`);
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.evaluate(() => document.fonts.ready);
}

for (const [width, height, touch] of [
  [1440, 900, false],
  [768, 1024, true],
  [1024, 768, true],
] as const) {
  test.describe(`at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch });
    test("only whole rows of cards, on the edge of the totals, even in a long session", async ({
      page,
    }) => {
      await ready(page, `state=event-333&rows=40&bulk=2960`);
      await expect(cards(page).first()).toHaveAttribute(
        "aria-setsize",
        "3000",
        { timeout: 2000 },
      );
      await expect(
        file(page).locator('[data-part="solve-no"]:visible'),
      ).toHaveCount(0);
      const box = await list(page).boundingBox();
      if (!box) throw Error("missing cards");
      expect(
        await list(page).evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBe(0);
      const positions = await cards(page).evaluateAll((all) =>
        all.map((card) => {
          const { x, y, width, height } = card.getBoundingClientRect();
          return {
            x,
            y,
            width,
            height,
            r: getComputedStyle(card).borderRadius,
          };
        }),
      );
      const columns = 3;
      expect(positions.length).toBeLessThanOrEqual(
        (Math.ceil(box.height / 48) + 2) * columns,
      );
      const first = positions[0];
      const next = positions[columns];
      if (!first || !next) throw Error("missing row");
      expect(first.height).toBe(44);
      expect(first.r).toBe("10px");
      expect(next.y - first.y).toBe(48);
      expect(next.x).toBe(first.x);
      const total = await file(page)
        .locator('[data-total="best"] [data-stat]')
        .boundingBox();
      if (!total) throw Error("missing total");
      const right = positions[columns - 1];
      if (!right) throw Error("missing column");
      expect(right.x + right.width).toBeCloseTo(total.x + total.width, 0);
      expect(right.y).toBe(first.y);
      expect(right.x).toBeGreaterThan(first.x);
      await list(page).evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await expect(cards(page).last()).toHaveAttribute("aria-posinset", "3000");
      await expect(cards(page).last()).toBeInViewport({ ratio: 1 });
      // The list opens at these same solves: the first one in view is in it too.
      const [oldest = 0] = await wholeCards(page);
      expect(oldest).toBeGreaterThan(2900);
      await chevron(page).click();
      await expect(
        history(page).locator(`li[data-index="${oldest - 1}"]`),
      ).toBeInViewport({ ratio: 1 });
    });
  });
}

test(`keeps the first row in place and leaves an empty session empty`, async ({
  page,
}) => {
  let origin: { x: number; y: number; width: number; height: number } | null =
    null;
  for (const count of [0, 1, 2, 3]) {
    await ready(page, `state=event-333&rows=${count}`);
    await expect(cards(page)).toHaveCount(count, { timeout: 2000 });
    if (count === 0) {
      await expect(file(page).locator("button")).toHaveCount(0);
      continue;
    }
    const first = await cards(page).first().boundingBox();
    origin ??= first;
    expect(first).toEqual(origin);
  }
});

for (const [width, height] of [
  [1024, 768],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const)
  test(`the first card stays put at ${width}×${height} as the session's figures come`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    let origin: unknown;
    // The best and the mean come with the second solve, the best ao5 with the sixth and
    // the best ao12 with the thirteenth.
    for (const count of [1, 2, 5, 6, 12, 13]) {
      await ready(page, `state=event-333&rows=${count}`);
      await expect(cards(page).first()).toHaveAttribute(
        "aria-setsize",
        String(count),
      );
      await timerCardCapacity(list(page));
      const first = await cards(page).first().boundingBox();
      origin ??= first;
      expect(first, `${count} solves`).toEqual(origin);
    }
  });

for (const width of [700, 768, 834, 1024])
  test(`Undo stands clear of the session at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const lang of ["en", "ru"]) {
      await ready(page, `state=event-minx&rows=40&lang=${lang}`);
      const plate = page.locator('main [data-action="session-switch"]');
      const before = await plate.boundingBox();
      await page.keyboard.press("Digit2");
      const undo = page.locator('main [data-action="undo"]');
      await expect(undo).toBeVisible();
      const at = await undo.boundingBox();
      if (!before || !at) throw Error("missing foot");
      expect(before.x + before.width).toBeLessThanOrEqual(at.x);
      // Its place is kept: the session does not move for it.
      expect(await plate.boundingBox()).toEqual(before);
    }
  });

test(`keeps the browsed card and its penalties together`, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page, `state=event-333&rows=40`);
  await page.locator("main").focus();
  await page.keyboard.press("ArrowUp");
  const past = file(page).locator("li[data-card][data-shown]");
  await expect(past).toHaveAttribute("value", "39", { timeout: 2000 });
  await expect(past).toHaveCSS("outline-style", "solid");
  await page
    .locator('[data-part="last-actions"] [data-action="penalty-plus2"]')
    .click();
  await expect(past.locator('[data-part="card-note"]')).toHaveText("+2");
  const foot = page.locator('[data-part="last-actions"]');
  const undo = await foot.locator('[data-action="undo"]').boundingBox();
  const ok = await foot.locator('[data-action="penalty-ok"]').boundingBox();
  if (!undo || !ok) throw Error("Missing penalty actions");
  expect(undo.x + undo.width).toBeLessThanOrEqual(ok.x);
  // Undo reaches into the footer's grid cell. Its centre must still take a press.
  await foot.locator('[data-action="undo"]').click({ timeout: 3000 });
  await expect(past).toHaveAttribute("data-penalty", "ok");
  await foot.locator('[data-action="penalty-plus2"]').click();
  await expect(past).toHaveAttribute("data-penalty", "plus2");
  await page
    .locator('[data-part="last-actions"] [data-action="penalty-dnf"]')
    .click();
  await expect(past.locator('[data-part="solve-time"]')).toHaveText("DNF");
  await expect(past.locator('[data-part="card-note"]')).toHaveText(/\d+\.\d+/);
  await page
    .locator('[data-part="last-actions"] [data-action="solve-delete"]')
    .click();
  await expect(cards(page).first()).toHaveAttribute("aria-setsize", "39");
});

test("the grid fits even an hour", async ({ page }) => {
  await ready(page, "state=long");
  await expect(cards(page).first()).toBeVisible({ timeout: 2000 });
  const widths = await cards(page)
    .first()
    .evaluate((el) => [
      el.clientWidth,
      el.querySelector('[data-part="solve-time"]')?.getBoundingClientRect()
        .width ?? 0,
    ]);
  expect(widths[0]).toBeGreaterThan((widths[1] ?? 0) + 10);
});

test("ao5 and ao12 use their actual windows, including while browsing", async ({
  page,
}) => {
  await ready(page, "state=event-333&rows=40");
  const slot = (id: string) =>
    page.locator(`[data-part="stats-now"] [data-slot="${id}"]`);
  const dropped = file(page).locator("li[data-dropped]");
  await expect(
    file(page).locator("li[data-dropped], li[data-outside]"),
  ).toHaveCount(0);
  await slot("ao5").hover();
  await expect(dropped).toHaveCount(2, { timeout: 2000 });
  const items = await cards(page).evaluateAll((rows) =>
    rows.slice(0, 5).map((el) => ({
      value: Number(el.querySelector("[data-part=solve-time]")?.textContent),
      dropped: el.getAttribute("data-dropped"),
    })),
  );
  items.sort((a, b) => a.value - b.value);
  expect(items.map((i) => i.dropped)).toEqual([
    "best",
    null,
    null,
    null,
    "worst",
  ]);
  await expect(cards(page).nth(4)).toHaveCSS("opacity", "1");
  await expect(cards(page).nth(5)).toHaveCSS("opacity", "0.4");
  await page.mouse.move(10, 10);
  await slot("ao12").focus();
  await expect(cards(page).nth(11)).toHaveCSS("opacity", "1");
  await expect(cards(page).nth(12)).toHaveCSS("opacity", "0.4");
  await page.locator("main").focus();
  await page.keyboard.press("ArrowUp");
  await slot("ao5").hover();
  await expect(cards(page).first()).toHaveCSS("opacity", "0.4");
  await expect(cards(page).nth(5)).toHaveCSS("opacity", "1");
  await expect(cards(page).nth(6)).toHaveCSS("opacity", "0.4");
});

test(`unfolds the same cards and returns them to their places`, async ({
  page,
}) => {
  await ready(page, `state=event-333&rows=40`);
  const source = await cards(page).evaluateAll((all) =>
    all.slice(0, 5).map((card) => {
      const { x, y, width, height } = card.getBoundingClientRect();
      return { x, y, width, height, id: card.getAttribute("data-solve-id") };
    }),
  );
  // Observe the first paint, even if the list loads in the same task as the press.
  const first = await page.evaluate(
    () =>
      new Promise<number[][]>((resolve) => {
        const sample = () => {
          const dialog = document.querySelector(
            'dialog[data-part="solve-history"][open]',
          );
          if (!dialog) return;
          watcher.disconnect();
          resolve(
            [...dialog.querySelectorAll("li[data-card]")]
              .slice(0, 5)
              .map((card) => {
                const { x, y, width, height } = card.getBoundingClientRect();
                return [x, y, width, height];
              }),
          );
        };
        const watcher = new MutationObserver(sample);
        watcher.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
        });
        document
          .querySelector('[data-desk] [data-action="solves-history"]')
          ?.dispatchEvent(
            new MouseEvent("click", { detail: 1, bubbles: true }),
          );
      }),
  );
  expect(first).toHaveLength(5);
  for (const [i, rect] of source.entries()) {
    const dims = first[i];
    if (!dims) throw Error("missing opening card");
    for (const [k, value] of [
      rect.x,
      rect.y,
      rect.width,
      rect.height,
    ].entries())
      expect(dims[k]).toBeCloseTo(value, 0);
  }
  await expect(history(page)).not.toHaveAttribute("data-moving");
  await expect(history(page).locator("li[data-card]").first()).toHaveAttribute(
    "data-solve-id",
    source[0]?.id ?? "",
  );
  await page.mouse.click(240, 350);
  await expect(history(page)).toHaveCount(0);
  for (const [i, { id, ...box }] of source.entries()) {
    await expect(cards(page).nth(i)).toHaveAttribute("data-solve-id", id ?? "");
    expect(await cards(page).nth(i).boundingBox()).toEqual(box);
  }
});

test("a card that wraps fades in on its new row without a sideways jump", async ({
  page,
}) => {
  await ready(page, "state=event-333&rows=40");
  const card = file(page).locator('li[value="38"]');
  const observed = card.evaluate(
    (el) =>
      new Promise((resolve) => {
        const observer = new MutationObserver(() => {
          if (el.getAttribute("aria-posinset") !== "4") return;
          observer.disconnect();
          const file = el.closest('[data-part="file"]');
          if (!file) throw Error("missing file");
          const style = getComputedStyle(el);
          resolve({
            opacity:
              Number(getComputedStyle(file).opacity) * Number(style.opacity),
            transform: style.transform,
            translate: style.translate,
          });
        });
        observer.observe(el, { attributes: true });
      }),
  );
  await keyboardSolve(page);
  await expect(cards(page).first()).toHaveAttribute("aria-setsize", "41");
  const frame = await observed;
  expect(frame).toMatchObject({
    opacity: expect.any(Number),
    transform: "none",
    translate: "none",
  });
  expect((frame as { opacity: number }).opacity).toBeLessThan(0.1);
  await expect(file(page)).toHaveCSS("opacity", "1");
  await expect(card).toHaveCSS("opacity", "1");
});

test("the grid leaves the cards solid for a mean of three", async ({
  page,
}) => {
  await ready(page, "state=event-777&rows=7");
  await expect(page.locator('[data-slot="mo3"]')).toBeVisible();
  await expect(
    file(page).locator("li[data-dropped],li[data-outside]"),
  ).toHaveCount(0, { timeout: 800 });
});

for (const count of [40, 3000]) {
  test(`opens from H with whole rows above the totals at ${count} solves`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await ready(page, `state=event-333&rows=40&bulk=${count - 40}`);
    await page.locator("main").focus();
    await page.keyboard.press("KeyH");
    await expect(history(page).locator("input")).toBeFocused();
    await expect(history(page)).not.toHaveAttribute("data-moving");
    const cut = await history(page)
      .locator("[data-part=history-scroll]")
      .evaluate((el) => {
        const bottom = el.getBoundingClientRect().bottom;
        return [...el.querySelectorAll("li[data-card]")]
          .filter((card) => {
            const box = card.getBoundingClientRect();
            return box.y < bottom - 0.5 && box.bottom > bottom + 0.5;
          })
          .map((li) => li.getAttribute("data-index"));
      });
    expect(cut).toEqual([]);
  });
}
test.describe("a portrait tablet", () => {
  test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true });
  test("the first grid card clears the Russian averages and stays for the second", async ({
    page,
  }) => {
    await ready(page, "state=event-333&rows=1&lang=ru");
    const first = await cards(page).first().boundingBox();
    const averages = await page
      .locator("main [data-part=stats-now]")
      .boundingBox();
    if (!first || !averages) throw Error("Missing first solve");
    expect(first.y + first.height).toBeLessThan(averages.y);
    await ready(page, "state=event-333&rows=2&lang=ru");
    expect(await cards(page).first().boundingBox()).toEqual(first);
  });
});

// Upright the grid stood above the time alone, with fewer solves than the old column had.
for (const [width, height] of [
  [744, 1133],
  [768, 1024],
  [820, 1180],
  [834, 1194],
] as const)
  test.describe(`an upright tablet ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });
    test("the cards stand three in a row down the whole file, beside the time", async ({
      page,
    }) => {
      for (const [state, least] of [
        ["event-333&rows=40", 30],
        ["layout-times", 40],
      ] as const) {
        await ready(page, `state=${state}&bulk=120&test-seed=42`);
        // A notice can still take a line of the foot, and a row of the cards with it.
        await expect(async () => {
          await timerCardCapacity(list(page));
          const { all, foot, end } = await file(page).evaluate((aside) => {
            const list = aside.querySelector('[data-part="solves"]');
            const totals = aside.querySelector('[data-part="stats-totals"]');
            if (!list) throw Error("missing cards");
            const at = list.getBoundingClientRect();
            const under = totals?.getBoundingClientRect();
            return {
              end: at.bottom,
              foot: under?.height
                ? under.top
                : aside.getBoundingClientRect().bottom,
              all: [...list.querySelectorAll("li[data-card]")].map((card) => {
                const time = card.querySelector('[data-part="solve-time"]');
                const box = card.getBoundingClientRect();
                const text = time?.getBoundingClientRect();
                return {
                  x: box.x,
                  width: box.width,
                  height: box.height,
                  inside: box.top >= at.top && box.bottom <= at.bottom,
                  whole:
                    !!text && text.left >= box.left && text.right <= box.right,
                  font: time
                    ? Number.parseFloat(getComputedStyle(time).fontSize)
                    : 0,
                  result: time?.textContent ?? "",
                };
              }),
            };
          });
          expect(all.length).toBeGreaterThanOrEqual(least);
          expect(new Set(all.map(({ x }) => x)).size).toBe(3);
          // No room for one more row over the totals, or the actions.
          expect(foot - end).toBeLessThan(48 + 24);
          for (const card of all) {
            expect(card.inside && card.whole).toBe(true);
            expect(card.width).toBeGreaterThanOrEqual(44);
            expect(card.height).toBe(44);
            expect(card.font).toBeGreaterThanOrEqual(12);
          }
          // Times of either length are set alike.
          const plain = all.filter(({ result }) => /^\d+\.\d\d$/.test(result));
          expect(new Set(plain.map(({ font }) => font)).size).toBe(1);
          await clearMiddle(page);
        }).toPass({ timeout: 8000 });
      }
    });
    test("a longer time leaves the grid's first row in place", async ({
      page,
    }) => {
      const first = async (final: number) => {
        await ready(page, `state=event-333&rows=40&final=${final}`);
        await timerCardCapacity(list(page));
        await clearMiddle(page);
        return cards(page).nth(1).boundingBox();
      };
      const usual = await first(12340);
      const under = await first(9870);
      const minute = await first(75430);
      expect(under).toEqual(usual);
      expect(minute?.y).toBe(usual?.y);
    });
    test("the first time over a minute changes no card's size or place", async ({
      page,
    }) => {
      const places = async (final: number) => {
        await ready(page, `state=event-333&rows=40&final=${final}`);
        const capacity = await timerCardCapacity(list(page));
        await clearMiddle(page);
        return cards(page).evaluateAll(
          (all, capacity) =>
            all.slice(0, capacity).map((card) => {
              const { x, y, width } = card.getBoundingClientRect();
              return [x, y, width];
            }),
          capacity,
        );
      };
      const usual = await places(12340);
      const minute = await places(65430);
      expect(minute.length).toBeGreaterThanOrEqual(15);
      expect(minute).toEqual(usual.slice(0, minute.length));
      await expect(cards(page).first()).toContainText("1:05.43");
    });
  });

test("the grid keeps figures apart when a new day breaks the rows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page, "state=event-333&rows=40");
  await keyboardSolve(page);
  await expect(cards(page).first()).toHaveAttribute("aria-setsize", "41");
  const frames = await page.evaluate(
    () =>
      new Promise<number[]>((done) => {
        const intersections: number[] = [];
        function frame() {
          const sheet = document.querySelector(
            "dialog[data-part=solve-history][open]",
          );
          if (sheet) {
            for (const selector of [
              "li[data-unfold] [data-part=history-time]",
              "li[data-card]",
            ]) {
              const boxes = [...sheet.querySelectorAll(selector)]
                .filter((el) => Number(getComputedStyle(el).opacity) > 0)
                .map((el) => el.getBoundingClientRect());
              for (const [i, r] of boxes.entries()) {
                for (const other of boxes.slice(i + 1)) {
                  const w =
                    Math.min(r.right, other.right) -
                    Math.max(r.left, other.left);
                  const h =
                    Math.min(r.bottom, other.bottom) -
                    Math.max(r.top, other.top);
                  if (w > 1 && h > 1) intersections.push(Math.round(w * h));
                }
              }
            }
            if (!sheet.hasAttribute("data-moving")) return done(intersections);
          }
          requestAnimationFrame(frame);
        }
        document
          .querySelector<HTMLElement>(
            "[data-desk] [data-action=solves-history]",
          )
          ?.click();
        requestAnimationFrame(frame);
      }),
  );
  expect(frames).toEqual([]);
});

test("on a narrow tablet the time and the list move on the same spring", async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await ready(page, "state=event-333&rows=40");
  const result = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const time = document.querySelector("main > output[data-part=time]");
        if (!time) throw Error("Missing time");
        const start = time.getBoundingClientRect().x;
        const steps: { p: number; x: number }[] = [];
        const read = () => {
          const dialog = document.querySelector<HTMLElement>(
            "dialog[data-part=solve-history][open]",
          );
          if (dialog) {
            const p = Number(dialog.style.getPropertyValue("--p"));
            const x = time.getBoundingClientRect().x;
            if (!dialog.hasAttribute("data-moving")) {
              resolve(
                steps.map((step) =>
                  Math.abs(step.x - (start + (x - start) * step.p)),
                ),
              );
              return;
            }
            steps.push({ p, x });
          }
          requestAnimationFrame(read);
        };
        document
          .querySelector<HTMLElement>(
            "[data-desk] [data-action=solves-history]",
          )
          ?.click();
        requestAnimationFrame(read);
      }),
  );
  expect(result.length).toBeGreaterThan(0);
  expect(Math.max(...result)).toBeLessThan(1);
});

for (const direction of ["older", "newer"]) {
  test(`Enter opens the card just across the ${direction} scroll boundary`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await ready(page, "state=event-333&rows=40&bulk=60");
    const capacity = await timerCardCapacity(list(page));
    const height = await list(page).evaluate((el) => el.clientHeight);
    // The oldest card in view, and the first one past the edge.
    const edge = 101 - capacity;
    await file(page).locator("[data-action=solves-history]").focus();
    await page.keyboard.press("Tab");
    await expect(cards(page).first().locator("button")).toBeFocused();
    for (let i = 1; i < capacity; i++) {
      await page.keyboard.press("ArrowUp");
      await expect(page.locator("main")).toHaveAttribute(
        "data-shown-no",
        String(100 - i),
      );
    }
    // Put it on the last row again if browsing already revealed its five.
    await list(page).evaluate((el) => {
      el.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
      el.scrollTop = 0;
    });
    await expect(cards(page).last()).toHaveAttribute("value", String(edge));
    await page.keyboard.press("ArrowUp");
    if (direction === "newer") {
      await expect(page.locator("main")).toHaveAttribute(
        "data-shown-no",
        String(edge - 1),
      );
      await list(page).evaluate((el, top) => {
        el.scrollTop = top;
      }, height);
      await expect(cards(page).first()).toHaveAttribute(
        "value",
        String(edge - 1),
      );
      await page.keyboard.press("ArrowDown");
    }
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-part=solve-window-no]")).toHaveText(
      String(direction === "older" ? edge - 1 : edge),
    );
    expect(await list(page).evaluate((el) => el.scrollTop % 48)).toBe(0);
  });
}

const session = "state=event-333&rows=40&test-seed=42";
const slot = (page: Page, name: string) =>
  page.locator(`main [data-part=stats-now] [data-slot="${name}"]`);

for (const [name, event, steps] of [
  ["ao5", "333", 14],
  ["ao12", "333", 208],
  ["mo3", "777", 0],
] as const) {
  test(`${name} lights exactly the dialog's solves and drops after ${steps} steps`, async ({
    page,
  }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await ready(page, `state=event-${event}&rows=40&bulk=2960`);
    await expect(cards(page).first()).toHaveAttribute("aria-setsize", "3000");
    await page.locator("main").focus();
    for (let i = 0; i < steps; i++) await page.keyboard.press("ArrowUp");
    if (steps)
      await expect(page.locator("main")).toHaveAttribute(
        "data-shown-no",
        String(3000 - steps),
        { timeout: 30000 },
      );
    const button = slot(page, name);
    if (name === "ao12") await button.focus();
    else await button.hover();
    const members = file(page).locator("li[data-card]:not([data-outside])");
    const n = name === "mo3" ? 3 : name === "ao12" ? 12 : 5;
    await expect(members).toHaveCount(n);
    await expect(file(page).locator("li[data-dropped]")).toHaveCount(
      n === 3 ? 0 : 2,
    );
    await expect(members.first()).toBeInViewport({ ratio: 1 });
    await expect(members.last()).toBeInViewport({ ratio: 1 });
    const read = (els: Element[]) =>
      els.map((el) => [
        el.getAttribute("data-solve-id"),
        el.getAttribute("data-dropped"),
      ]);
    const lit = await members.evaluateAll(read);
    await button.click();
    const lines = page.locator(
      "dialog[data-part=average-window] li[data-solve-id]",
    );
    await expect(lines).toHaveCount(n);
    expect(lit.reverse()).toEqual(await lines.evaluateAll(read));
  });
}

test("picked cards keep the list's inset on both drops and outside the five", async ({
  page,
}) => {
  await ready(page, session);
  const card = file(page).locator('li[value="37"]');
  const shadow = await card.evaluate((el) => getComputedStyle(el).boxShadow);
  for (const no of [37, 40, 33])
    await file(page)
      .locator(`li[value="${no}"] button`)
      .click({ modifiers: ["ControlOrMeta"] });
  await expect(file(page).locator("li[data-selected]")).toHaveCount(3);
  await page.mouse.move(10, 10);
  expect(await card.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe(
    shadow,
  );
  await slot(page, "ao5").hover();
  await expect(
    file(page).locator("li[data-dropped][data-selected]"),
  ).toHaveCount(2);
  const picked = file(page).locator("li[data-selected]");
  for (const el of await picked.all()) {
    await expect(el).toHaveCSS("box-shadow", /inset/);
    await expect(el).toHaveCSS("opacity", "1");
  }
});

async function clearMiddle(page: Page) {
  const failures = await page.evaluate(() => {
    const protectedParts = [
      ...document.querySelectorAll(
        "main > output[data-part=time], main [data-part=entry-input],main [data-part=fm-clock],main [data-slot]",
      ),
    ];
    const failed: string[] = [];
    for (const card of document.querySelectorAll("main li[data-card]")) {
      const c = card.getBoundingClientRect();
      for (const part of protectedParts) {
        const t = part.getBoundingClientRect();
        if (
          t.width &&
          t.height &&
          t.bottom > c.top &&
          t.top < c.bottom &&
          t.right > c.left &&
          t.left < c.right
        )
          failed.push(`${part.className} / ${card.textContent}`);
      }
      for (const text of card.querySelectorAll(
        "[data-part=solve-time],[data-part=card-note],[data-part=solve-marks]",
      )) {
        const r = text.getBoundingClientRect();
        if (
          parseFloat(getComputedStyle(text).fontSize) < 12 ||
          r.left < c.left ||
          r.right > c.right ||
          r.top < c.top - 0.5 ||
          r.bottom > c.bottom + 0.5
        )
          failed.push(text.textContent ?? "");
      }
    }
    return failed;
  });
  expect(failures).toEqual([]);
}

for (const [width, height, touch] of [
  [768, 1024, true],
  [1440, 900, false],
] as const) {
  test.describe(`typing on ${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch });
    test("manual entry clears the averages and scrolls to solve one and back", async ({
      page,
    }) => {
      await ready(page, session);
      await setResultEntry(page, "typing");
      const input = page.locator("[data-part=entry-input]");
      await input.fill("12.34");
      await input.press("Enter");
      await expect(cards(page).first()).toHaveAttribute("aria-setsize", "41");
      await clearMiddle(page);
      await list(page).evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await expect(cards(page).last()).toHaveAttribute("value", "1");
      await expect(cards(page).last()).toBeInViewport({ ratio: 1 });
      await list(page).evaluate((el) => {
        el.scrollTop = 0;
      });
      await expect(cards(page).first()).toHaveAttribute("value", "41");
      await expect(cards(page).first()).toBeInViewport({ ratio: 1 });
    });
  });
}

test("the grid clears minute figures, thousandths, hours and the plus sign", async ({
  page,
}) => {
  for (const [width, height, query] of [
    [1024, 768, "state=wide-time"],
    [900, 600, `${session}&final=83451`],
    [1024, 768, "state=event-777&rows=40&final=253441&test-seed=42"],
    [900, 600, `${session}&final=745441`],
    [1024, 768, "state=long"],
  ] as const) {
    await page.setViewportSize({ width, height });
    await ready(page, query);
    await expect(cards(page).first()).toBeVisible();
    await clearMiddle(page);
    await page.locator("main").focus();
    await page.keyboard.press("2");
    await expect(page.locator("main output[data-part=time]")).toHaveAttribute(
      "data-penalty",
      "plus2",
    );
    await clearMiddle(page);
  }
});

for (const [width, height, sizePercent] of [
  [1440, 900, 100],
  [900, 600, 130],
] as const) {
  test(`a comment stays clear and at least 12 px when its card opens at ${sizePercent}%`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    if (sizePercent === 130) await enlarge(page);
    await ready(page, "state=wide-time");
    await page.locator("main").focus();
    await page.keyboard.press("d");
    await page.keyboard.press("c");
    await page.locator("[data-part=time-comment-input]").fill("PLL");
    await page.keyboard.press("Enter");
    await expect(
      cards(page).first().locator("[data-part=solve-noted]"),
    ).toBeVisible();
    await clearMiddle(page);
    await file(page).locator("[data-action=solves-history]").click();
    const mark = history(page).locator("[data-part=card-comment]").first();
    await expect(mark).toBeVisible();
    await expect(history(page)).not.toHaveAttribute("data-moving");
    const size = await mark.evaluate((el) => {
      const note = el.parentElement?.querySelector("[data-part=card-note]");
      const card = el.closest("li");
      if (!note || !card) throw new Error("Missing time under DNF");
      return {
        bottom:
          card.getBoundingClientRect().bottom -
          el.getBoundingClientRect().bottom,
        px: Number.parseFloat(getComputedStyle(el).fontSize),
        gap:
          el.getBoundingClientRect().top - note.getBoundingClientRect().bottom,
      };
    });
    expect(size.px).toBeGreaterThanOrEqual(12);
    expect(size.gap).toBeGreaterThan(0);
    expect(size.bottom).toBeGreaterThan(0);
  });
}

test.describe("landscape tablet", () => {
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true });
  test("the chevron takes a finger and a commented DNF keeps a separate line", async ({
    page,
  }) => {
    await ready(page, "state=event-777&rows=40&final=253441&test-seed=42");
    await expect(file(page).locator("[data-action=solves-history]")).toHaveCSS(
      "width",
      "44px",
    );
    expect(
      await file(page)
        .locator("[data-action=solves-history]")
        .evaluate((button) => {
          const { left, right, y, height } = button.getBoundingClientRect();
          return [left + 1, right - 1].every((x) =>
            button.contains(document.elementFromPoint(x, y + height / 2)),
          );
        }),
    ).toBe(true);
    await page.locator("main").focus();
    await page.keyboard.press("d");
    await page.keyboard.press("c");
    await page.locator("[data-part=time-comment-input]").fill("PLL");
    await page.keyboard.press("Enter");
    const first = cards(page).first();
    await expect(first.locator("[data-part=solve-noted]")).toBeVisible();
    expect(
      await first.evaluate(
        (el) =>
          (el.querySelector("[data-part=solve-noted]")?.getBoundingClientRect()
            .top ?? 0) -
          (el.querySelector("[data-part=card-note]")?.getBoundingClientRect()
            .bottom ?? 0),
      ),
    ).toBeGreaterThan(0);
    await clearMiddle(page);
  });
  test("a held pick on a tablet remains visible through the average fade", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await ready(page, session);
    const target = file(page).locator('li[value="37"]');
    const finger = { pointerId: 81, pointerType: "touch", isPrimary: true };
    await target.locator("button").dispatchEvent("pointerdown", finger);
    await expect(target).toHaveAttribute("data-selected", "true");
    await target.locator("button").dispatchEvent("pointerup", finger);
    await slot(page, "ao5").focus();
    await expect(target).toHaveAttribute("data-dropped", "best");
    await expect(target).toHaveCSS("box-shadow", /inset/);
  });
});

async function enlarge(page: Page) {
  // Enlarge absolute text like large-text-layout.spec, keeping the viewport fixed.
  await page.route("**/*.css", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /font-size:([^;{}]+)/g,
      (rule, value: string) =>
        /inherit|unset|[\d.](?:r?em|%)/.test(value)
          ? rule
          : `font-size:calc((${value}) * 1.3)`,
    );
    await route.fulfill({ response, body });
  });
}

test("130% fixed text leaves the whole clock and card figures clear", async ({
  page,
}) => {
  await enlarge(page);
  for (const [width, height, query] of [
    [900, 600, session],
    [1024, 768, "state=event-777&rows=40&final=253441"],
    [1280, 800, `${session}&final=745441`],
    [1440, 900, "state=wide-time"],
  ] as const) {
    await page.setViewportSize({ width, height });
    await ready(page, query);
    await expect(page.locator("html")).toHaveCSS("font-size", "19.5px");
    await page.locator("main").focus();
    await page.keyboard.press("2");
    await expect(page.locator("main output[data-part=time]")).toHaveAttribute(
      "data-penalty",
      "plus2",
    );
    await expect(cards(page).first()).toBeInViewport({ ratio: 1 });
    await clearMiddle(page);
  }
});

test("Fewest Moves keeps its solution field clear at both ends of the file", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await ready(page, "state=event-333fm&rows=40&test-seed=42");
  await expect(page.locator("[data-part=fm-clock]")).toBeVisible();
  await clearMiddle(page);
  await list(page).evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(cards(page).last()).toHaveAttribute("value", "1");
  await expect(cards(page).last()).toBeInViewport({ ratio: 1 });
  await clearMiddle(page);
});
for (const [width, height] of [
  [1440, 900],
  [3440, 1440],
  [1024, 768],
  [768, 1024],
  [900, 600],
] as const) {
  test(`travelling cards at ${width} stay whole and clear in both directions`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    if (width === 900) await enlarge(page);
    if (width <= 1024) {
      await ready(page, "state=event-777&rows=40&final=253441&test-seed=42");
      await page.locator("main").focus();
      await page.keyboard.press("2");
      await expect(page.locator("main output[data-part=time]")).toHaveAttribute(
        "data-penalty",
        "plus2",
      );
    } else await ready(page, session);
    const sample = async (close: boolean) =>
      page.evaluate(
        (closing) =>
          new Promise<{
            frames: number;
            overlaps: number;
            clipped: number;
            faded: number;
            covered: number;
          }>((done) => {
            const result = {
              frames: 0,
              overlaps: 0,
              clipped: 0,
              faded: 0,
              covered: 0,
            };
            const frame = () => {
              const sheet = document.querySelector(
                "dialog[data-part=solve-history][open]",
              );
              if (sheet?.hasAttribute("data-moving")) {
                result.frames++;
                const first = sheet.querySelector("li[data-index='0']");
                if (!first || getComputedStyle(first).opacity !== "1")
                  result.faded++;
                const all = [...sheet.querySelectorAll("li[data-card]")].filter(
                  (el) => Number(getComputedStyle(el).opacity) > 0,
                );
                const bounds = all.map((el) => el.getBoundingClientRect());
                const middle = [
                  ...document.querySelectorAll(
                    "main output[data-part=time],main [data-slot]",
                  ),
                ].map((el) => el.getBoundingClientRect());
                for (const [i, a] of bounds.entries()) {
                  for (const b of bounds.slice(i + 1)) {
                    if (
                      Math.min(a.right, b.right) - Math.max(a.left, b.left) >
                        1 &&
                      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
                    )
                      result.overlaps++;
                  }
                  if (!all[i]?.hasAttribute("data-unfold")) continue;
                  for (const b of middle) {
                    if (
                      a.left < b.right &&
                      a.right > b.left &&
                      a.top < b.bottom &&
                      a.bottom > b.top
                    )
                      result.covered++;
                  }
                  for (
                    let parent = all[i]?.parentElement;
                    parent && parent !== sheet;
                    parent = parent.parentElement
                  ) {
                    if (getComputedStyle(parent).overflowX === "visible")
                      continue;
                    const clip = parent.getBoundingClientRect();
                    if (a.x < clip.x - 1 || a.right > clip.right + 1)
                      result.clipped++;
                  }
                }
              } else if (closing ? !sheet : sheet) return done(result);
              requestAnimationFrame(frame);
            };
            document
              .querySelector<HTMLElement>(
                closing
                  ? "[data-part=history-veil]"
                  : "[data-action=solves-history]",
              )
              ?.dispatchEvent(
                new MouseEvent("click", { detail: 1, bubbles: true }),
              );
            requestAnimationFrame(frame);
          }),
        close,
      );
    for (const state of [await sample(false), await sample(true)]) {
      expect(state.frames).toBeGreaterThan(0);
      expect(state.overlaps).toBe(0);
      expect(state.clipped).toBe(0);
      expect(state.faded).toBe(0);
      expect(state.covered).toBe(0);
    }
  });
}

test("the open sheet and the picture both clear a long time and its averages", async ({
  page,
}) => {
  for (const [width, height] of [
    [900, 600],
    [768, 1024],
  ] as const) {
    await page.setViewportSize({ width, height });
    await ready(page, "state=event-777&rows=40&final=253441&test-seed=42");
    await page.locator("main").focus();
    await page.keyboard.press("2");
    await expect(page.locator("main output[data-part=time]")).toHaveAttribute(
      "data-penalty",
      "plus2",
    );
    await page.keyboard.press("h");
    await expect(history(page)).toBeVisible();
    await expect(history(page)).not.toHaveAttribute("data-moving");
    const collisions = await page.evaluate(() => {
      const results = document.querySelectorAll(
        "main output[data-part=time], main [data-slot]",
      );
      const obstacles = document.querySelectorAll(
        "main [data-part=scramble-picture], [data-part=history-panel]",
      );
      const issues: string[] = [];
      for (const result of results)
        for (const obstacle of obstacles) {
          const a = result.getBoundingClientRect(),
            b = obstacle.getBoundingClientRect();
          if (
            a.right > b.left &&
            a.left < b.right &&
            a.bottom > b.top &&
            a.top < b.bottom
          )
            issues.push(obstacle.getAttribute("data-part") ?? "");
        }
      return issues;
    });
    expect(collisions).toEqual([]);
    await expect(history(page).locator('li[data-index="0"]')).toBeInViewport({
      ratio: 1,
    });
    if (width === 768)
      expect(
        await page
          .locator("main [data-part=scramble]")
          .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize)),
      ).toBeGreaterThanOrEqual(12);
  }
});

test("a picked record and DNF stay marked when the average drops both", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await ready(page, `${session}&final=8953`);
  await page.locator("main").focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("main")).toHaveAttribute("data-shown-no", "39");
  await page.keyboard.press("d");
  await expect(file(page).locator('li[value="39"]')).toHaveAttribute(
    "data-penalty",
    "dnf",
  );
  await page.keyboard.press("Escape");
  const pair = file(page).locator(
    'li[data-card][data-record], li[data-card][data-penalty="dnf"]',
  );
  await expect(pair).toHaveCount(2);
  for (const row of await pair.all())
    await row.locator("button").click({ modifiers: ["ControlOrMeta"] });
  await slot(page, "ao5").hover();
  const dropped = file(page).locator("li[data-selected][data-dropped]");
  await expect(dropped).toHaveCount(2);
  for (const row of await dropped.all()) {
    await expect(row).toHaveCSS("box-shadow", /inset/);
    await expect(row.locator("button")).toHaveAccessibleName(/picked/);
    await expect(row.locator("button")).toHaveAttribute(
      "aria-description",
      /.+/,
    );
  }
  const rest = file(page).locator("li[data-outside]").first();
  await expect(rest).toHaveCSS("opacity", "0.4");
  expect(await rest.evaluate((el) => el.getAnimations().length)).toBe(0);
  await page.mouse.move(12, 12);
  await expect(
    file(page).locator("li[data-dropped],li[data-outside]"),
  ).toHaveCount(0);
  await expect(file(page).locator("li[data-selected]")).toHaveCount(2);
});

test("on a short window the pick actions and the scramble have room at 130%", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await enlarge(page);
  await ready(page, `${session}&lang=ru`);
  for (const no of [37, 39])
    await file(page)
      .locator(`li[value="${no}"] button`)
      .click({ modifiers: ["ControlOrMeta"] });
  await expect(file(page).locator("li[data-selected]")).toHaveCount(2);
  const sessionButton = await page
    .locator("[data-action=session-switch]")
    .boundingBox();
  const picked = await page
    .locator("[data-selecting] > button:visible")
    .first()
    .boundingBox();
  if (!sessionButton || !picked)
    throw Error("Missing session or pick controls");
  const space = picked.x - sessionButton.x - sessionButton.width;
  expect.soft(space).toBeGreaterThanOrEqual(8);
  await ready(
    page,
    "state=event-777&rows=40&final=253441&test-seed=42&lang=ru",
  );
  await page.locator("main").focus();
  await page.keyboard.press("2");
  await expect(page.locator("main output[data-part=time]")).toHaveAttribute(
    "data-penalty",
    "plus2",
  );
  await page.keyboard.press("h");
  await expect(history(page)).toBeVisible();
  await expect(history(page)).not.toHaveAttribute("data-moving");
  const panel = await history(page)
    .locator("[data-part=history-panel]")
    .boundingBox();
  const scramble = page.locator("main [data-part=scramble]");
  const box = await scramble.boundingBox();
  if (!panel) throw Error("Missing sheet");
  if (box && box.y + box.height > panel.y && box.x + box.width > panel.x)
    await expect(scramble).toHaveCSS("opacity", "0");
});

for (const [width, height] of [
  [900, 600],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const) {
  for (const layout of ["lift", "times"]) {
    test(`the ${layout} grid fills its height at ${width}×${height} and no average moves it`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await ready(
        page,
        layout === "times"
          ? "state=layout-times&bulk=120&test-seed=42"
          : "state=event-333&rows=40&bulk=120&test-seed=42",
      );
      await expect(page.locator("main")).toHaveAttribute("data-layout", layout);
      const capacity = await timerCardCapacity(list(page));
      await expect(cards(page)).toHaveCount(capacity);
      for (const card of await cards(page).all())
        await expect(card).toBeInViewport({ ratio: 1 });
      const place = () =>
        list(page).evaluate((el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x, y, width, height, scroll: el.scrollTop };
        });
      const at = await place();
      const room = await file(page).boundingBox();
      if (!room) throw Error("missing file");
      // Not one more row would fit under the scramble.
      expect(at.y - room.y).toBeGreaterThanOrEqual(0);
      expect(at.y - room.y).toBeLessThan(48);
      await clearMiddle(page);
      const inside = file(page).locator("li[data-card]:not([data-outside])");
      for (const [name, n] of [
        ["ao12", 12],
        ["ao5", 5],
      ] as const) {
        await slot(page, name).hover();
        await expect(inside).toHaveCount(Math.min(n, capacity));
        expect(await place()).toEqual(at);
      }
      await page.mouse.move(5, 5);
      await expect(inside).toHaveCount(capacity);
      // A list scrolled by hand stays where it was left as well.
      await list(page).evaluate((el) => {
        el.scrollTop = 48;
      });
      await expect(cards(page).first()).not.toHaveAttribute(
        "aria-posinset",
        "1",
      );
      await slot(page, "ao12").hover();
      await expect(
        file(page).locator("li[data-card][data-outside]").first(),
      ).toBeAttached();
      expect(await place()).toEqual({ ...at, scroll: 48 });
    });
  }
}

for (const [width, height, state, count] of [
  [900, 600, "event-333&rows=40", 4],
  [900, 600, "repeat", 4],
  [1280, 800, "repeat", 4],
  // Twelve solves have no best ao12 yet.
  [1280, 800, "sizes-large", 3],
] as const) {
  test(`every session figure stands at ${width}×${height} in ${state}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await ready(page, `state=${state}&test-seed=42`);
    const totals = file(page).locator("[data-total]:visible");
    await expect(totals).toHaveCount(count);
    for (const total of await totals.all())
      await expect(total).toBeInViewport({ ratio: 1 });
    await timerCardCapacity(list(page));
    await clearMiddle(page);
  });
}

// A row of cards is taller than the line of times it took the place of, and pushed a
// figure out; where nothing was left for the row, it lay over the averages.
for (const [width, height, count] of [
  [390, 844, 4],
  [500, 700, 3],
  [600, 800, 1],
  [640, 480, 0],
  [690, 900, 3],
] as const) {
  test(`a window dragged to ${width}×${height} keeps its session figures before its cards`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const [state, figures] of [
      ["event-333&rows=40", count],
      ["layout-times", 0],
    ] as const) {
      await ready(page, `state=${state}&test-seed=42`);
      await expect(file(page).locator("[data-total]:visible")).toHaveCount(
        figures,
      );
      await clearMiddle(page);
      const parts = await page.evaluate(() =>
        [
          '[data-part="scramble-picture"]',
          'output[data-part="time"]',
          '[data-part="stats"]',
          '[data-part="file"] > [data-part="solves"]',
          '[data-part="file"] > [data-part="stats-totals"]',
          '[data-part="last-actions"]',
        ].flatMap((name) => {
          const box = document
            .querySelector(`main > ${name}`)
            ?.getBoundingClientRect();
          return box?.height
            ? [{ name, top: box.top, bottom: box.bottom }]
            : [];
        }),
      );
      // One under the other, none over its neighbour.
      for (const [i, part] of parts.entries())
        if (i > 0)
          expect(part.top, `${part.name}, ${state}`).toBeGreaterThanOrEqual(
            (parts[i - 1]?.bottom ?? 0) - 1,
          );
    }
  });
}

// From 700 px the figures stand beside the averages, which reach over them in a low window.
for (const [width, height] of [
  [700, 480],
  [700, 520],
  [768, 520],
  [820, 580],
] as const) {
  test(`every session figure stands clear of the averages at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const [state, count] of [
      ["event-333&rows=40", 4],
      ["event-minx&rows=40&lang=ru", 4],
      ["sizes-large", 3],
    ] as const) {
      await ready(page, `state=${state}&test-seed=42`);
      const totals = file(page).locator("[data-total]:visible");
      await expect(totals, state).toHaveCount(count);
      await expect(async () => {
        const { over, cut } = await page.evaluate(() => {
          const boxes = (name: string) =>
            [...document.querySelectorAll(`main > ${name}`)].map((part) => {
              const words = document.createRange();
              words.selectNodeContents(part);
              return words.getBoundingClientRect();
            });
          const middle = [
            ...boxes('output[data-part="time"]'),
            ...boxes('[data-part="stats"] [data-slot]'),
          ];
          const cards = boxes('[data-part="file"] li[data-card]');
          const list = document
            .querySelector('main > [data-part="file"] > [data-part="solves"]')
            ?.getBoundingClientRect();
          return {
            over: [...boxes('[data-part="file"] [data-total]'), ...cards]
              .filter((part) =>
                middle.some(
                  (box) =>
                    part.left < box.right &&
                    box.left < part.right &&
                    part.top < box.bottom &&
                    box.top < part.bottom,
                ),
              )
              .map(({ x, y }) => [x, y]),
            // Whole rows only.
            cut: list ? Math.round(list.height) % 48 : 0,
          };
        });
        expect(over, state).toEqual([]);
        expect(cut, state).toBe(0);
      }).toPass({ timeout: 4000 });
    }
    // The room is kept from the start: no solve moves the time.
    const places = new Set<number>();
    for (const rows of [0, 1, 2, 6, 13]) {
      await ready(page, `state=event-333&rows=${rows}&test-seed=42`);
      const time = await page
        .locator('main > output[data-part="time"]')
        .boundingBox();
      places.add(Math.round(time?.y ?? 0));
    }
    expect([...places]).toHaveLength(1);
  });
}

test("the cards stay lit from one average to the next, by pointer and by key", async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page, session);
  const from = await slot(page, "ao5").boundingBox();
  const to = await slot(page, "ao12").boundingBox();
  if (!from || !to) throw Error("missing averages");
  const inside = file(page).locator("li[data-card]:not([data-outside])");
  // Every number of lit cards the page draws, from here on.
  const watch = () =>
    page.evaluate(() => {
      const seen: number[] = [];
      const list = document.querySelector('main [data-part="solves"]');
      if (!list) throw Error("missing cards");
      const read = () => {
        const n = list.querySelectorAll(
          "li[data-card]:not([data-outside])",
        ).length;
        if (seen.at(-1) !== n) seen.push(n);
      };
      read();
      new MutationObserver(read).observe(list, {
        subtree: true,
        attributeFilter: ["data-outside"],
      });
      Object.assign(window, { litCounts: seen });
    });
  const seen = () =>
    page.evaluate(
      () => (window as unknown as { litCounts: number[] }).litCounts,
    );
  // Through the middle of the gap and along the very foot of the two buttons.
  for (const y of [from.y + from.height / 2, from.y + from.height - 2]) {
    await page.mouse.move(from.x + 10, y);
    await expect(inside).toHaveCount(5);
    await watch();
    for (let x = from.x + from.width - 4; x < to.x + 6; x += 2) {
      await page.mouse.move(x, y);
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
    await expect(inside).toHaveCount(12);
    expect(await seen()).toEqual([5, 12]);
    await page.mouse.move(from.x + 10, from.y - 60);
    await expect(file(page).locator("li[data-outside]")).toHaveCount(0);
  }
  await page.locator("main").focus();
  await page.keyboard.press("Shift");
  await slot(page, "ao5").focus();
  await expect(inside).toHaveCount(5);
  await watch();
  await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await expect(slot(page, "ao12")).toBeFocused();
  await expect(inside).toHaveCount(12);
  expect(await seen()).toEqual([5, 12]);
  await page.locator("main").focus();
  await expect(file(page).locator("li[data-outside]")).toHaveCount(0);
});

for (const [width, height] of [
  [900, 600],
  [1440, 900],
] as const) {
  test(`the cards in view at ${width}×${height} are in the list the chevron opens, also far back`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await ready(page, "state=event-333&rows=40&bulk=120&test-seed=42");
    for (const row of [0, 20]) {
      await list(page).evaluate((el, top) => {
        el.scrollTop = top;
      }, row * 48);
      const card = file(page).locator(
        `li[data-card][aria-posinset="${row * 3 + 1}"]`,
      );
      await expect(card).toBeInViewport({ ratio: 1 });
      const id = await card.getAttribute("data-solve-id");
      await chevron(page).click();
      await expect(history(page)).toBeVisible();
      await expect(history(page)).not.toHaveAttribute("data-moving");
      const opened = history(page).locator(`li[data-solve-id="${id}"]`);
      await expect(opened).toBeInViewport({ ratio: 1 });
      const panel = await history(page)
        .locator("[data-part=history-panel]")
        .boundingBox();
      const box = await opened.boundingBox();
      if (!panel || !box) throw Error("missing opened card");
      expect(box.y + box.height).toBeLessThanOrEqual(panel.y + panel.height);
      await page.keyboard.press("Escape");
      await expect(history(page)).toHaveCount(0);
    }
  });
}

// Without a finger a window this narrow has the file under the averages, not beside them.
for (const [width, height] of [
  [390, 844],
  [320, 568],
] as const) {
  test(`a window dragged to ${width}×${height} keeps whole rows, its picture and a still page`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height });
    await ready(page, "state=average-full");
    await timerCardCapacity(list(page));
    await clearMiddle(page);
    const place = () =>
      page.evaluate(() =>
        [
          'main [data-part="solves"]',
          'main [data-slot="ao5"]',
          'main > [data-part="scramble-picture"]',
        ].map((name) => {
          const box = document.querySelector(name)?.getBoundingClientRect();
          return box && [box.y, box.height];
        }),
      );
    const at = await place();
    // As tall as it was before the cards came: 88 px, 64 on the short one.
    expect(at[2]?.[1]).toBeGreaterThanOrEqual(height > 600 ? 86 : 62);
    for (const name of ["ao5", "ao12"]) {
      await slot(page, name).hover();
      await expect(
        file(page).locator("li[data-card][data-dropped]").first(),
      ).toBeAttached();
      expect(await place()).toEqual(at);
    }
    expect(errors).toEqual([]);
  });
}

// The scramble's picture is gone while the clock runs, and the room counted without it
// put the time out of its place for the first frames of every result.
for (const [width, height] of [
  [460, 600],
  [600, 800],
  [690, 900],
] as const)
  test(`the time stands in its place from the first frame after a stop at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await ready(page, session);
    await page.locator("main").focus();
    for (let solve = 1; solve <= 4; solve++) {
      await page.evaluate(() => {
        const main = document.querySelector("main");
        const time = main?.querySelector(':scope > output[data-part="time"]');
        if (!main || !time) throw Error("missing time");
        let ran = false;
        const tops: number[] = [];
        const painted = new MessageChannel();
        const film = new Promise<number[]>((done) => {
          const read = () => {
            if (main.dataset.phase === "running") ran = true;
            else if (ran) {
              const box = time.isConnected
                ? time
                : main.querySelector(':scope > output[data-part="time"]');
              tops.push(box?.getBoundingClientRect().top ?? Number.NaN);
            }
          };
          painted.port1.onmessage = read;
          const frame = () => {
            // Once before the frame is laid out and once after it is painted.
            read();
            painted.port2.postMessage(0);
            if (tops.length < 40) requestAnimationFrame(frame);
            else done(tops);
          };
          requestAnimationFrame(frame);
        });
        Object.assign(window, { film });
      });
      await keyboardSolve(page);
      const tops = await page.evaluate(
        () => (window as unknown as { film: Promise<number[]> }).film,
      );
      const rest = tops.at(-1) ?? Number.NaN;
      expect(
        tops.slice(0, 20).filter((top) => !(Math.abs(top - rest) <= 1)),
        `solve ${solve}, at rest ${rest}`,
      ).toEqual([]);
      await expect(cards(page).first()).toHaveAttribute(
        "aria-setsize",
        String(40 + solve),
      );
    }
  });

// A time over a minute is set smaller there, and its line was shorter with it.
for (const [width, height] of [
  [360, 740],
  [460, 600],
  [600, 800],
  [690, 900],
] as const)
  test(`no result moves the timer's parts at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const tops = () =>
      page.evaluate(() =>
        [
          'output[data-part="time"]',
          '[data-part="stats"]',
          '[data-part="solves"]',
          "li[data-card]",
          '[data-part="last-actions"]',
        ].map((part) => {
          const box = document
            .querySelector(`main ${part}`)
            ?.getBoundingClientRect();
          if (!box) throw Error(`missing ${part}`);
          return Math.round(box.top + box.height / 2);
        }),
      );
    for (const layout of ["event-333&rows=40", "layout-times"]) {
      let usual: number[] | undefined;
      for (const final of [12340, 75430, 605430, 3725430]) {
        await ready(page, `state=${layout}&final=${final}&test-seed=42`);
        await timerCardCapacity(list(page));
        usual ??= await tops();
        for (const penalty of ["ok", "plus2", "dnf"]) {
          if (penalty !== "ok") {
            await page.locator("main").focus();
            await page.keyboard.press(penalty === "dnf" ? "d" : "2");
          }
          await expect(
            page.locator("main output[data-part=time]"),
          ).toHaveAttribute("data-penalty", penalty);
          expect(await tops(), `${layout} ${final} ${penalty}`).toEqual(usual);
        }
      }
    }
  });

/** Every whole card in view, once the grid has settled. */
async function cardPlaces(page: Page) {
  const capacity = await timerCardCapacity(list(page));
  return cards(page).evaluateAll(
    (all, capacity) =>
      all.slice(0, capacity).map((card) => {
        const { x, y, width, height } = card.getBoundingClientRect();
        return [x, y, width, height];
      }),
    capacity,
  );
}

for (const [width, height] of [
  [768, 1024],
  [820, 1180],
] as const)
  test.describe(`results on an upright tablet ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });
    for (const [name, query] of [
      ["Detailed", "state=event-333&rows=40"],
      ["Times in Russian", "state=layout-times&lang=ru"],
    ] as const)
      test(`+2 and DNF move no card in ${name}`, async ({ page }) => {
        await ready(page, `${query}&bulk=120&test-seed=42`);
        const usual = await cardPlaces(page);
        await page.locator("main").focus();
        for (const [key, penalty] of [
          ["2", "plus2"],
          ["d", "dnf"],
        ] as const) {
          await page.keyboard.press(key);
          await expect(
            page.locator("main output[data-part=time]"),
          ).toHaveAttribute("data-penalty", penalty);
          expect(await cardPlaces(page)).toEqual(usual);
          await clearMiddle(page);
        }
      });
    test("a time over a minute, with +2 or over an hour leaves every card in place", async ({
      page,
    }) => {
      const places = async (final: number, plus2 = false) => {
        await ready(page, `state=event-333&rows=40&bulk=120&final=${final}`);
        if (plus2) {
          await page.locator("main").focus();
          await page.keyboard.press("2");
          await expect(
            page.locator("main output[data-part=time]"),
          ).toHaveAttribute("data-penalty", "plus2");
        }
        const found = await cardPlaces(page);
        await clearMiddle(page);
        return found;
      };
      const usual = await places(12340);
      expect(await places(59980)).toEqual(usual);
      expect(await places(65430)).toEqual(usual);
      expect(await places(75430, true)).toEqual(usual);
      expect(await places(3725430, true)).toEqual(usual);
    });
    test("Times holds as many cards in Russian as in English", async ({
      page,
    }) => {
      const places = async (language: string) => {
        await ready(page, `state=layout-times&bulk=120&lang=${language}`);
        const found = await cardPlaces(page);
        await clearMiddle(page);
        return found;
      };
      expect(await places("ru")).toEqual(await places("en"));
    });
  });

/** The least room between a card and the time, its note or an average beside it. */
const beside = (page: Page) =>
  page.evaluate(() => {
    const list = document.querySelector('main [data-part="solves"]');
    const view = list?.getBoundingClientRect();
    if (!view) throw Error("missing cards");
    const cards = [...document.querySelectorAll("main li[data-card]")]
      .map((card) => card.getBoundingClientRect())
      .filter((card) => card.top >= view.top - 1 && card.top < view.bottom);
    return Math.min(
      ...[
        ...document.querySelectorAll(
          'main > output[data-part="time"], main > [data-part="time-under"] > *, main > [data-part="stats"] [data-slot]',
        ),
      ].flatMap((part) => {
        const box = part.getBoundingClientRect();
        return cards
          .filter((card) => card.top < box.bottom && box.top < card.bottom)
          .map((card) => card.left - box.right);
      }),
    );
  });

const setPlus2 = async (page: Page) => {
  await page.locator("main").focus();
  await page.keyboard.press("2");
  await expect(page.locator("main output[data-part=time]")).toHaveAttribute(
    "data-penalty",
    "plus2",
  );
};

for (const [width, height, touch] of [
  [744, 1133, true],
  [768, 1024, true],
  [820, 1180, true],
  [1024, 768, true],
  [1180, 820, true],
  [1024, 768, false],
] as const)
  test.describe(`${touch ? "a tablet" : "a window"} ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch });
    test("keeps 16 px between the cards and every result", async ({ page }) => {
      for (const query of [
        "state=layout-times&lang=ru&bulk=120",
        "state=event-333&lang=ru&rows=40&bulk=120&final=12340",
        "state=event-333&rows=40&bulk=120&final=75430",
      ]) {
        await ready(page, query);
        await cardPlaces(page);
        expect(await beside(page), query).toBeGreaterThanOrEqual(16);
        await setPlus2(page);
        await cardPlaces(page);
        expect(await beside(page), `${query}, +2`).toBeGreaterThanOrEqual(16);
      }
    });
  });

for (const [width, height] of [
  [1024, 768],
  [1180, 820],
] as const)
  test.describe(`results on a tablet on its side ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });
    for (const event of ["333", "minx"])
      test(`no result changes the cards of ${event}`, async ({ page }) => {
        const places = async (final: number, plus2 = false) => {
          await ready(
            page,
            `state=event-${event}&rows=40&bulk=120&final=${final}`,
          );
          if (plus2) await setPlus2(page);
          const found = await cardPlaces(page);
          await clearMiddle(page);
          return found;
        };
        const usual = await places(12340);
        expect(new Set(usual.map(([x]) => x)).size).toBe(3);
        expect(await places(12340, true)).toEqual(usual);
        expect(await places(59980, true)).toEqual(usual);
        expect(await places(75430)).toEqual(usual);
        expect(await places(75430, true)).toEqual(usual);
        expect(await places(3725430, true)).toEqual(usual);
      });
  });

test("a wide time keeps to the middle where the session's cards end above it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  const middle = async (rows: number, final: number) => {
    await ready(page, `state=event-333&rows=${rows}&final=${final}`);
    await cardPlaces(page);
    const box = await page
      .locator("main > output[data-part=time]")
      .boundingBox();
    if (!box) throw Error("missing time");
    return box.x + box.width / 2;
  };
  const usual = await middle(40, 12340);
  expect(Math.abs((await middle(2, 75430)) - usual)).toBeLessThan(1);
  expect(await middle(40, 75430)).toBeLessThan(usual - 10);
});

test("a wide time stays clear of the cards when it is drawn again, and comes back for Focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await ready(page, "state=event-333&rows=40&final=75430");
  await cardPlaces(page);
  const time = page.locator("main > output[data-part=time]");
  const place = async () => {
    const box = await time.boundingBox();
    if (!box) throw Error("missing time");
    return box.x + box.width / 2;
  };
  const stepped = await place();
  await clearMiddle(page);
  // Nothing newer to show: the time says so, as a new element.
  await page.locator("main").focus();
  await page.keyboard.press("ArrowDown");
  await expect(time).toHaveAttribute("data-feedback", "unavailable");
  await expect
    .poll(async () => Math.abs((await place()) - stepped))
    .toBeLessThan(1);
  await clearMiddle(page);
  await page.locator("[data-action=settings]:visible").first().click();
  await page
    .locator('[data-part="settings-sections"] [data-section="look"]')
    .click();
  await choose(page.locator("#setting-layout"), "focus");
  await page.locator('[data-place="timer"]').click();
  await expect(page.locator("main")).toHaveAttribute("data-layout", "focus");
  await expect
    .poll(async () => {
      const main = await page.locator("main").boundingBox();
      return main && Math.abs((await place()) - main.x - main.width / 2);
    })
    .toBeLessThan(2);
});

for (const [width, height, row] of [
  [400, 560, true],
  [500, 600, true],
  [560, 800, true],
  [600, 800, true],
  // No room for a card: the chevron alone, whole on the narrowest one too.
  [640, 480, false],
  [320, 480, false],
] as const)
  test(`Times keeps a way to the list at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const language of ["en", "ru"]) {
      await ready(page, `state=layout-times&lang=${language}`);
      await expect(chevron(page)).toBeInViewport({ ratio: 1 });
      if (row) {
        await expect(cards(page).nth(2)).toBeInViewport({ ratio: 1 });
        await clearMiddle(page);
      }
      await chevron(page).click();
      await expect(history(page)).toBeVisible();
      await expect(
        history(page).locator("li[data-card]").first(),
      ).toBeInViewport();
    }
  });

// A card is pressed for itself (owner, 2027-01-01: on a desktop a card should open at
// once, without opening the list first). The chevron is the way to the list.
const inWindow = async (page: Page) => {
  await expect(solveWindow(page)).toBeVisible();
  return {
    time: await solveWindow(page)
      .locator('[data-part="solve-window-time"]')
      .textContent(),
    scramble: await solveWindow(page)
      .locator('[data-part="solve-window-scramble"]')
      .textContent(),
  };
};
/** The cards whole in the grid, by the place of each in the session. */
const wholeCards = (page: Page) =>
  list(page).evaluate((el) => {
    const room = el.getBoundingClientRect();
    return [...el.querySelectorAll("li[data-card]")]
      .filter((card) => {
        const box = card.getBoundingClientRect();
        return box.top >= room.top - 1 && box.bottom <= room.bottom + 1;
      })
      .map((card) => Number(card.getAttribute("aria-posinset")));
  });
const cardAt = (page: Page, place: number) =>
  file(page).locator(`li[data-card][aria-posinset="${place}"]`);

for (const [width, height, touch] of [
  [1280, 800, false],
  [1024, 768, false],
  [1024, 768, true],
  [768, 1024, true],
] as const)
  test.describe(`a card on the timer at ${width}×${height}${touch ? " under a finger" : ""}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch });
    const press = (target: Locator) => (touch ? target.tap() : target.click());

    test("opens its own solve at once, and the chevron the list", async ({
      page,
    }) => {
      await ready(page, "state=average-full");
      const places = await wholeCards(page);
      const wanted = [1, 5, places.at(-1) ?? 0];
      expect(wanted[2]).toBeGreaterThan(5);
      // What the list opens for each of them.
      const told = [];
      for (const place of wanted) {
        await press(chevron(page));
        await expect(history(page)).toBeVisible();
        await expect(history(page)).not.toHaveAttribute("data-moving");
        await press(
          history(page).locator(`li[data-index="${place - 1}"] > button`),
        );
        told.push(await inWindow(page));
        await page.keyboard.press("Escape");
        await expect(solveWindow(page)).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(history(page)).toHaveCount(0);
      }
      expect(new Set(told.map(({ scramble }) => scramble)).size).toBe(3);
      const main = page.locator("main");
      const time = page.locator("main > output[data-part=time]");
      const stood = await time.textContent();
      for (const [i, place] of wanted.entries()) {
        await press(cardAt(page, place).locator("button"));
        expect(await inWindow(page)).toEqual(told[i]);
        await expect(history(page)).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(solveWindow(page)).toHaveCount(0);
        // The focus is back on the card, and the timer as it was.
        await expect(cardAt(page, place).locator("button")).toBeFocused();
        await expect(main).not.toHaveAttribute("data-shown-no");
        await expect(time).toHaveText(stood ?? "");
        expect(await wholeCards(page)).toEqual(places);
      }
    });

    test("scrolled back, the cards stand where they did once its window has gone", async ({
      page,
    }) => {
      await ready(page, "state=event-333&rows=40&bulk=120&test-seed=42");
      await list(page).evaluate((el) => {
        el.scrollTop = 20 * 48;
      });
      await expect(cardAt(page, 61)).toBeInViewport({ ratio: 1 });
      const places = await wholeCards(page);
      for (const place of [places[0] ?? 0, places.at(-1) ?? 0]) {
        await press(cardAt(page, place).locator("button"));
        await expect(solveWindow(page)).toBeVisible();
        expect(await wholeCards(page)).toEqual(places);
        await page.keyboard.press("Escape");
        await expect(solveWindow(page)).toHaveCount(0);
        await expect(page.locator("main")).not.toHaveAttribute("data-shown-no");
        expect(await wholeCards(page)).toEqual(places);
        await expect(cardAt(page, place).locator("button")).toBeFocused();
      }
    });
  });

test("a card under the mouse has the open list's own inset", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page, "state=event-333&rows=40&test-seed=42");
  const shadow = (target: Locator) =>
    target.evaluate((el) => getComputedStyle(el).boxShadow);
  await cardAt(page, 5).hover();
  const here = await shadow(cardAt(page, 5));
  expect(here).toContain("inset");
  expect(await shadow(cardAt(page, 6))).toBe("none");
  await chevron(page).click();
  await expect(history(page)).not.toHaveAttribute("data-moving");
  const same = history(page).locator('li[data-index="4"] > button');
  await same.hover();
  expect(await shadow(same)).toBe(here);
});

test("Shift and a click pick a run of cards and open nothing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page, "state=event-333&rows=40&test-seed=42");
  await cardAt(page, 2)
    .locator("button")
    .click({ modifiers: ["ControlOrMeta"] });
  await cardAt(page, 5)
    .locator("button")
    .click({ modifiers: ["Shift"] });
  await expect(file(page).locator("li[data-selected]")).toHaveCount(4);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  // A plain click opens its solve and drops the pick, as everywhere a click shows one.
  await cardAt(page, 7).locator("button").click();
  await expect(solveWindow(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(solveWindow(page)).toHaveCount(0);
  await expect(file(page).locator("li[data-selected]")).toHaveCount(0);
});

for (const way of ["Escape", "the cross"])
  test(`Space right after a card's window closed by ${way} is the timer's`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await ready(page, "state=event-333&rows=40&test-seed=42");
    await cardAt(page, 5).locator("button").click();
    await expect(solveWindow(page)).toBeVisible();
    if (way === "Escape") await page.keyboard.press("Escape");
    else
      await solveWindow(page).locator('[data-action="dialog-close"]').click();
    await expect(solveWindow(page)).toHaveCount(0);
    await expect(cardAt(page, 5).locator("button")).toBeFocused();
    // Long after, too: it is the window that gave the focus back, not the keyboard.
    await page.waitForTimeout(900);
    await page.keyboard.press("Space");
    await expect(page.locator("main")).toHaveAttribute(
      "data-phase",
      "inspecting",
    );
    await expect(solveWindow(page)).toHaveCount(0);
  });

test("a double click on a card leaves its window open, and a press beside it closes it without a ring", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page, "state=event-333&rows=40&test-seed=42");
  const card = cardAt(page, 5).locator("button");
  await card.dblclick();
  await expect(solveWindow(page)).toBeVisible();
  await page.waitForTimeout(600);
  await expect(solveWindow(page)).toBeVisible();
  await page.mouse.click(20, 780);
  await expect(solveWindow(page)).toHaveCount(0);
  await expect(card).toBeFocused();
  expect(
    await card.evaluate((el) => getComputedStyle(el, "::before").outlineStyle),
  ).toBe("none");
});

/** The moments of the last two presses as the page's own events tell them, in ms. */
const gapOfPresses = async (page: Page) => {
  const all = await page.evaluate(
    () => (window as unknown as { presses: number[] }).presses,
  );
  return (all.at(-1) ?? Number.NaN) - (all.at(-2) ?? Number.NaN);
};
const tellPresses = (page: Page) =>
  page.addInitScript(() => {
    const presses: number[] = [];
    Object.assign(window, { presses });
    window.addEventListener(
      "pointerdown",
      (down) => presses.push(down.timeStamp),
      true,
    );
  });

for (const [width, height, touch] of [
  [1280, 800, false],
  [1200, 800, false],
  [700, 800, false],
  [768, 1024, false],
  [820, 1180, false],
  [768, 1024, true],
  [820, 1180, true],
  [834, 1194, true],
  [1024, 768, true],
  [1180, 820, true],
] as const)
  test.describe(`two quick presses at ${width}×${height}${touch ? " with a finger" : ""}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch });
    test("on any card leave its window open on that solve", async ({
      page,
    }) => {
      test.setTimeout(240_000);
      await tellPresses(page);
      await ready(page, "state=event-333&rows=40&test-seed=42");
      const places = await wholeCards(page);
      expect(places.length).toBeGreaterThan(2);
      for (const place of places) {
        const box = await cardAt(page, place).boundingBox();
        if (!box) throw Error("missing card");
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        for (let tries = 1; ; tries++) {
          if (touch) {
            await page.touchscreen.tap(x, y);
            await page.waitForTimeout(150);
            await page.touchscreen.tap(x, y);
          } else {
            await page.mouse.move(x, y);
            await page.mouse.down({ clickCount: 1 });
            await page.mouse.up({ clickCount: 1 });
            await page.waitForTimeout(180);
            await page.mouse.down({ clickCount: 2 });
            await page.mouse.up({ clickCount: 2 });
          }
          // A busy machine can send the second so late that the two are no double press.
          if ((await gapOfPresses(page)) < 450) break;
          expect(
            tries,
            "the machine is too slow for two quick presses",
          ).toBeLessThan(5);
          await page.waitForTimeout(1000);
          if (await solveWindow(page).count())
            await page.keyboard.press("Escape");
          await expect(solveWindow(page)).toHaveCount(0);
        }
        // A sheet sent down by a finger is gone only half a second after the tap.
        await page.waitForTimeout(900);
        await expect(solveWindow(page), `card ${place}`).toHaveAccessibleName(
          new RegExp(`^Solve ${41 - place},`),
        );
        await expect(page.locator("dialog[open]")).toHaveCount(1);
        await expect(solveWindow(page).locator("textarea")).not.toBeFocused();
        await page.keyboard.press("Escape");
        await expect(solveWindow(page)).toHaveCount(0);
      }
    });
  });

test("two quick presses on the window's arrow step twice, and one on its cross closes it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page, "state=event-333&rows=40&test-seed=42");
  await cardAt(page, 5).locator("button").click();
  await expect(solveWindow(page)).toHaveAccessibleName(/^Solve 36,/);
  await solveWindow(page).locator('[data-action="solve-later"]').dblclick({
    delay: 60,
  });
  await expect(solveWindow(page)).toHaveAccessibleName(/^Solve 38,/);
  await solveWindow(page).locator('[data-action="dialog-close"]').click();
  await expect(solveWindow(page)).toHaveCount(0);
});

test("a second card pressed as the first one's window comes up leaves a window open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page, "state=event-333&rows=40&test-seed=42");
  const middle = async (place: number) => {
    const box = await cardAt(page, place).boundingBox();
    if (!box) throw Error("missing card");
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  // Two cards the window leaves in view beside it.
  const one = await middle(6);
  const two = await middle(12);
  for (const pause of [0, 40, 100, 200, 300]) {
    await page.mouse.click(...one);
    await page.waitForTimeout(pause);
    await page.mouse.click(...two);
    // Longer than the window minds a press on the cards, counted from when it came.
    await expect(solveWindow(page), `after ${pause} ms`).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(solveWindow(page), `after ${pause} ms`).toBeVisible();
    // Later a press beside it closes it as ever.
    await page.mouse.click(...two);
    await expect(solveWindow(page)).toHaveCount(0);
  }
  // Beside the window and the cards a press closes it at once, as it came up or not.
  await page.mouse.click(...one);
  await expect(solveWindow(page)).toBeVisible();
  await page.mouse.click(20, 790);
  await expect(solveWindow(page)).toHaveCount(0);
});

test("while a scramble is solved again a card opens the list, by a press and by Enter", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const way of ["press", "Enter"]) {
    await ready(page, "state=event-333&rows=40&test-seed=42");
    await page.locator("main").focus();
    await page.keyboard.press("r");
    await expect(page.locator('main [data-part="attempts"]')).toBeVisible();
    const card = cardAt(page, 5).locator("button");
    if (way === "press") await card.click();
    else await card.press("Enter");
    await expect(history(page)).toBeVisible();
    await expect(history(page)).not.toHaveAttribute("data-moving");
    await expect(page.locator('main [data-part="attempts"]')).toBeVisible();
    await history(page).locator('li[data-index="4"] > button').click();
    await expect(solveWindow(page)).toHaveAccessibleName(/^Solve 36,/);
  }
});

for (const way of ["a solve", "the list of a scramble solved again"])
  test(`a second press on the cards before the code of ${way} has come does not call it off`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/Solve(Window|History)-.*\.js/, async (route) => {
      await held;
      await route.continue();
    });
    await ready(page, "state=event-333&rows=40&test-seed=42");
    const again = way !== "a solve";
    if (again) {
      await page.locator("main").focus();
      await page.keyboard.press("r");
      await expect(page.locator('main [data-part="attempts"]')).toBeVisible();
    }
    const box = await cardAt(page, 5).boundingBox();
    if (!box) throw Error("missing card");
    const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
    await page.mouse.click(...at);
    await page.waitForTimeout(700);
    await page.mouse.click(...at);
    await page.waitForTimeout(300);
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    release();
    await expect(again ? history(page) : solveWindow(page)).toBeVisible();
    await page.waitForTimeout(900);
    await expect(again ? history(page) : solveWindow(page)).toBeVisible();
  });

test("a press on the ground before a solve's code has come calls it off", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/SolveWindow-.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await ready(page, "state=event-333&rows=40&test-seed=42");
  await cardAt(page, 5).locator("button").click();
  await page.waitForTimeout(300);
  await page.mouse.click(300, 400);
  release();
  await page.waitForTimeout(1000);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

for (const place of [5, 20])
  test(`a slow double click on card ${place} while a scramble is solved again stays in the list`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await ready(page, "state=event-333&rows=40&test-seed=42");
    await page.locator("main").focus();
    await page.keyboard.press("r");
    await expect(page.locator('main [data-part="attempts"]')).toBeVisible();
    const box = await cardAt(page, place).boundingBox();
    if (!box) throw Error("missing card");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down({ clickCount: 1 });
    await page.mouse.up({ clickCount: 1 });
    await page.waitForTimeout(400);
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
    await page.waitForTimeout(900);
    await expect(history(page)).toBeVisible();
    await expect(solveWindow(page)).toHaveCount(0);
    await expect(page.locator('main [data-part="attempts"]')).toBeVisible();
    // A press of its own opens a solve there.
    await history(page).locator('li[data-index="4"] > button').click();
    await expect(solveWindow(page)).toHaveAccessibleName(/^Solve 36,/);
  });

test.describe("a second tap that slips", () => {
  test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true });
  test("neither pulls the window down nor steps to another solve", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "only Chromium takes a real drag");
    await tellPresses(page);
    await ready(page, "state=event-333&rows=40&test-seed=42");
    const cdp = await page.context().newCDPSession(page);
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd",
      at?: object,
    ) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: at ? [at as { x: number; y: number }] : [],
      });
    const box = await cardAt(page, 20).boundingBox();
    if (!box) throw Error("missing card");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    for (const [dx, dy] of [
      [0, 60],
      [-90, 0],
    ] as const) {
      for (let tries = 1; ; tries++) {
        await page.touchscreen.tap(x, y);
        await page.waitForTimeout(200);
        await touch("touchStart", { x, y });
        for (let i = 1; i <= 3; i++)
          await touch("touchMove", {
            x: x + (dx * i) / 3,
            y: y + (dy * i) / 3,
          });
        await touch("touchEnd");
        if ((await gapOfPresses(page)) < 450) break;
        expect(tries, "the machine is too slow for a double tap").toBeLessThan(
          5,
        );
        await page.waitForTimeout(1000);
        if (await solveWindow(page).count())
          await page.keyboard.press("Escape");
        await expect(solveWindow(page)).toHaveCount(0);
      }
      await page.waitForTimeout(900);
      await expect(solveWindow(page), `${dx}, ${dy}`).toHaveAccessibleName(
        /^Solve 21,/,
      );
      await page.keyboard.press("Escape");
      await expect(solveWindow(page)).toHaveCount(0);
    }
  });
});

test("no card lights under the mouse during an attempt", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page, "state=event-333&rows=40&test-seed=42");
  const box = await cardAt(page, 5).boundingBox();
  if (!box) throw Error("missing card");
  const look = async () => {
    await page.mouse.move(box.x + 21, box.y + 21);
    await page.mouse.move(box.x + 20, box.y + 20);
    return cardAt(page, 5).evaluate((el) => [
      getComputedStyle(el).boxShadow,
      getComputedStyle(el.querySelector("button") as Element).cursor,
    ]);
  };
  const [shadow, cursor] = await look();
  expect(shadow).toContain("inset");
  expect(cursor).toBe("pointer");
  const main = page.locator("main");
  await main.focus();
  await page.keyboard.press("Space");
  await expect(main).toHaveAttribute("data-phase", "inspecting");
  expect(await look()).toEqual(["none", "default"]);
  await page.keyboard.down("Space");
  await expect(main).toHaveAttribute("data-phase", "ready");
  expect(await look()).toEqual(["none", "default"]);
  await page.keyboard.up("Space");
  await expect(main).toHaveAttribute("data-phase", "running");
  expect(await look()).toEqual(["none", "default"]);
});

test("cards standing between two rows stay there behind the window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page, "state=event-333&rows=40&bulk=120&test-seed=42");
  await list(page).evaluate((el) => {
    el.scrollTop = 600;
  });
  const box = await list(page).boundingBox();
  if (!box) throw Error("missing cards");
  const top = () => list(page).evaluate((el) => el.scrollTop);
  // The row cut by the upper edge, one in the middle, the row cut by the lower edge.
  for (const y of [box.y + 8, box.y + box.height / 2, box.y + box.height - 8]) {
    const under = () =>
      page.evaluate(
        ([x = 0, y = 0]) =>
          Number(
            document
              .elementFromPoint(x, y)
              ?.closest("li[data-card]")
              ?.getAttribute("aria-posinset"),
          ),
        [box.x + 20, y],
      );
    // The rows scrolled to are drawn a moment after the scroll.
    await expect.poll(under).toBeGreaterThan(30);
    const id = await under();
    await page.mouse.click(box.x + 20, y);
    await expect(solveWindow(page)).toHaveAccessibleName(
      new RegExp(`^Solve ${161 - id},`),
    );
    expect(await top()).toBe(600);
    await page.keyboard.press("Escape");
    await expect(solveWindow(page)).toHaveCount(0);
    await expect(page.locator("main")).not.toHaveAttribute("data-shown-no");
    expect(await top()).toBe(600);
  }
});

test("a click on the newest card right after a stop opens it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page, "state=event-333&rows=40&test-seed=42");
  await keyboardSolve(page);
  await expect(cards(page).first()).toHaveAttribute("aria-setsize", "41");
  const time = await cards(page)
    .first()
    .locator('[data-part="solve-time"]')
    .textContent();
  await cards(page).first().locator("button").click();
  expect((await inWindow(page)).time).toBe(time);
});

test.describe("a finger that scrolls the cards", () => {
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true });
  test("opens nothing, whichever way it goes", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "only Chromium takes a real drag");
    await ready(page, "state=event-333&rows=40&bulk=120&test-seed=42");
    const cdp = await page.context().newCDPSession(page);
    const box = await cardAt(page, 8).boundingBox();
    if (!box) throw Error("missing card");
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    for (const [dx, dy] of [
      [0, -120],
      [0, 60],
      [-80, 0],
      [30, 0],
      [0, 20],
    ] as const) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [from],
      });
      for (let i = 1; i <= 8; i++) {
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: from.x + (dx * i) / 8, y: from.y + (dy * i) / 8 }],
        });
        await page.waitForTimeout(16);
      }
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await page.waitForTimeout(400);
      await expect(page.locator("dialog[open]"), `${dx}, ${dy}`).toHaveCount(0);
    }
    // The finger did scroll them.
    expect(await list(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    const chevronBox = await chevron(page).boundingBox();
    expect(chevronBox?.width).toBeGreaterThanOrEqual(44);
    expect(chevronBox?.height).toBeGreaterThanOrEqual(44);
  });
});

// For the 170 ms a window takes to go the page behind it is the person's already, but a card
// pressed then opened nothing, and a press on the arrow of the next scramble fell through
// to the ground and began an inspection.
test("a card and the scramble's arrow answer while a solve's window still goes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page, "state=event-333&rows=40&test-seed=42");
  const heard = page.locator('[data-part="scramble-heard"]');
  const middle = async (target: Locator) => {
    const box = await target.boundingBox();
    if (!box) throw Error("nothing to press");
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  const card = await middle(cardAt(page, 12));
  // A machine under load can hear the press after the window has gone.
  let going = 0;
  for (const wait of [0, 20, 40, 60, 80, 100]) {
    await cardAt(page, 5).locator("button").click();
    await expect(solveWindow(page)).toHaveAccessibleName(/^Solve 36,/);
    await still(page);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(wait);
    if (await page.locator("dialog[data-leaving]").count()) going++;
    await page.mouse.click(...card);
    await expect(solveWindow(page), `after ${wait} ms`).toHaveAccessibleName(
      /^Solve 29,/,
    );
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    await still(page);
    await page.keyboard.press("Escape");
    await expect(solveWindow(page)).toHaveCount(0);
    await expect(cardAt(page, 12).locator("button")).toBeFocused();
  }
  expect(going).toBeGreaterThan(0);
  for (const wait of [0, 40, 80]) {
    // It stands where the letters of this scramble leave it.
    const arrow = await middle(page.locator('[data-action="scramble-next"]'));
    await cardAt(page, 5).locator("button").click();
    await expect(solveWindow(page)).toBeVisible();
    await still(page);
    const was = (await heard.textContent()) ?? "";
    await page.keyboard.press("Escape");
    await page.waitForTimeout(wait);
    await page.mouse.click(...arrow);
    await expect(heard, `after ${wait} ms`).not.toHaveText(was);
    await expect(page.locator("main")).not.toHaveAttribute("data-inspecting");
    await expect(solveWindow(page)).toHaveCount(0);
  }
});

// Walked far from the cards on the timer, the window gave the focus back to a card that the
// returning list takes away: the keyboard was on nothing.
test("after a long walk in a solve's window the newest card has the focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page, "state=event-333&rows=40&bulk=200&test-seed=42");
  for (const way of ["a press", "Enter"]) {
    const card = cardAt(page, 5).locator("button");
    if (way === "Enter") {
      await cardAt(page, 1).locator("button").focus();
      await page.keyboard.press("Enter");
    } else await card.click();
    await expect(solveWindow(page)).toBeVisible();
    const from = way === "Enter" ? 240 : 236;
    for (let i = 1; i <= 60; i++) {
      await page.keyboard.press("ArrowUp");
      await expect(solveWindow(page)).toHaveAccessibleName(
        new RegExp(`^Solve ${from - i},`),
      );
    }
    await expect(cardAt(page, 1)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(solveWindow(page)).toHaveCount(0);
    await expect(cardAt(page, 1).locator("button"), way).toBeFocused();
    // It is the window that gave it back: Space is the timer's.
    await page.keyboard.press("Space");
    await expect(page.locator("main"), way).toHaveAttribute(
      "data-phase",
      "inspecting",
    );
    await page.keyboard.press("Escape");
    await expect(page.locator("main")).not.toHaveAttribute("data-inspecting");
  }
});

// The window gives the page back as it goes, and the second press of a double click on its
// cross, or beside it, opened the solve whose card lay there.
for (const [width, height, touch] of [
  [1280, 800, false],
  [1440, 900, false],
  [1920, 1080, false],
  [768, 1024, true],
] as const)
  test.describe(`a double press that closes a window at ${width}×${height}${touch ? " with a finger" : ""}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch });
    test("opens nothing, and a press of its own opens its card", async ({
      page,
    }) => {
      test.setTimeout(240_000);
      await tellPresses(page);
      await ready(page, "state=event-333&rows=40&test-seed=42");
      const press = (x: number, y: number) =>
        touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
      const open = async () => {
        await cardAt(page, 5).locator("button").click();
        await expect(solveWindow(page)).toHaveAccessibleName(/^Solve 36,/);
        await still(page);
        // The press that opened it is long over.
        await page.waitForTimeout(600);
      };
      const middle = (box: Awaited<ReturnType<Locator["boundingBox"]>>) => {
        if (!box) throw Error("nothing to press");
        return [box.x + box.width / 2, box.y + box.height / 2] as const;
      };
      await open();
      const cross = middle(
        await solveWindow(page)
          .locator('[data-action="dialog-close"]')
          .boundingBox(),
      );
      const sheet = await solveWindow(page).boundingBox();
      if (!sheet) throw Error("no window");
      // The card the cross lies over, where there is one, and a card beside the window.
      const beside = await cards(page).evaluateAll((all, sheet) => {
        const room = all[0]?.parentElement?.getBoundingClientRect();
        for (const card of all) {
          const box = card.getBoundingClientRect();
          if (!room || box.top < room.top || box.bottom > room.bottom) continue;
          for (const x of [box.left + 8, box.right - 8])
            for (const y of [box.top + 8, box.bottom - 8])
              if (
                x < sheet.x - 8 ||
                x > sheet.x + sheet.width + 8 ||
                y < sheet.y - 8 ||
                y > sheet.y + sheet.height + 8
              )
                return [x, y] as const;
        }
        return null;
      }, sheet);
      if (!beside) throw Error("no card beside the window");
      await page.keyboard.press("Escape");
      await expect(solveWindow(page)).toHaveCount(0);
      let doubles = 0;
      for (const at of [cross, beside])
        for (const gap of [40, 90, 150, 200, 280, 360, 430]) {
          await open();
          await press(...at);
          await page.waitForTimeout(gap);
          await press(...at);
          // A busy machine can send the second so late that it is a press of its own.
          const double = (await gapOfPresses(page)) < 500;
          await page.waitForTimeout(700);
          if (double) {
            doubles++;
            await expect(solveWindow(page), `${at}, ${gap} ms`).toHaveCount(0);
            await expect(page.locator("main")).not.toHaveAttribute(
              "data-inspecting",
            );
          } else if (await solveWindow(page).count()) {
            await page.keyboard.press("Escape");
            await expect(solveWindow(page)).toHaveCount(0);
          }
          await still(page);
        }
      expect(doubles).toBeGreaterThan(7);
      // Long after the press on the page it is a press like any other.
      await open();
      await press(...beside);
      await page.waitForTimeout(700);
      await press(...beside);
      await expect(solveWindow(page)).toBeVisible();
      await expect(solveWindow(page)).not.toHaveAccessibleName(/^Solve 36,/);
      await still(page);
      await page.waitForTimeout(600);
      // So is one elsewhere, however soon after the cross.
      await press(...cross);
      await press(...beside);
      await expect(solveWindow(page)).toBeVisible();
      await expect(page.locator("dialog[open]")).toHaveCount(1);
    });
  });

test("a card pressed while a window goes stays shut once the list of keys has come in its place", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page, "state=event-333&rows=40&test-seed=42");
  await cardAt(page, 5).locator("button").click();
  await expect(solveWindow(page)).toHaveAccessibleName(/^Solve 36,/);
  await still(page);
  await page.keyboard.press("Escape");
  // All within the window's going: pressed by the page itself, in one step.
  const going = await page.evaluate(() => {
    document
      .querySelector<HTMLElement>('li[data-card][aria-posinset="12"] button')
      ?.click();
    const leaving = document.querySelector("dialog[data-leaving]") !== null;
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "?",
        code: "Slash",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    return leaving;
  });
  expect(going, "the machine is too slow for a press in time").toBe(true);
  const keys = page.locator('dialog[data-part="keys-help"]');
  await expect(keys).toBeVisible();
  await still(page);
  await page.keyboard.press("Escape");
  await expect(keys).toHaveCount(0);
  await page.waitForTimeout(600);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});
