import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { still } from "./helpers";

// Better options after a 3×3 solve (advice/SolveAdvice.tsx; DESIGN.md section 8b): the
// base's way from the solve's own positions, worked out off the page's thread.
const at = (state: string, lang = "en") =>
  `/?state=${state}&lang=${lang}&theme=dark&now=2026-11-22T12:00`;
/** The plate's cell that names the analysis and turns the plate over to it. */
const cell = (page: Page) => page.locator('[data-part="solve-advice"]');
const summary = (page: Page) => cell(page).locator('[data-part="cell-value"]');
const analysis = (page: Page) => page.locator('[data-part="solve-analysis"]');
const lines = (page: Page) =>
  analysis(page).locator('[data-part="advice-lines"] > li');
const line = (page: Page, step: string) =>
  analysis(page).locator(`li[data-step="${step}"]`);
async function turnOver(page: Page) {
  await expect(analysis(page)).toHaveCount(0);
  await cell(page).click();
  await expect(analysis(page)).toBeVisible();
}

/** The advice held back 2.5 s, so the window is seen while it works. */
async function holdAdvice(page: Page) {
  await page.addInitScript(() => {
    const Real = window.Worker;
    window.Worker = class extends Real {
      slow = false;
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.slow = String(url).includes("advice");
      }
      addEventListener(
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions,
      ) {
        if (!this.slow || type !== "message" || typeof listener !== "function")
          return super.addEventListener(type, listener, options);
        super.addEventListener(
          type,
          (event) => setTimeout(() => listener.call(this, event), 2500),
          options,
        );
      }
    } as typeof Worker;
  });
}
/** The window grown into place: it opens with a scale. */
const settled = (page: Page) =>
  page
    .locator("dialog[open]")
    .evaluate((element) =>
      Promise.all(
        element
          .getAnimations({ subtree: true })
          .map((animation) => animation.finished.catch(() => undefined)),
      ),
    );

test("a typed solve: only the steps the base would have made quicker", async ({
  page,
}) => {
  await page.goto(at("recon"));
  await expect(cell(page)).toHaveAttribute("data-state", "review");
  // Its cell on the plate: its name, and the steps that have a line.
  await expect(cell(page).locator('[data-part="cell-name"]')).toHaveText(
    "Analysis",
  );
  await expect(summary(page)).toHaveText("cross, PLL");
  await turnOver(page);
  await expect(lines(page)).toHaveCount(2);
  // The cross: a turn shorter on the same cross, green in front, and the one figure, what
  // it saves. The rest is behind the row.
  await expect(line(page, "cross")).toContainText("Cross");
  await expect(
    line(page, "cross").locator('[data-part="advice-front"]'),
  ).toHaveAttribute("data-face", "F");
  await expect(line(page, "cross")).toContainText("D2 L' D2 F' D");
  await expect(line(page, "cross").locator("[data-saves]")).toHaveText(
    /^−\d+\.\d s$/,
  );
  await expect(line(page, "cross")).not.toContainText("5 moves");
  await line(page, "cross").locator("button").click();
  const detail = line(page, "cross").locator('[data-part="advice-detail"]');
  await expect(detail).toContainText("5 moves");
  await expect(detail).toContainText("Green in front");
  // The person's own way, on the same columns as the better one.
  const mine = detail.locator('[data-way="mine"]');
  await expect(mine).toContainText("You");
  const edge = (row: Locator) =>
    row
      .locator("[data-cells]")
      .first()
      .evaluate((cells) => Math.round(cells.getBoundingClientRect().left));
  expect(await edge(mine)).toBe(await edge(line(page, "cross")));
  expect(await edge(line(page, "pll"))).toBe(await edge(line(page, "cross")));
  // One row open at a time.
  await line(page, "pll").locator("button").click();
  await expect(detail).toHaveCount(0);
  await expect(
    line(page, "pll").locator('[data-part="advice-detail"]'),
  ).toBeVisible();
  // PLL: the same case by a quicker algorithm; the pairs and OLL were fine.
  await expect(line(page, "pll")).toContainText("M2 U M U2 M' U M2");
  await expect(line(page, "pair")).toHaveCount(0);
  await expect(line(page, "oll")).toHaveCount(0);
});

