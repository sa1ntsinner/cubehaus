import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * The beginner's walk through Practice and the fast solver's way in (DESIGN.md section
 * 14c), each check one thing that once stood in somebody's way: a miss that took the case
 * away, a button that led out of the part, a filter that rewrote everything.
 */
const at = (state: string, hash = "", language = "en") =>
  `/?state=${state}&algorithms=1&lang=${language}&theme=dark${hash}`;
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const action = (page: Page, name: string) =>
  page.locator(`[data-action="${name}"]`);
const go = (page: Page) =>
  page.locator('[data-part="part-foot"] > [data-weight="primary"]');
const caseNow = (page: Page) =>
  page.locator("main [data-case-now]").getAttribute("data-case-now");

/** One try of the case on the screen, with the clock or without it, and the answer. */
async function answer(page: Page, worked: boolean) {
  await expect(
    action(page, "case-try")
      .or(action(page, "case-start"))
      .or(action(page, "case-done")),
  ).toBeVisible();
  if (await action(page, "case-try").isVisible())
    await action(page, "case-try").click();
  const plain = action(page, "case-done");
  await expect(plain.or(action(page, "case-start"))).toBeVisible();
  if (await plain.isVisible()) await plain.click();
  else {
    await action(page, "case-start").click();
    await page.waitForTimeout(120);
    await action(page, "case-stop").click();
  }
  await page.waitForTimeout(400);
  await action(page, worked ? "case-worked" : "case-not-yet").click();
}
async function toTheEnd(page: Page) {
  for (let n = 0; n < 40; n++) {
    await expect(
      action(page, "case-try")
        .or(action(page, "case-start"))
        .or(action(page, "case-done"))
        .or(action(page, "run-on")),
    ).toBeVisible();
    if (await action(page, "run-on").isVisible()) return;
    await answer(page, true);
  }
  throw new Error("The set did not end by itself");
}

