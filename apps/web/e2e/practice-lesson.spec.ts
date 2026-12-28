import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action } from "./helpers";

/** What a lesson says and shows is true for the cube in the hand (DESIGN.md section 14c). */
const at = (state: string, hash: string, lang = "en") =>
  `/?state=${state}&algorithms=1&lang=${lang}&theme=dark${hash}`;
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const openHash = (page: Page, hash: string) =>
  page.evaluate((to) => {
    location.hash = to;
  }, hash);
const setUp = (page: Page) => part(page, "try-setup").locator("h2");
/** One case of a lesson from its picture to the answer; `ms` needs `slowClock`. */
async function answer(page: Page, worked = true, ms = 0) {
  const start = action(page, "case-done").or(action(page, "case-start"));
  await expect(action(page, "case-try").or(start).first()).toBeVisible();
  if (await action(page, "case-try").isVisible())
    await action(page, "case-try").click();
  await expect(start).toBeVisible();
  const timed = await action(page, "case-start").isVisible();
  await start.click();
  if (timed) {
    if (ms)
      await page.evaluate((more) => {
        const at = window as { late?: number };
        at.late = (at.late ?? 0) + more;
      }, ms);
    await action(page, "case-stop").click();
  }
  const plate = action(page, worked ? "case-worked" : "case-not-yet");
  await expect(plate).toBeVisible();
  // A hand coming down after the stop is no answer.
  await page.waitForTimeout(400);
  await plate.click();
}