test("a solve as the base would make it is a clean solve", async ({ page }) => {
  await page.goto(at("clean-solve"));
  await expect(cell(page)).toHaveAttribute("data-state", "review");
  // Nothing to open: the cell says so, and is no control.
  await expect(summary(page)).toHaveText("Clean solve");
  await expect(page.locator('[data-action="advice-open"]')).toHaveCount(0);
});

test("the analysis takes the plate's place: nothing beside it moves, it stays over the next solve, and Esc turns it back before it closes the window", async ({
  page,
}) => {
  await holdAdvice(page);
  await page.goto(at("recon"));
  const dialog = page.locator('dialog[data-part="solve-window"]');
  const cube = dialog.locator('[data-part="solve-window-picture"]');
  await expect(cell(page)).toHaveAttribute("data-state", "working");
  await expect(summary(page)).toHaveText("Looking…");
  await settled(page);
  const before = await cell(page).boundingBox();
  const cubeBefore = await cube.boundingBox();
  await expect(cell(page)).toHaveAttribute("data-state", "review");
  expect(await cell(page).boundingBox()).toEqual(before);
  // Enter on the cell; the way back has the focus, the cube stands where it stood.
  await cell(page).focus();
  await page.keyboard.press("Enter");
  await expect(line(page, "pll")).toBeVisible();
  await expect(page.locator('[data-action="analysis-back"]')).toBeFocused();
  await expect(dialog.locator('[data-action="penalty-dnf"]')).toHaveCount(0);
  await settled(page);
  expect(await cube.boundingBox()).toEqual(cubeBefore);
  // The next solve's analysis in the same place.
  await dialog.locator('[data-action="solve-earlier"]').click();
  // It has no moves yet: the same place asks for its first step.
  await expect(page.locator('[data-part="guide"]')).toBeVisible();
  // One level at a time: the plate, then the window.
  await page.keyboard.press("Escape");
  await expect(analysis(page)).toHaveCount(0);
  await expect(cell(page)).toBeFocused();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("the largest text on a 320 px phone in Russian: the cell keeps its height and cuts no word, and every line of the analysis is reached", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await holdAdvice(page);
  await page.goto(`${at("recon", "ru")}&type=1.35`);
  await expect(cell(page)).toHaveAttribute("data-state", "working");
  await settled(page);
  const before = await cell(page).boundingBox();
  await expect(cell(page)).toHaveAttribute("data-state", "review");
  expect((await cell(page).boundingBox())?.height).toBe(before?.height);
  // What does not fit beside the name is not shown at all, rather than cut.
  expect(
    await cell(page).evaluate((element) => {
      const box = element.getBoundingClientRect();
      return [
        ...element.querySelectorAll(
          '[data-part="cell-name"], [data-part="cell-value"]',
        ),
      ].every((part) => {
        const at = part.getBoundingClientRect();
        return (
          at.top >= box.bottom - 1 ||
          (at.right <= box.right && at.bottom <= box.bottom + 1)
        );
      });
    }),
  ).toBe(true);
  await turnOver(page);
  await settled(page);
  const plate = page.locator('[data-part="solve-plate"]');
  await expect(plate).toBeInViewport({ ratio: 0.99 });
  await lines(page).last().scrollIntoViewIfNeeded();
  await expect(lines(page).last()).toBeInViewport({ ratio: 0.9 });
  // The way back stays at the top of the list.
  await expect(page.locator('[data-action="analysis-back"]')).toBeInViewport({
    ratio: 0.99,
  });
});

test("the reconstruction already uses the saved Ua, including its final AUF", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "cubehaus.pending-alg.pll/pll-01323012",
      JSON.stringify("R U' R U R U R U' R' U' R2"),
    );
  });
  await page.goto(at("recon"));
  await expect(cell(page)).toHaveAttribute("data-state", "review");
  await expect(summary(page)).toHaveText("cross");
  await turnOver(page);
  await expect(line(page, "pll")).toHaveCount(0);
});

