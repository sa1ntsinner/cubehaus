import { expect, type Page, test } from "@playwright/test";
import { inspectionOff, keyboardSolve } from "./helpers";

test.use({
  viewport: { width: 320, height: 568 },
  isMobile: true,
  hasTouch: true,
  reducedMotion: "reduce",
});

// Mobile Blink adjusts absolute sizes too, including buttons. A root font change
// would miss those, and page zoom would also change the available CSS pixels.
async function enlarge(
  page: Page,
  percent: number,
  strips: boolean | "landscape" = false,
) {
  const blink = page.context().browser()?.browserType().name() === "chromium";
  if (!blink || strips) {
    // Desktop WebKit ignores text-size-adjust. Stress the same absolute CSS
    // sizes, leaving inherited em sizes and the geometry of controls alone.
    await page.route("**/*.css", async (route) => {
      const response = await route.fetch();
      let body = await response.text();
      if (strips) {
        const insets: Record<string, number> =
          strips === "landscape"
            ? { top: 0, bottom: 21, left: 47, right: 47 }
            : { top: 24, bottom: 48 };
        body = body.replace(
          /env\(safe-area-inset-(top|bottom|left|right)(?:,[^)]*)?\)/g,
          (value, side: string) =>
            side in insets ? `${insets[side]}px` : value,
        );
      }
      if (!blink)
        body = body.replace(
          /(font-size:|font:(?:[1-9]00 )?)([^;{}]+)/g,
          (rule, property: string, value: string) => {
            const size =
              property === "font-size:"
                ? value
                : value.match(
                    /^(?:[\d.]+px|(?:var|calc|max|min)\((?:[^()]|\([^()]*\))*\))/,
                  )?.[0];
            if (!size || /inherit|unset|[\d.](?:r?em|%)/.test(size))
              return rule;
            return `${property}calc((${size}) * ${percent / 100})${value.slice(size.length)}`;
          },
        );
      await route.fulfill({ response, body });
    });
  }
  await page.addInitScript((percent) => {
    localStorage.setItem("cubehaus.welcome", "seen");
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`html { text-size-adjust: ${percent}% !important }`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }, percent);
}

const part = (name: string) => `[data-part="${name}"]`;

async function ready(page: Page, selector: string) {
  await page.locator(selector).first().waitFor();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
  });
}

for (const lang of ["ru", "en"]) {
  for (const percent of [115, 130, 150]) {
    test(`phone text at ${percent}% in ${lang}`, async ({ page }) => {
      await enlarge(page, percent);
      const url = (state: string) =>
        `/?state=${state}&lang=${lang}&algorithms=1`;
      await page.goto(`${url("session")}#/gear`);
      await ready(page, part("gear-heading"));
      const label = page.locator('[data-action="gear-mine"] span');
      expect(
        await label.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)),
      ).toBeCloseTo((15 * percent) / 100);
      expect
        .soft(
          await label.evaluate((e) => e.scrollWidth - e.clientWidth),
          "My cube",
        )
        .toBe(0);

      await page.goto(`${url("empty")}#/train/oll/learn`);
      await page
        .locator('[data-part="train-case-list"] > li[data-case-id] button')
        .first()
        .tap();
      await page
        .locator('[data-action="train-alg"]:not([inert] *)')
        .nth(1)
        .tap();
      const field = page.locator('[data-action="own-alg"]:not([inert] *)');
      await field.focus();
      for (const [width, height] of [
        [320, 245],
        [390, 447],
      ] as const) {
        await page.setViewportSize({ width, height });
        await ready(page, part("play-letters"));
        await expect.soft
          .poll(
            () =>
              field.evaluate((e) => {
                const rect = e.getBoundingClientRect();
                return [rect.top + 2, rect.bottom - 2].every(
                  (y) => document.elementFromPoint(rect.left + 8, y) === e,
                );
              }),
            { message: `whole field at ${width}` },
          )
          .toBe(true);
        await expect.soft
          .poll(
            () =>
              field.evaluate((e) => {
                const room = e.closest('[data-part="train-case-room"]');
                if (!room) return false;
                const words = room.querySelector(
                  '[data-part="play-letters"]:not([inert] *)',
                );
                if (!words) return false;
                const bottom = words.getBoundingClientRect().bottom;
                const action = document
                  .querySelector('[data-action="case-try"]')
                  ?.getBoundingClientRect();
                return (
                  !!action &&
                  action.bottom <= innerHeight &&
                  bottom <= action.top &&
                  bottom <=
                    room.getBoundingClientRect().bottom -
                      parseFloat(getComputedStyle(room).paddingBottom) +
                      1
                );
              }),
            { message: `helper clear of the fade at ${width}` },
          )
          .toBe(true);
      }
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(`${url("settings")}#/settings/timer`);
      await ready(page, part("settings-heading"));
      const account = await page.locator(part("account-pill")).boundingBox();
      const search = await page
        .locator('[data-action="settings-search"]')
        .boundingBox();
      if (!account || !search) throw Error("missing Settings actions");
      expect.soft(account.x + account.width).toBeLessThanOrEqual(search.x);
      await page.setViewportSize({ width: 390, height: 844 });
      await ready(page, part("settings-heading"));
      const labels = await page
        .locator('[data-part="bar"] [data-part="place-name"]:visible')
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getBoundingClientRect()),
        );
      for (const [i, label] of labels.entries()) {
        expect
          .soft(label.left)
          .toBeGreaterThanOrEqual(labels[i - 1]?.right ?? 0);
        expect.soft(label.right).toBeLessThanOrEqual(390);
      }
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(url("switch-many"));
      await ready(page, part("switch-label"));
      expect
        .soft(
          await page
            .locator(part("switch-label"))
            .evaluateAll((labels) =>
              labels
                .filter((e) => e.scrollWidth > e.clientWidth + 1)
                .map((e) => e.textContent),
            ),
        )
        .toEqual([]);
      await page.goto(url("stopped"));
      await ready(page, part("time"));
      await page.waitForTimeout(800);
      const time = page.locator('main > output[data-part="time"]');
      const before = await time.boundingBox();
      await page.keyboard.press("Digit2");
      await page.keyboard.press("KeyC");
      const input = page.locator(part("time-comment-input"));
      await input.fill("Late inspection\nRecovered on the last pair");
      await page.setViewportSize({ width: 320, height: 245 });
      await expect(page.locator("main[data-comment-placed]")).toBeVisible();
      await expect(input).toBeInViewport({ ratio: 1 });
      await expect
        .poll(() =>
          page.evaluate(() => {
            const result = document.querySelector(
              'main > output[data-part="time"]',
            );
            const field = document.querySelector('[data-part="comment-bar"]');
            if (!field || !result) return false;
            if (getComputedStyle(result).visibility === "hidden") {
              const small = field.querySelector(
                '[data-part="comment-bar-time"]',
              );
              return !!small && small.getBoundingClientRect().width > 0;
            }
            return (
              result.getBoundingClientRect().bottom <
              field.getBoundingClientRect().top
            );
          }),
        )
        .toBe(true);
      await page.setViewportSize({ width: 320, height: 568 });
      await input.press("Enter");
      await ready(page, part("time-comment"));
      expect.soft(await time.boundingBox()).toEqual(before);
      const comment = await page.locator(part("time-comment")).boundingBox();
      const file = await page
        .locator('main > [data-part="file"]')
        .boundingBox();
      if (!comment || !file || !before) throw Error("missing result");
      expect.soft(comment.y).toBeGreaterThan(before.y + before.height);
      expect.soft(comment.y + comment.height).toBeLessThan(file.y);
    });
  }
}

test("selected cube names wrap in the guide and Settings", async ({ page }) => {
  await enlarge(page, 150);
  for (const [state, route, selector] of [
    ["gear-own-name", "gear/mine", "#gear-cube > span"],
    [
      "gear-gan16",
      "settings/timer",
      '[data-setting="myCube"] [data-part="row-value"]',
    ],
  ] as const) {
    await page.goto(`/?state=${state}&lang=ru#/${route}`);
    await ready(page, selector);
    const name = page.locator(selector);
    await expect(name).toBeVisible();
    expect(await name.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  }
});

test("the whole tour stays between the system strips", async ({ page }) => {
  await enlarge(page, 130, true);
  await page.goto("/?state=empty&lang=ru#/tour");
  const card = page.locator(part("tour-card"));
  for (let step = 0; step < 5; step++) {
    await ready(page, part("tour-said"));
    const box = await card.boundingBox();
    if (!box) throw Error("missing tour card");
    expect.soft(box.y).toBeGreaterThanOrEqual(24);
    expect.soft(box.y + box.height).toBeLessThanOrEqual(520);
    if (step < 4) await page.locator('[data-action="tour-next"]').tap();
  }
});

test("the session gesture and its action fit a short landscape footer", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.addInitScript(() =>
    localStorage.setItem(
      "cubehaus.gestures",
      JSON.stringify(
        Object.fromEntries(
          [
            "time-right",
            "time-down",
            "time-left",
            "time-up",
            "scramble",
            "row-left",
          ].map((id) => [id, { shown: 2, used: true }]),
        ),
      ),
    ),
  );
  await page.setViewportSize({ width: 568, height: 272 });
  await page.goto(
    "/?state=switch-many&lang=ru&test-scramble=R%20F%20U2%20D%20L%20B2%20R%20U%20L2%20R%20F%20U2%20D%20L%20B2%20D2%20R2%20B2%20F2%20L",
  );
  await page.locator(part("switch")).waitFor();
  await page.keyboard.press("Escape");
  await page.locator(part("switch")).waitFor({ state: "hidden" });
  await page.waitForTimeout(350);
  await inspectionOff(page);
  await keyboardSolve(page);
  await page.waitForTimeout(750);
  await keyboardSolve(page);
  const hint = page.locator('[data-kind="hint"]');
  await expect(hint).toBeVisible({ timeout: 10000 });
  await expect(hint).toBeInViewport({ ratio: 1 });
  await expect(hint.locator("button")).toBeInViewport({ ratio: 1 });
});

test("the browser's unstyled root never counts as enlarged text", async ({
  page,
}) => {
  await page.goto("/?state=empty");
  await ready(page, part("time"));
  const marks = await page.evaluate(() => {
    const root = document.documentElement;
    const sheets = [...document.styleSheets];
    for (const sheet of sheets) sheet.disabled = true;
    window.dispatchEvent(new Event("resize"));
    const early = root.hasAttribute("data-large-text");
    for (const sheet of sheets) sheet.disabled = false;
    root.style.fontSize = "19.5px";
    window.dispatchEvent(new Event("load"));
    return [early, root.hasAttribute("data-large-text")];
  });
  expect(marks).toEqual([false, true]);
});