/** The clock reads what the presses say, so a try takes as long as is asked of it. */
const slowClock = (page: Page) =>
  page.addInitScript(() => {
    const own = Object.getOwnPropertyDescriptor(Event.prototype, "timeStamp");
    Object.defineProperty(Event.prototype, "timeStamp", {
      get() {
        return own?.get?.call(this) + ((window as { late?: number }).late ?? 0);
      },
    });
  });

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the first PLL ends with the cube solved, on the plate and in the picture", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/train/pll/drill"));
    const moves = part(page, "play-move");
    await expect(moves.first()).toBeVisible();
    expect((await moves.allTextContents()).at(-1)).toBe("U2");
    await action(page, "case-try").click();
    await action(page, "case-done").click();
    // The three stickers of a side are one colour once it is made.
    const front = part(page, "case-stage").locator("svg path");
    await expect(front.first()).toBeVisible();
    const colours = await front.evaluateAll((all) =>
      all.slice(9).map((each) => each.getAttribute("fill")),
    );
    const counts = new Map<string | null, number>();
    for (const each of colours) counts.set(each, (counts.get(each) ?? 0) + 1);
    expect([...counts.values()]).toEqual([3, 3, 3, 3]);
  });

  test("once the top is mixed, F2L asks for two layers and not for a solved cube", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/train/f2l/drill"));
    await action(page, "case-try").click();
    await expect(setUp(page)).toHaveText("Make these moves on a solved cube");
    const said: string[] = [];
    for (let i = 0; i < 4; i++) {
      await answer(page);
      if (await action(page, "run-on").isVisible()) break;
      if (await action(page, "case-try").isVisible())
        await action(page, "case-try").click();
      said.push((await setUp(page).textContent()) ?? "");
    }
    const asked = said.indexOf("First two layers solved? Make these moves");
    expect(asked).toBeGreaterThanOrEqual(0);
    for (const each of said.slice(asked))
      expect(each).toBe("First two layers solved? Make these moves");
  });

  test("asked again after a miss, the case stands still on its picture", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/train/f2l/drill"));
    await answer(page, false);
    const stage = part(page, "case-stage");
    // The moves are being shown; the person does not wait for their end.
    await expect(stage).toHaveAttribute("data-made", /[1-9]/);
    await action(page, "case-try").click();
    await expect(stage).not.toHaveAttribute("data-made", /./);
  });

  test("a letter that is no side is explained until the case has gone right", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/train/oll/drill"));
    await expect(part(page, "play-plate")).toBeVisible();
    await expect(part(page, "play-letters")).toHaveCount(0);
    await answer(page);
    await expect(part(page, "play-letters")).toContainText("f");
  });

  test("a letter that is no side is explained again when a case is missed on the clock", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/train/oll/drill"));
    const now = page.locator("main [data-case-now]");
    await expect(part(page, "play-plate")).toBeVisible();
    // The first case that has such a letter: right once, and missed when it comes again.
    while (!(await part(page, "play-letters").isVisible())) await answer(page);
    const lettered = await now.getAttribute("data-case-now");
    await answer(page);
    while ((await now.getAttribute("data-case-now")) !== lettered)
      await answer(page);
    await answer(page, false);
    await expect(part(page, "play-letters")).toBeVisible();
  });

  test("the page of a PLL writes the turn that ends it, as its lesson does", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/train/pll/drill"));
    const moves = part(page, "play-move");
    await expect(moves.first()).toBeVisible();
    const taught = (await moves.allTextContents()).map((each) => each.trim());
    const id = await page
      .locator("main [data-case-now]")
      .getAttribute("data-case-now");
    await page.goto(at("empty", `#/train/pll/learn/c/${id}`));
    const row = page.locator(
      '[data-part="train-alg-row"]:has([aria-checked="true"])',
    );
    await expect(row).toBeVisible();
    const written = await row.locator("[data-cells] > span").allTextContents();
    expect(written).toEqual(taught);
  });

  test("a pair put in does not make the cross Known, and the button stays with F2L", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/train/f2l/drill"));
    await answer(page);
    await openHash(page, "#/train/cross/learn");
    const steps = part(page, "steps").locator("[data-know]");
    await expect(steps.first()).toBeVisible();
    for (const know of await steps.evaluateAll((all) =>
      all.map((each) => each.getAttribute("data-know")),
    ))
      expect(know).toBe("new");
    await openHash(page, "#/trainers/learn");
    await expect(
      page.locator('[data-part="part-foot"] > [data-weight="primary"]'),
    ).toContainText("F2L");
  });

  test("another slot's picture says which sides it shows", async ({ page }) => {
    for (const [set, sides] of [
      ["f2l-left", "red on the left, green on the right"],
      ["f2l-back", "orange on the left, blue on the right"],
      ["f2l-back-left", "blue on the left, red on the right"],
    ] as const) {
      await page.goto(at("empty", `#/train/${set}/drill`));
      await action(page, "case-try").click();
      await expect(part(page, "try-hold")).toHaveText(
        `Yellow on top, green in front. The picture has ${sides}`,
      );
    }
  });

  for (const [width, height] of [
    [390, 844],
    [320, 568],
  ] as const)
    test(`the time stays where it is when it stops, ${width} wide`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(at("empty", "#/train/pll/drill"));
      let timed = 0;
      for (let i = 0; i < 6 && timed < 3; i++) {
        const see = action(page, "case-try");
        const start = action(page, "case-start").or(action(page, "case-done"));
        await expect(see.or(start).first()).toBeVisible();
        if (await see.isVisible()) await see.click();
        await expect(start).toBeVisible();
        if (await action(page, "case-start").isVisible()) {
          timed++;
          const top = async () =>
            (await part(page, "try-time").boundingBox())?.y ?? 0;
          const before = await top();
          await start.click();
          await expect(action(page, "case-stop")).toBeVisible();
          expect(Math.abs((await top()) - before)).toBeLessThan(1);
          await action(page, "case-stop").click();
          await expect(action(page, "case-worked")).toBeVisible();
          expect(Math.abs((await top()) - before)).toBeLessThan(1);
          // How many are left is said before the try, not while its answer is asked.
          await expect(part(page, "try-right")).toBeHidden();
          await page.waitForTimeout(400);
          await action(page, "case-worked").click();
        } else await answer(page);
        if (await action(page, "run-on").isVisible()) break;
      }
      expect(timed).toBeGreaterThan(0);
    });

  test("a set of two ends with both in the middle", async ({ page }) => {
    await page.goto(at("empty", "#/train/oll/drill"));
    await expect(action(page, "case-try")).toBeVisible();
    for (let i = 0; i < 12; i++) {
      await answer(page);
      await expect(
        action(page, "run-on")
          .or(action(page, "case-try"))
          .or(action(page, "case-start"))
          .first(),
      ).toBeVisible();
      if (await action(page, "run-on").isVisible()) break;
    }
    const tiles = part(page, "run-end").locator("a");
    await expect(tiles).toHaveCount(2);
    const middle = await tiles.evaluateAll((all) => {
      const boxes = all.map((each) => each.getBoundingClientRect());
      return ((boxes[0]?.left ?? 0) + (boxes[1]?.right ?? 0)) / 2;
    });
    expect(Math.abs(middle - 195)).toBeLessThan(2);
  });

  test("a try with the clock says how to hold the cube and when to press Start", async ({
    page,
  }) => {
    await page.goto(at("learn-pairs", "#/train/cross/drill"));
    if (await action(page, "case-try").isVisible())
      await action(page, "case-try").click();
    await expect(action(page, "case-start")).toBeVisible();
    await expect(part(page, "try-hold")).toHaveText(
      "Yellow on top, green in front",
    );
    await expect(part(page, "try-then")).toContainText("press Start");
  });

  test("Find draws a case as far as it is known, and knows a lesson by its name", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/trainers/all"));
    const field = part(page, "everything-field");
    const picture = part(page, "everything").locator(
      '[data-section="cases"] [data-part="know-picture"]',
    );
    await field.fill("F2L 12");
    await expect(picture.first()).toHaveAttribute("data-know", "new");
    await field.fill("F2L 6");
    await expect(picture.first()).toHaveAttribute("data-know", "learning");
    await field.fill("insert");
    await page.locator('[data-entry="f2l-put"]').click();
    await expect(page).toHaveURL(/#\/train\/f2l\/learn\/i\/put$/);
  });
});