test.describe("the beginner, on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  for (const [what, route] of [
    ["an idea of F2L", "#/train/f2l/learn/i/put"],
    ["a set of OLL", "#/train/oll/drill"],
    ["a step of the cross", "#/train/cross/drill/cross-3"],
  ] as const)
    test(`a miss in ${what} shows the same case again, plays it, and asks for it again; nothing new comes of failing`, async ({
      page,
    }) => {
      await page.goto(at("learn-pairs", route));
      await expect(page.locator("main [data-case-now]")).toBeVisible();
      const first = await caseNow(page);
      for (let miss = 0; miss < 6; miss++) {
        await answer(page, false);
        expect(await caseNow(page)).toBe(first);
        // It is shown, not asked: the moves are there and they are being made.
        await expect(part(page, "play-moves")).toBeVisible();
        await expect(part(page, "case-stage")).toHaveAttribute(
          "data-made",
          /[1-9]/,
        );
        await expect(action(page, "case-try")).toHaveText("Again");
      }
      await answer(page, true);
    });

  test("a lesson left half done goes on where it was left", async ({
    page,
  }) => {
    const filled = () =>
      part(page, "run-progress")
        .locator("b")
        .evaluateAll((bars) =>
          bars.map((bar) => getComputedStyle(bar).scale.split(" ")[0]),
        );
    // An idea of F2L: two of its four cases, then the page is left and opened again.
    await page.goto(at("empty", "#/train/f2l/learn"));
    await page.locator('[data-action="part-go"]').click();
    await expect(page.locator('main[data-idea="put"] h1')).toHaveCount(1);
    const first = await caseNow(page);
    await answer(page, true);
    await answer(page, true);
    const third = await caseNow(page);
    await action(page, "run-close").click();
    await expect(action(page, "part-go")).toHaveText("Go on with F2L");
    await action(page, "part-go").click();
    await expect(page.locator('main[data-idea="put"]')).toBeVisible();
    expect(await caseNow(page)).toBe(third);
    await expect.poll(filled).toEqual(["1", "1", "0", "0"]);
    // Missed and left: it is still shown before it is asked for again.
    await answer(page, false);
    await action(page, "run-close").click();
    await action(page, "part-go").click();
    await expect(action(page, "case-try")).toHaveText("Again");
    expect(await caseNow(page)).toBe(third);
    await toTheEnd(page);
    await action(page, "run-close").click();
    // Over: opened again it is the whole of it, from its first case.
    await page.locator('[data-part="ideas"] a[data-idea="put"]').click();
    await expect(page.locator('main[data-idea="put"]')).toBeVisible();
    expect(await caseNow(page)).toBe(first);
    await expect.poll(filled).toEqual(["0", "0", "0", "0"]);

    // The next idea begun, and then all of F2L told to be known: the button lets it be.
    await action(page, "run-close").click();
    await action(page, "part-go").click();
    await expect(page.locator('main[data-idea="join"]')).toBeVisible();
    await answer(page, true);
    await action(page, "run-close").click();
    await action(page, "mark-open").click();
    await action(page, "mark-go").click();
    await action(page, "part-go").click();
    // Nothing of F2L is left to learn: the button is its drill.
    await expect(page.locator('main[data-trainers="f2l"]')).toBeVisible();

    // A step of the cross, and the page loaded anew in the middle of it.
    await page.goto(at("empty", "#/train/cross/drill/cross-3"));
    await answer(page, true);
    const second = await caseNow(page);
    await page.reload();
    await expect(page.locator("main [data-case-now]")).toBeVisible();
    await expect.poll(filled).toEqual(["1", "0", "0"]);
    expect(await caseNow(page)).toBe(second);
  });

  test("after a miss the words say how to get the cube back before the set-up", async ({
    page,
  }) => {
    await page.goto(at("learn-pairs", "#/train/f2l/learn/i/put", "ru"));
    await action(page, "case-try").click();
    await expect(part(page, "try-setup").locator("h2")).toHaveText(
      "Сделайте эти ходы на собранном кубе",
    );
    await expect(part(page, "try-hold")).toHaveText(
      "Жёлтый сверху, зелёный спереди",
    );
    await answer(page, false);
    await action(page, "case-try").click();
    await expect(part(page, "try-setup").locator("h2")).toHaveText(
      "Соберите первые два слоя, как умеете, и сделайте эти ходы",
    );
    // Right this time, and the top is still mixed: a solved cube is not asked for.
    await answer(page, true);
    await action(page, "case-try").click();
    await expect(part(page, "try-setup").locator("h2")).toHaveText(
      "Первые два слоя собраны? Сделайте эти ходы",
    );
  });

  test("the button stays in the part she chose until it is done, and says where it leads", async ({
    page,
  }) => {
    // Three lessons and a set, answered one by one at a hand's pace.
    test.setTimeout(90_000);
    // F2L picked by hand on day one: she makes a cross already.
    await page.goto(at("empty", "#/trainers/learn"));
    await page.locator('[data-solve-part="f2l"]').click();
    await expect(go(page)).toHaveText("Learn F2L");
    await go(page).click();
    for (const idea of ["put", "join", "out"]) {
      await expect(page.locator(`main[data-idea="${idea}"]`)).toBeVisible();
      await toTheEnd(page);
      await expect(action(page, "run-on")).toHaveText("Go on with F2L");
      await action(page, "run-on").click();
    }
    // The ideas are met: F2L goes on with its own cases, not with OLL.
    const run = page.locator('main[data-part="run"]');
    await expect(run).toHaveAttribute("data-set", "f2l");
    await expect(page).toHaveURL(/#\/train\/f2l\//);
    // The last idea's end stands until the set is there: its button is not the set's.
    await expect(run).not.toHaveAttribute("data-idea", /./);
    await expect(action(page, "run-on")).toHaveCount(0);
    await toTheEnd(page);
    await expect(action(page, "run-on")).toHaveText("Go on with F2L");
    await page.goto(at("empty", "#/trainers/learn"));
  });

  test("the button at a set's end keeps a press made the moment it shows", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/train/f2l/learn/i/put"));
    await expect(page.locator('main[data-idea="put"]')).toBeVisible();
    await page.evaluate(() => {
      const press = () => {
        const button = document.querySelector<HTMLElement>(
          '[data-action="run-on"]',
        );
        if (!button) return;
        seen.disconnect();
        button.click();
      };
      const seen = new MutationObserver(press);
      seen.observe(document.body, { childList: true, subtree: true });
    });
    for (let n = 0; n < 40; n++) {
      await answer(page, true);
      const left = page.locator('main[data-idea="join"]');
      await expect(
        left
          .or(action(page, "case-try"))
          .or(action(page, "case-start"))
          .first(),
      ).toBeVisible();
      if (await left.isVisible()) return;
    }
    throw new Error("The set did not end by itself");
  });

  test("the button goes on with the part in hand, and the cross under it is not asked for", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/trainers/learn"));
    await page.locator('[data-solve-part="f2l"]').click();
    await action(page, "part-go").click();
    await toTheEnd(page);
    await action(page, "run-close").click();
    await action(page, "train-close").click();
    await expect(go(page)).toHaveText("Go on with F2L");
    await go(page).click();
    await expect(page.locator('main[data-idea="join"]')).toBeVisible();
  });

  test("a new case is one algorithm, whole, large and inside the column", async ({
    page,
  }) => {
    for (const [width, height] of [
      [390, 844],
      [320, 568],
      [1440, 900],
    ] as const)
      for (const route of [
        "#/train/oll/drill",
        "#/train/pll/drill",
        "#/train/coll/drill",
      ]) {
        await page.setViewportSize({ width, height });
        await page.goto(at("learn-ten", route));
        await expect(
          action(page, "case-try").or(action(page, "case-start")),
        ).toBeVisible();
        if (await action(page, "case-start").isVisible())
          await action(page, "case-show").click();
        const at_ = `${route} at ${width}`;
        await expect(part(page, "play-plate"), at_).toHaveCount(1);
        await expect(part(page, "train-table"), at_).toHaveCount(0);
        // The screen may still be sliding in.
        const wrong = () =>
          page.evaluate(() => {
            const box = (each: Element) => each.getBoundingClientRect();
            const plate = document.querySelector('[data-part="play-plate"]');
            const moves = [
              ...document.querySelectorAll('[data-part="play-move"]'),
            ];
            if (!plate || moves.length === 0) return ["no moves"];
            const out: string[] = [];
            const frame = box(plate);
            for (const [i, move] of moves.entries()) {
              const here = box(move);
              if (Number.parseFloat(getComputedStyle(move).fontSize) < 18)
                out.push(`small ${move.textContent}`);
              if (
                here.left < frame.left ||
                here.right > frame.right + 1 ||
                here.top < frame.top - 1 ||
                here.bottom > frame.bottom + 1
              )
                out.push(`outside ${move.textContent}`);
              for (const other of moves.slice(i + 1)) {
                const there = box(other);
                if (
                  here.left < there.right - 1 &&
                  there.left < here.right - 1 &&
                  here.top < there.bottom - 1 &&
                  there.top < here.bottom - 1
                )
                  out.push(`${move.textContent} over ${other.textContent}`);
              }
            }
            if (frame.left < 0 || frame.right > innerWidth) out.push("frame");
            // The owner's banned shape: nothing drawn is a large black triangle.
            for (const each of document.querySelectorAll(
              "main polygon, main path, main svg",
            )) {
              const { width, height } = box(each);
              if (
                each.tagName === "svg" &&
                !each.closest(
                  "button, a, [data-part='case-stage'], [data-part='lesson-cases'], p, h1",
                ) &&
                width > 20 &&
                height > 8
              )
                out.push(`loose drawing ${width}x${height}`);
            }
            return out;
          });
        await expect.poll(wrong, { message: at_ }).toEqual([]);
      }
  });

  test("the words over the cases are a filter: they show, and change nothing", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/train/f2l/learn"));
    const tiles = page.locator(
      '[data-part="train-case-list"] button[data-know]',
    );
    const count = (know: string) =>
      page
        .locator(`[data-part="train-case-list"] button[data-know="${know}"]`)
        .count();
    await expect(tiles).toHaveCount(41);
    const before = [await count("new"), await count("learning")];
    const known = 41 - (before[0] ?? 0) - (before[1] ?? 0);
    expect(known).toBeGreaterThan(0);
    const filter = part(page, "know-filter");
    await filter.locator('[data-know="learning"]').click();
    await expect(tiles).toHaveCount(before[1] ?? 0);
    await expect(action(page, "know-undo")).toHaveCount(0);
    // Only what is being learnt, and the button runs only that.
    await expect(go(page)).toHaveText("Practise what I am learning");
    await go(page).click();
    await expect(page.locator("main [data-case-now]")).toBeVisible();
    await page.goBack();
    await filter.locator('[data-know="all"]').click();
    await expect(tiles).toHaveCount(41);
    expect([await count("new"), await count("learning")]).toEqual(before);
  });

  test("a whole part is marked from its foot, by a button that says how many, and Undo stays", async ({
    page,
  }) => {
    await page.clock.install();
    await page.goto(at("learn-pairs", "#/train/oll/learn"));
    const known = page.locator(
      '[data-part="train-case-list"] button[data-know="known"]',
    );
    await action(page, "mark-open").click();
    const sheet = part(page, "mark-sheet");
    await sheet.getByRole("radio", { name: "Known" }).click();
    await expect(action(page, "mark-go")).toHaveText("Mark 57 cases");
    await sheet.getByRole("radio", { name: "First ten" }).click();
    await expect(action(page, "mark-go")).toHaveText("Mark 10 cases");
    await action(page, "mark-go").click();
    await expect(known).toHaveCount(10);
    await expect(action(page, "know-undo")).toBeVisible();
    // Longer than any notice stands, in steps: a timer set on the way comes due as well.
    for (let second = 0; second < 10; second++) await page.clock.runFor(1000);
    await action(page, "know-undo").click();
    await expect(known).toHaveCount(0);
  });

  test("the Undo of a marked part is there after leaving the page, until something else is marked", async ({
    page,
  }) => {
    const known = page.locator(
      '[data-part="train-case-list"] button[data-know="known"]',
    );
    const markAll = async () => {
      await action(page, "mark-open").click();
      await part(page, "mark-sheet")
        .getByRole("radio", { name: "Known" })
        .click();
      await action(page, "mark-go").click();
    };
    const leave = async (to: string) => {
      await action(page, "train-close").click();
      await expect(part(page, "practice")).toBeVisible();
      await page.locator(`[data-solve-part="${to}"]`).click();
    };
    await page.goto(at("learn-pairs", "#/trainers/learn"));
    await page.locator('[data-solve-part="f2l"]').click();
    await markAll();
    await expect(known).toHaveCount(41);
    await leave("f2l");
    await expect(known).toHaveCount(41);
    await action(page, "know-undo").click();
    await expect(known).toHaveCount(0);
    await expect(action(page, "mark-open")).toBeVisible();
    // It is undone in what is kept too.
    await leave("f2l");
    await expect(action(page, "mark-open")).toBeVisible();
    await expect(known).toHaveCount(0);
    // Another part marked: the first one's Undo has had its time.
    await markAll();
    await leave("pll");
    await markAll();
    await expect(action(page, "know-undo")).toBeVisible();
    await leave("f2l");
    await expect(known).toHaveCount(41);
    await expect(action(page, "know-undo")).toHaveCount(0);
  });

  test("Practice opens on the learning, whatever a person's results are and whatever an older build kept", async ({
    page,
  }) => {
    const chosen = page.locator('[role="tab"][aria-selected="true"]');
    for (const state of ["empty", "learn-pairs", "learn-ten", "learn-fast"]) {
      await page.goto(at(state, "#/trainers"));
      await expect(chosen).toHaveText("Learn");
      await expect(go(page)).toBeVisible();
      await page.evaluate(() =>
        localStorage.setItem("cubehaus.practice.section", "mistakes"),
      );
    }
    // The first screens there are no more lead to the one there is.
    for (const old of ["worst", "mistakes", "review"]) {
      await page.goto(at("learn-ten", `#/trainers/${old}`));
      await expect(page).toHaveURL(/#\/trainers$/);
      await expect(chosen).toHaveText("Learn");
    }
  });

  test("OLL and PLL begin with what they are, on a case that is easy to turn", async ({
    page,
  }) => {
    for (const [set, says, first] of [
      ["oll", "OLL makes the whole top one colour", "OLL 45"],
      ["pll", "PLL puts them there", "T"],
    ] as const) {
      await page.goto(at("learn-pairs", `#/train/${set}/drill`));
      await expect(part(page, "lesson").locator("h1")).toContainText(says);
      await expect(part(page, "play-moves")).toBeVisible();
      await action(page, "run-all").click();
      await expect(
        page.locator('[data-part="train-case-list"] button[data-know]').first(),
      ).toHaveAttribute("aria-label", new RegExp(`^${first},`));
    }
  });

  test("the letter being turned is lit, and a press on a letter plays up to it", async ({
    page,
  }) => {
    await page.goto(at("learn-pairs", "#/train/f2l/learn/i/put"));
    const letters = part(page, "play-move");
    await action(page, "case-play").click();
    await expect(letters.nth(1)).toHaveAttribute("data-now", "");
    await expect(part(page, "play-moves").locator("[data-now]")).toHaveCount(1);
    await expect(part(page, "case-stage")).not.toHaveAttribute(
      "data-made",
      /.*/,
    );
    await letters.nth(2).click();
    await expect(part(page, "case-stage")).toHaveAttribute("data-made", "3");
    // It stands there until she goes on.
    await page.waitForTimeout(2500);
    await expect(part(page, "case-stage")).toHaveAttribute("data-made", "3");
    await letters.nth(0).click();
    await expect(part(page, "case-stage")).toHaveAttribute("data-made", "1");
  });

  test("no clock on the first try; with the clock, the set-up is out of the way", async ({
    page,
  }) => {
    await page.goto(at("learn-pairs", "#/train/f2l/learn/i/put"));
    await action(page, "case-try").click();
    await expect(action(page, "case-done")).toHaveText("Done");
    await expect(action(page, "case-show")).toBeEnabled();
    await expect(part(page, "try-time")).toHaveCount(0);
    await page.goto(at("learn-fast", "#/train/pll/drill"));
    await expect(action(page, "train-setup")).toBeVisible();
    await action(page, "case-start").click();
    await expect(action(page, "case-stop")).toBeVisible();
    await expect(action(page, "train-setup")).toBeHidden();
    // Nothing greyed out stands beside it.
    await expect(
      page.locator('[data-part="part-foot"] button:disabled:visible'),
    ).toHaveCount(0);
  });

  test("a wrong answer can be taken back on the next screen", async ({
    page,
  }) => {
    await page.goto(at("learn-pairs", "#/train/f2l/learn/i/put"));
    const first = await caseNow(page);
    await answer(page, true);
    await expect(page.locator("main [data-case-now]")).not.toHaveAttribute(
      "data-case-now",
      first as string,
    );
    await action(page, "answer-undo").click();
    expect(await caseNow(page)).toBe(first);
    await action(page, "case-not-yet").click();
    await expect(action(page, "case-try")).toHaveText("Again");
    expect(await caseNow(page)).toBe(first);
  });

  test("an idea is Known when its cases are, and every case of it is shown before it is asked", async ({
    page,
  }) => {
    await page.goto(at("learn-pairs", "#/train/f2l/learn/i/put"));
    const seen: string[] = [];
    for (let n = 0; n < 4; n++) {
      // Shown first: its moves, without a turn of the whole cube.
      await expect(action(page, "case-try")).toBeVisible();
      seen.push(
        (await part(page, "play-move").allTextContents()).join(" ").trim(),
      );
      await answer(page, true);
    }
    expect(seen).toContain("U' F' U F");
    expect(seen).toContain("F' U' F");
    await expect(
      part(page, "ideas").locator('a[data-idea="put"]'),
    ).toHaveAttribute("data-know", "learning");
  });

  test("how long the set is stands over it, and grows with each answer", async ({
    page,
  }) => {
    await page.goto(at("learn-pairs", "#/train/f2l/learn/i/put"));
    const bar = page.getByRole("progressbar");
    await expect(bar).toHaveAttribute("aria-valuemax", "4");
    await expect(bar).toHaveAttribute("aria-valuenow", "0");
    await answer(page, true);
    await expect(bar).toHaveAttribute("aria-valuenow", "1");
  });

  test("Back from a try goes to the case it was started on", async ({
    page,
  }) => {
    await page.goto(at("learn-pairs", "#/train/pll/learn"));
    await page
      .locator('[data-part="train-case-list"] li button')
      .first()
      .click();
    await action(page, "case-try").click();
    await expect(
      page.locator('[data-part="train-case"][data-act="try"]'),
    ).toBeVisible();
    await action(page, "train-case-close").click();
    await expect(
      page.locator('[data-part="train-case"][data-act="see"]'),
    ).toBeVisible();
    await action(page, "train-case-close").click();
    await expect(part(page, "train-case")).toHaveCount(0);
  });

  test("a fast solver's case has its set-up, PLL its arrows, and nothing is covered by the button", async ({
    page,
  }) => {
    const page_ = part(page, "train-case");
    const setup = page_.locator('[data-action="train-setup"]');
    await page.goto(at("learn-fast", "#/train/pll/learn/c/pll-03210132"));
    await expect(setup).toHaveAttribute("data-value", /\S/);
    // Who learns is told it by the try, where it is said what the moves are for.
    await page.goto(at("learn-pairs", "#/train/pll/learn/c/pll-03210132"));
    await expect(
      page_.locator('[data-action="train-alg"]').first(),
    ).toBeVisible();
    await expect(setup).toHaveCount(0);
    await expect(
      page_.locator('[data-part="case-stage"] [data-part="swap"]'),
    ).not.toHaveCount(0);
    await page.goto(at("learn-ten", "#/train/f2l/learn"));
    await page
      .locator('[data-part="train-case-list"] li button')
      .first()
      .click();
    const covered = await page.evaluate(() => {
      const room = document.querySelector('[data-part="train-case-room"]');
      room?.scrollTo({ top: room.scrollHeight });
      const foot = document
        .querySelector('[data-part="train-case-actions"]')
        ?.getBoundingClientRect();
      const last = [
        ...document.querySelectorAll('[data-part="train-pair-foot"] button'),
      ].map((each) => each.getBoundingClientRect().bottom);
      return Math.max(...last) - (foot?.top ?? 0);
    });
    expect(covered).toBeLessThanOrEqual(0);
  });

  test("the Russian says it as a cuber does", async ({ page }) => {
    const stiff =
      /Поставьте случай|дальше|PLL левая|Вернуть|Всё отмечено|закрыв глаза|2-look|угол смотрит (влево|вправо|вперёд|назад)|как есть/i;
    for (const [state, route] of [
      ["learn-ten", "#/trainers/learn"],
      ["learn-ten", "#/trainers/exercises"],
      ["learn-ten", "#/train/cross/learn"],
      ["learn-ten", "#/train/f2l/learn"],
      ["learn-ten", "#/train/oll/learn"],
      ["learn-ten", "#/train/oll/drill"],
      ["learn-ten", "#/train/pll/learn"],
      ["learn-ten", "#/train/f2l/learn/i/put"],
      ["learn-ten", "#/train/cross/drill/cross-3"],
      ["learn-ten", "#/train/oh-pll/learn"],
    ] as const) {
      await page.goto(at(state, route, "ru"));
      await expect(
        page.locator("main[data-look] :is(h1, h2)").first(),
      ).toBeVisible();
      await expect(page.locator("main svg:visible").first()).toBeVisible();
      expect(
        await page.locator("main[data-look]").innerText(),
        route,
      ).not.toMatch(stiff);
    }
  });

  test("every way into Practice comes in with something on it", async ({
    page,
  }) => {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "standalone", { value: true }),
    );
    await page.goto(at("learn-ten"));
    await expect(action(page, "trainers")).toBeVisible();
    for (const route of [
      "#/trainers",
      "#/train/f2l/learn",
      "#/train/f2l/drill",
      "#/train/cross/learn",
      "#/train/cross/drill",
      "#/train/oll/learn",
      "#/train/pll/drill",
      "#/trainers/all",
      "#/trainers/all/pll",
    ]) {
      const came = await page.evaluate(async (hash) => {
        const seen = { moving: 0, empty: 0 };
        location.hash = hash;
        const start = performance.now();
        while (performance.now() - start < 1300) {
          await new Promise(requestAnimationFrame);
          const over = document.querySelector('[data-part="screen-layer"]');
          const left = over?.getBoundingClientRect().left ?? 0;
          if (!over || left < 1 || left > innerWidth - 1) continue;
          seen.moving++;
          const body = [
            ...over.querySelectorAll(
              'main :is(p, h2, svg, canvas, input, [role="tab"])',
            ),
          ];
          if (!body.some((each) => !each.closest("header"))) seen.empty++;
        }
        return seen;
      }, route);
      expect(came.empty, route).toBe(0);
    }
  });
});

