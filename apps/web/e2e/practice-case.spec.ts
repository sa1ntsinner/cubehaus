import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, answerStorage, holdStorage, still } from "./helpers";

/**
 * What the fifth walk found on a case's own page, on the list beside it and on the page of
 * one's own algorithm (DESIGN.md sections 14c and 8c).
 */
const at = (state: string, hash: string, lang = "en") =>
  `/?state=${state}&algorithms=1&lang=${lang}&theme=dark${hash}`;
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const top = async (page: Page, of: string) =>
  Math.round((await page.locator(of).first().boundingBox())?.y ?? -1);

/** One try, from the case or from the next set-up, to its answer. */
async function answer(page: Page, worked: boolean) {
  const start = action(page, "case-done").or(action(page, "case-start"));
  await expect(action(page, "case-try").or(start).first()).toBeVisible();
  if (await action(page, "case-try").isVisible())
    await action(page, "case-try").click();
  await expect(start).toBeVisible();
  const timed = await action(page, "case-start").isVisible();
  await start.click();
  if (timed) await action(page, "case-stop").click();
  const plate = action(page, worked ? "case-worked" : "case-not-yet");
  await expect(plate).toBeVisible();
  // A hand coming down after the stop is no answer.
  await page.waitForTimeout(400);
  await plate.click();
}

for (const [width, height] of [
  [390, 844],
  [320, 568],
] as const)
  test.describe(`at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });

    test("choosing another algorithm moves neither the words nor the list", async ({
      page,
    }) => {
      await page.goto(at("empty", "#/train/f2l/learn/c/f2l-0121", "ru"));
      const rows = action(page, "train-alg");
      await expect(rows.nth(1)).toBeVisible();
      const places = async () => [
        await top(page, '[data-part="train-case"] [data-part="know-choice"]'),
        await top(page, '[data-action="train-alg"]'),
      ];
      const before = await places();
      expect(before[0]).toBeLessThan(before[1] as number);
      // The sentence stands between them, on neither.
      const box = async (of: string) => {
        const at = await page.locator(of).first().boundingBox();
        return { top: at?.y ?? -1, end: (at?.y ?? -1) + (at?.height ?? 0) };
      };
      const said = await box(
        '[data-part="train-case"] [data-part="train-recognise"]',
      );
      const word = await box('[data-part="train-case"] [data-know="new"]');
      expect(word.end).toBeLessThanOrEqual(said.top);
      expect(said.end).toBeLessThanOrEqual(before[1] as number);
      await rows.nth(1).click();
      await expect(rows.nth(1)).toHaveAttribute("aria-checked", "true");
      expect(await places()).toEqual(before);
    });
  });

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("a case marked in another slot is found from the list", async ({
    page,
  }) => {
    // Its own store: without a made one a reload keeps what was said.
    await page.goto("/?algorithms=1&lang=en&theme=dark#/train/f2l/learn");
    await expect(action(page, "part-go")).toHaveText("Learn F2L");
    await expect(part(page, "slot-choice")).toHaveCount(0);
    await page.locator("li[data-case-id] button").nth(7).click();
    await part(page, "pair-cards").locator('[data-slot="bl"]').click();
    await page
      .locator('[data-part="train-case"] [data-know="known"]')
      .last()
      .click();
    await action(page, "train-case-close").click();
    await expect(part(page, "slot-choice")).toBeVisible();
    await expect(action(page, "part-go")).toHaveText("Go on with F2L");
    // The list came along: it stands in that slot, the word on the case's own tile.
    await expect(page).toHaveURL(/#\/train\/f2l-back-left\/learn$/);
    const tile = page.locator("li[data-case-id]").nth(7);
    await expect(tile.locator('[data-know="known"]')).not.toHaveCount(0);
    await tile.locator("button").click();
    await expect(
      page
        .locator('[data-part="train-case"] [data-part="know-choice"]')
        .last()
        .locator('[data-know="known"]'),
    ).toHaveAttribute("aria-checked", "true");
    await page.goBack();
    await page.goBack();
    await expect(part(page, "practice")).toBeVisible();
  });

  test("a right try on a case's own page can be taken back, and the third one stays on the case", async ({
    page,
  }) => {
    const route = "#/train/f2l/learn/c/f2l-0121";
    await page.goto(at("empty", route));
    const undo = action(page, "answer-undo");
    await answer(page, true);
    await expect(undo).toHaveAttribute("aria-label", "Take back: It worked");
    await undo.click();
    // The answer of the same try is asked for again.
    await expect(action(page, "case-not-yet")).toBeVisible();
    await page.waitForTimeout(400);
    await action(page, "case-worked").click();
    for (let i = 0; i < 2; i++) await answer(page, true);
    await expect(action(page, "case-try")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${route.slice(1)}$`));
    await expect(undo).toBeVisible();
    // Taken back there too, and one Back from the case is the list.
    await undo.click();
    await page.waitForTimeout(400);
    await action(page, "case-worked").click();
    await expect(action(page, "case-try")).toBeVisible();
    await action(page, "train-case-close").click();
    await expect(page.locator("li[data-case-id]").first()).toBeVisible();
  });

  test("the answer of a pair from a scramble says how the cube is held", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/trainers/f2l/practice", "ru"));
    await expect(part(page, "train-scramble")).toHaveAttribute(
      "data-ready",
      "true",
      { timeout: 30_000 },
    );
    await page.locator('[data-part="tr-start-place"] button').tap();
    await page.touchscreen.tap(195, 300);
    const picture = part(page, "train-answer-picture").locator("svg");
    await expect(picture).toBeVisible();
    // Yellow is the middle of the top alone: no pair has it.
    await expect(picture.locator('[fill="var(--pz-D)"]')).toHaveCount(1);
  });
});