test("a lesson taken up again shows what went right as done, and goes on with what was skipped", async ({
  page,
}) => {
  await page.goto(at("empty", "#/train/f2l/learn"));
  const idea = page.locator('[data-part="ideas"] a').first();
  await idea.click();
  const bars = part(page, "run-progress").locator("i");
  const skipped = part(page, "run-progress").locator("i[data-skipped]");
  await answer(page);
  await expect(bars.nth(1)).toHaveAttribute("data-now", "");
  // The one in hand is seen, not only known to the page.
  const [now, next] = await bars.evaluateAll((all) =>
    all.slice(1, 3).map((bar) => getComputedStyle(bar).backgroundColor),
  );
  expect(now).not.toBe(next);
  await answer(page);
  await expect(bars.nth(2)).toHaveAttribute("data-now", "");
  await page.goBack();
  await idea.click();
  await expect(bars.nth(2)).toHaveAttribute("data-now", "");
  await expect(skipped).toHaveCount(0);
  // The last two are missed and skipped: the idea is not met yet.
  for (const left of [1, 2]) {
    await answer(page, false);
    await action(page, "case-skip").click();
    await expect(skipped).toHaveCount(left);
  }
  await expect(action(page, "run-on")).toHaveText("Go on with F2L");
  await action(page, "run-on").click();
  await expect(bars.nth(2)).toHaveAttribute("data-now", "");
  await expect(skipped).toHaveCount(0);
  await expect(action(page, "case-try")).toBeVisible();
});

test.describe("from the keys", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("with a case open the arrows turn the case and the algorithm, and Enter tries it", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/train/f2l/learn"));
    const tile = page.locator("li[data-case-id] button").nth(4);
    await tile.click();
    const name = part(page, "train-case").locator("h2");
    const was = await name.textContent();
    await page.keyboard.press("ArrowRight");
    await expect(name).not.toHaveText(was ?? "");
    const mine = page.locator(
      '[data-part="train-case-pages"] [data-action="train-alg"][aria-checked="true"]',
    );
    const first = await mine.getAttribute("data-value");
    await page.keyboard.press("ArrowDown");
    await expect(mine).not.toHaveAttribute("data-value", first ?? "");
    await page.keyboard.press("ArrowUp");
    await expect(mine).toHaveAttribute("data-value", first ?? "");
    await page.keyboard.press("Enter");
    await expect(part(page, "try")).toBeVisible();
  });

  test("the list of keys names only what works on its screen, and lights each of them", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/trainers/learn"));
    await expect(action(page, "practice-go")).toBeVisible();
    await page.keyboard.press("?");
    const sheet = part(page, "keys-help");
    await expect(sheet).toContainText("Cross, F2L, OLL, PLL");
    await expect(sheet).toContainText("Previous or next section");
    await expect(sheet).not.toContainText("After the stop");
    await expect(
      sheet.locator('[data-part="keycap-set"][data-key="Digit1"]'),
    ).toBeVisible();
    await expect(sheet).toContainText("Go on");
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    // Exercises has nothing to go on with, and no key for one.
    await page.goto(at("learn-ten", "#/trainers/exercises"));
    await expect(part(page, "practice-exercises")).toBeVisible();
    await page.keyboard.press("?");
    await expect(sheet).toContainText("Previous or next section");
    await expect(sheet).not.toContainText("Go on");
  });

  test("a case skipped after a miss can be taken back, and does not look answered", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/train/f2l/drill"));
    await answer(page, false);
    await page.keyboard.press("n");
    const bars = part(page, "run-progress").locator("i");
    await expect(bars.first()).toHaveAttribute("data-skipped", "");
    await page.keyboard.press("z");
    await expect(bars.first()).not.toHaveAttribute("data-skipped", /.*/);
    await expect(action(page, "case-not-yet")).toBeVisible();
  });

  test("the buttons under a case stay where they are from case to case", async ({
    page,
  }) => {
    await page.goto(at("learn-fast", "#/train/f2l/learn"));
    await page.locator("li[data-case-id] button").first().click();
    const foot = part(page, "train-case-actions").last();
    await expect(foot).toBeVisible();
    const top = () =>
      foot.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    await expect(action(page, "train-alg").nth(1)).toBeVisible();
    const first = await top();
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("ArrowRight");
      await expect.poll(top).toBe(first);
    }
  });
});

