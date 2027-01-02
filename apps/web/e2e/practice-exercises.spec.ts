import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, enableAlgorithms, keyboardSolve } from "./helpers";

/** The exercises of Practice with a cube in the hands (DESIGN.md section 14c). */
const at = (hash: string, lang = "en") =>
  `/?state=learn-ten&algorithms=1&test-seed=5&lang=${lang}&theme=dark${hash}`;
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const top = async (page: Page, name: string) =>
  Math.round((await part(page, name).first().boundingBox())?.y ?? -1);

for (const [width, height] of [
  [390, 844],
  [320, 568],
  [1440, 900],
] as const)
  test.describe(`at ${width}×${height}`, () => {
    test.use({ viewport: { width, height } });

    test("the first scramble says how to hold the cube", async ({ page }) => {
      for (const route of [
        "cross/practice/cross",
        "cross/practice/pair",
        "xcross/practice",
        "pair/practice",
      ]) {
        await page.goto(at(`#/trainers/${route}`));
        const said = page
          .locator('[data-part="tr-said"], [data-part="tr-how"]')
          .first();
        await expect(said, route).toHaveText(
          "Scramble your cube with white on top, green in front. Then hold it yellow on top, green in front.",
        );
        // Whole on the screen, over the button it leads to.
        const box = await said.boundingBox();
        const foot = await part(page, "tr-actions").boundingBox();
        expect((box?.y ?? 999) + (box?.height ?? 0), route).toBeLessThanOrEqual(
          foot?.y ?? 0,
        );
      }
    });

    test("a solution from another front says to turn the cube, and moves nothing", async ({
      page,
    }) => {
      // The longer sentences and a scramble of three lines on the smallest screen.
      const ru = width === 320;
      const task = at("#/trainers/xcross/practice", ru ? "ru" : "en");
      await page.goto(ru ? task.replace("test-seed=5", "test-seed=3") : task);
      // The inspection, then the solutions.
      await action(page, "tr-primary").click();
      await action(page, "tr-primary").click();
      const rows = action(page, "tr-solution");
      await expect(rows.first()).toBeVisible();
      const foot = await top(page, "tr-actions");
      const names: Record<string, string> = {
        F: ru ? "зелёный" : "green",
        B: ru ? "синий" : "blue",
        R: ru ? "красный" : "red",
        L: ru ? "оранжевый" : "orange",
      };
      const turned = new Set<boolean>();
      for (const row of await rows.all()) {
        await row.click();
        const front = (await row.getAttribute("data-front")) ?? "";
        turned.add(front !== "F");
        const line = part(page, "tr-turn");
        if (front === "F") await expect(line).toBeHidden();
        else {
          await expect(line).toHaveText(
            ru
              ? `Поверните куб: ${names[front]} спереди.`
              : `Turn the cube: ${names[front]} in front.`,
          );
          // Read without scrolling, over the buttons: a press of a row may have scrolled.
          const box = await line.boundingBox();
          const down = await part(page, "tr-room").evaluate(
            (el) => el.scrollTop,
          );
          expect(
            (box?.y ?? 999) + (box?.height ?? 0) + down,
          ).toBeLessThanOrEqual(foot);
        }
        expect(await top(page, "tr-actions")).toBe(foot);
      }
      expect(turned.size).toBe(2);
    });
  });

test("the answer of an F2L exercise leaves the question and the slots where they were", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const way of ["free", "keyhole"]) {
    await page.goto(at(`#/trainers/f2l/practice/${way}`));
    await expect(action(page, "f2l-show")).toBeVisible();
    const places = async () => [
      await top(page, "f2l-ask"),
      await top(page, "f2l-slots-map"),
      await top(page, "f2l-picture"),
    ];
    const before = await places();
    await action(page, "f2l-show").click();
    await expect(action(page, "f2l-next")).toBeVisible();
    expect(await places(), way).toEqual(before);
  }
});