/** A whole solve with something to say of every step, an X-cross first. */
const WHOLE = [
  "z2 // inspection",
  "D' F' D' L' D' R' // cross",
  "R R' F F' U D R U' R' D' // pair 1",
  "R R' F F' U2 R U' R2 U R // pair 2",
  "R R' F F' y' R' U' R y // pair 3",
  "R R' F F' U2 L U L' d L' U2 L y // pair 4",
  "R R' F F' U f R U R' U' f' // OLL",
  "R R' F F' U' x' R' D R' U2 R D' R' U2 R2 x U' // PLL",
].join("\n");

for (const [width, height] of [
  [1440, 900],
  [1024, 768],
] as const)
  test(`every step of a whole solve is in sight at ${width} × ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(at("recon"));
    await expect(cell(page)).toHaveAttribute("data-state", "review");
    await page.keyboard.press("e");
    const field = page.locator('[data-part="recon-field"]');
    await field.fill(WHOLE);
    await field.press("Escape");
    await expect(summary(page)).toHaveText("X-cross, pairs, OLL, PLL");
    await settled(page);
    const time = page.locator('[data-part="solve-window-time"]');
    const window = page.locator('dialog[data-part="solve-window"]');
    const before = [await time.boundingBox(), await window.boundingBox()];
    await turnOver(page);
    await settled(page);
    await expect(lines(page)).toHaveCount(7);
    const plate = page.locator('[data-part="solve-plate"]');
    expect(
      await plate.evaluate((e) => e.scrollHeight - e.clientHeight),
    ).toBeLessThanOrEqual(0);
    await expect(plate).not.toHaveAttribute("data-more");
    // The plate rises into the room under the time; the time and the window stand still.
    expect([await time.boundingBox(), await window.boundingBox()]).toEqual(
      before,
    );
    // An open row brings more than fits: the foot fades.
    await line(page, "cross").locator("button").click();
    await expect(plate).toHaveAttribute("data-more");
  });

for (const penalty of ["dnf", "plus2"]) {
  test(`a ${penalty} penalty cannot be called a clean solve`, async ({
    page,
  }) => {
    await page.goto(at("clean-solve"));
    await expect(summary(page)).toHaveText("Clean solve");
    const toggle = page.locator(
      `dialog[open] [data-part="plate-row"] [data-action="penalty-${penalty}"]`,
    );
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(cell(page)).toHaveCount(0);
    await toggle.click();
    await expect(summary(page)).toHaveText("Clean solve");
  });
}

for (const [width, screenHeight] of [
  [390, 844],
  [320, 568],
  [1280, 800],
] as const)
  test(`withholding every row keeps the window at its opening height at ${width} × ${screenHeight}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: screenHeight });
    await holdAdvice(page);
    await page.goto(at("clean-solve"));
    await page
      .locator(
        'dialog[open] [data-part="plate-row"] [data-action="penalty-dnf"]',
      )
      .click();
    await expect(cell(page)).toHaveAttribute("data-state", "working");
    await settled(page);
    const height = () =>
      page
        .locator("dialog[open]")
        .evaluate((el: HTMLElement) => el.offsetHeight);
    const before = await height();
    await expect(cell(page)).toHaveCount(0);
    expect(await height()).toBe(before);
    if (width < 700) {
      const gap = await page
        .locator('[data-part="solve-plate"]')
        .evaluate((plate) => {
          const dialog = plate.closest("dialog");
          if (!dialog) throw Error("Missing dialog");
          return (
            dialog.getBoundingClientRect().bottom -
            plate.getBoundingClientRect().bottom
          );
        });
      expect(Math.round(gap)).toBe(16);
    }
  });

test("a seven-step review fits the stationary desktop plate", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(at("recon"));
  await expect(cell(page)).toHaveAttribute("data-state", "review");
  await page.keyboard.press("e");
  const field = page.locator('[data-part="recon-field"]');
  await field.fill(WHOLE);
  await field.press("Escape");
  await expect(summary(page)).toHaveText("X-cross, pairs, OLL, PLL");
  await settled(page);
  const plate = page.locator('[data-part="solve-plate"]');
  const before = await plate.boundingBox();
  await turnOver(page);
  await settled(page);
  await expect(lines(page)).toHaveCount(7);
  expect(await plate.boundingBox()).toEqual(before);
  await expect(lines(page).last()).toBeInViewport({ ratio: 0.99 });
  await page.locator('[data-action="analysis-back"]').click();
  await expect(page.locator('[data-action="advice-open"]')).toBeVisible();
  await settled(page);
  expect(await plate.boundingBox()).toEqual(before);
});