test.describe("what was saved and what was lost", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a case ticked for the drills in an older build is being learnt", async ({
    page,
  }) => {
    await page.goto(at("learn-fast", "#/train/coll/learn"));
    // Twelve were ticked, nine of them tried: the three others are not New.
    await expect(
      page.locator(
        '[data-part="train-case-list"] button:is([data-know="learning"], [data-know="known"])',
      ),
    ).toHaveCount(12);
  });

  test("the drill from a scramble, with its choices and its results, is in reach of every set", async ({
    page,
  }) => {
    for (const set of ["zbll", "vls", "ollcp", "f2l", "coll", "pll"]) {
      await page.goto(at("learn-fast", `#/train/${set}/learn`));
      // With all of it known the drill is the one button there is.
      const review = page
        .locator('[data-part="part-foot"] a[href^="#/trainers/"]')
        .first();
      // A set of groups has its drill on the group's page too.
      await expect(review, set).toBeVisible();
      await review.click();
      if (set === "pll") await page.locator('[data-exercise="cube"]').click();
      await expect(page.locator("main[data-trainers]"), set).toBeVisible();
      await expect(action(page, "tr-setup"), set).toBeVisible();
      // It is headed by what was pressed.
      if (["f2l", "pll"].includes(set))
        await expect(
          page.locator('[data-part="trainers-head"] > h1'),
          set,
        ).toContainText("From a scramble");
    }
  });

  test("the field finds what a cuber types", async ({ page }) => {
    await page.goto(at("learn-fast", "#/trainers/all"));
    const field = part(page, "everything-field");
    const first = page.locator('[data-part="everything-list"] a').first();
    for (const [typed, route] of [
      ["zbll t", "#/train/zbll/learn/t"],
      ["ZBLL T 1-1", "#/train/zbll/learn/t/c/"],
      ["J perm", "#/train/pll/learn/c/"],
      ["т-перм", "#/train/pll/learn/c/"],
      ["x-cross", "#/trainers/xcross/practice"],
      ["xcross", "#/trainers/xcross/practice"],
      ["keyhole", "#/trainers/f2l/practice/keyhole"],
      ["eg1", "#/train/two-adj/learn"],
      ["jb", "#/train/pll/learn/c/"],
      ["f2l 5", "#/train/f2l/learn/"],
      ["oll 27", "#/train/oll/learn/c/"],
      ["суне", "#/train/oll/learn/c/"],
    ] as const) {
      await field.fill(typed);
      await expect(first, typed).toHaveAttribute(
        "href",
        new RegExp(`^${route.replace(/[/#-]/g, "\\$&")}`),
      );
    }
  });
});

