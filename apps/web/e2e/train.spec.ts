import type { Page } from "@playwright/test";
import { attempt } from "./drill-attempt";
import { test as base, expect } from "./fixtures";
import {
  choose,
  createSession,
  drillBy,
  enableAlgorithms,
  inSetup,
  openSet,
  sessionButton,
} from "./helpers";

// The sets, their cases and the drill on the cube (DESIGN.md sections 14a and 14c). What a
// person comes to Practice for is in learn.spec.ts.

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
const tiles = (page: Page) =>
  page.locator('[data-part="train-case-list"] li[data-case-id]');
/** A case's tile, whatever is known of it. */
const tileOf = (page: Page, label: string) =>
  page.locator(
    `[data-part="train-case-list"] li button[aria-label^="${label},"]`,
  );
const knowOf = (page: Page, as: string) =>
  page.locator(
    `[data-part="train-case"] [data-action="know"][data-know="${as}"]`,
  );
const setUp = (page: Page) => action(page, "train-setup");

/** The case is opened and said to be learnt: the exercises take it. */
async function learnCase(page: Page, label: string) {
  await tileOf(page, label).click();
  await expect(part(page, "train-case").locator("h2")).toContainText(label);
  await knowOf(page, "learning").click();
  await expect(knowOf(page, "learning")).toHaveAttribute(
    "aria-checked",
    "true",
  );
}
const drill = (page: Page, set: string) =>
  page.goto(
    `/#/trainers/${set}/practice${set === "pll" || set === "oll" ? "/cube" : ""}`,
  );