test("a missing zoom sheet leaves a working timer and is retried next visit", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await enlarge(page, 130);
  const sheet = "**/text-zoom-*.css";
  await page.route(sheet, (route) => route.abort());
  await page.goto("/?state=empty&test-load=500");
  await expect(page.locator(part("time"))).toBeVisible();
  const root = page.locator("html");
  await expect(root).not.toHaveAttribute("data-large-text");
  expect(
    await root.evaluate((e) => e.style.getPropertyValue("--text-zoom")),
  ).toBe("");
  expect(errors).toEqual([]);
  await page.unroute(sheet);
  const loaded = page.waitForResponse(sheet);
  await page.reload();
  expect((await loaded).ok()).toBe(true);
  await expect(root).toHaveAttribute("data-large-text");
  await expect(page.locator(part("time"))).toBeVisible();
});

test("Russian Settings tabs fit one row at Dynamic Type 1.35", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/?state=settings&lang=ru&type=1.35#/settings/timer");
  const tabs = page.locator('[data-part="settings-sections"] [role="tab"]');
  await ready(page, '[data-part="settings-sections"] [role="tab"]');
  const tops = await tabs.evaluateAll((nodes) =>
    nodes.map((tab) => tab.getBoundingClientRect().top),
  );
  expect(tops).toHaveLength(3);
  expect(new Set(tops).size).toBe(1);
  for (const tab of await tabs.all())
    await expect(tab).toBeInViewport({ ratio: 1 });
});

test("the Russian session name fits beside Undo at 130%", async ({ page }) => {
  await enlarge(page, 130);
  await page.goto("/?state=stopped&lang=ru");
  await ready(page, part("time"));
  await page.waitForTimeout(800);
  await page.keyboard.press("Digit2");
  const undo = page.locator('[data-action="undo-delete"]');
  await expect(undo).toBeVisible();
  const name = page.locator('footer [data-part="session-name"]');
  await expect(name).toHaveText("Тренировка");
  for (const width of [320, 360, 361, 375, 390, 393, 420, 430]) {
    await page.setViewportSize({ width, height: 750 });
    await ready(page, part("time"));
    await expect.soft(name).toBeVisible();
    expect
      .soft(
        await name.evaluate((e) => [
          e.scrollWidth - e.clientWidth,
          e.scrollHeight - e.clientHeight,
        ]),
        String(width),
      )
      .toEqual([0, 0]);
    const button = await page
      .locator('[data-action="session-switch"]')
      .boundingBox();
    expect
      .soft((button?.x ?? 0) + (button?.width ?? 0))
      .toBeLessThanOrEqual((await undo.boundingBox())?.x ?? -1);
  }
});

for (const width of [320, 390]) {
  test(`enlarged drill and timer controls stay in view at ${width}`, async ({
    page,
  }) => {
    const height = width === 320 ? 568 : 844;
    await page.setViewportSize({ width, height });
    await enlarge(page, 130);
    await page.goto("/?state=drill-cross&lang=ru");
    await ready(page, part("drill"));
    await expect
      .poll(() =>
        page
          .locator(part("sessions"))
          .evaluate((el) => el.getBoundingClientRect().bottom),
      )
      .toBeLessThanOrEqual(height);
    const time = page.locator('output[data-part="time"]');
    const top = await time.evaluate((el) => el.getBoundingClientRect().top);
    expect(
      await page
        .locator(part("drill"))
        .evaluate((el) => el.getBoundingClientRect().bottom),
    ).toBeLessThanOrEqual(top + 1);
    await page.goto("/?state=mbld&lang=ru");
    await ready(page, part("cubes-solved"));
    await expect
      .poll(() =>
        page.locator(part("entry")).evaluate((el) => {
          const scramble = document.querySelector('[data-part="scramble"]');
          return (
            el.getBoundingClientRect().top -
            (scramble?.getBoundingClientRect().bottom ?? Infinity)
          );
        }),
      )
      .toBeGreaterThanOrEqual(-1);
    expect(
      await time.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const r = range.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth;
      }),
    ).toBe(true);
    await page.goto(
      "/?state=train-mastery&algorithms=1&lang=ru#/train/pll/drill",
    );
    await ready(page, part("try-time"));
    await expect
      .poll(() =>
        page.locator(part("try-time")).evaluate((el) => {
          const room = el.closest('[data-part="run-room"]');
          return (
            (room?.getBoundingClientRect().bottom ?? 0) -
            el.getBoundingClientRect().bottom
          );
        }),
      )
      .toBeGreaterThanOrEqual(0);
  });
}

test("enlarged time and penalty leave the cube clear", async ({ page }) => {
  await enlarge(page, 130);
  await page.goto("/?state=solve-window&lang=ru");
  await ready(page, part("solve-window-time"));
  const result = page.locator(part("solve-window-time"));
  const cube = page.locator(part("solve-window-picture"));
  const left = await cube.evaluate((el) => el.getBoundingClientRect().left);
  await expect
    .poll(() =>
      result.evaluate((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return r.getBoundingClientRect().right;
      }),
    )
    .toBeLessThanOrEqual(left);
});

test("open analysis keeps the last enlarged scramble line clear", async ({
  page,
}) => {
  await enlarge(page, 130, true);
  await page.goto("/?state=recon&lang=ru");
  await page.locator('[data-action="advice-open"]').first().click();
  await ready(page, part("solve-analysis"));
  const body = page.locator(part("solve-window-body"));
  await expect
    .poll(() =>
      body.evaluate((el) => {
        const moves = el.querySelector('[data-part="solve-window-scramble"]');
        const plate = el.querySelector('[data-part="solve-plate"]');
        return (
          moves &&
          plate &&
          plate.getBoundingClientRect().top -
            moves.getBoundingClientRect().bottom
        );
      }),
    )
    .toBeGreaterThanOrEqual(0);
});
test("the last enlarged metronome rate fits beside the other rates", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.goto(
    "/?state=train-mastery&algorithms=1&lang=ru#/trainers/slow/practice",
  );
  await ready(page, part("slow-rates"));
  const rates = page.locator(part("slow-rates"));
  await expect
    .poll(() => rates.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
});

test("the first scramble keeps the time in place at 130% on a narrow phone", async ({
  page,
}) => {
  await enlarge(page, 130);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/seeded-scramble-[\w-]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  const time = page.locator('main > output[data-part="time"]');
  const position = () => time.evaluate((el: HTMLElement) => el.offsetTop);
  let before: number;
  try {
    await page.goto("/?test-seed=5&lang=en");
    await ready(page, part("time"));
    await expect(page.locator(part("scramble"))).toHaveAttribute(
      "data-ready",
      "false",
    );
    // The storage warning in ephemeral WebKit has its own height.
    await ready(page, '[data-action="session-switch"]');
    before = await position();
  } finally {
    release();
  }
  await ready(page, part("scramble-moves"));
  expect(await position()).toBe(before);
});

test("the temporary storage warning keeps the time still from the first frame at 130%", async ({
  page,
  browserName,
}) => {
  // Temporary WebKit lacks the file store already. Exercise the same path in Blink.
  if (browserName === "chromium")
    await page.addInitScript(() => {
      Reflect.deleteProperty(
        Object.getPrototypeOf(navigator.storage),
        "getDirectory",
      );
    });
  await enlarge(page, 130);
  await page.addInitScript(() => {
    const positions = new Set<number>();
    Object.assign(window, { positions });
    const sample = () => {
      const time = document.querySelector<HTMLElement>(
        'main > output[data-part="time"]',
      );
      if (time?.offsetHeight) positions.add(time.offsetTop);
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await page.goto("/?lang=en");
  await ready(page, 'footer [data-kind="memory"]');
  await ready(page, part("scramble-moves"));
  const positions = await page.evaluate(() =>
    Array.from((window as unknown as { positions: Set<number> }).positions),
  );
  expect(positions).toHaveLength(1);
});

for (const [width, percent] of [
  [320, 115],
  [320, 130],
  [375, 150],
] as const)
  test(`Compete fits each Russian word inside its tab at ${width} and ${percent}%`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 667 });
    await enlarge(page, percent);
    await page.goto("/?account-fixture=rich&lang=ru#/people");
    const tabs = page.locator('[data-compete] [role="tab"]');
    await expect(tabs).toHaveCount(4);
    await ready(page, '[data-compete="people"] [data-placed]');
    const ring = await page
      .locator('[data-compete] [data-part="plate-ground"]')
      .boundingBox();
    const selected = await tabs.last().boundingBox();
    if (!ring || !selected) throw new Error("Missing tab or selection");
    expect(Math.abs(ring.width - selected.width)).toBeLessThan(1.5);
    expect(Math.abs(ring.x - selected.x)).toBeLessThan(1);
    for (const tab of await tabs.all()) {
      const fits = await tab.evaluate((e) => {
        const r = document.createRange();
        r.selectNodeContents(e);
        const word = r.getBoundingClientRect(),
          frame = e.getBoundingClientRect();
        return (
          word.width > 0 &&
          frame.left >= 0 &&
          frame.right <=
            (e.parentElement?.getBoundingClientRect().right ?? 0) + 0.5 &&
          frame.right <= innerWidth &&
          word.left >= frame.left &&
          word.right <= frame.right
        );
      });
      expect(fits, (await tab.textContent()) ?? "").toBe(true);
    }
    // Preloaded sections can still be fetching the enlarged style sheets.
    await page.unrouteAll({ behavior: "wait" });
  });

test("Analysis stays below a wrapped scramble at 130%", async ({ page }) => {
  await enlarge(page, 130);
  await page.goto("/?state=recon&lang=ru");
  const open = page.locator('[data-action="advice-open"]');
  await ready(page, '[data-action="advice-open"]');
  await open.scrollIntoViewIfNeeded();
  const plate = page.locator(part("solve-plate"));
  const before = await plate.boundingBox();
  await open.click();
  await ready(page, part("solve-analysis"));
  const scramble = await page
    .locator(part("solve-window-scramble"))
    .boundingBox();
  const box = await plate.boundingBox();
  if (!box || !scramble) throw new Error("Missing solve");
  expect(box.y).toBeGreaterThan(scramble.y + scramble.height);
  expect(box.y - scramble.y - scramble.height).toBeGreaterThanOrEqual(10);
  await expect(page.locator(part("solve-window-picture"))).toBeInViewport({
    ratio: 0.99,
  });
  expect(box).toEqual(before);
  await page.locator('[data-action="analysis-back"]').click();
  await ready(page, '[data-action="advice-open"]');
  expect(await plate.boundingBox()).toEqual(before);
  await page.unrouteAll({ behavior: "wait" });
});

test("a wrapped import action leaves room for Cancel at 130%", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.goto("/?state=session&lang=ru#/settings/data");
  const input = page.locator('[data-action="import-file"] input');
  await expect(input).toBeEnabled();
  await ready(page, '[data-action="import-file"]');
  await input.setInputFiles({
    name: "cstimer.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      JSON.stringify({
        session1: Array.from({ length: 60 }, (_, i) => [
          [0, 12000 + i],
          "R U",
          "",
          1734000000 + i,
        ]),
        properties: {
          sessionData: JSON.stringify({
            1: { name: "Main", opt: {}, rank: 1 },
          }),
        },
      }),
    ),
  });
  const cancel = page.locator('[data-action="import-cancel"]');
  await expect(cancel).toBeVisible();
  const inset = await cancel.evaluate((e) => {
    const r = document.createRange();
    r.selectNodeContents(e);
    return e.getBoundingClientRect().width - r.getBoundingClientRect().width;
  });
  expect(inset).toBeGreaterThanOrEqual(15);
});