test("no algorithm leaves one move alone on its last line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1728, height: 1050 });
  await page.goto(at("learn-fast", "#/train/pll/learn"));
  const tiles = page.locator("li[data-case-id] button");
  await tiles.first().click();
  const lonely = () =>
    part(page, "train-case-pages")
      .locator('[data-action="train-alg"] [data-cells]')
      .evaluateAll((rows) =>
        rows.flatMap((row) => {
          const tops = [...row.children].map((move) =>
            Math.round(move.getBoundingClientRect().top),
          );
          const last = tops.filter((top) => top === tops.at(-1)).length;
          return tops.length > last && last < 2 ? [row.textContent] : [];
        }),
      );
  await expect(action(page, "train-alg").first()).toBeVisible();
  for (let n = await tiles.count(); n > 0; n--) {
    expect(await lonely()).toEqual([]);
    await page.keyboard.press("ArrowRight");
  }
});

test("under an F2L case the slots stand in one line and the rest in the next, all of one height", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(at("learn-fast", "#/train/f2l/learn"));
  await page.locator("li[data-case-id] button").nth(3).click();
  const foot = part(page, "train-pair-foot").last();
  await expect(foot).toBeAttached();
  const boxes = () =>
    foot.locator("button").evaluateAll((plates) =>
      plates.map((plate) => {
        const { top, height } = plate.getBoundingClientRect();
        return { top: Math.round(top), height: Math.round(height) };
      }),
    );
  await expect
    .poll(async () => new Set((await boxes()).map((box) => box.top)).size)
    .toBe(2);
  expect(new Set((await boxes()).map((box) => box.height)).size).toBe(1);
});