test("a picture drill records recognition and execution apart from solves", {
  tag: "@smoke",
}, async ({ page }) => {
  await page.goto("/#/train/pll/learn");
  // Every PLL case, each with how to recognise it and its algorithms.
  await expect(tiles(page)).toHaveCount(21);
  await learnCase(page, "T");
  await expect(part(page, "train-recognise")).not.toBeEmpty();
  await expect(action(page, "train-alg").first()).toContainText("R U R'");
  await learnCase(page, "Y");

  await drill(page, "pll");
  await drillBy(page, "picture");
  await expect(part(page, "train-picture").locator("svg")).toBeVisible();
  for (let i = 0; i < 4; i++) {
    await attempt(page);
    const time = await part(page, "train-time").textContent();
    // The hold does not count: about the quarter second between start and stop.
    expect(Number(time)).toBeGreaterThanOrEqual(0.2);
    expect(Number(time)).toBeLessThan(2);
    expect(["T", "Y"]).toContain(await part(page, "train-label").textContent());
    // M marks it missed; the time turns hollow.
    await page.keyboard.press("KeyM");
    await expect(action(page, "train-missed")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(part(page, "train-time")).toHaveAttribute("data-missed", "");
    await page.keyboard.press("Space");
  }

  // The list says the same of both after a reload.
  await page.goto("/#/train/pll/learn");
  await page.reload();
  await expect(
    part(page, "train-case-list").locator('button[data-know="learning"]'),
  ).toHaveCount(2);

  // None of it is a solve: the timer's averages and Progress are untouched.
  await page.goto("/#/");
  await expect(sessionButton(page)).toBeEnabled();
  await expect(
    page.locator('[data-part="solves"] [data-solve-id]'),
  ).toHaveCount(0);
  await action(page, "progress").click();
  await expect(page).toHaveURL(/#\/progress$/);
  await expect(page.locator('[data-part="progress-empty"]')).toBeVisible();
});

test("the drill's panel opens from the keyboard, keeps its keys and gives them back", async ({
  page,
}) => {
  await drill(page, "pll");
  const area = part(page, "train-drill");
  await expect(area).toHaveAttribute("data-phase", "shown");
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await action(page, "tr-setup").focus();
  await page.keyboard.press("Space");
  const panel = part(page, "tr-setup-panel");
  await expect(panel).toBeVisible();
  const split = panel.locator('[data-action="train-split"]');
  await split.focus();
  await page.keyboard.press("Space");
  await expect(split).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Space");
  await expect(split).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(action(page, "tr-setup")).toBeFocused();
  await expect(area).toHaveAttribute("data-phase", "shown");
});

test("a scramble drill records execution only, and the way of showing is remembered", async ({
  page,
}) => {
  await page.goto("/#/train/pll/learn");
  await learnCase(page, "Ua");
  await drill(page, "pll");
  const ready = async () =>
    expect(part(page, "train-scramble")).toHaveAttribute("data-ready", "true", {
      timeout: 20_000,
    });
  await ready();
  await attempt(page);
  // With a scramble the person sees the case on the cube, which nothing here sees.
  await expect(part(page, "train-numbers")).toHaveCount(0);
  await expect(part(page, "train-label")).toHaveText("Ua");
  await page.keyboard.press("Space");
  await drillBy(page, "picture");
  await page.reload();
  await expect(part(page, "train-picture")).toBeVisible();
});

test("every case of a set can be drilled before any is learnt", async ({
  page,
}) => {
  await drill(page, "oll");
  await drillBy(page, "picture");
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText(/^OLL \d+$/);
  await page.keyboard.press("Space");
  await attempt(page);
});

test("rapid Next presses advance the whole drill by one case", async ({
  page,
}) => {
  await page.goto("/?test-turn=0#/trainers/oll/practice/cube");
  await drillBy(page, "picture");
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText("OLL 1");
  await action(page, "train-next").evaluate((next: HTMLButtonElement) => {
    next.click();
    next.click();
  });
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText("OLL 2");
});

test("the colour held on top colours every case picture", async ({ page }) => {
  // Yellow on top by default; a case not known is only a line, so it is known here.
  await page.goto("/#/train/pll/learn");
  await page.locator('[data-action="mark-open"]').click();
  await page.locator('[data-action="mark-go"]').click();
  const top = (face: string) =>
    tiles(page).first().locator(`[fill="var(--pz-${face})"]`);
  await expect(top("D").first()).toBeAttached();
  await expect(top("U")).toHaveCount(0);
  await page.goto("/#/settings/look");
  await choose(page.locator("#setting-holdingTop"), "U");
  // Any side, then only the four colours that can be in front with white on top.
  await page.locator("#setting-holdingFront").click();
  await expect(
    page.locator('[data-part="choice-list"] [role="option"]'),
  ).toHaveCount(5);
  await page.keyboard.press("Escape");
  await expect(page.locator("#setting-holdingFront")).toHaveAttribute(
    "data-value",
    "any",
  );
  await page.goto("/#/train/pll/learn");
  await expect(top("U").first()).toBeAttached();
  await expect(top("D")).toHaveCount(0);
});

test("on a phone, back from a case lands on its tile where the list was", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/train/oll/learn");
  // A dot: the dots are learnt last, so they stand at the end of the list.
  const tile = tileOf(page, "OLL 1");
  await tile.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(0);
  await tile.click();
  await expect(part(page, "train-case")).toBeVisible();
  await action(page, "train-case-close").click();
  await expect(part(page, "train-case")).toHaveCount(0);
  await expect(tile).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});

test("an algorithm chosen as mine is the one the case, its try and the drill show", async ({
  page,
}) => {
  await page.goto("/#/train/pll/learn");
  await learnCase(page, "Ga");
  // Every algorithm of the case stands in one list; the person's is the one marked.
  const algs = action(page, "train-alg");
  const main = page.locator('[data-action="train-alg"][aria-checked="true"]');
  await expect(algs.first()).toHaveAttribute("aria-checked", "true");
  const second = (await algs.nth(1).getAttribute("data-value")) ?? "";
  await algs.nth(1).click();
  await expect(main).toHaveAttribute("data-value", second);
  // Another set and back reads both from the database, after the writes.
  await openSet(page, "coll");
  await expect(tiles(page)).toHaveCount(40);
  await page.goto("/#/train/pll/learn");
  await tileOf(page, "Ga").click();
  await expect(main).toHaveAttribute("data-value", second);
  // Kept after a reload, and the drill's answer gives it.
  await page.reload();
  await expect(main).toHaveAttribute("data-value", second);
  await drill(page, "pll");
  await drillBy(page, "picture");
  await attempt(page);
  const answer = (
    await part(page, "train-answer")
      .locator('[data-part="train-moves"]')
      .innerText()
  )
    .replace(/\s+/g, " ")
    .trim();
  expect(second.replace(/\s+/g, " ").trim()).toBe(answer);
});

test("an algorithm choice survives an immediate reload", async ({ page }) => {
  await page.goto("/#/train/pll/learn");
  await tileOf(page, "Ga").click();
  const other = action(page, "train-alg").nth(1);
  const chosen = (await other.getAttribute("data-value")) ?? "";
  expect(chosen).not.toBe("");
  // Hold the worker write until after this document is gone.
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, options) {
      if (
        message.method === "batch" &&
        message.args?.[0]?.some(
          (statement: { params?: unknown[] }) =>
            statement.params?.[0] === "trainer.algs",
        )
      )
        return;
      send.call(
        this,
        message,
        Array.isArray(options) ? { transfer: options } : options,
      );
    };
  });
  await Promise.all([
    page.waitForEvent("load"),
    other.evaluate((line: HTMLElement) => {
      line.click();
      location.reload();
    }),
  ]);
  await expect(
    page.locator(`[data-action="train-alg"][data-value="${chosen}"]`),
  ).toHaveAttribute("aria-checked", "true");
});