for (const [width, height, percent] of [
  [320, 568, 100],
  [320, 568, 130],
  [360, 640, 130],
  [360, 640, 100],
  [375, 667, 100],
  [375, 667, 130],
] as const)
  test(`the first temporary solve keeps the time at ${width} and ${percent}%`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await enlarge(page, percent);
    for (const lang of ["ru", "en"]) {
      await page.goto(`/?state=db-memory&test-seed=5&lang=${lang}`);
      await expect(page.locator(part("scramble"))).toHaveAttribute(
        "data-ready",
        "true",
      );
      const time = page.locator('main > [data-part="time"]');
      await ready(page, 'footer [data-kind="memory"]');
      const top = await time.evaluate((e) => e.getBoundingClientRect().top);
      await keyboardSolve(page);
      await ready(page, 'footer [data-kind="memory"] button');
      expect
        .soft(await time.evaluate((e) => e.getBoundingClientRect().top))
        .toBeCloseTo(top, 0);
      const cue = await page
        .locator('[data-action="solves-history"] svg')
        .boundingBox();
      const card = await page.locator("main [data-card]").first().boundingBox();
      if (!cue || !card) throw Error("Missing history cue or card");
      expect.soft(cue.y + cue.height).toBeLessThanOrEqual(card.y);
      await checkFoot(page, lang);
    }
    await page.unrouteAll({ behavior: "wait" });
  });

test("portrait scramble refits after text changes without observer loops", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enlarge(page, 100);
  await page.goto(
    "/?state=recon&test-seed=118&lang=en&theme=light&now=2026-11-22T12:00",
  );
  await ready(page, '[data-action="advice-open"]');
  const line = page.locator('main > [data-part="scramble"]').first();
  const errors = await page.evaluateHandle(() => {
    const messages: string[] = [];
    window.addEventListener("error", (event) => messages.push(event.message));
    return messages;
  });
  for (const scale of [1.3, 1.35, 1.4, 1]) {
    await line.evaluate((el, scale) => {
      el.style.fontSize = `calc(var(--scramble-size) * var(--fit, 1) * ${scale})`;
    }, scale);
    await ready(page, '[data-action="advice-open"]');
    expect
      .soft(
        await line.evaluate((el) => {
          const moves = el.querySelector('[data-part="scramble-moves"]');
          if (!moves) throw Error("Missing scramble");
          return (
            moves.getBoundingClientRect().height -
            parseFloat(getComputedStyle(el).minHeight)
          );
        }),
      )
      .toBeLessThanOrEqual(1);
  }
  expect(await errors.jsonValue()).toEqual([]);
  await page.unrouteAll({ behavior: "wait" });
});

test("a long 7x7 scramble can use the last readable size", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await enlarge(page, 140);
  await page.goto("/?state=event-777&lang=en&theme=light&test-seed=4");
  await ready(page, part("scramble-moves"));
  const line = page.locator('main > [data-part="scramble"]');
  expect(await line.evaluate((el) => el.style.getPropertyValue("--fit"))).toBe(
    "0.75",
  );
  await page.unrouteAll({ behavior: "wait" });
});

// WebKit may composite a portrait layout before dispatching resize. Paint
// markers on the two edges without changing layout. The third, at a known
// height, identifies portrait content and measures any screencast scaling.
// Chromium can stop recording on the old landscape surface if the
// portrait is already still. Keep painting the reference stripe during
// the turn. Its edges, and both edges under test, stay in place.
const markers = `@keyframes paint-reference {
  from { background: #00d000; }
  to { background: lime; }
}
@media (orientation: portrait) {
  main [data-part="scramble-moves"] { position: relative; }
  main [data-part="scramble-moves"]::after, main > output::after, html::after {
    content: ""; position: absolute; left: 25%; width: 50%; height: 12px;
    z-index: 100; background: lime;
  }
  main [data-part="scramble-moves"]::after { bottom: 0; }
  main > output::after { top: 0; }
  html::after {
    position: fixed;
    top: 554px;
    animation: paint-reference 240ms linear !important;
  }
}`;

async function portraitEdges(page: Page, frames: Buffer[]) {
  return page.evaluate(
    async (images) => {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw Error("No frame decoder");
      const edges = [];
      for (const data of images) {
        const img = new Image();
        img.src = data;
        await img.decode();
        canvas.width = img.width;
        canvas.height = img.height;
        ctx.drawImage(img, 0, 0);
        const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
        const bands: { start: number; end: number }[] = [];
        for (let y = 0; y < img.height; y++) {
          let green = 0;
          for (let x = 0; x < img.width; x++) {
            const i = 4 * (y * img.width + x);
            if (
              (pixels[i + 1] ?? 0) -
                Math.max(pixels[i] ?? 0, pixels[i + 2] ?? 0) >
              120
            )
              green++;
          }
          if (green < img.width * 0.08) continue;
          const last = bands.at(-1);
          if (last && last.end === y) last.end++;
          else bands.push({ start: y, end: y + 1 });
        }
        // Some engines first deliver a cropped copy of the old landscape.
        if (!bands.length) continue;
        const [moves, time, ref] = bands;
        if (!moves || !time || !ref || bands.length !== 3)
          throw Error(JSON.stringify(bands));
        const scale = (ref.start + ref.end) / 2 / 560;
        edges.push({ top: time.start / scale, bottom: moves.end / scale });
      }
      return edges;
    },
    frames.map(
      (f) =>
        "data:image/" +
        (f[0] === 0x89 ? "png" : "jpeg") +
        ";base64," +
        f.toString("base64"),
    ),
  );
}

test("7x7 clears the time on the first portrait frame after rotation", async ({
  page,
}) => {
  const portrait = { width: 390, height: 844 };
  await page.setViewportSize(portrait);
  await enlarge(page, 140);
  await page.goto("/?state=event-777&lang=en&theme=light&test-seed=118");
  await ready(page, part("scramble-moves"));
  await page.evaluate((css) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }, markers);
  await page.setViewportSize({ width: 844, height: 390 });
  await ready(page, part("scramble-moves"));
  const gaps = await page.evaluateHandle(() => {
    const samples: number[] = [];
    const sample = () => {
      const time = document.querySelector('main > [data-part="time"]');
      const moves = document.querySelectorAll(
        'main > [data-part="scramble"] [data-move]',
      );
      if (!time || !moves.length) throw Error("Missing time or moves");
      const bottom = Math.max(
        ...Array.from(moves, (move) => move.getBoundingClientRect().bottom),
      );
      samples.push(time.getBoundingClientRect().top - bottom);
    };
    window.addEventListener(
      "resize",
      () => {
        requestAnimationFrame(() => {
          sample();
          requestAnimationFrame(() => requestAnimationFrame(sample));
        });
      },
      { once: true },
    );
    return samples;
  });
  const frames: Buffer[] = [];
  await page.screencast.start({
    size: { width: 844, height: 844 },
    quality: 100,
    fps: 60,
    onFrame: ({ data }) => {
      frames.push(data);
    },
  });
  await expect.poll(() => frames.length).toBeGreaterThan(0);
  // Let the encoder finish its first frame before turning the phone.
  await ready(page, part("scramble-moves"));
  const landscape = frames.length;
  await page.setViewportSize(portrait);
  await page.waitForFunction((values) => values.length === 2, gaps);
  await expect.poll(() => frames.length).toBeGreaterThan(landscape);
  // A cropped landscape copy can arrive first in WebKit. Keep the
  // recording open until it also contains a marked portrait frame.
  await expect
    .poll(async () => (await portraitEdges(page, frames)).length)
    .toBeGreaterThan(0);
  const settled = await page.screenshot();
  await page.screencast.stop();
  for (const gap of await gaps.jsonValue()) expect(gap).toBeGreaterThan(0);
  const [first] = await portraitEdges(page, frames);
  const [last] = await portraitEdges(page, [settled]);
  if (!first || !last) throw Error("Missing portrait capture");
  expect(Math.abs(first.top - last.top)).toBeLessThan(1);
  expect(Math.abs(first.bottom - last.bottom)).toBeLessThan(1);
  expect(first.top).toBeGreaterThan(first.bottom);
  await page.unrouteAll({ behavior: "wait" });
});

test("a short phone keeps the session switch below twelve scramble lines", async ({
  page,
}) => {
  await enlarge(page, 130);
  for (const [width, height] of [
    [360, 640],
    [375, 667],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/?state=long&bulk=120&lang=ru");
    await ready(page, part("scramble-moves"));
    const foot = await page.locator(part("status-line")).boundingBox();
    if (!foot) throw Error("Missing footer");
    expect.soft(foot.y + foot.height).toBeLessThanOrEqual(height);
  }
});

test("a landscape solve keeps the penalty clear of the cube", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/?state=solve-window&lang=ru");
  await ready(page, part("solve-window-time"));
  const end = await page.locator(part("solve-window-time")).evaluate((e) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    return range.getBoundingClientRect().right;
  });
  const cube = await page.locator(part("solve-window-picture")).boundingBox();
  if (!cube) throw Error("Missing cube");
  expect(end).toBeLessThan(cube.x);
});

test("the whole Russian theme name fits under its preview", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/?state=settings-look&lang=ru#/settings/look");
  await ready(page, part("theme-name"));
  expect(
    await page
      .locator(part("theme-name"))
      .evaluateAll((names) =>
        names.every((e) => e.scrollWidth <= e.clientWidth + 1),
      ),
  ).toBe(true);
  await page.unrouteAll({ behavior: "wait" });
});

test("both Progress sections fit beside or under the heading", async ({
  page,
}) => {
  await enlarge(page, 130);
  for (const lang of ["ru", "en"]) {
    await page.goto(`/?state=progress-coach&lang=${lang}#/progress/days`);
    for (const [width, height] of [
      [320, 568],
      [360, 640],
      [375, 667],
    ] as const) {
      await page.setViewportSize({ width, height });
      await ready(page, part("progress-tabs"));
      expect
        .soft(
          await page
            .locator(part("progress-tabs"))
            .evaluate((e) => e.scrollWidth - e.clientWidth),
          lang + width,
        )
        .toBeLessThanOrEqual(1);
    }
  }
});