test("the lit way is the one the cube has played, and the choice is said in words", async ({
  page,
}) => {
  await page.goto(at("#/trainers/f2l/practice/first"));
  const rows = page.locator('[data-part="f2l-order"] > li');
  // Until the slot pressed is not the best one: every task has two at the least.
  for (let task = 0; task < 12; task++) {
    await page
      .locator('[data-part="f2l-slots-map"] button:not([disabled])')
      .last()
      .click();
    await expect(rows.first()).toBeVisible();
    await expect(rows.first()).toHaveAttribute("data-picked", "");
    await expect(
      page.locator('[data-part="f2l-order"] > li[data-picked]'),
    ).toHaveCount(1);
    if ((await rows.filter({ hasText: "your choice" }).count()) === 1) {
      await expect(rows.first()).not.toContainText("your choice");
      return;
    }
    await action(page, "f2l-next").click();
  }
  throw new Error("the last slot was the best one every time");
});

test("a cross colour chosen for F2L is that of its exercises and of its page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // The seed chose a cross of another colour than the one held at the bottom.
  const seeded = (hash: string) =>
    at(hash).replace("learn-ten", "train-f2l-cross");
  await page.goto(seeded("#/trainers/f2l/practice/cases"));
  await expect(part(page, "f2l-hold")).toContainText("Blue on top");
  await page.evaluate(() => {
    location.hash = "#/train/f2l/learn";
  });
  await expect(part(page, "part-title").locator("h1")).toHaveText("F2L");
  const fills = await page
    .locator('[data-part="train-case-list"] svg')
    .first()
    .evaluate((svg) => svg.outerHTML);
  expect(fills).toContain("--pz-blue-line");
});

for (const [width, height] of [
  [375, 667],
  [360, 640],
  [320, 568],
] as const)
  test(`Follow a pair keeps its cube at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(at("#/trainers/pair/practice"));
    const cube = part(page, "tr-stage").locator('[data-part="cube-3d"]');
    await expect(cube).toBeVisible();
    const box = await cube.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(72);
    const cross = await part(page, "tr-cross").boundingBox();
    expect(cross?.x ?? 0).toBeGreaterThanOrEqual(
      (box?.x ?? 0) + (box?.width ?? 0),
    );
  });

test.describe("on a phone's side", () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });

  test("what comes next in an F2L exercise stands at the foot, its settings by its name", async ({
    page,
  }) => {
    for (const way of ["keyhole", "free", "cases", "first"]) {
      await page.goto(at(`#/trainers/f2l/practice/${way}`));
      const setup = action(page, "tr-setup");
      await expect(setup, way).toBeVisible();
      expect((await setup.boundingBox())?.y ?? 999, way).toBeLessThan(60);
      if (way === "first")
        await page
          .locator('[data-part="f2l-slots-map"] button:not([disabled])')
          .first()
          .tap();
      else {
        const show = await action(page, "f2l-show").boundingBox();
        expect(show?.y ?? 0, way).toBeGreaterThan(300);
        await action(page, "f2l-show").tap();
      }
      const next = action(page, way === "cases" ? "f2l-good" : "f2l-next");
      await expect(next).toBeVisible();
      // What the answer comes to is read without scrolling.
      if (way === "free" || way === "keyhole") {
        const said = await part(page, "f2l-saves").boundingBox();
        expect((said?.y ?? 999) + (said?.height ?? 0), way).toBeLessThanOrEqual(
          (await next.boundingBox())?.y ?? 0,
        );
      }
      const box = await next.boundingBox();
      expect(box?.y ?? 0, way).toBeGreaterThan(300);
      expect((box?.y ?? 999) + (box?.height ?? 0), way).toBeLessThanOrEqual(
        382,
      );
    }
  });
});