test.describe("on a desktop", () => {
  for (const size of [
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
    { width: 1728, height: 1117 },
  ])
    test(`day one at ${size.width}: every puzzle and the button in sight without a scroll`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto(at("empty", "#/trainers/learn"));
      await expect(action(page, "practice-go")).toBeVisible();
      for (const heading of await action(page, "practice-fold").all())
        await expect(heading).toBeInViewport({ ratio: 1 });
      await expect(action(page, "practice-go")).toBeInViewport({ ratio: 1 });
      const last = await part(page, "practice-puzzles").boundingBox();
      const foot = await action(page, "practice-go").boundingBox();
      expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual(
        foot?.y ?? 0,
      );
      // The digits open a part, Enter goes on.
      await page.keyboard.press("2");
      await expect(part(page, "part-title").locator("h1")).toHaveText("F2L");
      await expect(action(page, "part-go")).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(page.locator('main[data-idea="put"]')).toBeVisible();
    });

  test("the lesson uses the screen, and a miss is answered from the keys", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(at("learn-pairs", "#/train/f2l/learn/i/put"));
    const cube = await part(page, "case-stage").boundingBox();
    const words = await part(page, "lesson").boundingBox();
    expect(cube?.height).toBeGreaterThan(420);
    expect(words?.x).toBeGreaterThan((cube?.x ?? 0) + (cube?.width ?? 0) - 1);
    await page.keyboard.press("t");
    // Nothing to be done with before the scramble is there.
    await expect(action(page, "case-done")).toBeEnabled();
    await page.keyboard.press("Space");
    await page.waitForTimeout(400);
    await page.keyboard.press("m");
    await expect(action(page, "case-try")).toHaveText("Again");
    await expect(part(page, "case-stage")).toHaveAttribute("data-made", "1");
    // The keys can be seen without knowing one.
    await action(page, "keys-open").click();
    await expect(page.locator("dialog[open]")).toBeVisible();
  });

  test("Space is the lesson's main button, after a miss too, and P plays the moves", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(at("learn-fast", "#/train/pll/drill"));
    await expect(action(page, "case-start")).toBeVisible();
    await page.keyboard.press("h");
    await page.keyboard.press("p");
    await expect(action(page, "case-try")).toBeVisible();
    await page.keyboard.down("Space");
    await expect(action(page, "case-start")).toBeVisible();
    await page.keyboard.up("Space");
    // The press that asked for the case did not start its clock.
    await expect(part(page, "try-time")).toHaveAttribute("data-phase", "shown");
    await page.goto(at("learn-pairs", "#/train/f2l/learn/i/put"));
    await expect(action(page, "case-try")).toBeVisible();
    await page.keyboard.press("Space");
    await expect(action(page, "case-done")).toBeEnabled();
    await page.keyboard.press("Space");
    await page.waitForTimeout(400);
    await page.keyboard.press("m");
    await expect(action(page, "case-try")).toHaveText("Again");
    await page.keyboard.press("Space");
    await expect(action(page, "case-done")).toBeVisible();
  });

  test("the set-up of a case leaves no move on a line alone", async ({
    page,
  }) => {
    await page.goto(at("learn-fast", "#/train/pll/learn/c/pll-03210132"));
    for (const width of [1440, 1728, 1200, 1024, 768, 390, 360, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const lines = async () => {
        const tops = await page
          .locator('[data-part="train-setup"] [data-cells] > span')
          .evaluateAll((all) =>
            all.map((move) => Math.round(move.getBoundingClientRect().top)),
          );
        return [...new Set(tops)].map(
          (top) => tops.filter((each) => each === top).length,
        );
      };
      await expect
        .poll(async () => Math.min(...(await lines())), { message: `${width}` })
        .toBeGreaterThan(2);
    }
  });

  test("every page of Practice shows its keys, and Enter runs its button", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const [route, begins] of [
      ["#/train/cross/learn", '[data-set="cross"]'],
      ["#/train/f2l/learn", '[data-idea="put"]'],
      ["#/train/oll/learn", '[data-set="oll"]'],
    ] as const) {
      await page.goto(at("empty", route));
      await action(page, "keys-open").click();
      await expect(page.locator("dialog[open]")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog[open]")).toHaveCount(0);
      await page.locator("h1:visible").first().click();
      await page.keyboard.press("Enter");
      await expect(
        page.locator(`main[data-part="run"]${begins}`),
      ).toBeVisible();
    }
  });
});