test.describe("on a phone's side", () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });

  test("from a scramble starts from a plate, as upright", async ({ page }) => {
    await page.goto(at("learn-ten", "#/trainers/f2l/practice", "ru"));
    await expect(part(page, "train-scramble")).toHaveAttribute(
      "data-ready",
      "true",
      { timeout: 30_000 },
    );
    const start = action(page, "tr-start");
    await expect(start).toHaveText("Старт");
    await expect(start).toBeInViewport({ ratio: 1 });
    await start.tap();
    await expect(part(page, "train-drill")).toHaveAttribute(
      "data-phase",
      "running",
    );
  });
});

test.describe("on a tablet's side", () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  test("the case pressed stays in sight in its list", async ({ page }) => {
    await page.goto(at("learn-ten", "#/train/f2l/learn", "ru"));
    const tile = page.locator("li[data-case-id] button").nth(23);
    await tile.tap();
    await expect(action(page, "case-try")).toBeVisible();
    await expect(tile).toBeInViewport({ ratio: 1 });
  });
});

test.describe("on a wide window", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the case turned to stands clear of the window's edge, and the two next steps on one line at the list's end", async ({
    page,
  }) => {
    await page.goto(at("learn-fast", "#/train/pll/learn"));
    const tiles = page.locator("li[data-case-id] button");
    await tiles.last().click();
    await expect(action(page, "case-try")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const bottom = (of: string) =>
      action(page, of).evaluate((el) =>
        Math.round(el.getBoundingClientRect().bottom),
      );
    await expect
      .poll(async () => (await bottom("case-try")) - (await bottom("part-go")))
      .toBe(0);
    await page.keyboard.press("ArrowLeft");
    const open = page.locator('li[data-case-id] button[aria-current="true"]');
    await expect
      .poll(async () => (await open.boundingBox())?.y ?? -1)
      .toBeGreaterThanOrEqual(16);
  });

  test("another case pressed in the middle of a try is the case from then on", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/train/pll/learn"));
    const tiles = page.locator("li[data-case-id] button");
    await tiles.nth(0).click();
    await action(page, "case-try").click();
    await expect(action(page, "case-show")).toBeVisible();
    await tiles.nth(1).click();
    await expect(tiles.nth(1)).toHaveAttribute("aria-current", "true");
    // Missed, it is shown again itself, not the case before it.
    await answer(page, false);
    await expect(action(page, "case-try")).toBeVisible();
    await expect(tiles.nth(1)).toHaveAttribute("aria-current", "true");
    await action(page, "case-try").click();
    await expect(action(page, "case-show")).toBeVisible();
    await page.goBack();
    await expect(action(page, "case-try")).toBeVisible();
    await expect(tiles.nth(1)).toHaveAttribute("aria-current", "true");
  });

  test("two quick presses in the middle of a try stay on the page, and a reload in one leaves one step back", async ({
    page,
  }) => {
    await page.goto("/?algorithms=1&lang=en&theme=dark#/trainers/learn");
    await page.locator('[data-solve-part="pll"]').click();
    const tiles = page.locator("li[data-case-id] button");
    await tiles.nth(0).click();
    await action(page, "case-try").click();
    await expect(action(page, "case-show")).toBeVisible();
    // Both before the browser has told of the step back.
    await page.evaluate(() => {
      const all = document.querySelectorAll<HTMLElement>(
        "li[data-case-id] button",
      );
      all[1]?.click();
      all[2]?.click();
    });
    await expect(tiles.nth(2)).toHaveAttribute("aria-current", "true");
    await expect(page).toHaveURL(/#\/train\/pll\/learn/);
    await action(page, "case-try").click();
    await expect(action(page, "case-show")).toBeVisible();
    await page.reload();
    await expect(action(page, "case-try")).toBeVisible();
    // One Back is one step: the case closes, or the page before it comes.
    await page.goBack();
    await expect(page).toHaveURL(/#\/trainers/);
  });

  test("Escape closes the sheet that marks many before the case beside it", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/train/pll/learn"));
    await page.locator("li[data-case-id] button").first().click();
    await action(page, "mark-open").click();
    await page.keyboard.press("Escape");
    await expect(part(page, "mark-sheet")).toHaveCount(0);
    await expect(action(page, "case-try")).toBeVisible();
  });

  test("a case left after a try is shown when it is opened again, and its answer is told once", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/train/pll/learn"));
    const tiles = page.locator("li[data-case-id] button");
    await tiles.nth(0).click();
    await answer(page, true);
    await expect(action(page, "case-show")).toBeVisible();
    await tiles.nth(1).click();
    await tiles.nth(0).click();
    await expect(action(page, "case-try")).toBeVisible();
    await answer(page, true);
    await page.keyboard.press("z");
    await page.waitForTimeout(400);
    await action(page, "case-not-yet").click();
    await expect(action(page, "case-try")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(tiles.nth(1)).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("ArrowLeft");
    await expect(tiles.nth(0)).toHaveAttribute("aria-current", "true");
    await expect(action(page, "case-try")).toBeVisible();
    await expect(action(page, "case-worked")).toHaveCount(0);
  });

  test("an answer taken back after a second miss stands beside the solved case, and nothing plays", async ({
    page,
  }) => {
    await page.goto(at("learn-fast", "#/train/pll/drill"));
    await answer(page, false);
    await answer(page, false);
    await action(page, "case-skip").click();
    await page.keyboard.press("z");
    await expect(action(page, "case-worked")).toBeVisible();
    await expect(
      page.locator('[data-part="case-stage"] [data-part="cube-3d"]'),
    ).toHaveCount(0);
  });

  test("Escape closes a case to its list also after a look at one's own algorithm, and after a reload", async ({
    page,
  }) => {
    for (const leave of ["own", "reload"]) {
      await page.goto(at("learn-ten", "#/train/pll/learn"));
      await page.locator("li[data-case-id] button").first().click();
      await expect(action(page, "case-try")).toBeVisible();
      if (leave === "own") {
        // Out of the field first, and then out of the case.
        await action(page, "own-alg").click();
        await page.keyboard.press("Escape");
        await expect(action(page, "own-alg")).not.toBeFocused();
      } else await page.reload();
      await expect(action(page, "case-try")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(action(page, "case-try")).toHaveCount(0);
      await expect(page, leave).toHaveURL(/#\/train\/pll\/learn$/);
    }
  });

  test("one's own algorithm taken away after a try leaves the list, and no line stands twice", async ({
    page,
  }) => {
    // An older build's page for it leads to the case, where its field is.
    await page.goto(at("empty", "#/train/paste/f2l/f2l-0210"));
    await expect(page).toHaveURL(/#\/train\/f2l\/learn\/c\/f2l-0210$/);
    const lit = page.locator('[data-action="train-alg"][aria-checked="true"]');
    const was = (await lit.getAttribute("data-value")) as string;
    await action(page, "own-alg").fill("y U F U' F'");
    await action(page, "own-alg-use").click();
    await expect(lit).not.toHaveAttribute("data-value", was);
    await expect(lit).toBeInViewport();
    // In use, it is not taken away by a press beside it: another one is chosen first.
    await expect(action(page, "train-own-remove")).toHaveCount(0);
    await page
      .locator(`[data-action="train-alg"][data-value="${was}"]`)
      .click();
    await expect(action(page, "train-own-remove")).toHaveCount(1);
    await action(page, "case-try").click();
    await page.keyboard.press("Escape");
    await expect(action(page, "case-try")).toBeVisible();
    await action(page, "train-own-remove").click();
    await expect(action(page, "train-own-remove")).toHaveCount(0);
    // The way back is in sight and has the keyboard, which the row took with it.
    const undo = action(page, "train-own-undo");
    await expect(undo).toBeFocused();
    const box = await undo.boundingBox();
    const next = await action(page, "case-try").boundingBox();
    expect((box?.y ?? 999) + (box?.height ?? 0)).toBeLessThanOrEqual(
      next?.y ?? 0,
    );
    const lines = await page
      .locator('[data-action="train-alg"]')
      .evaluateAll((all) => all.map((each) => each.textContent));
    expect(new Set(lines).size).toBe(lines.length);
    await expect(
      page.locator('[data-action="train-alg"][aria-checked="true"]'),
    ).toHaveCount(1);
    // Come back to later, the case hears Space as every case does.
    await page.keyboard.press("ArrowRight");
    await expect(undo).toHaveCount(0);
    await page.keyboard.press("ArrowLeft");
    await expect(undo).toBeVisible();
    await expect(undo).not.toBeFocused();
    await page.keyboard.press("Space");
    await expect(action(page, "case-try")).toHaveCount(0);
    await expect(action(page, "train-own-remove")).toHaveCount(0);
  });

  test("one's own algorithm is with its case when the page was closed while it was still being saved", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/train/f2l/learn/c/f2l-0210"));
    const first = (await page
      .locator('[data-action="train-alg"]')
      .first()
      .getAttribute("data-value")) as string;
    await action(page, "own-alg").fill("y U F U' F'");
    await expect(action(page, "own-alg-use")).toBeVisible();
    // Before it saves, Use loads what checks the line. On a slow network that comes
    // after the page has been closed; what the case's own page asks for comes at once.
    let asked = 0;
    let closed = false;
    let letGo = () => {};
    const arrived = new Promise<void>((done) => {
      letGo = done;
    });
    await page.route("**/assets/*.js", async (route) => {
      if (!closed) {
        asked++;
        await arrived;
      }
      await route.continue();
    });
    await action(page, "own-alg-use").click();
    await expect.poll(() => asked).toBeGreaterThan(0);
    closed = true;
    await page.keyboard.press("Escape");
    await expect(part(page, "train-case")).toHaveCount(0);
    await still(page);
    await page.locator('[data-case-id="f2l-0210"] button').click();
    letGo();
    // It is there and in use: the one the list began with is not.
    const lit = page.locator('[data-action="train-alg"][aria-checked="true"]');
    await expect(lit).toBeVisible();
    await expect(lit).not.toHaveAttribute("data-value", first);
    await page
      .locator(`[data-action="train-alg"][data-value="${first}"]`)
      .click();
    await expect(action(page, "train-own-remove")).toHaveCount(1);
  });

  test("Escape stops the clock of a try, as every key does", async ({
    page,
  }) => {
    await page.goto(at("learn-fast", "#/train/pll/learn"));
    await page.locator("li[data-case-id] button").first().click();
    await action(page, "case-try").click();
    await action(page, "case-start").click();
    await expect(action(page, "case-stop")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(action(page, "case-worked")).toBeVisible();
  });

  test("on another cross the words name the colours the picture has, in the set too", async ({
    page,
  }) => {
    await page.goto(
      "/?algorithms=1&lang=en&theme=dark#/train/f2l/learn/c/f2l-0121",
    );
    await action(page, "case-try").click();
    await expect(part(page, "try-hold")).toHaveText(
      "Yellow on top, green in front",
    );
    await action(page, "case-show").click();
    await action(page, "train-cross").click();
    await page.getByRole("option", { name: "Yellow" }).click();
    await action(page, "case-try").click();
    await expect(part(page, "try-hold")).toHaveText(/^White on top, /);
    const held = await part(page, "try-hold").textContent();
    await page.goto("/?algorithms=1&lang=en&theme=dark#/train/f2l/learn/i/put");
    await action(page, "case-try").click();
    await expect(part(page, "try-hold")).toHaveText(held ?? "");
  });

  test("a double click marks many cases and presses nothing after it", async ({
    page,
  }) => {
    for (const lang of ["en", "ru"]) {
      await page.goto(at("learn-ten", "#/train/pll/learn", lang));
      await action(page, "mark-open").click();
      await action(page, "mark-go").dblclick();
      await expect(action(page, "know-undo")).toBeVisible();
      await expect(page).toHaveURL(/#\/train\/pll\/learn$/);
    }
  });

  test("the field takes only what solves its case, and says so of the rest", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/train/pll/learn/c/pll-03210132"));
    const field = action(page, "own-alg");
    const use = action(page, "own-alg-use");
    const says = part(page, "own-alg-says");
    // Ja, on T's page.
    await field.fill("R U R' F' R U R' U' R' F R2 U' R' U'");
    await expect(says).toHaveText(/^This solves J[ab], not T\.$/);
    await expect(use).toHaveCount(0);
    await field.press("Enter");
    await expect(field).toHaveValue(/^R U R'/);
    // Every key that means something on the page is a letter here.
    await field.fill("");
    await page.keyboard.type("1 2 3 g z p t");
    await expect(field).toHaveValue("1 2 3 g z p t");
    await expect(says).not.toBeEmpty();
    await expect(action(page, "case-try")).toBeVisible();
    // One the list has already is chosen there, not kept a second time.
    const rows = action(page, "train-alg");
    const lit = page.locator('[data-action="train-alg"][aria-checked="true"]');
    const known = (await rows.nth(2).getAttribute("data-value")) as string;
    const before = await rows.count();
    await field.fill(known);
    await expect(use).toBeVisible();
    await expect(says).toBeEmpty();
    await field.press("Enter");
    await expect(lit).toHaveAttribute("data-value", known);
    await expect(rows).toHaveCount(before);
    await expect(field).toHaveValue("");
    // Another text: what was read of the first one is not left to be used.
    await field.fill(known);
    await expect(use).toBeVisible();
    await field.fill("R U R'");
    await expect(use).toHaveCount(0);
  });

  test("a slow case is still slow after another algorithm was tried on and given back", async ({
    page,
  }) => {
    await page.goto(at("learn-slow-3", "#/train/pll/learn"));
    await page.locator('[data-action="know-filter"][data-know="slow"]').click();
    const tile = page.locator("li[data-case-id]").first();
    const id = await tile.getAttribute("data-case-id");
    await tile.locator("button").click();
    const why = part(page, "case-why");
    await expect(why).toBeVisible();
    const said = await why.textContent();
    const rows = action(page, "train-alg");
    await rows.nth(1).click();
    await expect(rows.nth(1)).toHaveAttribute("aria-checked", "true");
    // Its own tries say nothing yet of the new one.
    await expect(why).toHaveCount(0);
    await rows.nth(0).click();
    await expect(why).toHaveText(said as string);
    // The same when the set was left in between and all of it is read again.
    const first = (await rows.nth(0).getAttribute("data-value")) as string;
    await rows.nth(1).click();
    await page.waitForTimeout(3200);
    const away = async () => {
      await page.evaluate(() => {
        location.hash = "#/train/oll/learn";
      });
      await expect(
        page.locator('[data-case-id^="oll-"]').first(),
      ).toBeVisible();
      await page.evaluate((to) => {
        location.hash = `#/train/pll/learn/c/${to}`;
      }, id);
      await expect(part(page, "train-case")).toBeVisible();
    };
    await away();
    await expect(rows.first()).not.toHaveAttribute("data-value", first);
    // The one they learnt it with has left the catalogue: it is still here to go back to.
    await expect(rows.nth(1)).toHaveAttribute("data-value", first);
    await expect(why).toHaveCount(0);
    await page
      .locator(`[data-action="train-alg"][data-value="${first}"]`)
      .click();
    await expect(why).toHaveText(said as string);
    await away();
    await expect(rows.first()).toHaveAttribute("data-value", first);
    await expect(why).toHaveText(said as string);
  });
});

test.describe("found by name", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true });

  test("a heading is said with its set and opens the page at it, and the cross is the cross", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/trainers/all", "ru"));
    const field = part(page, "everything-field");
    await field.fill("точка");
    const found = page.getByRole("link", { name: "OLL · Точка" });
    await expect(found).toBeVisible();
    await found.click();
    const heading = page.getByRole("heading", { name: "Точка", exact: true });
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200);
    await page.goto(at("empty", "#/trainers/all", "ru"));
    await field.fill("крест");
    await expect(
      page.locator('main[data-part="everything"] a[data-entry]').first(),
    ).toHaveAttribute("href", /cross/);
  });

  test("Check without an answer says so in sight, and Any slot says how to hold the cube", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/trainers/pair/practice", "ru"));
    const check = action(page, "tr-primary");
    await expect(check).toBeVisible();
    await check.click();
    const said = page.getByText("Сначала выберите место.");
    await expect(said).toBeInViewport({ ratio: 1 });
    const over = await said.boundingBox();
    const button = await check.boundingBox();
    expect((over?.y ?? 999) + (over?.height ?? 0)).toBeLessThan(button?.y ?? 0);
    await page.goto(at("empty", "#/trainers/f2l/practice/cases", "ru"));
    await expect(part(page, "f2l-hold")).toHaveText(
      "Жёлтый сверху, зелёный спереди",
    );
  });
});