for (const [width, height] of [
  [390, 844],
  [844, 390],
  [667, 375],
] as const)
  test(`what an answer needs stays on the screen at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    // Asked for an answer too early, Follow a pair still shows which piece it is about.
    await page.goto(at("#/trainers/pair/practice"));
    await action(page, "tr-primary").click();
    const mark = part(page, "tr-pair-mark");
    await expect(mark).toBeVisible();
    await action(page, "tr-primary").click();
    await expect(page.getByText("Choose a place first.")).toBeVisible();
    await expect(mark).toBeVisible();

    await page.goto(at("#/trainers/pll/practice/predict"));
    await action(page, "tr-predict").first().click();
    const next = action(page, "tr-next");
    await expect(next).toBeVisible();
    // What it comes to is as plain as the question on every screen.
    await expect(part(page, "tr-said")).toHaveCSS("font-weight", "600");
    const box = await next.boundingBox();
    expect((box?.y ?? 999) + (box?.height ?? 0)).toBeLessThanOrEqual(height);
  });

test("a person who learns is never asked to turn the cube by a letter nobody told", async ({
  page,
}) => {
  await page.goto(at("#/trainers/f2l/practice/cases"));
  const scramble = part(page, "f2l-scramble");
  for (let i = 0; i < 12; i++) {
    await expect(scramble).toBeVisible();
    const said = (await scramble.textContent()) ?? "";
    expect(said).toMatch(/^[UDFBRL'2 ]+$/);
    await action(page, "f2l-show").click();
    await expect(part(page, "f2l-moves").first()).toHaveText(/^[UDFBRL'2 ]+$/);
    await action(page, "f2l-good").click();
  }
});

test("another slot's case says which sides its picture shows before its moves are tried", async ({
  page,
}) => {
  await page.goto(at("#/train/f2l-left/learn"));
  await page.locator("li[data-case-id] button").first().click();
  await expect(part(page, "train-recognise").first()).toContainText(
    "The picture has red on the left, green on the right.",
  );
});

test("a scramble of a set says how the cube is held, to a learner with each one", async ({
  page,
}) => {
  const held = part(page, "train-hold");
  await page.goto(at("#/trainers/f2l/practice"));
  await expect(held).toHaveText("Yellow on top, green in front");
  await page.keyboard.press("Space", { delay: 700 });
  await page.waitForTimeout(500);
  await page.keyboard.press("Space");
  await expect(part(page, "train-after")).toBeVisible();
  await page.waitForTimeout(500);
  await page.keyboard.press("Enter");
  await expect(held).toHaveText("Yellow on top, green in front");
  // A fast solver is told once: the exercises beside it ask for white on top.
  await page.goto(
    at("#/trainers/pll/practice/cube").replace("learn-ten", "learn-fast"),
  );
  await expect(held).toHaveText("Yellow on top, green in front");
});

test("time attack says what is done and how its clock starts, and its pictures stand still", async ({
  page,
}) => {
  await page.goto(at("#/trainers/pll/practice/attack"));
  const how = part(page, "atk-how");
  await expect(how).toContainText("one after another");
  await expect(how).toContainText("Hold Space, let go to start");
  const before = await top(page, "atk-cases");
  await page.keyboard.press("Space", { delay: 700 });
  await expect(page.locator('[data-shown="run"]')).toBeVisible();
  expect(await top(page, "atk-cases")).toBe(before);
});

test("on a small phone's side what a letter turns is read clear of the buttons", async ({
  page,
}) => {
  // OLL 34 alone: it has three letters to tell, the most there are.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(at("#/trainers/oll/practice/cube", "ru"));
  await action(page, "tr-cases").click();
  const sheet = page.locator('dialog[data-part="case-picker"]');
  await sheet.locator('[data-action="pick-none"]').click();
  await sheet.getByRole("searchbox").fill("OLL 34");
  await sheet.locator('[data-action="pick-case"]').click();
  await sheet.locator('[data-action="dialog-close"]').click();
  await expect(sheet).toHaveCount(0);
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.setViewportSize({ width: 667, height: 375 });
  const told = part(page, "play-letters");
  await action(page, "tr-start").click();
  await page.waitForTimeout(400);
  await page.mouse.click(220, 180);
  await expect(action(page, "train-next")).toBeVisible();
  await expect(told.locator("> *")).toHaveCount(3);
  // The answer slides the last pixels into its place, and is read there.
  await expect
    .poll(() =>
      part(page, "train-stage").evaluate(
        (stage) =>
          stage
            .getAnimations({ subtree: true })
            .filter((each) => each.playState === "running").length,
      ),
    )
    .toBe(0);
  const box = await told.boundingBox();
  const foot = await action(page, "train-next").boundingBox();
  expect((box?.y ?? 999) + (box?.height ?? 0)).toBeLessThanOrEqual(
    (foot?.y ?? 0) - 20,
  );
});

test("on a phone's side the metronome has its button, on the screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(at("#/trainers/slow/practice", "ru"));
  const start = action(page, "tr-start");
  await expect(start).toBeVisible();
  const box = await start.boundingBox();
  expect((box?.y ?? 999) + (box?.height ?? 0)).toBeLessThanOrEqual(390);
  // Beside the rates, not on them.
  const rates = await part(page, "slow-controls").boundingBox();
  expect((rates?.x ?? 999) + (rates?.width ?? 0)).toBeLessThanOrEqual(
    box?.x ?? 0,
  );
  await start.click();
  await expect(
    page.locator('section[data-trainer="slow"][data-inspecting]'),
  ).toBeVisible();
});

// The room over the time was the one its moves take; with its picture the time lay on it.
test("on a phone's side the time stands under a big cube's picture", async ({
  page,
}) => {
  for (const [width, height] of [
    [667, 375],
    [844, 390],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const set of ["four-parity", "four-l2c", "five-l2e", "coll"]) {
      await page.goto("about:blank");
      // A person past the first cases has the picture, not the moves.
      await page.goto(
        `/?state=train-mastery&algorithms=1&test-seed=5&lang=en#/trainers/${set}/practice`,
      );
      const time = part(page, "train-time");
      await expect(time).toBeVisible({ timeout: 15_000 });
      const picture = part(page, "train-picture").locator("svg").first();
      await expect
        .poll(
          async () => {
            const over = await picture.boundingBox();
            const under = await time.boundingBox();
            return over && under ? under.y - over.y - over.height : null;
          },
          { message: `${set} at ${width}×${height}` },
        )
        .toBeGreaterThanOrEqual(0);
    }
  }
});