test.describe("the fast solver, on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("Practice under the timer opens Practice, pressed short or long", async ({
    page,
  }) => {
    await page.goto(at("learn-fast"));
    const entry = action(page, "trainers");
    await expect(entry).toBeVisible();
    await entry.click({ delay: 700 });
    await expect(page).toHaveURL(/#\/trainers$/);
    await expect(part(page, "practice")).toHaveAttribute("data-for", "expert");
  });
});

test.describe("Controls, on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("Controls in Settings show no hold of Practice", async ({ page }) => {
    await page.goto(at("learn-fast", "#/settings/timer"));
    await action(page, "settings-gestures").click();
    const guide = part(page, "welcome");
    await expect(guide.locator("li")).toHaveCount(9);
    // Practice opens by a press: there is no second way to hold it.
    await expect(guide).not.toContainText("Hold the Practice");
  });
});

test("a mark made by Enter can be undone on the next keystroke", async ({
  page,
}) => {
  await page.goto(at("empty", "#/train/f2l/learn"));
  await action(page, "mark-open").waitFor();
  await page.keyboard.press("g");
  await expect(action(page, "mark-go")).toBeFocused();
  await page.keyboard.press("Enter");
  await action(page, "know-undo").press("Enter");
  await expect(action(page, "mark-open")).toBeVisible();
});