for (const [width, height, percent] of [
  [360, 640, 100],
  [320, 568, 130],
] as const) {
  test(`the first tour card leaves the clock visible at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await enlarge(page, percent);
    await page.goto("/?state=empty&lang=ru#/tour");
    await ready(page, part("tour-card"));
    const time = page.locator(`main > output${part("time")}`);
    await expect.soft(time).toHaveCSS("opacity", "1", { timeout: 1000 });
    const clock = await time.boundingBox();
    const card = await page.locator(part("tour-card")).boundingBox();
    if (!clock || !card) throw Error("Missing clock or tour card");
    expect
      .soft(card.y + card.height <= clock.y || card.y >= clock.y + clock.height)
      .toBe(true);
    const only = page.locator('[data-action="tour-timer-only"]');
    await expect(only).toBeInViewport({ ratio: 1 });
  });
}

test("the statistics menu keeps its first row after rotation", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=stat-picker&lang=ru");
  await ready(page, part("scramble-moves"));
  await page.locator('button[data-slot="ao5"]').click({ button: "right" });
  const menu = page.locator(part("stat-picker"));
  await expect(menu).toBeVisible();
  await page.setViewportSize({ width: 844, height: 390 });
  await ready(page, part("stat-picker"));
  await expect
    .poll(() => menu.evaluate((e) => e.getBoundingClientRect().top), {
      timeout: 1500,
    })
    .toBeGreaterThanOrEqual(0);
  expect(await menu.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(
    true,
  );
});

for (const [width, height] of [
  [320, 568],
  [768, 1024],
] as const)
  test(`Practice tiles keep each word together at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await enlarge(page, 130);
    for (const route of ["trainers", "trainers/exercises"]) {
      await page.goto(`/?state=train-mastery&algorithms=1&lang=ru#/${route}`);
      await ready(page, part("cell-word"));
      const broken = await page
        .locator(`${part("cell-word")} > span`)
        .evaluateAll((words) =>
          words
            .filter((e) => {
              const r = document.createRange();
              r.selectNodeContents(e);
              // On a tablet a word with a hyphen may end its line there.
              const lines =
                innerWidth < 700 ? 1 : (e.textContent ?? "").split("-").length;
              return r.getClientRects().length > lines;
            })
            .map((e) => e.textContent),
        );
      expect.soft(broken).toEqual([]);
    }
  });

test("the iPhone beta value stays on one line", async ({ page }) => {
  await enlarge(page, 130);
  await page.goto("/?state=session&lang=ru#/settings/data/about");
  const value = `[data-setting="phone-app"] ${part("row-value")}`;
  await ready(page, value);
  expect(
    await page.locator(value).evaluate((e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      return r.getClientRects().length;
    }),
  ).toBe(1);
});

for (const [width, height] of [
  [844, 390],
  [667, 375],
] as const) {
  test(`"or" shares the line of the first fields of sign-in at ${width}×${height}`, async ({
    page,
    browserName,
  }) => {
    // WebKit on Linux refuses this project's page the device storage that sign-in asks
    // for, and shows the form disabled with no other ways in: a Mac's WebKit runs this.
    test.skip(browserName === "webkit" && process.platform === "linux");
    await page.setViewportSize({ width, height });
    for (const percent of [100, 130]) {
      if (percent > 100) await enlarge(page, percent);
      await page.route("**/api/auth/providers", (route) =>
        route.fulfill({ json: { google: true, apple: true, wca: true } }),
      );
      for (const lang of ["ru", "en"]) {
        await page.goto("about:blank");
        await page.goto(`/?state=session&lang=${lang}#/settings/account`);
        await ready(page, part("account-or"));
        await expect
          .poll(
            () =>
              page.evaluate(() => {
                const box = (name: string) => {
                  const e = document.querySelector(`[data-part="${name}"]`);
                  if (!e) throw Error(`No ${name}`);
                  return e.getBoundingClientRect();
                };
                const word = box("account-or");
                const field = box("account-field");
                return (
                  box("account-providers").right <= word.left &&
                  word.right <= field.left &&
                  Math.round(
                    Math.abs(
                      word.top + word.bottom - field.top - field.bottom,
                    ) / 2,
                  )
                );
              }),
            { message: `${lang} at ${percent}%` },
          )
          .toBe(0);
      }
    }
  });
}

test("the time in a theme's picture stays clear of the lines beside it", async ({
  page,
}) => {
  await enlarge(page, 130);
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [390, 844],
    [844, 390],
    [768, 1024],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/?state=settings-look&lang=ru#/settings/look");
    await ready(page, part("theme-picture"));
    const gaps = await page
      .locator(part("theme-picture"))
      .evaluateAll((pictures) =>
        pictures.map((picture) => {
          const time = picture.querySelector('[data-part="pv-time"]');
          const lines = picture.querySelectorAll('[data-part="pv-file"] > i');
          if (!time || !lines.length) throw Error("No picture of the timer");
          const ink = document.createRange();
          ink.selectNodeContents(time);
          return (
            Math.min(
              ...[...lines].map((line) => line.getBoundingClientRect().left),
            ) - ink.getBoundingClientRect().right
          );
        }),
      );
    expect(Math.min(...gaps), `${width}×${height}`).toBeGreaterThanOrEqual(4);
  }
});

test("the names under the cases of a set are all of one size at the normal text size", async ({
  page,
}) => {
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const set of ["four-parity", "oll", "pll", "cmll", "coll"]) {
      await page.goto("about:blank");
      await page.goto(
        `/?state=train-learn&algorithms=1&lang=en#/train/${set}/learn`,
      );
      const names = page.locator(
        `${part("train-case-list")}:not([data-level]) ${part("tile-name")}`,
      );
      await expect(names.first()).toBeVisible();
      expect(
        await names.evaluateAll((all) => [
          ...new Set(all.map((name) => getComputedStyle(name).fontSize)),
        ]),
        `${set} at ${width}`,
      ).toEqual(["14px"]);
    }
  }
});

for (const percent of [100, 115, 130])
  for (const lang of ["ru", "en"])
    test(`the name of an idea and of a group stays inside its cell at ${percent}%, in ${lang}`, async ({
      page,
    }) => {
      if (percent > 100) await enlarge(page, percent);
      for (const [width, height] of [
        [320, 568],
        [375, 667],
      ] as const) {
        await page.setViewportSize({ width, height });
        for (const [set, cell] of [
          ["f2l", `${part("ideas")} > *`],
          ["zbll", `${part("train-case-list")}[data-level="groups"] > li`],
          ["four-parity", `${part("train-case-list")} > li`],
          ["pll", `${part("train-case-list")} > li`],
          ["cmll", `${part("train-case-list")} > li`],
        ] as const) {
          await page.goto("about:blank");
          await page.goto(
            `/?state=train-learn&algorithms=1&lang=${lang}#/train/${set}/learn`,
          );
          await ready(page, cell);
          const over = await page.locator(cell).evaluateAll((cells) =>
            cells.flatMap((cell) => {
              const words = document.createRange();
              words.selectNodeContents(
                cell.querySelector('[data-part="tile-name"]') ??
                  cell.querySelector("span") ??
                  cell,
              );
              const room = cell.getBoundingClientRect();
              const ink = words.getBoundingClientRect();
              return ink.left < room.left - 0.5 || ink.right > room.right + 0.5
                ? [`${cell.textContent} by ${ink.width - room.width}`]
                : [];
            }),
          );
          expect(over, `${set} at ${width}`).toEqual([]);
        }
      }
    });

for (const strips of [false, "landscape"] as const)
  test(`the enlarged welcome clears the digits and dots ${strips ? "with insets" : "without insets"}`, async ({
    page,
  }) => {
    await enlarge(page, 130, strips);
    for (const [width, height] of strips
      ? [[844, 390] as const]
      : [...shortPhones, [390, 844] as const, [844, 390] as const]) {
      await page.setViewportSize({ width, height });
      await page.goto(`/?state=empty&lang=ru&test-seed=${width}#/tour`);
      await ready(page, part("tour-ring"));
      const { left, right, card, ring } = await page.evaluate(() => {
        const clock = document.querySelector("main > output");
        if (!clock) throw Error("Missing clock");
        const range = new Range();
        range.selectNodeContents(clock);
        const { left, right } = range.getBoundingClientRect();
        const rect = (selector: string) => {
          const node = document.querySelector(selector);
          if (!node) throw Error(selector);
          const { left, right, top, bottom } = node.getBoundingClientRect();
          return { left, right, top, bottom };
        };
        return {
          left,
          right,
          card: rect("[data-part=tour-card]"),
          ring: rect("[data-part=tour-ring]"),
        };
      });
      expect.soft(ring.left).toBeLessThanOrEqual(left);
      expect.soft(ring.right).toBeGreaterThanOrEqual(right);
      expect
        .soft(
          card.right <= ring.left ||
            card.left >= ring.right ||
            card.bottom <= ring.top ||
            card.top >= ring.bottom,
        )
        .toBe(true);
      if (width === 844) {
        await expect(page.locator(part("tour-said"))).toBeInViewport({
          ratio: 1,
        });
        const plate = await page
          .locator("[data-action=tour-timer-only]")
          .boundingBox();
        const dot = await page
          .locator("[data-part=tour-dots] i")
          .first()
          .boundingBox();
        if (!plate || !dot) throw Error("Missing tour plate or dots");
        expect.soft(dot.y - plate.y - plate.height).toBeGreaterThanOrEqual(7);
        expect
          .soft(card.bottom)
          .toBeLessThanOrEqual(height - (strips ? 21 : 0));
        expect.soft(card.left).toBeGreaterThanOrEqual(strips ? 47 : 0);
        expect
          .soft(
            await page
              .locator(part("tour-card"))
              .evaluate((e) => e.scrollHeight - e.clientHeight),
          )
          .toBe(0);
      }
    }
    await page.unrouteAll({ behavior: "wait" });
  });

test("the tour leaves its scramble clear on a phone on its side", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/?state=empty&lang=ru#/tour");
  const next = page.locator('[data-action="tour-next"]');
  await next.tap();
  await next.tap();
  // A quick pair of taps can reach this step while the shorter loading
  // message is still in place. Measure both boxes against the same moves.
  await page
    .locator('main > [data-part="scramble"][data-ready="true"]')
    .waitFor();
  await ready(page, `[data-step="scramble"] ${part("tour-card")}`);
  const card = await page.locator(part("tour-card")).boundingBox();
  const moves = await page.locator(part("scramble")).boundingBox();
  if (!card || !moves) throw Error("Missing scramble or tour card");
  expect(card.y).toBeGreaterThanOrEqual(moves.y + moves.height);
});

for (const [state, selector] of [
  ["train-mastery&algorithms=1#/train/pll/learn", "li[data-case-id] button"],
  ["train-mastery&algorithms=1#/train/oll/learn", "li[data-case-id] button"],
  [
    "train-learn&test-seed=7#/trainers/pair/practice",
    '[data-action="tr-place"]',
  ],
  ["empty#/tour", '[data-action="tour-skip"]'],
] as const) {
  test(`a finger has 44 pixels both ways on ${state}`, async ({ page }) => {
    await enlarge(page, 100);
    await page.goto(`/?state=${state}`);
    await ready(page, selector);
    const button = page.locator(selector).first();
    await button.scrollIntoViewIfNeeded();
    expect(
      await button.evaluate((e) => {
        const r = e.getBoundingClientRect();
        const x = r.x + r.width / 2,
          y = r.y + r.height / 2;
        return (
          [
            [0, 1],
            [1, 0],
          ] as const
        ).every(([dx, dy]) => {
          let count = 0;
          for (let i = -44; i < 44; i++)
            if (
              e.contains(
                document.elementFromPoint(
                  x + dx * (i + 0.5),
                  y + dy * (i + 0.5),
                ),
              )
            )
              count++;
          return count >= 44;
        });
      }),
    ).toBe(true);
  });
}