for (const [width, height] of [
  [768, 1024],
  [1024, 768],
  [1280, 800],
  [1440, 900],
] as const) {
  test(`the case list leaves every place in reach at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(at("#/trainers/pll/practice/cube"));
    await action(page, "tr-cases").click();
    const sheet = page.locator('dialog[data-part="case-picker"]');
    const back = sheet.locator('[data-action="dialog-close"]');
    await expect(back).toBeVisible();
    const places = part(page, "rail").locator("[data-place]");
    await expect(places).toHaveCount(5);
    for (const link of await places.all()) {
      expect(
        await link.evaluate((link) => {
          const { x, y, width, height } = link.getBoundingClientRect();
          return link.contains(
            document.elementFromPoint(x + width / 2, y + height / 2),
          );
        }),
        (await link.textContent()) ?? "",
      ).toBe(true);
    }
    const rail = await part(page, "rail").boundingBox();
    const edge = (rail?.x ?? 0) + (rail?.width ?? 999);
    const under = await sheet.locator("button, input, h1, h2").evaluateAll(
      (all, edge) =>
        all
          .filter((each) => {
            const box = each.getBoundingClientRect();
            return box.width > 1 && box.left < edge;
          })
          .map((each) => each.textContent),
      edge,
    );
    expect(under, `cases at ${width}×${height}`).toEqual([]);
    const end = await sheet.evaluate(
      (each) => each.getBoundingClientRect().right,
    );
    expect(end).toBe(width);
    await back.click();
    await expect(sheet).toHaveCount(0);
  });

  test(`the results cover the places at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(at("#/trainers/pll/practice/cube"));
    await action(page, "tr-setup").click();
    await action(page, "train-results").click();
    const results = page.locator('dialog[data-part="train-results"]');
    await expect(results).toBeVisible();
    expect(
      await results.evaluate((dialog) => {
        const box = dialog.getBoundingClientRect();
        return [box.x, box.y, box.width, box.height];
      }),
    ).toEqual([0, 0, width, height]);
    await results.locator('[data-action="dialog-close"]').click();
    await expect(results).toHaveCount(0);
  });
}