test.describe("the end of a cross on a phone's side", () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });

  test("shows its heading and all five steps", async ({ page }) => {
    await page.goto(at("empty", "#/train/cross/drill", "ru"));
    for (let i = 0; i < 3; i++) await answer(page, true);
    await expect(page.locator('main[data-part="run"] h1')).toBeInViewport({
      ratio: 1,
    });
    const names = part(page, "steps").locator("span");
    await expect(names).toHaveCount(5);
    for (let i = 0; i < 5; i++)
      await expect(names.nth(i)).toBeInViewport({ ratio: 1 });
    const tops = await names.evaluateAll((all) =>
      all.map((each) => Math.round(each.getBoundingClientRect().top)),
    );
    expect(new Set(tops).size).toBe(1);
  });
});

test.describe("on the smallest phone", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true });

  test("the clock and the time stand whole over the buttons on a case's own page, in every slot", async ({
    page,
  }) => {
    for (const set of ["f2l", "f2l-back-left", "f2l-left"]) {
      await page.goto(at("empty", `#/train/${set}/learn`, "ru"));
      await part(page, "train-case-list").getByRole("button").nth(4).click();
      await answer(page, true);
      await expect(action(page, "case-start")).toBeVisible();
      await action(page, "case-start").click();
      const whole = async () => {
        const time = await part(page, "try-time").boundingBox();
        const foot = await part(page, "train-case-actions").boundingBox();
        return (foot?.y ?? 0) - ((time?.y ?? 999) + (time?.height ?? 0));
      };
      expect(await whole(), `${set} runs`).toBeGreaterThanOrEqual(0);
      await action(page, "case-stop").click();
      await expect(action(page, "case-worked")).toBeVisible();
      expect(await whole(), `${set} stopped`).toBeGreaterThanOrEqual(0);
      // The letters themselves: a stretched box touches its neighbour with a gap inside it.
      const gap = await part(page, "try-setup").evaluate((el) => {
        const [name, moves] = [...el.children].map((child) => {
          const text = document.createRange();
          text.selectNodeContents(child);
          return text.getBoundingClientRect();
        });
        return moves && name ? moves.top - name.bottom : 999;
      });
      expect(gap, `${set}: the moves stand under the name`).toBeLessThanOrEqual(
        16,
      );
    }
  });

  test("a try opens at its top, and what was marked at once is answered in sight", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/train/f2l-back-left/learn", "ru"));
    await part(page, "train-case-list").getByRole("button").nth(4).click();
    const room = part(page, "train-case-room");
    await room.evaluate((el) => el.scrollTo({ top: 400 }));
    await expect
      .poll(() => room.evaluate((el) => el.scrollTop))
      .toBeGreaterThan(50);
    await action(page, "case-try").click();
    await expect(action(page, "case-done")).toBeVisible();
    expect(await room.evaluate((el) => el.scrollTop)).toBe(0);
    await page.goto(at("empty", "#/train/f2l/learn", "ru"));
    await action(page, "mark-open").click();
    await action(page, "mark-go").click();
    const undo = action(page, "know-undo");
    await expect(undo).toBeVisible();
    const foot = await part(page, "part-foot").last().boundingBox();
    const box = await undo.boundingBox();
    expect((box?.y ?? 999) + (box?.height ?? 0)).toBeLessThanOrEqual(
      foot?.y ?? 0,
    );
  });
});

