import { cubeState } from "@cubehaus/cube";
import type { Page } from "@playwright/test";
import { PLL_BOOK } from "../src/trainers/pll-book";
import { expect, test } from "./fixtures";

/**
 * Learning and practising (DESIGN.md section 14c): each check is something a person comes
 * to do, from the first day to a fast solver's, by touch on a phone and from the keys on a
 * desktop.
 */
/** Seventeen to twenty-two turns of the six sides, as a scramble of the timer is. */
const ORDINARY = /^([UDLRFB][2']? ){16,21}[UDLRFB][2']?$/;
const twoLayers = (moves: string) => {
  const cube = cubeState(3, moves);
  return (["F", "R", "B", "L"] as const).every((side) =>
    cube[side].slice(3).every((cell) => cell === side),
  );
};
const at = (state: string, hash = "", language = "en") =>
  `/?state=${state}&algorithms=1&lang=${language}&theme=dark${hash}`;
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const action = (page: Page, name: string) =>
  page.locator(`[data-action="${name}"]`);
const go = (page: Page) =>
  page
    .locator('[data-part="part-foot"]')
    .locator('> [data-weight="primary"], > :only-child')
    .first();
const openPractice = async (page: Page, section = "learn") => {
  await action(page, "trainers").click();
  await expect(part(page, "practice")).toHaveAttribute("data-for", /./);
  const tab = page.locator(`[role="tab"][data-section="${section}"]`);
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
};
const known = (page: Page, id: string) =>
  page.locator(`[data-case-id="${id}"] button[data-know]`).first();
/** A hand still coming down after the stop is no answer: a moment passes first. */
async function answer(page: Page, worked: boolean) {
  await page.waitForTimeout(400);
  await action(page, worked ? "case-worked" : "case-not-yet").click();
}
/** The try, by the clock or without it as the first ones are, and what is said of it. */
async function attempt(page: Page, worked: boolean) {
  const plain = action(page, "case-done");
  await expect(plain.or(action(page, "case-start"))).toBeVisible();
  if (await plain.isVisible()) await plain.click();
  else {
    await action(page, "case-start").click();
    await expect(action(page, "case-stop")).toBeVisible();
    await page.waitForTimeout(120);
    await action(page, "case-stop").click();
  }
  await answer(page, worked);
}
/** The short set to its end, everything right unless `missed` says otherwise. */
async function toTheEnd(
  page: Page,
  missed: (n: number) => boolean = () => false,
) {
  for (let n = 0; n < 40; n++) {
    await expect(
      action(page, "case-try")
        .or(action(page, "case-start"))
        .or(action(page, "case-done"))
        .or(action(page, "run-on")),
    ).toBeVisible();
    if (await action(page, "run-on").isVisible()) return;
    if (await action(page, "case-try").isVisible())
      await action(page, "case-try").click();
    await attempt(page, !missed(n));
  }
  throw new Error("The set did not end by itself");
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("day one: one place, the cross is what to learn, and one press begins it", async ({
    page,
  }) => {
    await page.goto(at("empty"));
    await expect(action(page, "train")).toHaveCount(0);
    await openPractice(page);
    await expect(part(page, "practice")).toHaveAttribute("data-for", "learner");
    // The parts of the solve in their order, first of all the sets there are.
    await expect(page.locator("[data-solve-part]")).toHaveText([
      "Cross",
      "F2L",
      "OLL",
      "PLL",
    ]);
    expect(
      await part(page, "practice-puzzles")
        .locator("li a")
        .evaluateAll((all) =>
          all.slice(0, 4).every((a) => a.hasAttribute("data-solve-part")),
        ),
    ).toBe(true);
    await expect(go(page)).toHaveText("Learn the cross");
    await go(page).click();
    // What a cross is, and moves that play on the cube over them.
    await expect(part(page, "lesson").locator("h1")).toContainText(
      "four white edges",
    );
    await action(page, "case-play").click();
    await expect(part(page, "case-stage")).toHaveAttribute("data-made", "3");
  });

  test("day one from F2L: the button leads there on the next visit, whether anything was tried or not", async ({
    page,
  }) => {
    const open = (name: string) =>
      part(page, "practice-puzzles")
        .getByRole("link", { name, exact: true })
        .click();
    await page.goto(at("empty"));
    await openPractice(page);
    await expect(go(page)).toHaveText("Learn the cross");
    // She makes a cross already: F2L is what she opens, and only looks at it.
    await open("F2L");
    await expect(part(page, "part-title").locator("h1")).toHaveText("F2L");
    // In view: gone back from before that, it was not opened.
    await expect(part(page, "part-title")).toBeInViewport();
    await page.waitForFunction(() => !document.documentElement.dataset.nav);
    await page.goBack();
    await expect(go(page)).toHaveText("Learn F2L");
    await page.goto(at("empty"));
    await openPractice(page);
    await expect(go(page)).toHaveText("Learn F2L");
    // The first idea begun and left: a look at PLL after it takes her nowhere else.
    await go(page).click();
    await expect(part(page, "lesson").locator("h1")).toContainText("a pair");
    await page.goBack();
    await open("PLL");
    await expect(part(page, "part-title").locator("h1")).toHaveText("PLL");
    await page.goBack();
    await expect(go(page)).toHaveText("Learn F2L");
  });

  // The row slides in under a mouse that has not moved since it pressed Practice.
  test("a quick look at F2L with the mouse left on Practice's name counts at once", async ({
    page,
  }) => {
    await page.goto(at("empty"));
    await action(page, "trainers").first().click();
    await expect(go(page)).toHaveText("Learn the cross");
    await page.waitForFunction(() => !document.documentElement.dataset.nav);
    await page.locator('[data-solve-part="f2l"]').click();
    await expect(part(page, "part-title")).toBeInViewport();
    await page.waitForFunction(() => !document.documentElement.dataset.nav);
    await page.goBack();
    await expect(go(page)).toHaveText("Learn F2L");
  });

  test("the first pair: what it is, how it goes in, then her own cube and the next one", async ({
    page,
  }) => {
    await page.goto(at("learn-pairs"));
    await openPractice(page);
    await expect(go(page)).toContainText("F2L");
    await go(page).click();
    await expect(part(page, "lesson").locator("h1")).toContainText("a pair");
    const moves = (await part(page, "play-move").allTextContents())
      .join(" ")
      .trim();
    expect(moves).toBe("U R U' R'");
    await action(page, "case-play").click();
    await expect(part(page, "case-stage")).toHaveAttribute("data-made", "4");
    // The pair stands solved a moment, and the case comes back under its own words.
    await expect(part(page, "case-stage")).not.toHaveAttribute(
      "data-made",
      /.*/,
    );
    // Her cube: how to set the case up, with the picture still there.
    await action(page, "case-try").click();
    // An ordinary scramble, and the moves she was shown solve the pair after it.
    const setup = action(page, "train-setup");
    await expect(setup).toHaveAttribute("data-value", ORDINARY);
    expect(
      twoLayers(`${await setup.getAttribute("data-value")} U R U' R'`),
    ).toBe(true);
    await expect(part(page, "case-stage")).toBeVisible();
    await action(page, "case-done").click();
    await expect(part(page, "try-moves")).toHaveText("U R U' R'");
    await answer(page, true);
    // The next one comes by itself: another case, shown before it is asked for.
    await expect(part(page, "run-see").locator("h1")).toHaveText("F2L 4");
    await expect(action(page, "case-try")).toBeVisible();
  });

  test("ten minutes: a set ends by itself, says what became of each case, and what follows", async ({
    page,
  }) => {
    await page.goto(at("learn-ten"));
    await openPractice(page);
    await expect(go(page)).toHaveText("Go on with F2L");
    await go(page).click();
    await toTheEnd(page);
    // The last idea went right, and F2L has cases left: the way on stays in it.
    await expect(
      part(page, "ideas").locator('a[data-know="known"]'),
    ).toHaveCount(2);
    await expect(go(page)).toHaveText("Go on with F2L");
    await go(page).click();
    await expect(
      page.locator('main[data-set="f2l"] [data-case-now]'),
    ).toBeVisible();
    await expect(part(page, "lesson")).toHaveCount(0);
  });

  test("what do I know so far: the parts, a part's cases and a case say one thing", async ({
    page,
  }) => {
    await page.goto(at("learn-ten"));
    await openPractice(page);
    await page.locator('[data-solve-part="f2l"]').click();
    const tiles = part(page, "train-case-list").locator("li");
    await expect(tiles.first().locator("button")).toHaveAttribute(
      "data-know",
      "known",
    );
    const id = (await tiles
      .filter({ has: page.locator('button[data-know="new"]') })
      .first()
      .getAttribute("data-case-id")) as string;
    await known(page, id).click();
    const choice = part(page, "train-case").locator(
      '[data-part="know-choice"] [aria-checked="true"]',
    );
    await expect(choice).toHaveAttribute("data-know", "new");
    // Done once: Learning, here and on the list, without being asked.
    await action(page, "case-try").click();
    await attempt(page, true);
    await expect(action(page, "case-start")).toBeVisible();
    await action(page, "case-show").click();
    await expect(choice).toHaveAttribute("data-know", "learning");
    // Said to be known: known, until it goes wrong.
    await part(page, "train-case")
      .locator('[data-action="know"][data-know="known"]')
      .click();
    await expect(choice).toHaveAttribute("data-know", "known");
    await action(page, "case-try").click();
    await attempt(page, false);
    await expect(choice).toHaveAttribute("data-know", "learning");
    await action(page, "train-case-close").click();
    await expect(known(page, id)).toHaveAttribute("data-know", "learning");
  });

  test("a fast solver's PLL is its groups, with no short path over them", async ({
    page,
  }) => {
    await page.goto(at("learn-fast", "#/train/pll/learn"));
    await expect(part(page, "train-group-name").first()).toBeVisible();
    await expect(
      page.locator('[data-part="train-group"][data-group-id="2-look"]'),
    ).toHaveCount(0);
  });

  test("the short PLL is six cases, first in its list and first in its set", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/train/pll/learn"));
    await expect(part(page, "train-group-name").first()).toHaveText(
      "Start here: six algorithms are enough",
    );
    const six = await part(page, "train-case-list")
      .first()
      .locator("li")
      .evaluateAll((all) =>
        all.map((each) => (each as HTMLElement).dataset.caseId),
      );
    expect(six).toHaveLength(6);
    await go(page).click();
    // What PLL is comes first, on the first of the six.
    await expect(part(page, "lesson").locator("h1")).toContainText(
      "PLL puts them there",
    );
    await expect(page.locator("main [data-case-now]")).toHaveAttribute(
      "data-case-now",
      six[0] as string,
    );
  });

  test("only what is being learnt is asked for again, and nothing more than two new", async ({
    page,
  }) => {
    await page.goto(at("learn-pairs", "#/train/pll/learn"));
    for (const n of [0, 1, 2]) {
      await part(page, "train-case-list").locator("li button").nth(n).click();
      await part(page, "train-case")
        .locator('[data-action="know"][data-know="learning"]')
        .click();
      await action(page, "train-case-close").click();
    }
    await expect(go(page)).toHaveText("Go on with PLL");
    await go(page).click();
    await toTheEnd(page);
    // Three being learnt and two new ones: five, and the set is over.
    await expect(part(page, "run-end").locator("li")).toHaveCount(5);
  });

  test("a case has one picture: in the list, on its page and in the try", async ({
    page,
  }) => {
    await page.goto(at("learn-ten", "#/train/pll/learn"));
    const drawn = (scope: string) =>
      page
        .locator(`${scope} [data-part="know-picture"] path[fill^="var(--pz"]`)
        .evaluateAll((all) => all.map((each) => each.getAttribute("fill")));
    await action(page, "mark-open").click();
    await action(page, "mark-go").click();
    for (const n of [1, 5, 12]) {
      const tile = part(page, "train-case-list").locator("li").nth(n);
      const id = await tile.getAttribute("data-case-id");
      const listed = await drawn(`li[data-case-id="${id}"]`);
      expect(listed.length).toBeGreaterThan(20);
      await tile.locator("button").click();
      expect(
        await drawn('[data-part="train-case"] [data-part="case-stage"]'),
      ).toEqual(listed);
      await action(page, "case-try").click();
      await expect(
        page.locator('[data-action="train-setup"][data-value]'),
      ).toBeVisible();
      // On the cube the scramble left, the same case: at most the top stands turned, which
      // passes every side's colour on to the next one.
      const tried = await drawn(
        '[data-part="train-case"] [data-part="case-stage"]',
      );
      const turned = [0, 1, 2, 3].map((by) =>
        listed.map((fill) => {
          const side = "FRBL".indexOf(fill?.at(-2) ?? "");
          return side < 0 ? fill : `var(--pz-${"FRBL"[(side + by) % 4]})`;
        }),
      );
      expect(turned).toContainEqual(tried);
      // Back from the try is the case, and from the case its list.
      await action(page, "train-case-close").click();
      await expect(action(page, "case-try")).toBeVisible();
      await action(page, "train-case-close").click();
      await expect(tile).toBeVisible();
    }
  });

  for (const size of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
  ])
    test(`every section of the first screen fits ${size.width} and has its button in sight`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      for (const [state, language] of [
        ["empty", "ru"],
        ["learn-ten", "en"],
        ["learn-fast", "ru"],
      ] as const)
        for (const section of ["learn", "exercises"]) {
          await page.goto(at(state, `#/trainers/${section}`, language));
          await expect(part(page, "practice")).toHaveAttribute("data-for", /./);
          if (section === "learn")
            await expect(go(page)).toBeInViewport({ ratio: 1 });
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - innerWidth,
            ),
            `${state} ${section}`,
          ).toBeLessThanOrEqual(0);
          // Both names are read whole, or the row says that it goes on.
          // Its edges are measured: WebKit's ratio is short by a third of a pixel there.
          await expect
            .poll(
              () =>
                page
                  .locator('[role="tab"][aria-selected="true"]')
                  .evaluate((tab) => {
                    const own = tab.getBoundingClientRect();
                    const row = tab
                      .closest('[data-look="segmented"]')
                      ?.getBoundingClientRect();
                    return Math.max(
                      -own.left,
                      own.right - innerWidth,
                      (row?.left ?? Infinity) - own.left,
                      own.right - (row?.right ?? -Infinity),
                      -own.top,
                      own.bottom - innerHeight,
                    );
                  }),
              { message: `${state} ${section}: the name is cut` },
            )
            .toBeLessThan(0.5);
        }
    });

  test("a fast solver: the button goes on with the set tried last, and no case is named", async ({
    page,
  }) => {
    await page.goto(at("learn-fast"));
    await action(page, "trainers").click();
    await expect(part(page, "practice")).toHaveAttribute("data-for", "expert");
    await expect(page.locator('[role="tab"]')).toHaveText([
      "Learn",
      "Exercises",
    ]);
    await expect(go(page)).toHaveText("Go on with COLL");
    await go(page).click();
    await expect(page).toHaveURL(/#\/train\/coll\/drill$/);
    await expect(part(page, "run-progress")).toBeVisible();
    // Another set tried: the button is that one's from then on.
    await page.goto(at("learn-fast", "#/train/oll/drill"));
    if (await action(page, "case-try").isVisible())
      await action(page, "case-try").click();
    await action(page, "case-start").or(action(page, "case-done")).click();
    await page.waitForTimeout(500);
    if (await action(page, "case-stop").isVisible())
      await action(page, "case-stop").click();
    await page.waitForTimeout(400);
    await action(page, "case-worked").click();
    await page.evaluate(() => {
      location.hash = "#/trainers";
    });
    await expect(go(page)).toHaveText("Go on with OLL");
  });

  test("a fast solver who has tried nothing is not told to learn OLL", async ({
    page,
  }) => {
    await page.goto(at("learn-swift", "#/trainers"));
    await expect(part(page, "practice")).toHaveAttribute("data-for", "expert");
    await expect(go(page)).toHaveText("Practise PLL");
    await go(page).click();
    await expect(page).toHaveURL(/#\/train\/pll\/drill$/);
    // Its own page calls it the same.
    await page.goto(at("learn-swift", "#/train/pll/learn"));
    await expect(go(page)).toHaveText("Practise PLL");
  });

  test("a new subset of ZBLL: found, opened and learnt from its first case", async ({
    page,
  }) => {
    await page.goto(at("learn-fast", "#/trainers"));
    await action(page, "practice-find").click();
    await part(page, "everything-field").fill("zbll");
    const found = part(page, "everything-list").getByRole("link");
    await expect(found).toHaveCount(1);
    // A finger: the field lets go and the link is pressed in one touch.
    await found.tap();
    await page.locator('[data-group="t"] button').click();
    await go(page).click();
    await expect(part(page, "run-see")).toBeVisible();
    await expect(part(page, "run-see").locator("h1")).toHaveText("T 1-1");
  });
});