for (const [width, height] of [
  [390, 844],
  [768, 1024],
  [1024, 768],
] as const)
  for (const route of ["oll/practice/cube", "f2l/practice/cases"])
    test(`the way back stays in reach at the end of the case list for ${route} at ${width}×${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(at(`#/trainers/${route}`));
      const cases = action(page, "tr-cases");
      const pairs = route.startsWith("f2l");
      if (width === 390) await action(page, "tr-setup").click();
      await cases.click();
      const sheet = page.locator('dialog[data-part="case-picker"]');
      const back = sheet.locator('[data-action="dialog-close"]');
      if (pairs)
        await sheet
          .locator('[data-action="pick-show"][data-group="basic"]')
          .click();
      await expect(back).toBeInViewport();
      await page.evaluate(() => document.fonts.ready);
      const start = await back.boundingBox();
      // Cards outside the window take their final height as they come into view.
      await expect
        .poll(() =>
          sheet.evaluate(async (el) => {
            el.scrollTo(0, el.scrollHeight);
            await new Promise(requestAnimationFrame);
            return (
              el.scrollTop > 0 &&
              el.scrollHeight - el.clientHeight - el.scrollTop < 1
            );
          }),
        )
        .toBe(true);
      expect(await back.boundingBox()).toEqual(start);
      await back.click();
      await expect(sheet).toHaveCount(0);
    });

// The exercise was drawn anew at the first case chosen, and the picker in it was gone: two
// cases were never chosen in one go.
for (const [width, height] of [
  [390, 844],
  [1440, 900],
] as const)
  test(`several cases are chosen in one go at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const route of ["pll/practice/cube", "coll/practice"]) {
      await page.goto("about:blank");
      await page.goto(at(`#/trainers/${route}`));
      await expect(part(page, "train-time")).toBeVisible();
      const cases = action(page, "tr-cases");
      if (!(await cases.isVisible())) await action(page, "tr-setup").click();
      await cases.click();
      const sheet = page.locator('dialog[data-part="case-picker"]');
      const card = (n: number) =>
        sheet.locator('[data-action="pick-case"]').nth(n);
      await sheet.locator('[data-action="pick-none"]').click();
      for (const n of [0, 2, 3]) {
        await card(n).click();
        await expect(card(n)).toHaveAttribute("aria-pressed", "true");
      }
      await card(2).click();
      await expect(
        sheet.locator('[data-action="pick-case"][aria-pressed="true"]'),
      ).toHaveCount(2);
      await sheet.locator('[data-action="dialog-close"]').click();
      await expect(sheet).toHaveCount(0);
      // The exercise has them, and the keyboard is where the picker was opened.
      if (width > 700) await expect(cases).toBeFocused();
      else if (!(await cases.isVisible()))
        await action(page, "tr-setup").click();
      await expect(cases).toHaveText(/: 2$/);
      // And keeps them for the next time.
      await page.evaluate(() => {
        location.hash = "#/trainers/slow/practice";
      });
      await expect(part(page, "slow-stage")).toBeVisible();
      await page.evaluate((route) => {
        location.hash = `#/trainers/${route}`;
      }, route);
      await expect(part(page, "train-time")).toBeVisible();
      if (!(await cases.isVisible())) await action(page, "tr-setup").click();
      await expect(cases).toHaveText(/: 2$/);
    }
  });

// A dot without a word stood over the cases of a set that has no groups.
test("every group in the list of cases has its name", async ({ page }) => {
  for (const set of ["five-l2e", "four-l2e", "coll"]) {
    await page.goto("about:blank");
    await page.goto(at(`#/trainers/${set}/practice`));
    await expect(part(page, "train-time")).toBeVisible();
    await action(page, "tr-cases").click();
    await expect(action(page, "pick-case").first()).toBeVisible();
    const names = await action(page, "pick-group").allTextContents();
    expect(names.filter((name) => !name.trim())).toEqual([]);
    expect(names.length > 0, set).toBe(set === "coll");
  }
});

// A member of a family was named by its id: `F2L-BACK-LEFT`, and `Parity` in Russian.
test("the way back from an exercise names its set as cubers do", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  for (const [set, lang, name] of [
    ["f2l-back-left", "en", "F2L"],
    ["ls-front", "en", "WV"],
    ["oh-pll-right", "en", "PLL"],
    ["four-parity", "ru", "Паритет"],
    ["two-adj", "en", "EG-1"],
  ] as const) {
    await page.goto("about:blank");
    await page.goto(at(`#/trainers/${set}/practice`, lang));
    await expect(page.locator("main a[data-back]:visible")).toHaveText(name);
  }
});