test("a beginner's list of algorithms has every line once, folded and open", async ({
  page,
}) => {
  await page.goto(at("empty", "#/train/f2l/learn/c/f2l-0121", "ru"));
  const rows = action(page, "train-alg");
  await expect(rows.first()).toBeVisible();
  const twice = () =>
    rows.evaluateAll((all) => {
      const lines = all.map(
        (row) => row.querySelector("[data-heard]")?.textContent ?? "",
      );
      return lines.filter((line, i) => lines.indexOf(line) !== i);
    });
  expect(await twice()).toEqual([]);
  const more = action(page, "train-alg-more");
  if (await more.isVisible()) await more.click();
  expect(await twice()).toEqual([]);
});

test.describe("beside its list", () => {
  test("a word looked for before gives way to the next one, and Back still finds it", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/trainers"));
    await expect(action(page, "practice-find")).toBeVisible();
    await page.keyboard.press("/");
    const field = part(page, "everything-field");
    await expect(field).toBeFocused();
    await page.keyboard.type("ua");
    await expect(page.locator("[data-case-id]").first()).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(part(page, "train-case")).toBeVisible();
    await page.keyboard.press("/");
    await expect(field).toBeFocused();
    await page.keyboard.type("jb");
    await expect(field).toHaveValue("jb");
    await page.keyboard.press("Enter");
    await expect(part(page, "train-case")).toBeVisible();
    await page.goBack();
    await expect(field).toHaveValue("jb");
  });

  test("Enter pressed before the cases are read opens the first once they are", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/trainers"));
    await expect(action(page, "practice-find")).toBeVisible();
    await holdStorage(page);
    await page.keyboard.press("/");
    await expect(part(page, "everything-field")).toBeFocused();
    await page.keyboard.type("jb");
    await page.keyboard.press("Enter");
    await answerStorage(page);
    await expect(part(page, "train-case")).toHaveAttribute(
      "data-case-id",
      /^pll-/,
    );
  });

  for (const [width, height] of [
    [1180, 820],
    [1440, 900],
  ] as const)
    test(`the way back stays in sight over a long list at ${width}×${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(at("learn-ten", "#/train/f2l/learn", "ru"));
      const tiles = part(page, "train-case-list").getByRole("button");
      await expect(tiles.nth(11)).toBeVisible();
      const back = action(page, "train-close");
      for (const nth of [11, 5, 40]) {
        await tiles.nth(nth).click();
        await expect(tiles.nth(nth)).toHaveAttribute("aria-current", "true");
        await expect(back).toBeInViewport({ ratio: 1 });
        await expect(tiles.nth(nth)).toBeInViewport({ ratio: 1 });
        // The tile pressed is not under the line the way back stands on.
        await expect
          .poll(async () => {
            const line = await part(page, "part-way").boundingBox();
            const tile = await tiles.nth(nth).boundingBox();
            return (tile?.y ?? 0) - ((line?.y ?? 0) + (line?.height ?? 0));
          })
          .toBeGreaterThanOrEqual(0);
      }
      await action(page, "case-try").click();
      await expect(action(page, "case-done")).toBeVisible();
      await expect(back).toBeInViewport({ ratio: 1 });
    });

  test("a 2×2 case has one frame in its list, is headed with its puzzle and ends on a solved cube", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/train/two-oll/learn"));
    await expect(page.locator("h1")).toHaveText("2×2 OLL");
    await page.goto(at("learn-ten", "#/train/two-cll/learn"));
    const tile = part(page, "train-case-list")
      .getByRole("button", { name: "T 2" })
      .first();
    await tile.click();
    await expect(tile).toHaveAttribute("aria-current", "true");
    await expect(tile.locator("svg")).toHaveCSS("outline-style", "none");
    await action(page, "case-try").click();
    await action(page, "case-done").click();
    await expect(action(page, "case-worked")).toBeVisible();
    const letters = await part(page, "case-stage")
      .locator("[data-letter]")
      .evaluateAll((all) =>
        all.map((each) => each.getAttribute("data-letter")),
      );
    expect(letters.slice(0, 4)).toEqual(["U", "U", "U", "U"]);
    // Each side's two stickers are drawn apart: the first of every side, then the second.
    expect(letters.slice(4, 8)).toEqual(letters.slice(8, 12));
  });

  test("Forward goes into the try that Back left", async ({ page }) => {
    await page.goto(at("learn-ten", "#/train/oll/learn"));
    await part(page, "train-case-list").getByRole("button").nth(3).click();
    await action(page, "case-try").click();
    await expect(action(page, "case-done")).toBeVisible();
    await page.goBack();
    await expect(action(page, "case-try")).toBeVisible();
    await page.goForward();
    await expect(action(page, "case-done")).toBeVisible();
    await page.goBack();
    await expect(action(page, "case-try")).toBeVisible();
    await expect(action(page, "train-close")).toHaveText("Practice");
  });

  test("the second press of a double click on Start does not stop the clock", async ({
    page,
  }) => {
    await page.goto(at("learn-fast", "#/train/pll/learn"));
    await part(page, "train-case-list").getByRole("button").first().click();
    await action(page, "case-try").click();
    await action(page, "case-start").dblclick();
    await page.waitForTimeout(500);
    const stop = action(page, "case-stop");
    await expect(stop).toBeVisible();
    await stop.click();
    await expect(action(page, "case-worked")).toBeVisible();
    await expect(part(page, "try-time")).not.toHaveText(/^0\.0/);
  });

  test("the older cross exercises answer in the order Practice does: no at the left, yes at the right", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/train/cross/learn"));
    await part(page, "steps").getByRole("link").last().click();
    const next = action(page, "tr-primary");
    for (const phase of ["inspect", "execute", "answer"]) {
      await next.click();
      await expect(page.locator(`[data-phase="${phase}"]`)).toBeVisible();
    }
    const no = await action(page, "tr-not-solved").boundingBox();
    const yes = await action(page, "tr-solved").boundingBox();
    expect((no?.x ?? 0) + (no?.width ?? 0)).toBeLessThanOrEqual(yes?.x ?? 0);
    // The button pressed on the way here is the yes now, not whatever took its place.
    await expect(action(page, "tr-solved")).toBeFocused();
  });
});

test("a list left open overnight counts the new day's tries from its first", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(at("learn-ten", "#/train/pll/learn"));
  const ub = part(page, "train-case-list").getByRole("button").nth(2);
  await ub.click();
  for (let i = 0; i < 3; i++) await answer(page, true);
  await action(page, "case-try").click();
  await expect(part(page, "try-right")).toHaveText("Enough for today");
  await page.goBack();
  await expect(action(page, "case-try")).toBeVisible();
  await page.goBack();
  // Only the date moves: the clock that times presses is the browser's own.
  await page.evaluate(() => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + 26 * 60 * 60 * 1000;
  });
  await ub.click();
  await action(page, "case-try").click();
  await expect(part(page, "try-right")).not.toHaveText("Enough for today");
});

test("a try asked for before the last one has gone from the history is not lost", async ({
  page,
}) => {
  // A step back arrives later than it is asked for: here by more than a press takes.
  await page.addInitScript(() => {
    const back = history.back.bind(history);
    history.back = () => {
      setTimeout(back, 1500);
    };
  });
  await page.goto(at("learn-ten", "#/train/pll/learn"));
  await part(page, "train-case-list").getByRole("button").nth(2).click();
  await action(page, "case-try").click();
  await action(page, "case-show").click();
  await action(page, "case-try").click();
  await expect(part(page, "try")).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(part(page, "try")).toBeVisible();
  // And Back from it is still one step, to the case.
  await page.goBack();
  await expect(action(page, "case-try")).toBeVisible();
  await expect(part(page, "try")).toHaveCount(0);
});

test.describe("under a quick finger", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("Show me, another algorithm and Try it are three presses, however fast", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/train/pll/learn/c/pll-01321230"));
    await action(page, "case-try").tap();
    await expect(part(page, "try")).toBeVisible();
    // Pressed by the page itself, so that no wait of the check comes between them.
    await page.evaluate(async () => {
      const frame = () =>
        new Promise((done) => requestAnimationFrame(() => done(null)));
      const tap = (at: string) => {
        const el = [...document.querySelectorAll(at)].find(
          (each) => !each.closest("[inert]"),
        );
        const of = { bubbles: true, cancelable: true, pointerType: "touch" };
        el?.dispatchEvent(new PointerEvent("pointerdown", of));
        el?.dispatchEvent(new PointerEvent("pointerup", of));
        el?.dispatchEvent(new PointerEvent("click", { ...of, detail: 1 }));
      };
      tap('[data-action="case-show"]');
      await frame();
      await frame();
      tap('[data-action="train-alg"][aria-checked="false"]');
      await frame();
      await frame();
      tap('[data-action="case-try"]');
    });
    await page.waitForTimeout(500);
    await expect(part(page, "try")).toBeVisible();
  });
});

test("all lines of an own algorithm fit before and after Use takes its place", async ({
  page,
}) => {
  const field = action(page, "own-alg");
  const use = action(page, "own-alg-use");
  const moves = "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'";
  const clipped = () =>
    field.evaluate((el) => el.scrollHeight - el.clientHeight);
  for (const lang of ["en", "ru"]) {
    await page.setViewportSize({ width: 375, height: 844 });
    await page.goto(at("learn-fast", "#/train/pll/learn/c/pll-03210321", lang));
    await field.fill(moves);
    expect(await clipped()).toBeLessThanOrEqual(1);
    await expect(use).toBeVisible();
    expect(await clipped()).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 320, height: 568 });
    await expect.poll(clipped).toBeLessThanOrEqual(1);
  }
});

test("the empty field and Use stay above the keyboard as the viewport shrinks", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto(at("learn-fast", "#/train/pll/learn/c/pll-03210321"));
  const field = action(page, "own-alg");
  await field.click();
  await page.setViewportSize({ width: 375, height: 508 });
  const visible = async () => {
    await expect(field).toBeFocused();
    await expect(part(page, "own-alg-field")).toBeInViewport({ ratio: 1 });
    await expect
      .poll(async () => {
        const box = await part(page, "own-alg-field").boundingBox();
        const next = await action(page, "case-try").boundingBox();
        return box && next ? next.y - box.y - box.height : -1;
      })
      .toBeGreaterThanOrEqual(0);
  };
  await visible();
  await field.fill("R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'");
  await expect(action(page, "own-alg-use")).toBeVisible();
  await visible();
  // The next line can wrap after the window resize has already been heard.
  for (const width of [430, 386, 320]) {
    await page.setViewportSize({ width, height: 508 });
    await visible();
  }
});