// Read the keyframes at the turn itself. By the time tap returns, the
// animation may already have finished and disappeared from getAnimations().
function captureTurn(plate: Locator) {
  return plate.evaluateHandle((el) => {
    const turn = {
      start: "",
      end: NaN,
      lastTop: NaN,
      aim: null as { x: number; y: number } | null,
    };
    const watch = new MutationObserver(() => {
      watch.disconnect();
      for (const animation of el.getAnimations()) {
        const { effect } = animation;
        if (!(effect instanceof KeyframeEffect)) continue;
        const frames = effect.getKeyframes();
        const start = frames[0]?.height;
        if (typeof start !== "string") continue;
        turn.start = start;
        turn.end = Number.parseFloat(String(frames.at(-1)?.height));
        const back = el.querySelector('[data-action="analysis-back"]');
        if (!back) return;
        const sample = () => {
          if (animation.playState !== "running") return;
          const rect = back.getBoundingClientRect();
          turn.lastTop = rect.top;
          if (!turn.aim && Number(animation.currentTime) >= 245)
            turn.aim = {
              x: rect.left + rect.width / 2,
              y: rect.top + rect.height / 2,
            };
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
        return;
      }
    });
    watch.observe(el, { attributes: true, attributeFilter: ["data-turned"] });
    return turn;
  });
}

async function sevenSteps(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto(at("recon"));
  await expect(cell(page)).toHaveAttribute("data-state", "review");
  await page.keyboard.press("e");
  const field = page.locator('[data-part="recon-field"]');
  await field.fill(WHOLE);
  await field.press("Escape");
  await expect(summary(page)).toHaveText("X-cross, pairs, OLL, PLL");
  await still(page);
  return page.locator('[data-part="solve-plate"]');
}

test("larger text in an open analysis keeps moves clear of the savings", async ({
  page,
}) => {
  await sevenSteps(page, 1440, 900);
  await turnOver(page);
  await expect(lines(page)).toHaveCount(7);
  await still(page);
  await page.locator('[data-part="advice-lines"]').evaluate((list) => {
    list.style.fontSize = `${parseFloat(getComputedStyle(list).fontSize) * 1.15}px`;
  });
  await expect
    .poll(() =>
      lines(page).evaluateAll((rows) => {
        const ink = (element: Element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return range.getBoundingClientRect();
        };
        return rows
          .filter((row) => {
            const cost = row.querySelector('[data-part="advice-cost"]');
            if (!cost) throw Error("Missing saving");
            const edge = ink(cost).left;
            return [...row.querySelectorAll("[data-cells] > span")].some(
              (move) => ink(move).right > edge,
            );
          })
          .map((row) => row.dataset.step);
      }),
    )
    .toEqual([]);
});

test.describe("seven steps on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("reopening Analysis mid-turn keeps the resting front minimum", async ({
    page,
  }) => {
    const plate = await sevenSteps(page, 390, 844);
    const height = () => plate.evaluate((el: HTMLElement) => el.offsetHeight);
    const front = await height();
    await page.locator('[data-action="advice-open"]').focus();
    await page.keyboard.press("Enter");
    await expect(analysis(page)).toBeVisible();
    await still(page);
    const open = await height();
    await page.keyboard.press("Enter");
    // Hold the return at six 60 Hz frames, even on a slow runner.
    const displayed = await plate.evaluate((el: HTMLElement) => {
      const motion = el
        .getAnimations()
        .find(
          (a) =>
            a.effect instanceof KeyframeEffect &&
            a.effect.getKeyframes()[0]?.height,
        );
      if (!motion) throw Error("Missing height animation");
      motion.pause();
      motion.currentTime = 100;
      return el.offsetHeight;
    });
    expect(displayed).toBeGreaterThan(front);
    expect(displayed).toBeLessThan(open);
    const turn = await captureTurn(plate);
    await page.keyboard.press("Enter");
    await expect(analysis(page)).toBeVisible();
    const { start, end } = await turn.jsonValue();
    expect
      .soft(await plate.evaluate((el) => el.style.getPropertyValue("--was")))
      .toBe(`${front}px`);
    expect.soft(Number.parseFloat(start)).toBe(displayed);
    expect(end).toBe(open);
    await still(page);
    expect(await height()).toBe(open);
  });

  test("the resized front has the same height before and after Analysis", async ({
    page,
  }) => {
    const plate = await sevenSteps(page, 1440, 900);
    await page.setViewportSize({ width: 844, height: 390 });
    await still(page);
    const height = () => plate.evaluate((el: HTMLElement) => el.offsetHeight);
    const before = await height();
    await turnOver(page);
    await still(page);
    await page.keyboard.press("Escape");
    await expect(cell(page)).toBeVisible();
    await still(page);
    expect(await height()).toBe(before);
  });

  test("changing text size in landscape avoids resize observer loops", async ({
    page,
  }) => {
    await sevenSteps(page, 390, 844);
    await turnOver(page);
    await still(page);
    await page.setViewportSize({ width: 568, height: 320 });
    await still(page);
    const errors = await page.evaluateHandle(() => {
      const messages: string[] = [];
      window.addEventListener("error", (event) => messages.push(event.message));
      return messages;
    });
    for (const size of [1.35, 1]) {
      await page.evaluate((value) => {
        document.documentElement.style.setProperty("--type", String(value));
        document.dispatchEvent(new Event("cubehaus-text-scale"));
      }, size);
      await still(page);
    }
    expect(await errors.jsonValue()).toEqual([]);
  });

  for (const [width, height] of [
    [900, 500],
    [844, 390],
    [390, 844],
    [375, 667],
  ] as const)
    test(`Analysis finishes at its resting height and Back stays under the finger at ${width} × ${height}`, async ({
      page,
    }) => {
      const plate = await sevenSteps(page, width, height);
      const opening = await captureTurn(plate);
      await cell(page).tap();
      await expect(lines(page)).toHaveCount(7);
      await still(page);
      const { end, lastTop, aim } = await opening.jsonValue();
      const settledHeight = await plate.evaluate(
        (el) => el.getBoundingClientRect().height,
      );
      const top = await plate
        .locator('[data-action="analysis-back"]')
        .evaluate((el) => el.getBoundingClientRect().top);
      expect.soft(Math.abs(end - settledHeight)).toBeLessThanOrEqual(2);
      expect.soft(Math.abs(lastTop - top)).toBeLessThanOrEqual(2);
      if (!aim) throw Error("No Back centre during the turn");
      await page.touchscreen.tap(aim.x, aim.y);
      await expect(cell(page)).toBeVisible();
    });
});