test("a number pressed as Practice opens is not lost", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(at(""));
  await expect(action(page, "trainers")).toBeVisible();
  await page.evaluate(async () => {
    const press = (key: string, code: string) =>
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent("keydown", { key, code, bubbles: true }),
      );
    location.hash = "#/trainers";
    // The first frame of the screen that has its keys.
    while (!document.querySelector('main[data-part="practice"]'))
      await new Promise(requestAnimationFrame);
    press("4", "Digit4");
  });
  await expect(partNow(page)).toHaveText("PLL");
});

test("a number pressed right after Q names a part and never touches the last solve", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=one&algorithms=1&lang=en&theme=dark");
  const time = part(page, "time");
  await expect(time).toHaveText("10.00");
  for (const [gap, key, name] of [
    [0, "2", "F2L"],
    [0, "4", "PLL"],
    [80, "3", "OLL"],
  ] as const) {
    await page.keyboard.press("q");
    if (gap) await page.waitForTimeout(gap);
    await page.keyboard.press(key);
    await expect(partNow(page)).toHaveText(name);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    // The time stands under Practice too: the timer has the keys once the part has left.
    await expect(partNow(page)).toHaveCount(0);
    await expect(part(page, "practice")).toHaveCount(0);
    await expect(time).toHaveText("10.00");
  }
  // The timer has its own keys again.
  await page.keyboard.press("2");
  await expect(time).toContainText("12.00");
});

/** What Practice asks of the database waits until it is let through. */
async function holdReads(page: Page) {
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage;
    const waiting: (() => void)[] = [];
    Worker.prototype.postMessage = function (...args: unknown[]) {
      waiting.push(() => Reflect.apply(send, this, args));
    };
    Object.assign(window, {
      letThrough: () => {
        Worker.prototype.postMessage = send;
        for (const each of waiting) each();
      },
    });
  });
  return () =>
    page.evaluate(() =>
      (window as unknown as { letThrough(): void }).letThrough(),
    );
}
/** The page of the part a digit opened. */
const partNow = (page: Page) => part(page, "part-title").locator("h1");

