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
async function enlarge(page: Page, percent: number, strips = false) {
  const blink = page.context().browser()?.browserType().name() === "chromium";
  if (!blink || strips) {
    // Desktop WebKit ignores text-size-adjust. Stress the same absolute CSS
    // sizes, leaving inherited em sizes and the geometry of controls alone.
    await page.route("**/*.css", async (route) => {
      const response = await route.fetch();
      let body = await response.text();
      if (strips)
        body = body.replace(
          /env\(safe-area-inset-(top|bottom)(?:,[^)]*)?\)/g,
          (_, side) => (side === "top" ? "24px" : "48px"),
        );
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

for (const percent of [100, 130])
  test(`the first temporary solve keeps the time at 375 and ${percent}%`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await enlarge(page, percent);
    await page.goto("/?state=db-memory&test-seed=5&lang=ru");
    await expect(page.locator(part("scramble"))).toHaveAttribute(
      "data-ready",
      "true",
    );
    const time = page.locator('main > [data-part="time"]');
    await ready(page, 'footer [data-kind="memory"]');
    const top = await time.evaluate((e) => e.getBoundingClientRect().top);
    await keyboardSolve(page);
    await ready(page, 'footer [data-kind="memory"] button');
    expect(
      await time.evaluate((e) => e.getBoundingClientRect().top),
    ).toBeCloseTo(top, 0);
    await page.unrouteAll({ behavior: "wait" });
  });