test("a slow case says on its own page why it is one, with the figures the list gives it", async ({
  page,
}) => {
  await page.goto(at("learn-fast", "#/train/pll/learn"));
  await page.locator('[data-part="know-filter"] [data-know="slow"]').click();
  const slow = part(page, "train-case-list").locator("li");
  const names = await slow.locator('[data-part="tile-name"]').allTextContents();
  // The three the seed makes slow, and none for the length of its algorithm.
  expect(names.sort()).toEqual(["Aa", "Jb", "Y"]);
  for (let i = 0; i < names.length; i++) {
    const tile = slow.nth(i);
    const name = await tile.locator('[data-part="tile-name"]').textContent();
    const [time, over] = await tile
      .locator('[data-part="tile-reason"] > span')
      .allTextContents();
    expect(over).toMatch(/^\+\d\.\d\d$/);
    await tile.locator("button").click();
    const title = part(page, "train-case-title").locator("h2");
    await expect(title).toHaveText(name as string);
    const why = part(page, "case-why");
    await expect(why).toHaveText(
      /^\d\.\d\d over 1[12]\u00a0tries, at your pace \d\.\d\d, \+\d\.\d\d$/,
    );
    const said = (await why.textContent()) ?? "";
    expect(said.startsWith(`${time} `) && said.endsWith(`, ${over}`)).toBe(
      true,
    );
    // The figures add up.
    const [mine, , pace, more] = (said.match(/\d+(\.\d+)?/g) ?? []).map(Number);
    expect((mine ?? 0) - (pace ?? 0)).toBeCloseTo(more ?? 0, 5);
    // Beside the list: the three stand as they did.
    await expect(slow).toHaveCount(3);
  }
  // The button drills exactly those.
  await action(page, "part-go").click();
  await expect(page).toHaveURL(/#\/train\/pll\/drill\/slow$/);
  await expect(part(page, "run-progress").locator("i")).toHaveCount(3);
  // Gone through, each says its time before and now, and not a word of how well it is known.
  for (let i = 0; i < 9; i++) await answer(page, true);
  const ends = part(page, "run-end").locator("a");
  await expect(ends).toHaveCount(3);
  for (const end of await ends.all())
    await expect(end).toHaveText(/^(Aa|Jb|Y)\s*[12]\.\d\d → \d+\.\d\d$/);
});

test("a slow case with another algorithm chosen is slow no more, there and when read again", async ({
  page,
}) => {
  await page.goto(at("learn-fast", "#/train/pll/learn"));
  const slow = part(page, "know-filter").locator('[data-know="slow"]');
  const names = part(page, "train-case-list").locator(
    '[data-part="tile-name"]',
  );
  await slow.click();
  await expect(names).toHaveCount(3);
  const name = (await names.first().textContent()) ?? "";
  await part(page, "train-case-list").locator("li button").first().click();
  await expect(part(page, "case-why")).toBeVisible();
  await page
    .locator('[data-action="train-alg"]:not([aria-checked="true"])')
    .first()
    .click();
  await expect(part(page, "case-why")).toHaveCount(0);
  // Practice's first screen between: the page reads what was stored.
  await openHash(page, "#/trainers");
  await expect(part(page, "practice")).toBeVisible();
  await openHash(page, "#/train/pll/learn");
  await expect(names).toHaveCount(21);
  await slow.click();
  await expect(names).toHaveCount(2);
  expect(await names.allTextContents()).not.toContain(name);
});

for (const [width, state, cases] of [
  [320, "learn-slow-3", 3],
  [320, "learn-slow-4", 4],
  [320, "learn-slow-6-long", 6],
  [390, "learn-slow-4-long", 4],
] as const)
  test(`no two times run together at ${width} after ${state}`, async ({
    page,
  }) => {
    await slowClock(page);
    await page.setViewportSize({ width, height: 844 });
    await page.goto(at(state, "#/train/pll/drill/slow"));
    for (let i = 0; i < cases * 3; i++)
      await answer(
        page,
        true,
        (state.endsWith("-long") ? 10_400 : 1400) + i * 170,
      );
    const gains = part(page, "run-gain");
    await expect(gains).toHaveCount(cases);
    const seen = await gains.evaluateAll((all) =>
      all.map((each) => {
        const words = document.createRange();
        words.selectNodeContents(each);
        const { left, right, top } = words.getBoundingClientRect();
        return { left, right, top, text: each.textContent ?? "" };
      }),
    );
    expect(new Set(seen.map(({ text }) => text)).size).toBe(cases);
    for (const [i, one] of seen.entries()) {
      expect(one.left).toBeGreaterThanOrEqual(8);
      expect(one.right).toBeLessThanOrEqual(width - 8);
      const before = seen[i - 1];
      if (before && Math.abs(before.top - one.top) < 1)
        expect(one.left - before.right).toBeGreaterThanOrEqual(8);
    }
  });

for (const width of [320, 390])
  test(`the ring round the chosen section is whole at ${width}, and the words stand still`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    for (const lang of ["ru", "en"]) {
      await page.goto(at("learn-fast", "#/trainers/learn", lang));
      const row = part(page, "practice-sections");
      const ground = row.locator('[data-part="plate-ground"]');
      const tab = (section: string) =>
        row.locator(`[data-section="${section}"]`);
      const left = () =>
        tab("exercises").evaluate((el) => el.getBoundingClientRect().left);
      await expect(ground).toBeVisible();
      const was = await left();
      await tab("exercises").click();
      const ends = async () => {
        const [ring, edge] = [
          await ground.boundingBox(),
          await row.boundingBox(),
        ];
        const word = await tab("exercises").boundingBox();
        if (!ring || !edge || !word) return null;
        return {
          // Inside the row with room to spare, and as wide as its word's plate.
          cut: edge.x + edge.width - (ring.x + ring.width) < 0.5,
          off: Math.abs(ring.x + ring.width - word.x - word.width) > 0.6,
        };
      };
      await expect.poll(ends, { message: lang }).toEqual({
        cut: false,
        off: false,
      });
      expect(Math.abs((await left()) - was), lang).toBeLessThan(0.1);
    }
  });

test("cases tried once each are called neither slow nor missed", async ({
  page,
}) => {
  await page.goto(at("learn-once", "#/train/oll/learn"));
  await expect(
    part(page, "know-filter").locator('[data-know="learning"]'),
  ).toBeVisible();
  await expect(
    part(page, "know-filter").locator('[data-know="slow"]'),
  ).toHaveCount(0);
  await expect(
    part(page, "know-filter").locator('[data-know="missed"]'),
  ).toHaveCount(0);
});