for (const [name, keys, wait] of [
  ["with Shift and Enter before it", ["Shift", "Enter", "3"], 0],
  ["with Shift after it", ["3", "Shift"], 0],
  ["however long that takes", ["3"], 2500],
] as const)
  test(`a number pressed while Practice reads names a part, ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/?state=one&algorithms=1&lang=en&theme=dark");
    await expect(part(page, "time")).toHaveText("10.00");
    const letThrough = await holdReads(page);
    await page.keyboard.press("q");
    await expect(part(page, "practice")).toBeVisible();
    await expect(part(page, "practice-puzzles")).toHaveCount(0);
    for (const key of keys) await page.keyboard.press(key);
    await page.waitForTimeout(wait);
    await letThrough();
    await expect(partNow(page)).toHaveText("OLL");
  });

test("Find opened right after Q takes the digits typed into it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=one&algorithms=1&lang=en&theme=dark");
  await expect(part(page, "time")).toHaveText("10.00");
  // Its code is here already: the search opens well within the two seconds after Q.
  await page.keyboard.press("q");
  await expect(part(page, "practice-puzzles")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(part(page, "practice")).toHaveCount(0);
  await page.reload();
  await expect(part(page, "time")).toHaveText("10.00");
  await holdReads(page);
  await page.keyboard.press("q");
  await expect(part(page, "practice")).toBeVisible();
  await page.keyboard.press("/");
  const field = part(page, "everything-field");
  await expect(field).toBeFocused();
  await page.keyboard.type("21");
  await expect(field).toHaveValue("21");
});

test("a digit pressed while Practice's code is on its way is not lost and never touches the last solve", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // On its way from the start: the page asks for it ahead, once it has nothing else to do.
  let arrive = () => {};
  const here = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  let asked = false;
  await page.route("**/assets/learn-*.js", async (route) => {
    asked = true;
    await here;
    await route.continue();
  });
  // The person's own database: a made-up one brings Practice's code with it.
  await enableAlgorithms(page);
  await keyboardSolve(page);
  const time = part(page, "time");
  const mark = part(page, "time-mark");
  // Keys are ignored for a moment after a stop.
  await page.waitForTimeout(250);
  await page.keyboard.press("5");
  await expect(mark).toHaveAttribute("data-mark", "pll");
  await page.keyboard.press("0");
  await expect(mark).toHaveCount(0);
  const was = (await time.textContent()) as string;
  await page.keyboard.press("q");
  await expect.poll(() => asked).toBe(true);
  // Marks first, within the two seconds the digits were once held for; then, past
  // them, the penalty. Each is written before it is shown.
  for (const key of ["3", "6"]) await page.keyboard.press(key);
  await page.waitForTimeout(500);
  await expect(mark).toHaveCount(0);
  await page.waitForTimeout(1800);
  await page.keyboard.press("2");
  await page.waitForTimeout(500);
  await expect(part(page, "practice")).toHaveCount(0);
  await expect(time).toHaveText(was);
  await page.keyboard.press("5");
  arrive();
  // The last one that names a part; 5 names none.
  await expect(partNow(page)).toHaveText("F2L");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(part(page, "practice")).toHaveCount(0);
  await expect(time).toHaveText(was);
  await expect(mark).toHaveCount(0);
  await page.keyboard.press("2");
  await expect(time).not.toHaveText(was);
});

for (const exercise of ["first", "free", "keyhole"])
  test(`F2L's ${exercise} stands on one line on a tablet held upright`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.goto(
      at(`#/trainers/f2l/practice/${exercise}`, "ru").replace(
        "learn-ten",
        "learn-fast",
      ),
    );
    await expect(part(page, "f2l-ask")).toBeVisible();
    const middle = async (at: ReturnType<Page["locator"]>) => {
      const box = await at.first().boundingBox();
      return (box?.x ?? 0) + (box?.width ?? 0) / 2;
    };
    const side = part(page, "f2l-side");
    // The question's own words, not the line they may fill.
    const words = await part(page, "f2l-ask").evaluate((ask) => {
      const range = document.createRange();
      range.selectNodeContents(ask);
      const box = range.getBoundingClientRect();
      return box.x + box.width / 2;
    });
    // The middle of the screen beside the rail of places (80 px).
    const centre = 80 + (820 - 80) / 2;
    expect(Math.abs(words - centre)).toBeLessThanOrEqual(2);
    for (const each of [
      part(page, "f2l-picture"),
      side.locator('[data-weight="primary"], [data-part="f2l-slots-map"]'),
    ])
      expect(Math.abs((await middle(each)) - centre)).toBeLessThanOrEqual(2);
  });

for (const exercise of ["cross/practice/cross", "xcross/practice"])
  test(`on a phone's side ${exercise} is whole on the screen with its first hint`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto(at(`#/trainers/${exercise}`, "ru"));
    await expect(part(page, "tr-said")).toContainText("Перемешайте куб");
    const start = action(page, "tr-primary");
    const was = (await start.boundingBox())?.y;
    const level = await action(page, "tr-level").first().boundingBox();
    expect((level?.y ?? 999) + (level?.height ?? 0)).toBeLessThanOrEqual(390);
    // The seconds begin and nothing jumps under the finger.
    await start.click();
    await expect(part(page, "tr-clock")).not.toBeEmpty();
    expect((await start.boundingBox())?.y).toBe(was);
  });

for (const width of [700, 820, 899])
  for (const [exercise, presses] of [
    ["xcross/practice", ["tr-primary", "tr-primary"]],
    [
      "cross/practice/pair",
      ["tr-primary", "tr-primary", "tr-primary", "tr-solved"],
    ],
  ] as const)
    test(`on an upright tablet, ${width} wide, the solutions of ${exercise} are lines on the screen`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1180 });
      await page.goto(at(`#/trainers/${exercise}`, "ru"));
      for (const name of presses) await action(page, name).click();
      const moves = part(page, "tr-solutions").locator(
        '[data-part="tr-moves"]',
      );
      await expect(moves.first()).toBeVisible();
      for (const line of await moves.all())
        expect((await line.boundingBox())?.height).toBeLessThanOrEqual(30);
      const last = await part(page, "tr-actions")
        .locator("button")
        .last()
        .boundingBox();
      expect((last?.y ?? 9999) + (last?.height ?? 0)).toBeLessThanOrEqual(1180);
    });