test.describe("seven steps on a landscape touch screen", () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const [width, height] of [
    [700, 320],
    [900, 500],
  ] as const)
    test(`Back starts at the displayed height after opening at ${width} × ${height}`, async ({
      page,
    }) => {
      const plate = await sevenSteps(page, width, height);
      await cell(page).tap();
      await expect(lines(page)).toHaveCount(7);
      await still(page);
      if (width === 700) {
        await page.setViewportSize({ width: 900, height: 500 });
        await still(page);
      }
      const displayed = await plate.evaluate(
        (el) => el.getBoundingClientRect().height,
      );
      const closing = await captureTurn(plate);
      await plate.locator('[data-action="analysis-back"]').tap();
      const { start } = await closing.jsonValue();
      expect(start).toBe(`${displayed}px`);
      await expect(cell(page)).toBeVisible();
    });

  for (const [width, height] of [
    [844, 390],
    [660, 375],
    [900, 500],
  ] as const)
    test(`a tap 43 px into Pair 3 opens Pair 3 at ${width} × ${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(at("recon"));
      await expect(cell(page)).toHaveAttribute("data-state", "review");
      await page.keyboard.press("e");
      const field = page.locator('[data-part="recon-field"]');
      await field.fill(WHOLE);
      await field.press("Escape");
      await expect(summary(page)).toHaveText("X-cross, pairs, OLL, PLL");
      await page.setViewportSize({ width, height });
      await cell(page).tap();
      await expect(lines(page)).toHaveCount(7);
      await settled(page);
      const rows = lines(page).locator('[data-action="advice-row"]');
      for (const row of await rows.all())
        expect
          .soft((await row.boundingBox())?.height)
          .toBeGreaterThanOrEqual(44);
      // At 140% the scramble beside the list can be taller than the window.
      await page
        .locator(
          '[data-part="advice-lines"], [data-part="solve-window-scramble"]',
        )
        .evaluateAll((parts) => {
          for (const part of parts)
            part.style.fontSize = `${parseFloat(getComputedStyle(part).fontSize) * 1.4}px`;
        });
      await still(page);
      const pair = rows.nth(3);
      await expect(pair).toContainText("Pair 3");
      await pair.evaluate((row) =>
        row.scrollIntoView({ block: "center", behavior: "instant" }),
      );
      await still(page);
      await expect(page.locator('[data-part="analysis-head"]')).toBeInViewport({
        ratio: 0.99,
      });
      const box = await pair.boundingBox();
      if (!box) throw Error("Missing Pair 3");
      await page.touchscreen.tap(box.x + box.width / 2, box.y + 43);
      await expect(pair).toHaveAttribute("aria-expanded", "true");
    });
});

test("a single step keeps its own height above plain ground", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() =>
    localStorage.setItem(
      "cubehaus.pending-alg.pll/pll-01323012",
      JSON.stringify("R U' R U R U R U' R' U' R2"),
    ),
  );
  await page.goto(at("recon"));
  await expect(summary(page)).toHaveText("cross");
  await turnOver(page);
  await settled(page);
  const row = line(page, "cross").locator("button");
  expect((await row.boundingBox())?.height).toBeLessThanOrEqual(85);
});

for (const width of [390, 1280])
  test(`seven steps use the room above the plate at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    await page.goto(at("recon"));
    await expect(cell(page)).toHaveAttribute("data-state", "review");
    await page.keyboard.press("e");
    const field = page.locator('[data-part="recon-field"]');
    await field.fill(WHOLE);
    await field.press("Escape");
    await expect(summary(page)).toHaveText("X-cross, pairs, OLL, PLL");
    await turnOver(page);
    await settled(page);
    await expect(lines(page)).toHaveCount(7);
    await expect(lines(page).last()).toBeInViewport({ ratio: 0.99 });
    expect(
      (await lines(page).first().boundingBox())?.height,
    ).toBeGreaterThanOrEqual(36);
    await expect(page.locator('[data-part="solve-plate"]')).not.toHaveAttribute(
      "data-more",
    );
  });