test("the metronome keeps every rate inside the track", async ({ page }) => {
  for (const width of [320, 360]) {
    if (width === 360) await enlarge(page, 130);
    await page.setViewportSize({ width, height: 640 });
    await page.goto(
      `/?state=train-mastery&algorithms=1&lang=en&test-seed=${width}#/trainers/slow/practice`,
    );
    await ready(page, part("slow-rates"));
    const row = page.locator(part("slow-rates"));
    expect
      .soft(await row.evaluate((e) => e.scrollWidth - e.clientWidth))
      .toBeLessThanOrEqual(1);
    expect
      .soft(
        await row
          .locator("button")
          .evaluateAll((buttons) =>
            buttons.every((e) => e.getBoundingClientRect().width >= 44),
          ),
      )
      .toBe(true);
  }
});

test("the import preview opens with a whole session name above the count", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.goto("/?state=session&lang=ru#/settings/data");
  const input = page.locator('[data-action="import-file"] input');
  await expect(input).toBeEnabled();
  await input.setInputFiles({
    name: "practice.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      JSON.stringify({
        properties: {
          sessionData: JSON.stringify({
            1: { name: "Тренировка перед соревнованиями", opt: {}, rank: 1 },
          }),
        },
        session1: Array.from({ length: 132 }, (_, i) => [
          [0, 12000 + i],
          "R U",
          "",
          1734000000 + i,
        ]),
      }),
    ),
  });
  const label = `${part("import-sessions")} li:first-child span:first-child`;
  await ready(page, label);
  const box = await page.locator(label).boundingBox();
  if (!box) throw Error("Missing session name");
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.width).toBeGreaterThan(260);
});

test("the mastery choices share one line on a narrow case page", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=train-oll&lang=ru#/train/oll/learn");
  await page.locator("li[data-case-id] button").first().click();
  await ready(page, part("know-choice"));
  const options = page.locator(
    `${part("know-choice")} ${part("plate-option")}`,
  );
  await expect(options).toHaveCount(3);
  expect(
    await options.evaluateAll(
      (items) =>
        new Set(items.map((item) => item.getBoundingClientRect().top)).size,
    ),
  ).toBe(1);
});

test("enlarged mastery choices clear the case picture", async ({ page }) => {
  await enlarge(page, 130);
  for (const [state, set, lang] of [
    ["train-case", "pll", "en"],
    ["train-oll", "oll", "ru"],
  ] as const) {
    await page.goto(
      `/?state=${state}&lang=${lang}&algorithms=1#/train/${set}/learn`,
    );
    await page.locator("li[data-case-id] button").first().click();
    await ready(page, part("know-choice"));
    for (const [width, height] of [...shortPhones, [390, 844] as const]) {
      await page.setViewportSize({ width, height });
      await ready(page, part("know-choice"));
      const head = await page.locator(part("train-case-head")).boundingBox();
      const row = await page.locator(part("know-choice")).boundingBox();
      if (!head || !row) throw Error("Missing picture or choices");
      expect
        .soft(row.y - head.y - head.height, `${set} at ${width}`)
        .toBeGreaterThanOrEqual(8);
    }
  }
});

test("the colour editor fits its longest word within the label", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.goto("/?state=settings-theme&lang=ru#/settings/look");
  const labels = `${part("theme-editor")} li > label:first-child`;
  await ready(page, labels);
  expect(
    await page
      .locator(labels)
      .evaluateAll((items) =>
        items.every((e) => e.scrollWidth <= e.clientWidth + 1),
      ),
  ).toBe(true);
});

for (const trainer of ["cross", "pair"]) {
  test(`${trainer} keeps the landscape action below the prompt and on screen`, async ({
    page,
  }) => {
    await enlarge(page, 130);
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto(
      `/?state=train-learn&lang=ru&test-seed=7#/trainers/${trainer}/practice`,
    );
    await ready(page, '[data-action="tr-primary"]');
    const action = await page
      .locator('[data-action="tr-primary"]')
      .boundingBox();
    const prompt = await page
      .locator(part(trainer === "cross" ? "tr-said" : "tr-how"))
      .boundingBox();
    if (!action || !prompt) throw Error("Missing action or prompt");
    expect(action.y + action.height).toBeLessThanOrEqual(390);
    expect(action.y).toBeGreaterThanOrEqual(prompt.y + prompt.height);
  });
}

test("the Megaminx footer clears the landscape home indicator", async ({
  page,
}) => {
  await enlarge(page, 130, "landscape");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/?state=event-minx&rows=60&lang=ru&test-seed=7");
  await ready(page, part("scramble-moves"));
  const foot = await page.locator(part("status-line")).boundingBox();
  if (!foot) throw Error("Missing session controls");
  expect(foot.y + foot.height).toBeLessThanOrEqual(390 - 21);
});

test("the accent squares remain centred at large text sizes", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.goto("/?state=settings-look&lang=ru#/settings/look");
  const choice = `${part("setting-accent-choice")} ${part("plate-option")}`;
  await ready(page, choice);
  expect(
    await page.locator(choice).evaluateAll((buttons) =>
      buttons.every((button) => {
        const square = getComputedStyle(button, "::after");
        const box = button.getBoundingClientRect();
        return (
          square.width === square.height && box.width >= 44 && box.height >= 44
        );
      }),
    ),
  ).toBe(true);
});

test("a long session tile has at most two lines of text", async ({ page }) => {
  await enlarge(page, 130);
  await page.goto("/?state=switch-crowd&bulk=120&lang=en");
  await ready(page, part("switch-label"));
  const labels = page.locator(part("switch-label"));
  expect(
    await labels.evaluateAll((items) =>
      items.every(
        (item) =>
          item.clientHeight <=
          2 * parseFloat(getComputedStyle(item).lineHeight) + 1,
      ),
    ),
  ).toBe(true);
});

test("the custom average minimum shares a line with its wording", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=stat-custom&lang=en");
  await ready(page, part("scramble-moves"));
  await page.locator('button[data-slot="ao5"]').click({ button: "right" });
  const field = page.locator(part("custom-stat"));
  await field.locator("input").fill("4");
  await field.locator("button").click();
  const alert = field.locator('[role="alert"]');
  await expect(alert).toBeVisible();
  expect(
    await alert.evaluate((e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      const lines = [...r.getClientRects()];
      return lines.at(-1)?.width ?? 0;
    }),
  ).toBeGreaterThan(24);
});

for (const lang of ["en", "ru"]) {
  test(`the entire Find hint fits the field in ${lang}`, async ({ page }) => {
    await enlarge(page, 130);
    await page.goto(
      `/?state=train-mastery&algorithms=1&lang=${lang}#/trainers/all`,
    );
    const field = page.locator(part("everything-field"));
    await ready(page, part("everything-field"));
    const extra = await field.evaluate((input: HTMLInputElement) => {
      const hint = getComputedStyle(input, "::placeholder");
      const style = getComputedStyle(input);
      const context = document.createElement("canvas").getContext("2d");
      if (!context) throw Error("Missing text measurement");
      context.font = `${hint.fontWeight} ${hint.fontSize} ${hint.fontFamily}`;
      const width =
        input.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight);
      return context.measureText(input.placeholder).width - width;
    });
    expect(extra).toBeLessThanOrEqual(0);
  });
}

test("the first gesture keeps the last two words together", async ({
  page,
}) => {
  await page.goto("/?state=keys&lang=en&bulk=120");
  await ready(page, part("gesture-does"));
  const gesture = page.locator(part("gesture-does")).first();
  expect(
    await gesture.evaluate((e) => {
      const r = document.createRange();
      const text = e.firstChild;
      if (!text?.textContent) throw Error("Missing gesture");
      const start = text.textContent.lastIndexOf(
        " ",
        text.textContent.lastIndexOf(" ") - 1,
      );
      r.selectNodeContents(e);
      r.setStart(text, start + 1);
      return r.getClientRects().length;
    }),
  ).toBe(1);
});
test("Cross keeps the last instruction above Start on the smallest phone", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.goto(
    "/?state=train-mastery&lang=ru&test-seed=7#/trainers/cross/practice",
  );
  await ready(page, part("tr-said"));
  const prompt = await page.locator(part("tr-said")).boundingBox();
  const room = await page.locator(part("tr-room")).boundingBox();
  if (!prompt || !room) throw Error("Missing Cross instruction");
  expect(prompt.y + prompt.height).toBeLessThanOrEqual(
    room.y + room.height + 1,
  );
});

test("both pair grids and their captions fit above Check", async ({ page }) => {
  await enlarge(page, 130);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(
    "/?state=train-mastery&lang=ru&test-seed=7#/trainers/pair/practice",
  );
  await ready(page, part("tr-pickers"));
  const grids = await page.locator(part("tr-pickers")).boundingBox();
  const room = await page.locator(part("tr-room")).boundingBox();
  if (!grids || !room) throw Error("Missing pair grids");
  expect(grids.y + grids.height).toBeLessThanOrEqual(room.y + room.height + 1);
});

test("landscape exercise names break only between words or at hyphens", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(
    "/?state=train-mastery&algorithms=1&lang=ru#/trainers/exercises",
  );
  await ready(page, part("cell-word"));
  const words = page.locator(`${part("cell-word")} > span`);
  expect(
    await words.evaluateAll((items) =>
      items
        .filter((e) => {
          if (e.textContent?.includes("-")) return false;
          const range = document.createRange();
          range.selectNodeContents(e);
          return range.getClientRects().length > 1;
        })
        .map((e) => e.textContent),
    ),
  ).toEqual([]);
});

test("the portrait Megaminx footer clears the short phone's system strip", async ({
  page,
}) => {
  await enlarge(page, 130, true);
  await page.goto("/?state=event-minx&rows=60&lang=ru&test-seed=7");
  await ready(page, part("scramble-moves"));
  const foot = await page.locator(part("status-line")).boundingBox();
  if (!foot) throw Error("Missing session controls");
  expect(foot.y + foot.height).toBeLessThanOrEqual(568 - 48);
  await page.unrouteAll({ behavior: "wait" });
});

test("wrapped rates leave the scramble and inspection action clear", async ({
  page,
}) => {
  await enlarge(page, 130, true);
  await page.goto(
    "/?state=train-mastery&algorithms=1&lang=ru&test-seed=7#/trainers/slow/practice",
  );
  await ready(page, part("slow-rates"));
  const action = await page.locator(part("tr-actions")).boundingBox();
  const moves = await page.locator(part("slow-scramble")).boundingBox();
  const figure = await page.locator(part("slow-figure")).boundingBox();
  if (!action || !moves || !figure) throw Error("Missing metronome controls");
  expect(action.y + action.height).toBeLessThanOrEqual(568 - 48);
  expect(figure.y).toBeGreaterThanOrEqual(moves.y + moves.height);
});