test("F2L: the 41 cases from above each slot, each slot learnt and tried on its own", async ({
  page,
}) => {
  await page.goto("/#/train/f2l/learn/c/f2l-0120");
  await expect(tiles(page)).toHaveCount(41);
  // Under the numbers cubers use, grouped by the pair’s position.
  await expect(tiles(page).first().locator("button")).toHaveAttribute(
    "aria-label",
    /^F2L 1,/,
  );
  await tileOf(page, "F2L 13").click();
  for (const [slot, route, letters, mirrored] of [
    ["fr", "f2l", /^[RUF'2\s]+$/, false],
    ["fl", "f2l-left", /^[LUF'2\s]+$/, true],
    ["br", "f2l-back", /^[RUB'2\s]+$/, false],
    ["bl", "f2l-back-left", /^[LUB'2\s]+$/, true],
  ] as const) {
    await part(page, "train-case")
      .locator(`button[data-slot="${slot}"]`)
      .click();
    await expect(page).toHaveURL(new RegExp(`#/train/${route}/learn/c/.+$`));
    // The same 41, numbered the same; what is known of a slot is its own.
    await expect(tiles(page)).toHaveCount(41);
    await expect(part(page, "train-case").locator("h2")).toContainText(
      "F2L 13",
    );
    await expect(knowOf(page, "new"), slot).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await knowOf(page, "learning").click();
    await expect(tileOf(page, "F2L 13")).toHaveAttribute(
      "data-know",
      "learning",
    );
    const picture = tileOf(page, "F2L 13").locator("svg[data-shape]");
    await expect(picture).toBeVisible();
    if (mirrored) await expect(picture).toHaveAttribute("data-mirrored", "");
    else await expect(picture).not.toHaveAttribute("data-mirrored");
    // Among its algorithms is one in the slot's own faces, with no turn of the cube. A
    // learner's list has every line once, so some slots have no more than fit unfolded.
    await expect(action(page, "train-alg").first()).toBeVisible();
    const more = action(page, "train-alg-more");
    if (await more.isVisible()) await more.click();
    else expect(await action(page, "train-alg").count()).toBeLessThanOrEqual(6);
    await expect(
      action(page, "train-alg")
        .locator('[data-part="train-moves"]')
        .filter({ hasText: letters })
        .first(),
    ).toBeAttached();
    await expect(part(page, "train-recognise")).not.toBeEmpty();
    // On the person's own cube.
    await action(page, "case-try").click();
    await expect(setUp(page)).toHaveAttribute("data-value", /\S/);
    await action(page, "case-show").click();
  }
});

test("the 2×2: its sets, learnt and drilled like the 3×3's", async ({
  page,
}) => {
  await page.goto("/#/train/pll/learn");
  for (const [set, count] of [
    ["two-oll", 7],
    ["two-cll", 42],
    ["two-pbl", 5],
  ] as const) {
    await openSet(page, set);
    await expect(tiles(page)).toHaveCount(count);
  }
  await learnCase(page, "PBL 1");
  // Both layers matter: each side drawn whole, folded out from the top.
  await expect(
    tileOf(page, "PBL 1").locator('svg[data-shape="two-net"]'),
  ).toBeVisible();
  await expect(
    action(page, "train-alg").first().locator('[data-part="train-moves"]'),
  ).toHaveText(/^[RUF'2\s]+$/);
  // Drilled by a scramble shipped with the case, then by picture.
  await drill(page, "two-pbl");
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(part(page, "train-scramble")).toHaveText(/^[RUFLBD'2\s]+$/);
  await drillBy(page, "picture");
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText("PBL 1");
});

test("one-handed: PLL and OLL for the left hand, mirrored for the right", async ({
  page,
}) => {
  await page.goto("/#/train/pll/learn");
  await openSet(page, "oh-pll");
  await expect(tiles(page)).toHaveCount(21);
  const moves = action(page, "train-alg")
    .first()
    .locator('[data-part="train-moves"]');
  await tileOf(page, "Ua").click();
  // No slice turn in a one-handed algorithm.
  await expect(moves).toHaveText(/^[^MES]+$/);
  const left = (await moves.textContent()) ?? "";
  // The other hand: the same cases, every algorithm mirrored left to right.
  await openSet(page, "oh-pll-right");
  await expect(tiles(page)).toHaveCount(21);
  await tileOf(page, "Ub").click();
  await expect(moves).not.toHaveText(left);
  await expect(moves).toHaveText(/^[^MES]+$/);
  await openSet(page, "oh-oll-right");
  await expect(tiles(page)).toHaveCount(57);
});

test("the 4×4 and the 5×5: parity, last two centres and last two edges, drawn at their size", async ({
  page,
}) => {
  await page.goto("/#/train/pll/learn");
  for (const [set, count, shape, size] of [
    ["four-l2c", 4, "slot", "4"],
    ["four-l2e", 2, "top", "4"],
    ["five-l2c", 19, "slot", "5"],
    ["five-l2e", 13, "top", "5"],
    ["four-parity", 23, "top", "4"],
  ] as const) {
    await openSet(page, set);
    await expect(tiles(page)).toHaveCount(count);
    await expect(
      part(page, "train-case-list").locator(
        `svg[data-shape="${shape}"][data-size="${size}"]`,
      ),
      set,
    ).toHaveCount(count);
  }
  await learnCase(page, "OLL");
  // Wide turns as the WCA writes them.
  await expect(
    action(page, "train-alg").first().locator('[data-part="train-moves"]'),
  ).toHaveText(/Rw/);
  await drill(page, "four-parity");
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(part(page, "train-scramble")).toHaveText(/^[RUFLBDw'23\s]+$/);
  await drillBy(page, "picture");
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText("OLL");
});

test("Find: a set found by a few letters and walked to with the arrows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/trainers/all");
  const list = part(page, "everything-list");
  const field = part(page, "everything-field");
  await expect(field).toBeFocused();
  // It only looks for what is asked.
  await expect(list.locator("a")).toHaveCount(0);
  await page.keyboard.type("4x4 l2e");
  await expect(list.getByRole("link")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/train\/four-l2e\/learn$/);
  await expect(part(page, "part-title").locator("h1")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(field).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(list.locator("a").first()).toBeFocused();
  // A word nobody uses says so, in one line.
  await field.fill("qqqq");
  await expect(list.locator("a")).toHaveCount(0);
  await expect(page.getByText("Nothing by that name")).toBeVisible();
});

test("The learning section in a 2×2 session has the 2×2's sets open", async ({
  page,
}) => {
  await page.goto("/");
  const group = (id: string) =>
    part(page, "practice-puzzles").locator(`[data-section="${id}"]`);
  const heading = (id: string) =>
    group(id).locator('[data-action="practice-fold"]');
  await page.goto("/#/trainers/learn");
  await expect(heading("222")).toHaveAttribute("aria-expanded", "false");
  await page.goto("/#/");
  await createSession(page, "Two", "222");
  // Practice is come back to where it was left: on Everything.
  await action(page, "trainers").click();
  await expect(heading("222")).toHaveAttribute("aria-expanded", "true");
  await expect(group("222").locator('[data-entry="two-cll"]')).toBeVisible();
  // Every puzzle keeps its place, whichever is timed.
  await expect(
    part(page, "practice-puzzles").locator("[data-section]").first(),
  ).toHaveAttribute("data-section", "333");
});

test("last slot: two inserts, each learnt and drilled", async ({ page }) => {
  await page.goto("/#/train/pll/learn");
  await openSet(page, "ls-right");
  await expect(tiles(page)).toHaveCount(26);
  await learnCase(page, "WV 1");
  await expect(
    action(page, "train-alg").first().locator('[data-part="train-moves"]'),
  ).toHaveText(/^[RUF'2\s]+$/);
  // Tried with a set-up of its own.
  await action(page, "case-try").click();
  await expect(setUp(page)).toHaveAttribute("data-value", /^[RUFLBD'2\s]+$/);
  // The other insert is a set of its own.
  await openSet(page, "ls-front");
  await expect(page).toHaveURL(/#\/train\/ls-front\/learn$/);
  await expect(tiles(page)).toHaveCount(26);
  await expect(
    part(page, "train-case-list").locator('button[data-know="learning"]'),
  ).toHaveCount(0);
});

test("the 2×2's top in one go: CLL, EG-1, EG-2 and Anti-CLL", async ({
  page,
}) => {
  await page.goto("/#/train/two-cll/learn");
  for (const route of ["two-diag", "two-anti", "two-adj"]) {
    await openSet(page, route);
    await expect(page).toHaveURL(new RegExp(`#/train/${route}/learn$`));
    await expect(tiles(page)).toHaveCount(43);
  }
  // A case shows both layers' sides and how to tell it.
  await learnCase(page, "U 1");
  await expect(
    tileOf(page, "U 1").locator('svg[data-shape="two-net"]'),
  ).toBeVisible();
  await expect(part(page, "train-recognise")).not.toBeEmpty();
  await drill(page, "two-adj");
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(part(page, "train-scramble")).toHaveText(/^[RUFLBD'2\s]+$/);
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText("U 1");
});

test("Anti-CLL plays the CLL algorithm chosen for the case, and drills it", async ({
  page,
}) => {
  await page.goto("/#/train/two-cll/learn");
  await tileOf(page, "U 1").click();
  const second = action(page, "train-alg").nth(1);
  const moves = await second.locator('[data-part="train-moves"]').innerText();
  await second.click();
  await page.goto("/#/train/two-anti/learn");
  await learnCase(page, "U 1");
  await expect(part(page, "train-recognise")).toContainText(/Play CLL\sU\s1/);
  const chosen = action(page, "train-alg").and(
    page.locator('[aria-checked="true"], [aria-pressed="true"]'),
  );
  const start = moves.replace(/\s+/g, " ").trim().split(" ").slice(0, -1);
  await expect(chosen.locator('[data-part="train-moves"]')).toContainText(
    start.join(" "),
  );
  await drill(page, "two-anti");
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText("U 1");
});

test("a split drill times recognition and execution in one run, and the case shows its usual time once known", async ({
  page,
}) => {
  await page.goto("/#/train/pll/learn");
  await learnCase(page, "T");
  await drill(page, "pll");
  const area = part(page, "train-drill");
  await drillBy(page, "picture");
  // Off by default; a switch in the drill's panel turns it on, and it is remembered.
  await inSetup(page, async (panel) => {
    const split = panel.locator('[data-action="train-split"]');
    await expect(split).toHaveAttribute("aria-checked", "false");
    await split.click();
    await expect(split).toHaveAttribute("aria-checked", "true");
  });
  // A picture: the clock runs from the moment the case shows, no hold.
  for (let i = 0; i < 3; i++) {
    await expect(area).toHaveAttribute("data-phase", "recognising");
    await expect(part(page, "train-picture").locator("svg")).toBeVisible();
    await page.waitForTimeout(200);
    await page.keyboard.press("Space");
    await expect(area).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(300);
    await page.keyboard.press("Space");
    await expect(area).toHaveAttribute("data-phase", "stopped");
    await expect(part(page, "train-numbers")).toContainText("recognition");
    const time = Number(await part(page, "train-time").textContent());
    expect(time).toBeGreaterThanOrEqual(0.25);
    expect(time).toBeLessThan(2);
    await page.keyboard.press("Space");
  }
  await page.reload();
  await expect(area).toHaveAttribute("data-phase", "recognising");
  // A scramble: hold and let go as usual, then a press for the recognition.
  await drillBy(page, "scramble");
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20_000 },
  );
  await page.keyboard.down("Space");
  await page.waitForTimeout(400);
  await page.keyboard.up("Space");
  await expect(area).toHaveAttribute("data-phase", "recognising");
  await page.waitForTimeout(150);
  await page.keyboard.press("Space");
  await expect(area).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(200);
  await page.keyboard.press("Space");
  await expect(part(page, "train-numbers")).toContainText("recognition");

  // ? lists the drill's keys; Esc closes the list, not the drill.
  await page.keyboard.press("Shift+Slash");
  const keys = page.locator('[data-part="keys-help"]');
  await expect(keys).toContainText("Split: the case is recognised");
  await page.keyboard.press("Escape");
  await expect(keys).toHaveCount(0);
  await expect(area).toBeVisible();

  // The case's own page counts the same tries: its usual time, once it is known.
  await page.goto("/#/train/pll/learn");
  await tileOf(page, "T").click();
  await expect(part(page, "train-case-time")).toHaveCount(0);
  await knowOf(page, "known").click();
  await expect(part(page, "train-case-time")).toHaveText(/^\s*\d+\.\d\d$/);
});

test("the drill's clock runs as the timer's does, in whole seconds", async ({
  page,
}) => {
  await drill(page, "pll");
  await drillBy(page, "picture");
  const area = part(page, "train-drill");
  const time = part(page, "train-time");
  await expect(area).toHaveAttribute("data-phase", "shown");
  await page.keyboard.down("Space");
  await page.waitForTimeout(400);
  await page.keyboard.up("Space");
  await expect(area).toHaveAttribute("data-phase", "running");
  // Never a frozen zero: the figures count up while the clock runs.
  await expect(time).toHaveText("0");
  await expect(time).toHaveText("1", { timeout: 3_000 });
  await page.keyboard.press("Space");
  await expect(area).toHaveAttribute("data-phase", "stopped");
  expect(Number(await time.textContent())).toBeGreaterThanOrEqual(1);
});

test("hovering the session offers no result entry choice, and Practice opens from the keyboard", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await sessionButton(page).hover();
  await expect(part(page, "status-line").getByLabel("Time entry")).toHaveCount(
    0,
  );
  await action(page, "trainers").focus();
  await page.keyboard.press("Enter");
  await expect(part(page, "practice")).toBeVisible();
});

test("a wide window tabs from the picked tile through its case and back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/train/pll/learn");
  const tile = tileOf(page, "Ga");
  await tile.focus();
  await page.keyboard.press("Enter");
  const algs = action(page, "train-alg");
  await expect(algs.first()).toBeVisible();
  await expect(tile).toBeFocused();
  await page.keyboard.press("Tab");
  const inCase = () =>
    page.evaluate(
      () =>
        document.activeElement?.closest('[data-part="train-case"]') !== null,
    );
  expect(await inCase()).toBe(true);
  const seen: string[] = [];
  for (let i = 0; i < 14 && (await inCase()); i++) {
    seen.push(
      await page.evaluate(
        () => (document.activeElement as HTMLElement).dataset.action ?? "",
      ),
    );
    await page.keyboard.press("Tab");
  }
  for (const name of ["know", "train-alg", "own-alg", "case-try"])
    expect(seen).toContain(name);
  // Out at the end, to the tile after the one picked; and back in from there.
  expect(await inCase()).toBe(false);
  await page.keyboard.press("Shift+Tab");
  expect(await inCase()).toBe(true);
});

test("OLLCP: the OLL tiles open a group, its cases open and go into a drill", async ({
  page,
}) => {
  await page.goto("/#/train/oll/learn");
  await openSet(page, "ollcp");
  await expect(page).toHaveURL(/#\/train\/ollcp\/learn$/);
  // The first list: the 57 OLL cases and the one with nothing to orient.
  const groups = page.locator('[data-part="train-case-list"] li[data-group]');
  await expect(groups).toHaveCount(58);
  await expect(groups.last()).toContainText("Skip");

  // A group opens in the list's place; opened from the keyboard, it takes the keyboard.
  const group = page.locator('li[data-group="27"] button');
  await group.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/train\/ollcp\/learn\/27$/);
  const title = part(page, "part-title").locator("h1");
  await expect(title).toHaveText("OLL 27");
  await expect(title).toBeFocused();
  await expect(tiles(page)).toHaveCount(6);

  // A case: its full name, its algorithm once the group has loaded, no recognition line.
  await learnCase(page, "OLL 27-2");
  await expect(action(page, "train-alg").first()).toBeVisible();
  await expect(part(page, "train-recognise")).toHaveCount(0);

  // Escape: back to the case's tile, then to the group's tile in the first list.
  await page.keyboard.press("Escape");
  await expect(part(page, "train-case")).toHaveCount(0);
  await expect(tileOf(page, "OLL 27-2")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/train\/ollcp\/learn$/);
  await expect(groups).toHaveCount(58);
  await expect(group).toBeFocused();

  // The drill holds the cases being learnt, here the one.
  await drill(page, "ollcp");
  await drillBy(page, "picture");
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText("OLL 27-2");
  await expect(part(page, "train-answer")).toContainText("R");
});