test("a case that goes wrong says how often, and its button drills those", async ({
  page,
}) => {
  await page.goto(at("learn-missed", "#/train/pll/learn"));
  await page.locator('[data-part="know-filter"] [data-know="missed"]').click();
  const missed = part(page, "train-case-list").locator("li");
  await expect(missed.locator('[data-part="tile-name"]')).toHaveText([
    "F",
    "T",
  ]);
  await expect(missed.locator('[data-part="tile-reason"]').first()).toHaveText(
    "missed 4\u00a0of\u00a012",
  );
  await action(page, "part-go").click();
  await expect(page).toHaveURL(/#\/train\/pll\/drill\/missed$/);
  await expect(part(page, "run-progress").locator("i")).toHaveCount(2);
});

// The screen left is drawn until the one gone back to is there. The person's own algorithms
// read in that moment made its list new, and the list wrote its case's address over the
// entry Back had landed on: the case stayed.
test("Back from a case holds when the list is read again in the same moment", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const host = window as unknown as {
      late?: boolean;
      hold?: boolean;
      own?: () => void;
      asked?: boolean;
      told?: boolean;
    };
    window.addEventListener(
      "hashchange",
      (event) => host.late && event.stopImmediatePropagation(),
      true,
    );
    // Let the first read through: the case opens only once its saved lines are known.
    let held: (() => void)[] | null = [];
    host.own = () => {
      for (const go of held ?? []) go();
      held = null;
    };
    window.Worker = class extends Worker {
      readonly paste: boolean;
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.paste = String(url).includes("paste-worker");
        if (this.paste)
          this.addEventListener("message", ({ data }) => {
            if (host.asked && data.ok && data.value) host.told = true;
          });
      }
      override postMessage(message: unknown, transfer?: unknown) {
        const go = () =>
          transfer === undefined
            ? super.postMessage(message)
            : super.postMessage(message, transfer as Transferable[]);
        if (!this.paste || !held || !host.hold) return go();
        host.asked = true;
        held.push(go);
      }
    };
  });
  await page.goto(at("learn-fast", "#/trainers"));
  await action(page, "practice-find").click();
  await part(page, "everything-field").fill("jb");
  const found = page.locator('[data-section="cases"] a');
  await found.first().click();
  const open = part(page, "train-case");
  await expect(open).toBeVisible();
  // Add a distinct spelling of Jb (the four extra turns cancel). Hold the
  // resulting reread while the case is still on screen.
  const first = await action(page, "train-alg")
    .first()
    .getAttribute("data-value");
  const added = `R L R' L' ${first}`;
  await action(page, "own-alg").fill(added);
  await expect(action(page, "own-alg-use")).toBeVisible();
  await page.evaluate(() => Object.assign(window, { hold: true }));
  await action(page, "own-alg-use").click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { asked?: boolean }).asked),
    )
    .toBe(true);
  // The screens hear of Back only after the algorithms have come.
  await page.evaluate(() => Object.assign(window, { late: true }));
  const from = await page.evaluate(() => location.hash);
  await page.goBack();
  await expect.poll(() => page.evaluate(() => location.hash)).not.toBe(from);
  const back = await page.evaluate(() => location.hash);
  await page.evaluate(() => (window as unknown as { own: () => void }).own());
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { told?: boolean }).told),
    )
    .toBe(true);
  await expect(
    page.locator('[data-action="train-alg"][aria-checked="true"]'),
  ).toHaveAttribute("data-value", added);
  await page.evaluate(() => {
    Object.assign(window, { late: false });
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  await expect(found.first()).toBeVisible();
  await expect(part(page, "everything-field")).toHaveValue("jb");
  expect(await page.evaluate(() => location.hash)).toBe(back);
});

test("an idea is taught the way its sentence tells it, whatever is chosen for the case", async ({
  page,
}) => {
  await page.goto(at("empty", "#/train/f2l/learn"));
  await page.locator("li[data-case-id] button").first().click();
  const sentence = part(page, "train-case").locator(
    '[data-part="train-recognise"]',
  );
  await expect(sentence.first()).toBeVisible();
  await action(page, "train-alg").nth(1).click();
  // Not said of another algorithm; its place stays, so the list does not move.
  await expect(sentence).toBeHidden();
  await page.goto(at("empty", "#/train/f2l/learn/i/put"));
  await expect(part(page, "play-move")).toHaveText(["U", "R", "U'", "R'"]);
});