test("Find keeps the field's text size when the full hint fits", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/?state=train-mastery&algorithms=1&lang=ru#/trainers/all");
  await ready(page, part("everything-field"));
  const sizes = await page
    .locator(part("everything-field"))
    .evaluate((e) => [
      parseFloat(getComputedStyle(e, "::placeholder").fontSize),
      parseFloat(getComputedStyle(e).fontSize),
    ]);
  expect(sizes[0]).toBe(sizes[1]);
});

test("fitting the System label preserves the theme row's height", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=settings-look&lang=ru#/settings/look");
  await ready(page, part("theme-name"));
  const name = page.locator(part("theme-name")).first();
  // The original preview reserved one line at the fitted CSS pixel
  // size. Compare its box independently of how the browser zooms text.
  const heights = await name.evaluate((e) => {
    const original = e.cloneNode(true) as HTMLElement;
    original.style.fontSize = getComputedStyle(e).fontSize;
    original.style.removeProperty("line-height");
    original.style.position = "absolute";
    original.style.visibility = "hidden";
    e.after(original);
    const height = original.getBoundingClientRect().height;
    original.remove();
    return [e.getBoundingClientRect().height, height] as const;
  });
  expect(heights[0]).toBeCloseTo(heights[1], 1);
});
const shortPhones = [
  [320, 568],
  [360, 640],
  [375, 667],
] as const;

async function chooseLayout(page: Page, layout: "times" | "focus") {
  await page.evaluate(() => {
    location.hash = "/settings/look";
  });
  const control = page.locator("#setting-layout");
  await control.waitFor();
  if ((await control.getAttribute("role")) === "radiogroup")
    await control.locator(`[role=radio][data-value=${layout}]`).click();
  else {
    await control.click();
    await page.locator(`[role=option][data-value=${layout}]`).click();
  }
  await page.locator('[data-place="timer"]').first().click();
  await ready(
    page,
    `main[data-layout="${layout}"] [data-ready=true] [data-move]`,
  );
}

async function checkFoot(page: Page, label: string) {
  const targets = await page
    .locator(
      'main > footer :is([data-action="session-switch"], a[data-place]), main button[data-slot]:visible',
    )
    .evaluateAll((items) =>
      items.map((item) => {
        const { left, top, width, height, bottom } =
          item.getBoundingClientRect();
        // Test whole pixels inside each line. On a fractional boundary
        // the last partial pixel can belong to the next button.
        const slot = item.hasAttribute("data-slot");
        const x = Math.floor(left + width / 2);
        const y = Math.floor(top + height / 2);
        const hit = (x: number, y: number) =>
          item.contains(document.elementFromPoint(x, y));
        return {
          name:
            item.getAttribute("data-place") ??
            item.getAttribute("data-action") ??
            item.getAttribute("data-slot"),
          bottom,
          whole:
            bottom <= innerHeight &&
            // Adjacent averages each own one line. The first and last
            // also take the free space outside the stack.
            height >= (slot ? 28 : 44) &&
            width >= 44 &&
            hit(x, slot ? Math.ceil(top) : Math.round(top)) &&
            hit(x, (slot ? Math.floor(bottom) : Math.round(bottom)) - 1) &&
            hit(Math.round(left + width / 2) - 22, y) &&
            hit(Math.round(left + width / 2) + 21, y),
        };
      }),
    );
  expect
    .soft(
      targets.filter((t) => !t.whole),
      label,
    )
    .toEqual([]);
  return targets.length;
}

for (const percent of [100, 115, 130, 140]) {
  for (const lang of ["en", "ru"]) {
    test(`Times keeps the foot and statistics reachable at ${percent}% in ${lang}`, async ({
      page,
    }) => {
      await enlarge(page, percent);
      for (const state of ["layout-times", "stopped-plus2", "stopped-dnf"]) {
        await page.goto(`/?state=${state}&bulk=120&test-seed=7&lang=${lang}`);
        await ready(page, part("scramble-moves"));
        if (state !== "layout-times") {
          await chooseLayout(page, "times");
          await expect(page.locator("main > output")).toHaveAttribute(
            "data-penalty",
            state.slice(8),
          );
        }
        const slots = page.locator("main button[data-slot]");
        await expect(slots).toHaveCount(4);
        await expect(page.locator("main > footer a[data-place]")).toHaveCount(
          4,
        );
        await expect(
          page.locator('main > footer [data-action="session-switch"]'),
        ).toHaveCount(1);
        // Exercise the shorter stacks with the same stopped result and type.
        for (const count of [4, 3, 2]) {
          if (count < 4)
            await slots.nth(count).evaluate((slot) => {
              slot.style.display = "none";
            });
          for (const [width, height] of shortPhones) {
            await page.setViewportSize({ width, height });
            await ready(page, part("stats-now"));
            const label = `${state} at ${width}, ${count} slots`;
            expect(await checkFoot(page, label), label).toBe(5 + count);
            if (state !== "layout-times") {
              const note = await page.locator(part("time-note")).boundingBox();
              const cue = await page
                .locator('[data-action="solves-history"] svg')
                .boundingBox();
              if (!note || !cue) throw Error("Missing penalty or chevron");
              expect
                .soft(note.y + note.height, label)
                .toBeLessThanOrEqual(cue.y);
            }
          }
        }
      }
      await page.unrouteAll({ behavior: "wait" });
    });
  }
}

for (const [percent, rows, best] of [
  [130, 60, ""],
  [140, 60, ""],
  // One solve fewer and the newest is not the best, so the best has its own line.
  [140, 59, " with all four averages"],
] as const)
  test(`a short phone keeps the 7x7 foot in Times and Focus at ${percent}%${best}`, async ({
    page,
  }) => {
    await enlarge(page, percent);
    await page.goto(`/?state=event-777&rows=${rows}&lang=ru&test-seed=7`);
    await ready(page, part("scramble-moves"));
    for (const layout of ["times", "focus"] as const) {
      await chooseLayout(page, layout);
      for (const [width, height] of shortPhones) {
        await page.setViewportSize({ width, height });
        await ready(page, part("stats-now"));
        expect(await checkFoot(page, `${layout} at ${width}`)).toBeGreaterThan(
          5,
        );
        const gap = await page
          .locator("main > output")
          .evaluate(
            (clock) =>
              clock.getBoundingClientRect().top -
              Math.max(
                ...Array.from(
                  document.querySelectorAll("main [data-move]"),
                  (m) => m.getBoundingClientRect().bottom,
                ),
              ),
          );
        expect(gap).toBeGreaterThan(0);
      }
    }
  });

for (const percent of [130, 140, 150])
  test(`a long scramble stands on its own lines above the clock at ${percent}%`, async ({
    page,
  }) => {
    await enlarge(page, percent);
    const phones = [...shortPhones, [390, 844], [430, 932]] as const;
    for (const [event, layout] of [
      ["minx", "lift"],
      ["minx", "focus"],
      ["666", "focus"],
    ] as const) {
      await page.goto(`/?state=event-${event}&rows=60&test-seed=7`);
      await ready(page, part("scramble-moves"));
      if (layout === "focus") await chooseLayout(page, layout);
      for (const [width, height] of phones) {
        await page.setViewportSize({ width, height });
        await ready(page, part("stats-now"));
        const { gap, size } = await page
          .locator("main > output")
          .evaluate((clock) => {
            const moves = [...document.querySelectorAll("main [data-move]")];
            return {
              gap:
                clock.getBoundingClientRect().top -
                Math.max(...moves.map((m) => m.getBoundingClientRect().bottom)),
              size: Math.min(
                ...moves.map((m) =>
                  Number.parseFloat(getComputedStyle(m).fontSize),
                ),
              ),
            };
          });
        const label = `${event} ${layout} at ${width}`;
        expect.soft(gap, label).toBeGreaterThan(0);
        // No smaller than without the larger text.
        expect.soft(size, label).toBeGreaterThanOrEqual(11);
      }
    }
    await page.unrouteAll({ behavior: "wait" });
  });

for (const percent of [100, 130, 140]) {
  test(`the first landscape tour step keeps its words and actions at ${percent}%`, async ({
    page,
  }) => {
    await enlarge(page, percent);
    for (const lang of ["en", "ru"]) {
      for (const [width, height] of [
        [568, 320],
        [640, 360],
        [667, 375],
        [812, 375],
        [844, 390],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.goto(`/?state=empty&lang=${lang}&test-seed=${width}#/tour`);
        await ready(page, part("tour-card"));
        const label = `${lang} at ${width}`;
        const said = page.locator(part("tour-said"));
        expect
          .soft(
            await said.evaluate(
              (e) =>
                e.clientHeight / parseFloat(getComputedStyle(e).lineHeight),
            ),
            label,
          )
          .toBeGreaterThanOrEqual(1);
        for (const name of ["timer-only", "skip", "next"]) {
          const action = page.locator(`[data-action="tour-${name}"]`);
          expect
            .soft(
              await action.evaluate((e) => {
                const { x, y, width, height, bottom, right } =
                  e.getBoundingClientRect();
                return (
                  x >= 0 &&
                  y >= 0 &&
                  bottom <= innerHeight &&
                  right <= innerWidth &&
                  e.contains(
                    document.elementFromPoint(x + width / 2, y + height / 2),
                  )
                );
              }),
              `${label} ${name}`,
            )
            .toBe(true);
        }
      }
    }
    await page.unrouteAll({ behavior: "wait" });
  });
}

test("the stop instruction fits on a short phone with safe insets", async ({
  page,
}) => {
  await enlarge(page, 100, "landscape");
  await page.setViewportSize({ width: 568, height: 320 });
  for (const lang of ["ru", "en"]) {
    await page.goto(`/?state=empty&lang=${lang}&test-seed=7#/tour`);
    await ready(page, part("tour-said"));
    const card = await page.locator(part("tour-card")).boundingBox();
    if (!card) throw Error("Missing tour card");
    expect.soft(card.x).toBeGreaterThanOrEqual(47);
    expect.soft(card.y + card.height).toBeLessThanOrEqual(320 - 21);
    expect
      .soft(
        await page
          .locator(part("tour-said"))
          .evaluate((e) => e.scrollHeight - e.clientHeight),
        lang,
      )
      .toBe(0);
  }
  await page.unrouteAll({ behavior: "wait" });
});

test("a finger can scroll the first instructions without starting the timer", async ({
  page,
}) => {
  await enlarge(page, 140, "landscape");
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto("/?state=empty&lang=ru&test-seed=7#/tour");
  await ready(page, part("tour-said"));
  const paragraph = page.locator(part("tour-said"));
  if (await paragraph.evaluate((e) => e.scrollHeight > e.clientHeight)) {
    await expect(paragraph).toHaveAttribute("data-more", "");
    await paragraph.tap();
    await expect(paragraph).toBeVisible();
    const end = await paragraph.evaluate((e) => {
      e.scrollTop = e.scrollHeight;
      return e.scrollHeight - e.clientHeight - e.scrollTop;
    });
    expect(end).toBeLessThan(1);
    await expect(paragraph).not.toHaveAttribute("data-more", "");
  }
  await page.unrouteAll({ behavior: "wait" });
});

test("averages keep their lines and take only the free space beyond the stack", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const state of ["session", "layout-times", "layout-focus"]) {
    await page.goto(`/?state=${state}&bulk=120&test-seed=7`);
    await ready(page, part("stats-now"));
    const slots = page.locator("main button[data-slot]");
    await expect(slots).toHaveCount(state === "session" ? 2 : 4);
    expect
      .soft(
        await slots.evaluateAll((items) =>
          items.map((item, i) => {
            const { left, width, height, top, bottom } =
              item.getBoundingClientRect();
            const hit = (y: number) =>
              item.contains(document.elementFromPoint(left + width / 2, y));
            return (
              height === 28 &&
              hit(top + 1) &&
              hit(bottom - 1) &&
              (i !== 0 || hit(top - 11)) &&
              (i !== items.length - 1 || hit(bottom + 15))
            );
          }),
        ),
        state,
      )
      .toEqual(Array(await slots.count()).fill(true));
  }
});