test.describe("with a mouse", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  // Its code here already, Practice reads for itself before what the press reads ahead has
  // begun. That read, left over, must not stand in for the visit. Chromium alone can be
  // slowed down.
  for (const slower of [1, 4])
    test(`a look at F2L however short counts on the way back, ${slower}x slower`, async ({
      page,
      browserName,
    }) => {
      test.skip(slower > 1 && browserName !== "chromium", "CDP is Chromium's");
      await page.goto(at("empty"));
      // At rest the timer has fetched Practice, so the press finds its code here.
      await page.waitForLoadState("networkidle");
      if (slower > 1) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: slower });
      }
      await action(page, "trainers").first().click();
      await expect(go(page)).toHaveText("Learn the cross");
      await page.locator('[data-solve-part="f2l"]').click();
      await expect(part(page, "part-title")).toBeInViewport();
      await page.goBack();
      await expect(go(page)).toHaveText("Learn F2L");
    });
});

test.describe("from the keys", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Practice from the keys: the set in hand, a part, a case by its name", async ({
    page,
  }) => {
    await page.goto(at("learn-fast"));
    await expect(page.locator("main[data-phase]")).toBeVisible();
    // Shift with it is no key of its own: nothing starts from the timer.
    await page.keyboard.press("Shift+Q");
    await page.waitForTimeout(300);
    await expect(page).not.toHaveURL(/#\/tr/);
    await page.keyboard.press("q");
    await expect(part(page, "practice")).toHaveAttribute("data-for", "expert");
    for (const key of ["w", "e", "z", "Shift+Q"])
      await page.keyboard.press(key);
    await expect(page).toHaveURL(/#\/trainers$/);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#\/train\/coll\/drill$/);
    await page.keyboard.press("Escape");
    await expect(part(page, "practice-puzzles")).toBeVisible();
    await page.keyboard.press("4");
    await expect(part(page, "part-title").locator("h1")).toHaveText("PLL");
    await page.keyboard.press("Escape");
    await expect(part(page, "practice-puzzles")).toBeVisible();
    await page.keyboard.press("/");
    await expect(part(page, "everything-field")).toBeFocused();
    await page.keyboard.type("oll 27");
    await expect(
      page.locator('[data-section="cases"] [data-entry]'),
    ).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(part(page, "train-case").locator("h2")).toContainText(
      "OLL 27",
    );
  });

  test("a whole try without the mouse", async ({ page }) => {
    await page.goto(at("learn-fast", "#/train/pll/learn"));
    await expect(go(page)).toBeVisible();
    await page.locator('[data-part="know-filter"] [data-know="slow"]').click();
    await expect(go(page)).toHaveText("Practise the slow ones");
    await go(page).press("Enter");
    // Nothing to start before the scramble is there.
    await expect(action(page, "case-start")).toBeEnabled();
    // Held and let go, as on the timer; then pressed to stop, and once more: it worked.
    await page.keyboard.down("Space");
    await page.waitForTimeout(700);
    await page.keyboard.up("Space");
    await expect(action(page, "case-stop")).toBeVisible();
    await page.waitForTimeout(150);
    await page.keyboard.press("Space");
    await expect(part(page, "try-moves")).toBeVisible();
    const first = await part(page, "try-moves").textContent();
    await page.waitForTimeout(400);
    await page.keyboard.press("Space");
    await expect(action(page, "case-start")).toBeEnabled();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
    await page.keyboard.press("Space");
    await expect(part(page, "try-moves")).not.toHaveText(first as string);
    // Not yet: the same case is shown again, its moves played.
    await page.waitForTimeout(400);
    await page.keyboard.press("m");
    await expect(part(page, "run-see")).toBeVisible();
    await expect(part(page, "case-stage")).toHaveAttribute("data-made", /./);
    await page.keyboard.press("?");
    await expect(
      part(page, "keys-sheet").or(page.locator("dialog[open]")),
    ).toBeVisible();
  });

  test("the words for a case are the keys 1, 2 and 3", async ({ page }) => {
    await page.goto(at("learn-pairs", "#/train/pll/learn/c/pll-03210132"));
    const choice = part(page, "train-case").locator(
      '[data-part="know-choice"] [aria-checked="true"]',
    );
    await expect(choice).toHaveAttribute("data-know", "new");
    for (const [key, know] of [
      ["2", "learning"],
      ["3", "known"],
      ["1", "new"],
    ] as const) {
      await page.keyboard.press(key);
      await expect(choice).toHaveAttribute("data-know", know);
      await expect(known(page, "pll-03210132")).toHaveAttribute(
        "data-know",
        know,
      );
    }
  });
});