test("on a wide window a lesson's sentence is no wider than the moves under it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1728, height: 1050 });
  await page.goto(at("empty", "#/train/f2l/learn/i/put"));
  const width = (of: string) =>
    part(page, "lesson")
      .locator(of)
      .evaluate((el) => Math.round(el.getBoundingClientRect().width));
  await expect(part(page, "play-plate")).toBeVisible();
  expect(await width("h1")).toBeLessThanOrEqual(
    await width('[data-part="play-plate"]'),
  );
});

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [844, 390],
  [1440, 900],
] as const)
  test(`the moves of a big cube stand apart on their plate at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const hash of [
      "#/train/four-parity/drill",
      "#/train/five-l2e/drill",
    ]) {
      await page.goto(at("learn-ten", hash));
      const moves = part(page, "play-move");
      await expect(moves.first()).toBeVisible();
      const least = await moves.evaluateAll((all) => {
        const at = all.map((each) => {
          const text = document.createRange();
          text.selectNodeContents(each);
          return text.getBoundingClientRect();
        });
        return at.slice(1).reduce((gap, box, i) => {
          const before = at[i] as DOMRect;
          return Math.abs(before.top - box.top) < 2
            ? Math.min(gap, box.left - before.right)
            : gap;
        }, 99);
      });
      expect(least, hash).toBeGreaterThanOrEqual(6);
    }
  });

test.describe("beside the list", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a slip on a case's own page can be taken back, and the case is Known again", async ({
    page,
  }) => {
    await page.goto(at("learn-fast", "#/train/pll/learn"));
    const tile = page.locator("li[data-case-id]").first();
    const known = tile.locator('button[data-know="known"]');
    await tile.locator("button").click();
    await expect(known).toBeVisible();
    await answer(page, false);
    await expect(tile.locator('button[data-know="learning"]')).toBeVisible();
    await page.keyboard.press("z");
    // The answer is asked for again, of the same try.
    await action(page, "case-worked").click();
    await expect(known).toBeVisible();
    // That answer can be taken back too.
    await expect(action(page, "answer-undo")).toHaveAttribute(
      "aria-label",
      "Take back: It worked",
    );
  });

  test("the plate under a case and the one under the list end on one line, scrolled or not", async ({
    page,
  }) => {
    await page.goto(at("learn-fast", "#/train/f2l/learn"));
    await page.locator("li[data-case-id] button").nth(3).click();
    const bottom = (of: string) =>
      action(page, of).evaluate((el) =>
        Math.round(el.getBoundingClientRect().bottom),
      );
    await expect(action(page, "case-try")).toBeVisible();
    for (const down of [0, 300]) {
      await page.evaluate((y) => window.scrollTo(0, y), down);
      await expect
        .poll(
          async () => (await bottom("case-try")) - (await bottom("part-go")),
        )
        .toBe(0);
    }
  });

  test("the way back and the bar stay where they were at the end of a lesson", async ({
    page,
  }) => {
    await page.goto(at("empty", "#/train/f2l/learn/i/put"));
    const frame = () =>
      page.evaluate(() =>
        ["run-close", "run-progress"].map((name) => {
          const { left, width } = (
            document.querySelector(
              `[data-action="${name}"], [data-part="${name}"]`,
            ) as Element
          ).getBoundingClientRect();
          return [Math.round(left), Math.round(width)];
        }),
      );
    await expect(action(page, "case-try")).toBeVisible();
    const before = await frame();
    for (let i = 0; i < 4; i++) await answer(page);
    await expect(action(page, "run-on")).toBeVisible();
    expect(await frame()).toEqual(before);
  });

  test("the mark on a move that plays covers no other move", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/train/f2l/learn"));
    await page.locator("li[data-case-id] button").nth(6).click();
    await page.keyboard.press(".");
    const mark = page.locator(
      '[data-part="train-case-pages"] [data-part="train-auf"][data-now]',
    );
    await expect(mark).toBeVisible();
    const right = await mark.evaluate((el) => {
      const text = document.createRange();
      text.selectNodeContents(el);
      return (
        el.getBoundingClientRect().right - text.getBoundingClientRect().right
      );
    });
    expect(right).toBeLessThan(2);
  });
});

for (const theme of ["dark", "light"])
  test(`what is left of a set can be seen on a ${theme} page`, async ({
    page,
  }) => {
    await page.goto(
      at("empty", "#/train/f2l/drill").replace("theme=dark", `theme=${theme}`),
    );
    const bar = part(page, "run-progress").locator("i").last();
    await expect(bar).toBeVisible();
    const ratio = await bar.evaluate((el) => {
      const ground = getComputedStyle(el).getPropertyValue("--ground").trim();
      // A see-through colour is judged as it lies on the page.
      const light = (...colours: string[]) => {
        const canvas = document.createElement("canvas").getContext("2d");
        if (!canvas) throw new Error("no canvas");
        for (const colour of colours) {
          canvas.fillStyle = colour;
          canvas.fillRect(0, 0, 1, 1);
        }
        const [r = 0, g = 0, b = 0] = [
          ...canvas.getImageData(0, 0, 1, 1).data,
        ].map((each) => {
          const part = each / 255;
          return part <= 0.04045
            ? part / 12.92
            : ((part + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const [a, b] = [
        light(ground, getComputedStyle(el).backgroundColor),
        light(ground),
      ].sort((x, y) => y - x) as [number, number];
      return (a + 0.05) / (b + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(3);
  });

test("the moves of a lesson leave no one or two alone on their last line", async ({
  page,
}) => {
  const lines = () =>
    part(page, "play-move").evaluateAll((moves) => {
      const tops = moves.map((move) =>
        Math.round(move.getBoundingClientRect().top),
      );
      return [...new Set(tops)].map(
        (top) => tops.filter((each) => each === top).length,
      );
    });
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [idea, kind] of [
      ["out", "f2l"],
      ["pll", "pll"],
    ]) {
      await page.goto(at("empty", `#/train/${kind}/learn/i/${idea}`));
      await expect(part(page, "play-plate")).toBeVisible();
      await expect
        .poll(async () => {
          const all = await lines();
          return all.length > 0 && (all.length < 2 || (all.at(-1) ?? 0) > 2);
        })
        .toBe(true);
    }
  }
});