test.describe("the first pair on a phone on its side", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 844, height: 390 },
  });
  for (const lang of ["en", "ru"])
    test(`the set-up and what to do next are together above Done in ${lang}`, async ({
      page,
    }) => {
      await page.goto(
        `/?state=empty&algorithms=1&lang=${lang}&type=1.3&test-seed=733#/train/f2l/learn/i/put`,
      );
      await action(page, "case-try").tap();
      const setup = page.locator(
        '[data-part="train-setup"]:not([data-waiting])',
      );
      await expect(setup).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expect(part(page, "try-yours")).toBeInViewport({ ratio: 1 });
      await expect(part(page, "run-room")).not.toHaveAttribute("data-more");
      await expect(part(page, "try-setup")).toBeInViewport({ ratio: 1 });
      await expect(action(page, "case-done")).toBeInViewport({ ratio: 1 });
    });
});

test("marking again after Undo is a new press even at the same spot", async ({
  page,
}) => {
  await page.goto(at("empty", "#/train/oll/learn"));
  await action(page, "mark-open").click();
  await action(page, "mark-go").waitFor();
  // Keep the presses inside the double-click interval, even on a slow screen.
  await page.evaluate(async () => {
    const press = async (name: string, clientX: number) => {
      const button = document.querySelector(`[data-action="${name}"]`);
      if (!button) throw Error(name);
      button.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          detail: 1,
          clientX,
        }),
      );
      await Promise.resolve();
    };
    await press("mark-go", 310);
    await press("know-undo", 90);
    await press("mark-open", 90);
    await press("mark-go", 310);
  });
  await expect(action(page, "know-undo")).toBeVisible();
  await expect(page.locator("li[data-case-id] button").first()).toHaveAttribute(
    "data-know",
    "known",
  );
});