test.describe("the Russian training label in landscape", () => {
  test.use({ hasTouch: true });

  for (const [width, height] of [
    [780, 360],
    [568, 320],
  ] as const)
    test(`the case and chevron fit at ${width} with 140% text`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(at("recon", "ru"));
      await expect(cell(page)).toHaveAttribute("data-state", "review");
      await turnOver(page);
      await still(page);
      const head = analysis(page).locator('[data-part="analysis-head"]');
      await head.evaluate((el) => {
        for (const node of [
          document.documentElement,
          ...el.querySelectorAll("button"),
        ])
          node.style.fontSize = `${parseFloat(getComputedStyle(node).fontSize) * 1.4}px`;
        window.dispatchEvent(new Event("resize"));
      });
      await still(page);
      await expect(head.locator('[data-action="analysis-back"]')).toHaveCSS(
        "width",
        "44px",
      );
      const train = head.locator('[data-action="analysis-train"]');
      await expect(train).toContainText("Тренировать PLL Ua");
      expect(
        await train.evaluate((button) => {
          const label = button.querySelector('[data-part="cell-name"]');
          const icon = button.querySelector("svg");
          const head = button.parentElement;
          if (!label || !icon || !head) throw Error("Missing training header");
          const range = document.createRange();
          range.selectNodeContents(label);
          return (
            range.getBoundingClientRect().right <=
              icon.getBoundingClientRect().left &&
            icon.getBoundingClientRect().right <=
              head.getBoundingClientRect().right
          );
        }),
      ).toBe(true);
      await train.tap();
      await expect(page).toHaveURL(/#\/trainers\/pll\/practice/);
    });
});