for (const lang of ["ru", "en"])
  test(`on the smallest phone the words of a last-slot try are read whole, ${lang}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    for (const set of ["ls-right", "ls-front"]) {
      await page.goto(
        at(`#/train/${set}/learn`, lang).replace("learn-ten", "empty"),
      );
      await page.locator("li[data-case-id] button").first().click();
      await action(page, "case-try").click();
      const say = part(page, "try").locator("p").last();
      await expect(say).toContainText(lang === "ru" ? "верх" : "top");
      const box = await say.boundingBox();
      const foot = await action(page, "case-done").boundingBox();
      expect((box?.y ?? 999) + (box?.height ?? 0), set).toBeLessThanOrEqual(
        foot?.y ?? 0,
      );
    }
  });

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [844, 390],
  [768, 1024],
  [1440, 900],
] as const)
  for (const drill of ["pll/practice/cube", "oll/practice/cube"])
    test(`the time of a case stands at one place before, during and after it, on every case, ${width}×${height}, ${drill}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(at(`#/trainers/${drill}`, "ru"));
      const time = part(page, "train-time");
      const phase = part(page, "train-drill");
      const seen: string[] = [];
      const measure = async (state: string) => {
        const box = await time.boundingBox();
        // The digits differ in width: the middle is what must not move.
        seen.push(
          `${state} ${Math.round(box?.y ?? -1)} ${Math.round((box?.x ?? -1) + (box?.width ?? 0) / 2)}`,
        );
      };
      for (const round of [1, 2, 3]) {
        await expect(part(page, "train-scramble")).toHaveAttribute(
          "data-ready",
          "true",
        );
        await measure(`${round} waiting`);
        await page.keyboard.down("Space");
        await page.waitForTimeout(500);
        await page.keyboard.up("Space");
        await expect(phase).toHaveAttribute("data-phase", "running");
        await measure(`${round} running`);
        await page.keyboard.press("Space");
        await expect(part(page, "train-answer")).toBeVisible();
        await measure(`${round} stopped`);
        // The answer is read whole, clear of what comes next.
        const answer = await part(page, "train-answer").boundingBox();
        const next = await action(page, "train-next").boundingBox();
        expect((answer?.y ?? 9999) + (answer?.height ?? 0)).toBeLessThanOrEqual(
          (next?.y ?? 0) - 8,
        );
        // Keys rest for a moment after a stop.
        await page.waitForTimeout(700);
        await page.keyboard.press("Space");
        await expect(phase).toHaveAttribute("data-phase", "shown");
      }
      const places = seen.map((each) => each.split(" ").slice(2).map(Number));
      for (const axis of [0, 1]) {
        const all = places.map((each) => each[axis] as number);
        expect(
          Math.max(...all) - Math.min(...all),
          seen.join("\n"),
        ).toBeLessThanOrEqual(1);
      }
    });

test("Space while an exercise is opening never cancels it", async ({
  page,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/Trainers-[\w-]+\.js/, async (route) => {
    await held;
    await route.continue();
  });
  try {
    await page.goto(at("#/trainers/exercises"));
    await page.locator('main a[href*="/xcross/"]:visible').first().click();
    await expect(page).toHaveURL(/xcross\/practice/);
    await page.keyboard.press("Space");
  } finally {
    release();
  }
  await expect(part(page, "train")).toBeVisible();
  await expect(page).toHaveURL(/xcross\/practice/);
});

test("two Escapes before the first history step lands leave Practice", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=one&algorithms=1&lang=en&theme=dark");
  await expect(part(page, "time")).toHaveText("10.00");
  await page.keyboard.press("q");
  await page.keyboard.press("2");
  await expect(partNow(page)).toHaveText("F2L");
  await page.evaluate(() => {
    for (let press = 0; press < 2; press++)
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
  });
  await expect(partNow(page)).toHaveCount(0);
  await expect(part(page, "practice")).toHaveCount(0);
  await expect(page.locator("main[data-timer-surface]")).toBeVisible();
});