test("a case picked as the list of keys closes stays open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(at("empty", "#/train/f2l/learn"));
  const tile = page.locator("li[data-case-id] button").first();
  await tile.waitFor();
  await action(page, "keys-open").click();
  await page.waitForFunction(() => history.state?.cubehausWindows === 1);
  // Press while the sheet is gone but its entry is still on top of the list.
  const id = await tile.evaluate(async (button) => {
    const sheet = document.querySelector('dialog[open][data-part="keys-help"]');
    if (!sheet) throw Error("Missing keys");
    sheet.dispatchEvent(new Event("cancel", { cancelable: true }));
    await Promise.resolve();
    if (sheet.isConnected) throw Error("Keys still open");
    (button as HTMLButtonElement).click();
    return button.closest("li")?.dataset.caseId;
  });
  await page.waitForFunction(() => !history.state?.cubehausWindows);
  await expect(part(page, "train-case")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`#/train/f2l/learn/c/${id}$`));
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/train\/f2l\/learn$/);
  await expect(tile).toBeFocused();
});

test("the Learn heading rings just the puzzle and chevron", async ({
  page,
}) => {
  await page.goto(at("empty", "#/trainers/learn"));
  const fold = action(page, "practice-fold").first();
  await page.keyboard.press("Tab");
  await fold.focus();
  await expect(fold).toBeFocused();
  expect(
    await fold.evaluate((button) => {
      const ring = [button, ...button.children].find(
        (e) => getComputedStyle(e).outlineStyle === "solid",
      );
      const mark = button.querySelector("svg")?.getBoundingClientRect();
      if (!ring || !mark) return false;
      const box = ring.getBoundingClientRect();
      return (
        box.right >= mark.right - 1 &&
        box.right < mark.right + 12 &&
        box.height < button.clientHeight
      );
    }),
  ).toBe(true);
});