test.describe("what an older build kept", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the algorithm chosen, one's own, the results and the ticks are all there", async ({
    page,
  }) => {
    await page.goto(at("learn-fast", "#/train/pll/learn/c/pll-03210132"));
    // The second algorithm was chosen for the T perm: it is the one in use, and first.
    const rows = part(page, "train-case").locator('[data-action="train-alg"]');
    await expect(rows.first()).toHaveAttribute("aria-checked", "true");
    await expect(rows.nth(1)).toHaveAttribute(
      "data-value",
      "R U R' U' R' F R2 U' R' U' R U R' F'",
    );
    // One of his own stands among them, and only that one can be taken out.
    await expect(action(page, "train-own-remove")).toHaveCount(1);
    await expect(
      part(page, "train-case")
        .locator('[data-action="train-alg"]')
        .filter({ hasText: "r' F' r F U' R U R2 F' R U R U' R'" }),
    ).toBeVisible();
    // Its results: its usual time, and Known by how it was remembered.
    await expect(part(page, "train-case-time")).toHaveText(/^\s*\d\.\d\d$/);
    await expect(known(page, "pll-03210132")).toHaveAttribute(
      "data-know",
      "known",
    );
    // Twelve of COLL were ticked and six of them known: the others are being learnt.
    await page.goto(at("learn-fast", "#/train/coll/learn"));
    await expect(
      part(page, "train-case-list").locator('button[data-know="learning"]'),
    ).toHaveCount(6);
  });

  test("every address opens the thing it named", async ({ page }) => {
    for (const [old, now, seen] of [
      ["#/train", "#/trainers", '[data-part="practice"]'],
      ["#/train/pll", "#/train/pll/learn", '[data-part="train-cases"]'],
      ["#/train/pll/drill", null, '[data-part="run"]'],
      ["#/train/pll/review", null, '[data-part="run"]'],
      [
        "#/train/pll/drill/c/pll-03210132",
        "#/train/pll/learn/c/pll-03210132",
        '[data-part="train-case"][data-act="try"]',
      ],
      ["#/train/ollcp/learn/12", null, '[data-part="train-case-list"]'],
      ["#/train/f2l/learn/scdb/3", null, '[data-part="train-case"]'],
      ["#/train/f2l/learn/v1/f2l-0120/1", null, '[data-part="train-case"]'],
      ["#/train/paste", null, "main:not([data-phase])"],
      ["#/trainers/cross/practice/cross", null, "main[data-trainers]"],
      ["#/trainers/cross/practice/pair", null, "main[data-trainers]"],
      ["#/trainers/xcross/practice", null, "main[data-trainers]"],
      ["#/trainers/f2l/practice/first", null, "main[data-trainers]"],
      ["#/trainers/f2l/practice/free", null, "main[data-trainers]"],
      ["#/trainers/f2l/practice/keyhole", null, "main[data-trainers]"],
      ["#/trainers/f2l/practice/cases", null, "main[data-trainers]"],
      ["#/trainers/pair/practice", null, "main[data-trainers]"],
      ["#/trainers/pll/practice", null, "main[data-trainers]"],
      ["#/trainers/pll/practice/cube", null, "main[data-trainers]"],
      ["#/trainers/pll/practice/attack", null, "main[data-trainers]"],
      ["#/trainers/oll/practice", null, "main[data-trainers]"],
      ["#/trainers/coll/practice", null, "main[data-trainers]"],
      ["#/trainers/slow/practice", null, "main[data-trainers]"],
      ["#/trainers/oll/guide", null, '[data-part="tr-guide"]'],
      // PLL's book waits for the owner's eye (trainers/pll-book.ts): its addresses, a
      // shape's too, are PLL's list.
      ...(PLL_BOOK
        ? []
        : ([
            ["#/trainers/pll/guide", "#/train/pll/learn", "li[data-case-id]"],
            [
              "#/trainers/pll/guide/lights-block",
              "#/train/pll/learn",
              "li[data-case-id]",
            ],
          ] as const)),
    ] as const) {
      await page.goto(at("learn-fast", old));
      await expect(page.locator(seen).first(), old).toBeVisible();
      if (now) expect(await page.evaluate(() => location.hash), old).toBe(now);
    }
  });

  test("everything there was to practise is in one of the two sections or a press past it", async ({
    page,
  }) => {
    const routes: (string | null)[] = [];
    for (const [route, first] of [
      ["#/trainers/learn", "practice-puzzles"],
      ["#/trainers/exercises", "practice-exercises"],
      ["#/trainers/review/pll", "drills"],
      ["#/trainers/review/oll", "drills"],
    ] as const) {
      await page.goto(at("learn-fast", route));
      await expect(part(page, first).locator("a").first()).toBeVisible();
      const folded = page.locator(
        '[data-action="practice-fold"][aria-expanded="false"]',
      );
      while (await folded.count()) await folded.first().click();
      routes.push(
        ...(await page
          .locator("main a")
          .evaluateAll((all) => all.map((a) => a.getAttribute("href")))),
      );
    }
    for (const route of [
      "#/trainers/cross/practice/cross",
      "#/trainers/cross/practice/pair",
      "#/trainers/xcross/practice",
      "#/trainers/f2l/practice/first",
      "#/trainers/f2l/practice/free",
      "#/trainers/f2l/practice/keyhole",
      "#/trainers/f2l/practice/cases",
      "#/trainers/pair/practice",
      "#/trainers/pll/practice/recognise",
      "#/trainers/pll/practice/cube",
      "#/trainers/pll/practice/attack",
      "#/trainers/pll/practice/predict",
      "#/trainers/oll/practice/recognise",
      "#/trainers/oll/practice/cube",
      "#/trainers/oll/practice/attack",
      "#/trainers/slow/practice",
      "#/today",
      "#/train/coll/learn",
      "#/train/cmll/learn",
      "#/train/zbll/learn",
      "#/train/two-cll/learn",
      "#/train/two-anti/learn",
      "#/train/four-parity/learn",
      "#/train/five-l2e/learn",
      "#/train/oh-pll/learn",
    ])
      expect(routes, route).toContain(route);
  });
});