test("on a light page white and yellow can be told from the grey", async ({
  page,
}) => {
  await page.goto(
    at("empty", "#/train/oll/learn").replace("theme=dark", "theme=light"),
  );
  await expect(part(page, "train-case-list").first()).toBeVisible();
  const [ratio, wash] = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const of = (name: string) => style.getPropertyValue(name).trim();
    const light = (hex: string) => {
      const [r = 0, g = 0, b = 0] = [1, 3, 5].map((from) => {
        const part = Number.parseInt(hex.slice(from, from + 2), 16) / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const washed = [...document.querySelectorAll("main svg path")].filter(
      (each) => each.getAttribute("fill") === "var(--pz-yellow-wash)",
    ).length;
    return [
      (light(of("--pz-plain-line")) + 0.05) /
        (light(of("--pz-white-line")) + 0.05),
      washed,
    ] as const;
  });
  expect(ratio).toBeGreaterThanOrEqual(3);
  expect(wash).toBeGreaterThan(0);
});

for (const [where, hash] of [
  ["on a case's own page", "#/train/f2l/learn/c/f2l-0230"],
  ["in a set", "#/train/f2l/drill/known"],
] as const)
  test(`an answer taken back leaves the case as it was, ${where}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const word = page.locator('[data-part="know-choice"] [data-know="known"]');
    const own = "#/train/f2l/learn/c/f2l-0230";
    await page.goto(at("learn-ten", hash));
    await answer(page, false);
    await page.keyboard.press("z");
    // The question stands again; nobody answers it.
    await expect(action(page, "case-not-yet")).toBeVisible();
    await openHash(page, "#/trainers");
    await expect(part(page, "practice")).toHaveAttribute("data-for", /./);
    await openHash(page, own);
    await expect(word).toHaveAttribute("aria-checked", "true");
    await expect(part(page, "train-case-time")).toHaveText(/4\.20/);
  });

test("G and then Enter marks the cases, and the page stays", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(at("learn-ten", "#/train/f2l/learn"));
  await expect(action(page, "mark-open")).toBeVisible();
  await page.keyboard.press("g");
  await expect(part(page, "mark-sheet")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(action(page, "know-undo")).toBeVisible();
  await expect(page).toHaveURL(/#\/train\/f2l\/learn$/);
});

test("from a try an arrow turns to the next case, and Escape then goes to the list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(at("learn-ten", "#/train/f2l/learn"));
  await page.locator("li[data-case-id] button").nth(6).click();
  const open = part(page, "train-case");
  const name = open.locator("h2").first();
  await expect(name).toHaveText(/^F2L \d+/);
  const was = (await name.textContent()) ?? "";
  await action(page, "case-try").click();
  await expect(action(page, "case-start")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(action(page, "case-try")).toBeVisible();
  await expect(name).not.toHaveText(was);
  await page.keyboard.press("Escape");
  await expect(open).toHaveCount(0);
});