for (const lang of ["ru", "en"]) {
  test(`a marked result in Times leaves its saved comment above history in ${lang}`, async ({
    page,
  }) => {
    await enlarge(page, 130);
    await page.goto(`/?state=layout-times&bulk=120&test-seed=7&lang=${lang}`);
    await ready(page, part("stats-now"));
    await page.keyboard.press("Digit2");
    await page.keyboard.press("KeyC");
    const field = page.locator(part("time-comment-input"));
    await field.fill(lang === "ru" ? "Поздний старт" : "Late start");
    await field.press("Enter");
    for (const penalty of ["plus2", "dnf"]) {
      if (penalty === "dnf") await page.keyboard.press("KeyD");
      await expect(page.locator("main > output")).toHaveAttribute(
        "data-penalty",
        penalty,
      );
      for (const [width, height] of shortPhones) {
        await page.setViewportSize({ width, height });
        await ready(page, part("time-comment"));
        const comment = await page.locator(part("time-comment")).boundingBox();
        const cue = await page
          .locator('[data-action="solves-history"] svg')
          .boundingBox();
        if (!comment || !cue) throw Error("Missing comment or history control");
        expect
          .soft(comment.y + comment.height, `${width} ${penalty}`)
          .toBeLessThanOrEqual(cue.y);
      }
    }
    await page.unrouteAll({ behavior: "wait" });
  });
}

for (const percent of [100, 130, 140])
  test(`short phones keep the 5x5 and 6x6 controls through a stop at ${percent}%`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await enlarge(page, percent);
    for (const lang of ["en", "ru"]) {
      for (const event of ["555", "666"]) {
        for (const layout of ["times", "focus"] as const) {
          await page.goto(
            `/?state=event-${event}&rows=60&bulk=120&test-seed=7&lang=${lang}`,
          );
          await ready(page, part("scramble-moves"));
          await chooseLayout(page, layout);
          const check = async (state: string) => {
            for (const [width, height] of shortPhones) {
              await page.setViewportSize({ width, height });
              await ready(page, part("stats-now"));
              const label = `${lang} ${event} ${layout} ${state} at ${width}`;
              expect(await checkFoot(page, label), label).toBe(9);
            }
          };
          await check("idle");
          // A real finish slower than Best leaves all four lines in place.
          // Use minute results here, since DNF switches to the wider figure.
          await page.evaluate(
            (duration) => {
              const space = (type: string, at: number) => {
                const key = new KeyboardEvent(type, {
                  key: " ",
                  code: "Space",
                  bubbles: true,
                  cancelable: true,
                });
                Object.defineProperty(key, "timeStamp", { value: at });
                window.dispatchEvent(key);
              };
              const start = -duration - 1000;
              space("keydown", start - 12000);
              space("keyup", start - 11990);
              space("keydown", start - 500);
              space("keyup", start);
              space("keydown", start + duration);
            },
            event === "555" ? 67090 : 152400,
          );
          const main = page.locator("main");
          await expect(main).toHaveAttribute("data-phase", "stopped");
          await ready(page, 'main > [data-part="scramble"][data-ready="true"]');
          await check("stopped");
          await page.keyboard.up("Space");
          await expect(main).toHaveAttribute("data-phase", "idle");
          // A fast viewport sweep can finish inside the 200 ms guard
          // against a second key from the hand that stopped the clock.
          await page.waitForTimeout(210);
          await expect(page.locator("main > output[data-fresh]")).toHaveCount(
            0,
          );
          await page.keyboard.press("Digit2");
          await expect(page.locator("main > output")).toHaveAttribute(
            "data-penalty",
            "plus2",
          );
          await check("plus2");
          await page.keyboard.press("KeyD");
          await expect(page.locator("main > output")).toHaveAttribute(
            "data-penalty",
            "dnf",
          );
          await check("dnf");
        }
      }
    }
    await page.unrouteAll({ behavior: "wait" });
  });

test("a time over a minute keeps to its card in the opened list", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.goto("/?state=event-minx&rows=40&final=95430&test-seed=42");
  await ready(page, "main li[data-card]");
  await page
    .locator('[data-action="solves-history"]')
    .evaluate((button: HTMLElement) => button.click());
  const list = page.locator('dialog[data-part="solve-history"]');
  await expect(list).not.toHaveAttribute("data-moving");
  const card = list.locator("li[data-card]").first();
  await expect(card).toContainText("1:35.43");
  const [outer, inner] = [
    await card.boundingBox(),
    await card.locator('[data-part="history-time"]').boundingBox(),
  ];
  if (!outer || !inner) throw Error("missing card");
  expect(inner.x).toBeGreaterThanOrEqual(outer.x + 4);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width - 4);
  await page.unrouteAll({ behavior: "wait" });
});

test.describe("a phone on its side", () => {
  test.use({ viewport: { width: 844, height: 390 } });
  test("the Megaminx picture ends before a time over a minute", async ({
    page,
  }) => {
    await enlarge(page, 130);
    await page.goto("/?state=event-minx&rows=40&final=95430&test-seed=42");
    await ready(page, "main li[data-card]");
    const picture = await page
      .locator('main > [data-part="scramble-picture"]')
      .boundingBox();
    const left = await page
      .locator('main > output[data-part="time"]')
      .evaluate((time) => {
        const words = document.createRange();
        words.selectNodeContents(time);
        return words.getBoundingClientRect().left;
      });
    if (!picture) throw Error("missing picture");
    expect(picture.x + picture.width).toBeLessThanOrEqual(left);
    await page.unrouteAll({ behavior: "wait" });
  });
});

test("the target's word and its field share a line on a phone on its side", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.setViewportSize({ width: 844, height: 390 });
  for (const lang of ["ru", "en"]) {
    await page.goto("about:blank");
    await page.goto(
      `/?state=event-333&rows=40&bulk=2960&lang=${lang}#/progress`,
    );
    const field = page.locator('[data-action="progress-target"]');
    await ready(page, '[data-action="progress-target"]');
    const word = await page
      .locator(`${part("progress-target")} label`)
      .boundingBox();
    const box = await field.boundingBox();
    if (!word || !box) throw Error("No target");
    expect(word.y + word.height / 2).toBeCloseTo(box.y + box.height / 2, 0);
    expect(box.x).toBeGreaterThan(word.x + word.width);
  }
});

test("the X-cross chooser and its instruction stay whole on a phone on its side", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.setViewportSize({ width: 844, height: 390 });
  for (const lang of ["ru", "en"]) {
    await page.goto("about:blank");
    await page.goto(
      `/?state=train-learn&lang=${lang}&test-seed=7#/trainers/xcross/practice`,
    );
    await ready(page, '[data-action="tr-primary"]');
    const box = (selector: string) =>
      page
        .locator(`main ${selector}`)
        .first()
        .evaluate((el) => {
          const { top, bottom } = el.getBoundingClientRect();
          return { top, bottom };
        });
    const action = await box('[data-action="tr-primary"]');
    const said = await box(part("tr-line"));
    const chooser = await box(`${part("tr-options")} ${part("choice")}`);
    expect(chooser.bottom).toBeLessThanOrEqual(390);
    expect(said.bottom).toBeLessThanOrEqual(action.top);
  }
});

test("Practice's title is whole in the row that stays as the page scrolls", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=session&algorithms=1&lang=en#/trainers/exercises");
  const title = page.locator('main[data-part="practice"] h1');
  await ready(page, 'main[data-part="practice"] h1');
  await ready(page, '[data-part="practice-room"] a');
  // Put there by no hand, the row stands (screens/TopRow.tsx).
  await page.evaluate(() => scrollTo(0, 300));
  await expect(
    page.locator('[data-look="top-row"]:not([data-off])'),
  ).toBeVisible();
  const { top, strip } = await title.evaluate((h1) => ({
    top: h1.getBoundingClientRect().top,
    strip: parseFloat(
      getComputedStyle(h1.closest("main") as Element, "::before").height,
    ),
  }));
  expect(strip).toBeLessThanOrEqual(Math.max(0, top));
});

