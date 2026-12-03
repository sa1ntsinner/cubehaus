import type { Locator, Page } from "@playwright/test";
import { test as base, expect } from "./fixtures";
import { choose, enableAlgorithms, sessionButton } from "./helpers";

// The trainers (DESIGN.md section 14c): each one's main way through, with keys on a
// desktop and with fingers on a phone. A test build says the answer in an attribute
// (`data-test-answer`, `data-test-best`), so the test can answer right and wrong on purpose.
const test = base.extend({
  page: async ({ page }, use) => {
    await enableAlgorithms(page);
    await use(page);
  },
});

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const action = (page: Page, name: string) =>
  page.locator(`[data-action="${name}"]`);
const task = (page: Page, trainer: string) =>
  page.locator(`[data-part="tr-task"][data-trainer="${trainer}"]`);

async function open(page: Page, trainer: string, mode = "practice") {
  await page.evaluate((hash) => {
    location.hash = hash;
  }, `#/trainers/${trainer}/${mode}`);
  await expect(page.locator("main[data-part='train']")).toHaveAttribute(
    "data-trainers",
    trainer,
  );
}

/** Answers a place question as the test build says it is. */
async function place(page: Page, name: string, facing: string, kind: string) {
  const picker = page.locator(`[data-part="tr-picker"][data-kind="${kind}"]`);
  await picker
    .locator(`[data-action="tr-place"][data-place="${name}"]`)
    .click();
  await picker
    .locator(`[data-action="tr-face"][data-face="${facing}"]`)
    .click();
}

/** Chooses a level and waits for its first scramble. */
async function level(page: Page, id: string) {
  const was = await part(page, "tr-scramble").textContent();
  await page.locator(`[data-action="tr-level"][data-level="${id}"]`).click();
  await expect(part(page, "tr-scramble")).not.toHaveText(was as string);
}

type PairAnswer = {
  corner: string;
  cornerFacing: string;
  edge: string;
  edgeFacing: string;
  best: string;
  ask: "corner" | "edge" | "pair" | "best";
};
const pairAnswer = async (section: Locator): Promise<PairAnswer> =>
  JSON.parse((await section.getAttribute("data-test-answer")) as string);

async function xcrossByEntry(
  page: Page,
  write: (best: string) => Promise<void>,
) {
  const section = task(page, "xcross");
  await expect(section).toHaveAttribute("data-phase", "plan");
  await expect(part(page, "tr-scramble")).not.toBeEmpty();
  const best = (await section.getAttribute("data-test-best")) as string;
  if (!(await part(page, "tr-field").isVisible()))
    await action(page, "tr-enter").click();
  await write(best);
  await action(page, "tr-primary").click();
  await expect(section).toHaveAttribute("data-phase", "revealed");
  await expect(part(page, "tr-verdict")).toContainText(
    String(best.split(" ").length),
  );
  // The cross and each of the four pairs, shortest first.
  const counts = await part(page, "tr-solutions")
    .locator('[data-part="tr-count"]')
    .allTextContents();
  expect(counts).toHaveLength(5);
  expect(counts.map(Number)).toEqual(
    [...counts.map(Number)].sort((a, b) => a - b),
  );
}