test("Mark many rings exactly the cases it offers to mark", async ({
  page,
}) => {
  await page.goto(at("learn-missed", "#/train/pll/learn"));
  const tiles = page.locator("li[data-case-id] button");
  const ringed = () =>
    tiles.evaluateAll((buttons) =>
      buttons
        .filter(
          (b) =>
            b.firstElementChild &&
            getComputedStyle(b.firstElementChild).outlineStyle === "solid",
        )
        .map((b) => b.textContent?.trim())
        .sort(),
    );
  await expect(tiles).toHaveCount(21);
  const before = await ringed();
  await action(page, "mark-open").click();
  await expect(action(page, "mark-go")).toContainText("21");
  expect(await ringed()).toHaveLength(21);
  await part(page, "mark-which").getByRole("radio").last().click();
  await expect(action(page, "mark-go")).toContainText("6");
  expect(await ringed()).toEqual(["H", "T", "Ua", "Ub", "Y", "Z"]);
  await action(page, "mark-cancel").click();
  expect(await ringed()).toEqual(before);
});

test("Mark stays secondary beside the list and an open case", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(at("learn-missed", "#/train/pll/learn"));
  for (const primary of ["part-go", "case-try"]) {
    if (primary === "case-try") {
      await page
        .locator("li[data-case-id] button")
        .filter({ hasText: /^\s*Y\s*$/ })
        .click();
      await action(page, primary).waitFor();
    }
    await action(page, "mark-open").click();
    await expect(action(page, primary)).toHaveAttribute(
      "data-weight",
      "primary",
    );
    expect
      .soft(await action(page, "mark-go").getAttribute("data-weight"))
      .not.toBe("primary");
    await action(page, "mark-cancel").click();
  }
});

test("an open Learning case shares the preview ring and the new mark", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(at("learn-missed", "#/train/pll/learn"));
  const tile = page
    .locator("li[data-case-id] button")
    .filter({ hasText: /^\s*Y\s*$/ });
  await expect(tile).toHaveAttribute("data-know", "learning");
  await tile.click();
  await action(page, "case-try").waitFor();
  await action(page, "mark-open").click();
  const picture = tile.locator(":scope > :first-child");
  await expect(picture).toHaveCSS("outline-style", "solid");
  await part(page, "mark-which").getByRole("radio").last().click();
  await expect(picture).toHaveCSS("outline-style", "solid");
  await action(page, "mark-go").click();
  await expect(tile).toHaveAttribute("data-know", "known");
});

test("a second Enter after Mark stays on the marked list", async ({
  page,
  browserName,
}) => {
  await page.goto(at("empty", "#/train/f2l/learn"));
  await action(page, "mark-open").waitFor();
  await page.keyboard.press("g");
  await expect(action(page, "mark-go")).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(action(page, "know-undo")).toBeVisible();
  await expect(page).toHaveURL(/#\/train\/f2l\/learn$/);
  await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await expect(action(page, "know-undo")).toBeFocused();
});

test("a second Enter after Mark leaves the open case at Try it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(at("learn-missed", "#/train/pll/learn"));
  await page
    .locator("li[data-case-id] button")
    .filter({ hasText: /^\s*Y\s*$/ })
    .click();
  await action(page, "case-try").waitFor();
  await action(page, "mark-open").click();
  await expect(action(page, "mark-go")).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(action(page, "know-undo")).toBeVisible();
  await expect(action(page, "case-try")).toBeVisible();
  await expect(action(page, "case-start")).toHaveCount(0);
});

test("three rapid taps on Mark leave the cases marked", async ({
  page,
  browserName,
}) => {
  await page.goto(at("empty", "#/train/oll/learn"));
  await action(page, "mark-open").click();
  await action(page, "mark-go").waitFor();
  // Undo takes the place of Mark. Touch clicks can all have detail one.
  await page.evaluate(async () => {
    for (const name of ["mark-go", "know-undo", "know-undo"]) {
      const button = document.querySelector(`[data-action="${name}"]`);
      if (!button) throw Error(name);
      button.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          detail: 1,
          clientX: 310,
          clientY: 520,
        }),
      );
      await Promise.resolve();
    }
  });
  await expect(action(page, "know-undo")).toBeVisible();
  await expect(page.locator("li[data-case-id] button").first()).toHaveAttribute(
    "data-know",
    "known",
  );
});

test("a second Enter after Undo stays on the unmarked list", async ({
  page,
}) => {
  await page.goto(at("empty", "#/train/f2l/learn"));
  await action(page, "mark-open").click();
  await action(page, "mark-go").press("Enter");
  await action(page, "know-undo").press("Enter");
  await page.keyboard.press("Enter");
  await expect(action(page, "mark-open")).toBeVisible();
  await expect(page).toHaveURL(/#\/train\/f2l\/learn$/);
});