for (const percent of [100, 130])
  for (const shares of [true, false])
    test(`a solve's menu is whole on a phone on its side at ${percent}%, ${shares ? "with" : "without"} Share`, async ({
      page,
    }) => {
      await enlarge(page, percent);
      await page.addInitScript((shares) => {
        Object.defineProperty(Navigator.prototype, "share", {
          configurable: true,
          value: shares ? async () => {} : undefined,
        });
      }, shares);
      for (const lang of ["en", "ru"]) {
        await page.setViewportSize({ width: 844, height: 390 });
        await page.goto(`/?state=solve-window&lang=${lang}`);
        await ready(page, part("solve-window-time"));
        for (const [width, height] of [
          [844, 390],
          [667, 375],
          [568, 320],
        ] as const) {
          await page.setViewportSize({ width, height });
          await page.locator('[data-action="solve-more"]').tap();
          await ready(page, part("pop-menu"));
          const seen = await page.locator(part("pop-menu")).evaluate((menu) => {
            const { bottom, right } = menu.getBoundingClientRect();
            const items = [...menu.querySelectorAll("button")].map((each) => {
              const box = each.getBoundingClientRect();
              return {
                name: each.dataset.action,
                place: Math.round(box.top) * 10_000 + Math.round(box.left),
                top: Math.round(box.top),
                whole:
                  each.scrollWidth <= each.clientWidth &&
                  box.bottom <= bottom &&
                  box.right <= right,
              };
            });
            return {
              hidden: menu.scrollHeight - menu.clientHeight,
              inside: bottom <= innerHeight && right <= innerWidth,
              items,
            };
          });
          const where = `${lang} at ${width}`;
          expect.soft(seen.hidden, where).toBeLessThanOrEqual(0);
          expect.soft(seen.inside, where).toBe(true);
          expect.soft(seen.items.every(({ whole }) => whole)).toBe(true);
          expect
            .soft(seen.items.some(({ name }) => name === "share"))
            .toBe(shares);
          // Read across, then down: the order the arrows walk.
          const places = seen.items.map(({ place }) => place);
          expect.soft(places, where).toEqual(places.toSorted((a, b) => a - b));
          // Delete last, alone in its row.
          const last = seen.items.at(-1);
          expect.soft(last?.name).toBe("solve-delete");
          expect
            .soft(seen.items.filter(({ top }) => top === last?.top))
            .toHaveLength(1);
          for (const { name } of [
            ...seen.items.slice(1),
            ...seen.items.slice(0, 1),
          ]) {
            await page.keyboard.press("ArrowDown");
            await expect
              .soft(page.locator(`${part("pop-menu")} button:focus`))
              .toHaveAttribute("data-action", name ?? "");
          }
          // Left and Right go over to the other column and back, and no further.
          const held = page.locator(`${part("pop-menu")} button:focus`);
          for (const [i, { name, top }] of seen.items.entries()) {
            const beside = seen.items[i + 1];
            if (i % 2 || beside?.top !== top) continue;
            await page
              .locator(`${part("pop-menu")} [data-action="${name}"]`)
              .focus();
            for (const [key, to] of [
              ["ArrowLeft", name],
              ["ArrowRight", beside.name],
              ["ArrowRight", beside.name],
              ["ArrowLeft", name],
            ] as const) {
              await page.keyboard.press(key);
              await expect
                .soft(held, `${key} from ${name}`)
                .toHaveAttribute("data-action", to ?? "");
            }
          }
          await page.keyboard.press("End");
          for (const key of ["ArrowLeft", "ArrowRight"]) {
            await page.keyboard.press(key);
            await expect
              .soft(held)
              .toHaveAttribute("data-action", "solve-delete");
          }
          await page.keyboard.press("Home");
          await expect
            .soft(held)
            .toHaveAttribute("data-action", seen.items[0]?.name ?? "");
          await page.keyboard.press("Escape");
          await expect(page.locator(part("pop-menu"))).toHaveCount(0);
        }
      }
      await page.unrouteAll({ behavior: "wait" });
    });

// DESIGN.md has the two columns for a phone on its side: a computer's low window has a mouse
// and a wheel, and keeps the one list it has everywhere.
test.describe("a low window of a computer", () => {
  test.use({ isMobile: false, hasTouch: false });
  test("has the solve's menu in one column", async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem("cubehaus.welcome", "seen"),
    );
    for (const [width, height] of [
      [1200, 480],
      [900, 500],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/?state=solve-window&lang=ru");
      await ready(page, part("solve-window-time"));
      await page.locator('[data-action="solve-more"]').click();
      await ready(page, part("pop-menu"));
      const lefts = await page
        .locator(
          `${part("pop-menu")} > button, ${part("pop-menu")} > * > button`,
        )
        .evaluateAll((items) => [
          ...new Set(items.map((item) => item.getBoundingClientRect().left)),
        ]);
      expect(lefts, `${width}×${height}`).toHaveLength(1);
    }
  });
});

// A drill longer than its room was cut by the buttons in the middle of a line, as if that
// were its end.
for (const [width, height, percent, set] of [
  [320, 568, 130, "oll"],
  [375, 667, 130, "pll"],
  [844, 390, 100, "pll"],
] as const)
  test(`a drill longer than its room thins out over the buttons until its end at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await enlarge(page, percent);
    await page.goto(
      `/?state=train-drill&algorithms=1&lang=ru&test-seed=7#/train/${set}/drill`,
    );
    const room = page.locator(part("run-room"));
    await ready(page, part("run-room"));
    if (set === "oll") {
      await page.locator('main [data-action="case-try"]').tap();
      await ready(page, part("try-setup"));
    }
    const read = () =>
      room.evaluate((room) => ({
        more: room.scrollHeight - room.clientHeight - room.scrollTop > 1,
        thinned: getComputedStyle(room).maskImage !== "none",
      }));
    await expect.poll(read).toEqual({ more: true, thinned: true });
    // Nothing of it goes on for ever: what waits for the page to be still is answered.
    expect(
      await page.evaluate(
        () =>
          document
            .getAnimations()
            .filter(({ timeline }) => timeline !== document.timeline).length,
      ),
    ).toBe(0);
    // The picture may still come, and then the end is further down.
    await expect
      .poll(async () => {
        await room.evaluate((room) => room.scrollTo(0, room.scrollHeight));
        return read();
      })
      .toEqual({ more: false, thinned: false });
    await room.evaluate((room) => room.scrollTo(0, 0));
    await expect.poll(read).toEqual({ more: true, thinned: true });
    // Turned to a size that holds all of it, and back.
    await page.setViewportSize({ width: 430, height: 932 });
    await expect.poll(read).toEqual({ more: false, thinned: false });
    await page.setViewportSize({ width, height });
    await expect.poll(read).toEqual({ more: true, thinned: true });
    // The text grows under it.
    await page.setViewportSize({ width: 430, height: 932 });
    await expect.poll(read).toEqual({ more: false, thinned: false });
    await room.evaluate((room) => room.style.setProperty("--tt", "4"));
    await expect
      .poll(async () => {
        const { more, thinned } = await read();
        return more === thinned && more;
      })
      .toBe(true);
  });

test("the OLL parity moves keep their lines with larger text", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.goto(
    "/?state=train-drill&algorithms=1&lang=ru&test-seed=7#/train/four-parity/drill",
  );
  for (const [width, height, lines] of [
    [320, 568, 4],
    [375, 667, 4],
    [390, 844, 3],
  ] as const) {
    await page.setViewportSize({ width, height });
    await ready(page, part("play-move"));
    const rows = await page
      .locator(part("play-move"))
      .evaluateAll(
        (moves) =>
          new Set(moves.map((move) => move.getBoundingClientRect().top)).size,
      );
    expect(rows, String(width)).toBe(lines);
  }
});

// The columns kept their pixels while the phone's text grew: `U2 R' U'` read as one word.
for (const percent of [100, 130])
  for (const set of ["zbll", "cmll", "four-parity", "five-l2c"])
    test(`the moves of a case of ${set} stand apart at ${percent}%`, async ({
      page,
    }) => {
      if (percent > 100) await enlarge(page, percent);
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(
        `/?state=train-drill&algorithms=1&lang=ru&test-seed=7#/train/${set}/drill`,
      );
      for (const [width, height] of [
        [320, 568],
        [390, 844],
        [844, 390],
      ] as const) {
        await page.setViewportSize({ width, height });
        await ready(page, part("play-move"));
        const gap = await page.locator(part("play-move")).evaluateAll((moves) =>
          Math.min(
            ...moves.slice(1).flatMap((move, i) => {
              const ink = (of: Element | undefined) => {
                if (!of) throw Error("No move");
                const words = document.createRange();
                words.selectNodeContents(of);
                return words.getBoundingClientRect();
              };
              const was = ink(moves[i]);
              const is = ink(move);
              return is.left > was.left ? [is.left - was.right] : [];
            }),
          ),
        );
        // A third of a letter: less, and two moves are one word.
        expect(gap, `${width}×${height}`).toBeGreaterThanOrEqual(3.5);
      }
    });

test("on a tablet the names of the places and the metronome's arrows keep to the screen", async ({
  page,
}) => {
  await enlarge(page, 130);
  await page.setViewportSize({ width: 768, height: 1024 });
  for (const lang of ["ru", "en"]) {
    await page.goto("about:blank");
    await page.goto(
      `/?state=train-learn&algorithms=1&lang=${lang}&test-seed=7#/trainers/slow/practice`,
    );
    await ready(
      page,
      '[data-part="slow-scramble"] [data-action="scramble-next"]',
    );
    await ready(page, '[data-part="rail"]');
    const out = await page.evaluate(() => {
      const ink = (of: Element) => {
        const words = document.createRange();
        words.selectNodeContents(of);
        return words.getBoundingClientRect();
      };
      const rail = document.querySelector('[data-part="rail"]');
      if (!rail) throw Error("No rail");
      const edge = rail.getBoundingClientRect().right;
      return [
        ...[...rail.querySelectorAll('[data-part="place-name"]')].map((e) => ({
          name: e.textContent,
          left: ink(e).left,
          right: edge - ink(e).right,
        })),
        ...[
          ...document.querySelectorAll(
            '[data-part="slow-scramble"] [data-action^="scramble-"]',
          ),
        ].map((e) => ({
          name: e.getAttribute("aria-label"),
          left: e.getBoundingClientRect().left - edge,
          right: innerWidth - e.getBoundingClientRect().right,
        })),
      ].filter(({ left, right }) => left < -0.5 || right < -0.5);
    });
    // At 130% Compete fits at the requested size. Тренировка needs the limit.
    const sizes = await page
      .locator('[data-part="rail"] [data-part="place-name"]')
      .evaluateAll((names) =>
        names.map((name) => Number.parseFloat(getComputedStyle(name).fontSize)),
      );
    expect(new Set(sizes).size).toBe(1);
    if (lang === "en") expect(sizes[0]).toBeCloseTo(15.6);
    else expect(sizes[0]).toBeGreaterThanOrEqual(12);
    expect(out, lang).toEqual([]);
  }
});

for (const [width, height] of [
  [320, 568],
  [844, 390],
] as const)
  test(`the time of a drill is whole while it runs and once it stands at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await enlarge(page, 130);
    await page.goto(
      "/?state=train-mastery&algorithms=1&lang=ru&test-seed=7#/train/cross/drill",
    );
    const press = async (name: string) => {
      await page.locator(`main [data-action="${name}"]:enabled`).tap();
    };
    for (const name of ["case-try", "case-done", "case-worked"]) {
      await expect(
        page.locator(`main [data-action="${name}"]:enabled`),
      ).toBeVisible({ timeout: 15_000 });
      // A press in the first moment after a stop is not an answer.
      if (name === "case-worked") await page.waitForTimeout(400);
      await press(name);
    }
    await expect(
      page.locator('main [data-action="case-start"]:enabled'),
    ).toBeVisible({ timeout: 15_000 });
    const cut = () =>
      page.evaluate(() => {
        const room = document.querySelector('[data-part="run-room"]');
        const time = room?.querySelector('[data-part="try-time"]');
        if (!room || !time) return "none";
        const thin = room.hasAttribute("data-more") ? 24 : 0;
        return Math.round(
          Math.max(
            0,
            time.getBoundingClientRect().bottom -
              (room.getBoundingClientRect().bottom - thin),
          ),
        );
      });
    // `Worked` stood in the same place: a press right after it is the same one twice.
    await page.waitForTimeout(700);
    await press("case-start");
    await expect(page.locator('main [data-action="case-stop"]')).toBeVisible();
    await expect.poll(cut).toBe(0);
    await page.waitForTimeout(700);
    await press("case-stop");
    await expect(
      page.locator('main [data-action="case-worked"]'),
    ).toBeVisible();
    await expect.poll(cut).toBe(0);
  });