test.describe("on a desktop", () => {
  test("the trainers are reached from Algorithms, and Space starts no attempt there", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(sessionButton(page)).toBeEnabled();
    await action(page, "train").click();
    await choose(action(page, "train-puzzle"), "trainers");
    await expect(page).toHaveURL(/#\/trainers/);
    await expect(page.locator("h1")).toHaveText("Trainers");
    const section = task(page, "xcross");
    await expect(section).toHaveAttribute("data-phase", "plan");
    // The timer under this screen hears nothing of it.
    const timer = page.locator("main[data-phase]");
    const phase = await timer.getAttribute("data-phase");
    await page.locator("h1").click();
    await page.keyboard.down("Space");
    await page.waitForTimeout(500);
    await expect(timer).toHaveAttribute("data-phase", phase as string);
    await page.keyboard.up("Space");
    await page.waitForTimeout(200);
    await expect(timer).toHaveAttribute("data-phase", phase as string);
    await expect(section).toHaveAttribute("data-phase", "plan");
    // The word at the bar's far end leads back to a puzzle's sets; Escape to the timer.
    await choose(action(page, "train-puzzle"), "222");
    await expect(page).toHaveURL(/#\/train\/two-oll\/learn/);
    await open(page, "pll");
    await page.keyboard.press("Escape");
    await expect(page.locator("main[data-part='train']")).toHaveCount(0);
    await expect(page.locator("main[data-phase]")).toBeVisible();
  });

  test("xcross: a typed solution is checked, the answers play on the cube, and the level is kept", async ({
    page,
  }) => {
    await open(page, "xcross");
    const section = task(page, "xcross");
    await expect(section).toHaveAttribute("data-phase", "plan");
    await expect(part(page, "tr-clock")).toHaveText(/^1[0-5]$/);
    const scramble = await part(page, "tr-scramble").textContent();

    // Not a solution: said, and nothing is written down.
    await action(page, "tr-enter").click();
    await part(page, "tr-field").fill("R U hello");
    await part(page, "tr-field").press("Enter");
    await expect(section).toHaveAttribute("data-phase", "plan");
    await expect(part(page, "tr-said")).not.toBeEmpty();
    await part(page, "tr-field").fill("");

    await xcrossByEntry(page, async (best) => {
      await part(page, "tr-field").fill(best);
    });
    // A row plays on the cube, a step at a time.
    const rows = action(page, "tr-solution");
    await rows.nth(1).click();
    await expect(rows.nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(part(page, "tr-step")).toHaveText(/^0\s*\/\s*\d+$/);
    await action(page, "tr-later").click();
    await expect(part(page, "tr-step")).toHaveText(/^1\s*\/\s*\d+$/);
    await action(page, "tr-earlier").click();
    await expect(part(page, "tr-step")).toHaveText(/^0\s*\/\s*\d+$/);
    await expect(part(page, "tr-progress")).toContainText("100%");

    await action(page, "tr-next").click();
    await expect(section).toHaveAttribute("data-phase", "plan");
    await expect(part(page, "tr-scramble")).not.toHaveText(scramble as string);

    // Shown without typing: the person says how it went on their own cube.
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "revealed");
    const shown = await part(page, "tr-scramble").textContent();
    await action(page, "tr-missed").click();
    await expect(part(page, "tr-scramble")).not.toHaveText(shown as string);
    await expect(section).toHaveAttribute("data-phase", "plan");

    // The free pair: the best xcross is as short as the cross.
    await level(page, "free");
    await expect(section).toHaveAttribute("data-phase", "plan");
    await action(page, "tr-primary").click();
    const counts = await part(page, "tr-solutions")
      .locator('[data-part="tr-count"]')
      .allTextContents();
    expect(counts[0]).toBe(counts[1]);
    const free = await part(page, "tr-scramble").textContent();
    await action(page, "tr-worked").click();
    await expect(part(page, "tr-scramble")).not.toHaveText(free as string);
    await choose(action(page, "tr-limit"), "0");
    await page.reload();
    await expect(
      page.locator('[data-action="tr-level"][data-level="free"]'),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(action(page, "tr-limit")).toHaveAttribute("data-value", "0");
    await expect(part(page, "tr-clock")).toHaveText("");
    await expect(part(page, "tr-progress")).not.toBeEmpty();
  });

  test("first pair: a place and its orientation are checked against the cube, then the cross plays", async ({
    page,
  }) => {
    await open(page, "pair");
    const section = task(page, "pair");
    await expect(section).toHaveAttribute("data-phase", "plan");
    await expect(section).toHaveAttribute("data-level", "piece");
    // Nothing chosen: asked to choose.
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "plan");
    let answer = await pairAnswer(section);
    if (answer.ask === "corner")
      await place(page, answer.corner, answer.cornerFacing, "corner");
    else await place(page, answer.edge, answer.edgeFacing, "edge");
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "revealed");
    await expect(part(page, "tr-progress")).toContainText("100%");
    await expect(action(page, "tr-play")).toBeVisible();

    // The pair: the corner right, the edge in the right place turned the other way.
    await level(page, "pair");
    await expect(section).toHaveAttribute("data-level", "pair");
    answer = await pairAnswer(section);
    await place(page, answer.corner, answer.cornerFacing, "corner");
    const other = [...answer.edge].find(
      (face) => face !== answer.edgeFacing,
    ) as string;
    await place(page, answer.edge, other, "edge");
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "revealed");
    await expect(part(page, "tr-verdict")).toContainText(answer.edge);

    // The best pair: the one the solver finds quickest.
    await level(page, "best");
    await expect(section).toHaveAttribute("data-level", "best");
    answer = await pairAnswer(section);
    await page
      .locator(`[data-action="tr-pair"][data-slot="${answer.best}"]`)
      .click();
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "revealed");
    await expect(
      page.locator(`[data-action="tr-pair"][data-slot="${answer.best}"]`),
    ).toHaveAttribute("data-right", "");

    // After the cross: a look for a moment, then the cube is hidden.
    await level(page, "after");
    await expect(section).toHaveAttribute("data-level", "after");
    await expect(part(page, "tr-hidden")).toBeVisible();
    await choose(action(page, "tr-look"), "2");
    await action(page, "tr-primary").click();
    await expect(part(page, "tr-hidden")).toHaveCount(0);
    await expect(part(page, "tr-hidden")).toBeVisible({ timeout: 5000 });
    answer = await pairAnswer(section);
    await page
      .locator(`[data-action="tr-pair"][data-slot="${answer.best}"]`)
      .click();
    await action(page, "tr-primary").click();
    await expect(section).toHaveAttribute("data-phase", "revealed");
  });

  test("first pair: an own cross is taken when it solves the cross", async ({
    page,
  }) => {
    await open(page, "pair");
    const section = task(page, "pair");
    await expect(section).toHaveAttribute("data-phase", "plan");
    const shortest = await part(page, "tr-cross")
      .locator('[data-part="tr-moves"]')
      .textContent();
    await action(page, "tr-own").click();
    await part(page, "tr-field").fill("R U R'");
    await action(page, "tr-own-use").click();
    await expect(part(page, "tr-said")).not.toBeEmpty();
    // The shortest cross with a turn of the top and back before it: still a cross.
    await part(page, "tr-field").fill(`U U' ${shortest}`);
    await action(page, "tr-own-use").click();
    await expect(
      part(page, "tr-cross").locator('[data-part="tr-moves"]'),
    ).toHaveText(`U U' ${shortest}`);
  });

  test("PLL at one look: typed by name, a wrong answer is explained and leads to the case", async ({
    page,
  }) => {
    await open(page, "pll");
    const section = task(page, "pll");
    await expect(section).toHaveAttribute("data-phase", "ask");
    await expect(action(page, "tr-answer")).toHaveCount(21);
    await expect(part(page, "side-view")).toHaveAttribute("role", "img");
    // The picture's name for a screen reader does not say the case.
    const name = (await part(page, "side-view").getAttribute(
      "aria-label",
    )) as string;
    const right = (await section.getAttribute("data-test-answer")) as string;
    expect(name.length).toBeGreaterThan(3);
    expect(name).not.toContain(right);

    await page.keyboard.type(right);
    await expect(part(page, "tr-time")).toContainText(right);
    // The next one comes by itself.
    await expect(section).toHaveAttribute("data-phase", "ask", {
      timeout: 5000,
    });

    const now = (await section.getAttribute("data-test-answer")) as string;
    const wrong = now === "T" ? "Y" : "T";
    // Where the answers stand on the page, whatever is scrolled.
    const stand = () =>
      part(page, "tr-tiles").evaluate((tiles) => {
        const { top, left, width } = tiles.getBoundingClientRect();
        return [Math.round(top + scrollY), Math.round(left), Math.round(width)];
      });
    const box = await stand();
    await page
      .locator(`[data-action="tr-answer"][data-case="${wrong}"]`)
      .click();
    await expect(section).toHaveAttribute("data-phase", "wrong");
    await expect(part(page, "tr-verdict")).toContainText(now);
    await expect(part(page, "tr-verdict")).toContainText(wrong);
    expect(await part(page, "tr-facts").locator("li").count()).toBeGreaterThan(
      1,
    );
    await expect(part(page, "tr-whole")).toBeVisible();
    // Nothing under the picture moved.
    expect(await stand()).toEqual(box);
    await expect(part(page, "tr-weak")).toContainText(now);

    await action(page, "tr-open-case").click();
    await expect(page).toHaveURL(/#\/train\/pll\/learn/);
    await expect(part(page, "train-case").locator("h2")).toHaveText(now);
  });

  test("OLL at one look: by number, within a group", async ({ page }) => {
    await open(page, "oll");
    const section = task(page, "oll");
    await expect(section).toHaveAttribute("data-phase", "ask");
    await expect(action(page, "tr-answer")).toHaveCount(57);
    await page.locator('[data-action="tr-group"][data-group="cross"]').click();
    await expect(action(page, "tr-answer")).toHaveCount(7);
    const right = (await section.getAttribute("data-test-answer")) as string;
    await page.keyboard.type(right.replace("OLL ", ""));
    await page.keyboard.press("Enter");
    await expect(part(page, "tr-time")).toContainText(right);
    await expect(section).toHaveAttribute("data-phase", "ask", {
      timeout: 5000,
    });
    await page.reload();
    await expect(action(page, "tr-answer")).toHaveCount(7);
    await expect(part(page, "tr-progress")).toContainText("100%");
  });

  test("each trainer has a guide, in English and in Russian", async ({
    page,
  }) => {
    for (const id of ["xcross", "pair", "pll", "oll"]) {
      await open(page, id, "guide");
      const guide = page.locator(`[data-part="tr-guide"][data-guide="${id}"]`);
      await expect(guide.locator("h2").first()).toBeVisible();
      expect(await guide.locator("p").count()).toBeGreaterThan(2);
    }
    await open(page, "pll", "guide");
    const table = page.locator('[data-part="tr-table"][data-table="pll"]');
    await expect(table.locator('[data-part="side-view"]')).toHaveCount(71);
    const link = page.locator('[data-part="tr-links"] a').first();
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("href", /^https:\/\//);
    await action(page, "trainer-mode").first().click();
    await expect(task(page, "pll")).toBeVisible();

    await page.goto("/?state=train-learn&lang=ru#/trainers/xcross/guide");
    await expect(page.locator("h1")).toHaveText("Тренажёры");
    await expect(page.locator('[data-part="tr-guide"] h2').first()).toHaveText(
      "X-кросс",
    );
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 393, height: 852 }, hasTouch: true });

  test("the set sheet leads to a trainer, and nothing is wider than the screen", async ({
    page,
  }) => {
    await page.goto("/#/train");
    await choose(action(page, "train-puzzle"), "trainers");
    await expect(page).toHaveURL(/#\/trainers/);
    for (const [id, mode] of [
      ["pair", "practice"],
      ["xcross", "practice"],
      ["pll", "practice"],
      ["oll", "practice"],
      ["pll", "guide"],
      ["xcross", "guide"],
    ] as const) {
      await open(page, id, mode);
      await expect(
        mode === "guide" ? part(page, "tr-guide") : task(page, id),
      ).toBeVisible();
      await expect(
        task(page, id).and(page.locator('[data-phase="loading"]')),
      ).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
        `${id} ${mode}`,
      ).toBeLessThanOrEqual(0);
    }
  });

  test("on the narrowest phone the list of sets names the trainers", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/#/train");
    await action(page, "train-set-open").tap();
    await page.locator('[data-action="train-set"][data-trainer="pair"]').tap();
    await expect(page).toHaveURL(/#\/trainers\/pair\/practice/);
    await expect(task(page, "pair")).toHaveAttribute("data-phase", "plan");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });

  test("xcross: the solution is written with the move keys", async ({
    page,
  }) => {
    await open(page, "xcross");
    await xcrossByEntry(page, async (best) => {
      const pad = part(page, "tr-pad");
      await expect(pad).toBeVisible();
      await expect(part(page, "tr-field")).toHaveAttribute("inputmode", "none");
      for (const move of best.split(" ")) {
        await pad.locator(`[data-key="${move[0]}"]`).tap();
        if (move[1]) await pad.locator(`[data-key="${move[1]}"]`).tap();
      }
      // One key too many, taken back.
      await pad.locator('[data-key="R"]').tap();
      await pad.locator('[data-key="erase"]').tap();
      await expect(part(page, "tr-field")).toHaveValue(best);
    });
    for (const key of await part(page, "tr-pad").locator("button").all()) {
      const box = await key.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box?.width).toBeGreaterThanOrEqual(44);
    }
  });

  test("first pair and PLL: answered with a finger, on targets large enough", async ({
    page,
  }) => {
    await open(page, "pair");
    const section = task(page, "pair");
    await expect(section).toHaveAttribute("data-phase", "plan");
    const answer = await pairAnswer(section);
    const kind = answer.ask === "corner" ? "corner" : "edge";
    const picker = page.locator(`[data-part="tr-picker"][data-kind="${kind}"]`);
    const large = async (targets: Locator) => {
      for (const target of await targets.all()) {
        const box = await target.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect(box?.width).toBeGreaterThanOrEqual(44);
      }
    };
    await large(picker.locator('[data-action="tr-place"]'));
    await picker
      .locator(
        `[data-action="tr-place"][data-place="${kind === "corner" ? answer.corner : answer.edge}"]`,
      )
      .tap();
    await large(picker.locator('[data-action="tr-face"]'));
    await picker
      .locator(
        `[data-action="tr-face"][data-face="${kind === "corner" ? answer.cornerFacing : answer.edgeFacing}"]`,
      )
      .tap();
    await action(page, "tr-primary").tap();
    await expect(section).toHaveAttribute("data-phase", "revealed");

    await open(page, "pll");
    const look = task(page, "pll");
    await expect(look).toHaveAttribute("data-phase", "ask");
    const right = (await look.getAttribute("data-test-answer")) as string;
    const tile = page.locator(
      `[data-action="tr-answer"][data-case="${right}"]`,
    );
    const box = await tile.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
    await tile.tap();
    await expect(part(page, "tr-time")).toContainText(right);
  });
});
