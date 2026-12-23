import type { Page } from "@playwright/test";
import { attempt } from "./drill-attempt";
import { test as base, expect } from "./fixtures";
import {
  choose,
  createSession,
  drawFrom,
  drillBy,
  enableAlgorithms,
  inSetup,
  openSet,
  sessionButton,
} from "./helpers";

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

async function addCase(page: Page, label: string) {
  await part(page, "train-case-list")
    .locator(`li button[aria-label="${label}"]`)
    .click();
  await expect(part(page, "train-case").locator("h2")).toHaveText(label);
  // Beside the list, the case's own tile puts it in the drills.
  const pick = part(page, "train-case-list")
    .locator("li")
    .filter({ has: page.locator(`button[aria-label="${label}"]`) })
    .locator('[data-action="train-pick"]');
  await pick.check();
  await expect(pick).toBeChecked();
}

test("a picture drill records recognition and execution apart from solves", {
  tag: "@smoke",
}, async ({ page }) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await action(page, "train").click();
  await expect(page).toHaveURL(/#\/train$/);
  await expect(page.locator("h1")).toHaveText("Algorithms");

  // Learn: every PLL case, each with how to recognise it and its algorithms.
  await expect(part(page, "train-case-list").locator("li")).toHaveCount(21);
  await addCase(page, "T");
  await expect(part(page, "train-recognise")).not.toBeEmpty();
  await expect(action(page, "train-alg").first()).toContainText("R U R'");
  await addCase(page, "Y");

  // Drill: the picture's case, timed from the input events.
  await action(page, "train-mode").filter({ hasText: "Drill" }).click();
  await expect(page).toHaveURL(/#\/train\/pll\/drill$/);
  await expect(part(page, "train-picture").locator("svg")).toBeVisible();
  for (let i = 0; i < 4; i++) {
    await attempt(page);
    const numbers = part(page, "train-numbers");
    // The first case came up on arrival: the time before the attempt is a wait, not
    // recognition (L7); every case asked for with Space has it.
    if (i === 0) await expect(numbers).toHaveCount(0);
    else await expect(numbers).toContainText("recognition");
    const time = await part(page, "train-time").textContent();
    // The hold does not count: about the quarter second between start and stop.
    expect(Number(time)).toBeGreaterThanOrEqual(0.2);
    expect(Number(time)).toBeLessThan(2);
    const label = await part(page, "train-label").textContent();
    expect(["T", "Y"]).toContain(label);
    // M marks it missed; the time turns hollow.
    await page.keyboard.press("KeyM");
    await expect(action(page, "train-missed")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(part(page, "train-time")).toHaveAttribute("data-missed", "");
    await page.keyboard.press("Space");
  }

  // After a reload both cases were missed twice: Review has them.
  await page.reload();
  await page.goto("/#/train/pll/review");
  await expect(part(page, "train-picture").locator("svg")).toBeVisible();
  await expect(part(page, "train-empty")).toHaveCount(0);

  // Learn still knows which cases are being learnt.
  await action(page, "train-mode").filter({ hasText: "Learn" }).click();
  await expect(
    part(page, "train-case-list").locator("button[data-learning]"),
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
  await page.goto("/#/train/pll/drill");
  await action(page, "train-drill-all").click();
  const drill = part(page, "train-drill");
  await expect(drill).toHaveAttribute("data-phase", "shown");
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
  await expect(drill).toHaveAttribute("data-phase", "shown");
});

test("a scramble drill records execution only", async ({ page }) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/train/pll/learn");
  await addCase(page, "Ua");
  await action(page, "train-mode").filter({ hasText: "Drill" }).click();
  await drillBy(page, "scramble");
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20_000 },
  );
  await attempt(page);
  // With a scramble the person sees the case on the cube, which nothing here sees.
  await expect(part(page, "train-numbers")).toHaveCount(0);
  await expect(part(page, "train-label")).toHaveText("Ua");

  // The way of showing is remembered.
  await page.reload();
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20_000 },
  );
});

test("review takes what is due, then the missed, each with its look-alike", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/train/pll/learn");
  for (const label of ["T", "Y", "Ua"]) await addCase(page, label);

  // Drill until Y has been missed twice; the others are done right.
  await page.goto("/#/train/pll/drill");
  let misses = 0;
  for (let i = 0; i < 12 && misses < 2; i++) {
    await attempt(page);
    if ((await part(page, "train-label").textContent()) === "Y") {
      await page.keyboard.press("KeyM");
      await expect(part(page, "train-time")).toHaveAttribute("data-missed", "");
      misses++;
    }
    await page.keyboard.press("Space");
  }
  expect(misses).toBe(2);

  await drawFrom(page, "weak");
  // The route changes on the next hashchange: wait for Review before pressing.
  await expect(page.locator('main[data-part="train"]')).toHaveAttribute(
    "data-mode",
    "review",
  );
  // Y (due again, or missed twice in five), then T, its look-alike among the cases
  // being learnt, back to back; then nothing more today.
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText("Y");
  await page.keyboard.press("Space");
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText("T");
  await page.keyboard.press("Space");
  await expect(part(page, "train-empty")).toBeVisible();
});

test("every case of a set can be drilled without adding any", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/train/oll/drill");
  await expect(part(page, "train-empty")).toBeVisible();
  await action(page, "train-drill-all").click();
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText(/^OLL \d+$/);
  await page.keyboard.press("Space");
  await attempt(page);

  // The choice is the set's and stays; nothing was added to the person's own cases. With
  // none of their own, Mine is no choice, and the drill does not offer it.
  await page.reload();
  await expect(part(page, "train-label")).toHaveCount(0);
  await expect(part(page, "train-picture")).toBeVisible();
  await expect(
    page.locator('[data-action="train-pool"][data-pool="mine"]'),
  ).toHaveCount(0);
  await page.goto("/#/train/pll/drill");
  await expect(part(page, "train-empty")).toBeVisible();
  await page.goto("/#/train/oll/learn");
  await expect(
    part(page, "train-case-list").locator("button[data-learning]"),
  ).toHaveCount(0);

  // One case of their own: Mine and All differ, and Mine drills that case alone.
  await part(page, "train-pick")
    .filter({ hasText: /^OLL 1$/ })
    .locator("input")
    .check();
  await page.goto("/#/train/oll/drill");
  await expect(
    page.locator('[data-action="train-pool"][data-pool="all"]'),
  ).toHaveAttribute("aria-checked", "true");
  await drawFrom(page, "mine");
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText("OLL 1");
});

test("rapid Next presses advance the whole drill by one case", async ({
  page,
}) => {
  await page.goto("/?test-turn=0#/train/oll/drill");
  await action(page, "train-drill-all").click();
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
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  // Yellow on top by default.
  await page.goto("/#/train/pll/learn");
  const top = part(page, "train-case-list")
    .locator("li")
    .first()
    .locator("rect")
    .first();
  await expect(top).toHaveAttribute("fill", "var(--pz-D)");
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
  await expect(top).toHaveAttribute("fill", "var(--pz-U)");
});

test("cases go into the drills and out in one tap each", async ({ page }) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/train/oll/learn");
  const picked = part(page, "train-case-list").locator("input:checked");
  await expect(picked).toHaveCount(0);
  // One menu says what the drills hold: all, the 2-look cases, none.
  const held = action(page, "train-held");
  await expect(held).toHaveAttribute("data-value", "none");
  await choose(held, "two");
  await expect(picked).toHaveCount(10);
  // One checkbox: one case more, without opening it. The menu says it is a choice of
  // their own.
  await part(page, "train-pick")
    .filter({ hasText: /^OLL 1$/ })
    .locator("input")
    .check();
  await expect(picked).toHaveCount(11);
  await expect(part(page, "train-case")).toHaveCount(0);
  await expect(held).toHaveAttribute("data-value", "own");
  await choose(held, "all");
  await expect(picked).toHaveCount(57);
  await choose(held, "none");
  await expect(picked).toHaveCount(0);
  // PLL has its 2-look too.
  await page.goto("/#/train/pll/learn");
  await choose(held, "two");
  await expect(picked).toHaveCount(6);
});

test("on a phone, back from a case lands on its tile where the list was", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/train/oll/learn");
  // A dot: the dots are learnt last, so they stand at the end of the list.
  const tile = page.locator(
    '[data-part="train-case-list"] li[data-case-id] button[aria-label="OLL 1"]',
  );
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

test("an algorithm chosen as mine is the one Learn and the drill show", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/train/pll/learn");
  await addCase(page, "Ga");
  // Every algorithm of the case stands in one list; the person's is the one marked.
  const algs = action(page, "train-alg");
  const main = page.locator(
    '[data-action="train-alg"][aria-checked="true"] [data-part="train-moves"]',
  );
  const best = (await main.textContent())?.replace(/\s+/g, " ").trim();
  await expect(algs.first()).toHaveAttribute("aria-checked", "true");
  await algs.nth(1).click();
  await expect(algs.nth(1)).toHaveAttribute("aria-checked", "true");
  await expect(main).not.toHaveText(best as string, { useInnerText: true });
  const chosen = (await main.textContent())?.replace(/\s+/g, " ").trim();
  // Another set and back reads both from the database, after the writes.
  await openSet(page, "oll");
  await expect(part(page, "train-case-list").locator("li")).toHaveCount(57);
  await openSet(page, "pll");
  await page
    .locator('[data-part="train-case-list"] li button[aria-label="Ga"]')
    .click();
  await expect(main).toHaveText(chosen as string, { useInnerText: true });
  // Kept after a reload, and the drill's answer gives it.
  await page.reload();
  await page
    .locator('[data-part="train-case-list"] li button[aria-label="Ga"]')
    .click();
  await expect(main).toHaveText(chosen as string, { useInnerText: true });
  await action(page, "train-mode").filter({ hasText: "Drill" }).click();
  await attempt(page);
  const answer = (
    await part(page, "train-answer")
      .locator('[data-part="train-moves"]')
      .textContent()
  )
    ?.replace(/\s+/g, " ")
    .trim();
  expect(answer).toBe(chosen);
});

test("an algorithm choice survives an immediate reload", async ({ page }) => {
  await page.goto("/#/train/pll/learn");
  const tile = part(page, "train-case-list").getByRole("button", {
    name: "Ga",
    exact: true,
  });
  await tile.click();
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
  await tile.click();
  await expect(
    page.locator(`[data-action="train-alg"][data-value="${chosen}"]`),
  ).toHaveAttribute("aria-checked", "true");
});

test("F2L: the 41 cases from above each slot, each slot learnt and drilled on its own", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/train/f2l/learn");
  await expect(action(page, "train-slot")).toHaveCount(0);
  await part(page, "train-case-list")
    .locator('button[aria-label="F2L 13"]')
    .click();
  await expect(action(page, "train-slot")).toHaveText(["FL", "FR", "BL", "BR"]);
  await expect(
    action(page, "train-slot").filter({ hasText: "FR" }),
  ).toHaveAttribute("aria-pressed", "true");
  // Under the numbers cubers use, grouped by the pair’s position.
  await expect(part(page, "train-group-name")).toHaveText([
    "Basic inserts",
    "Both on top",
    "Corner in the slot",
    "Edge in the slot",
    "Both in the slot",
  ]);
  await expect(
    part(page, "train-case-list").first().locator("li button").first(),
  ).toHaveAttribute("aria-label", "F2L 1");
  for (const [label, route, letters, mirrored] of [
    ["FR", "f2l", /^[RUF'2\s]+$/, false],
    ["FL", "f2l-left", /^[LUF'2\s]+$/, true],
    ["BR", "f2l-back", /^[RUB'2\s]+$/, false],
    ["BL", "f2l-back-left", /^[LUB'2\s]+$/, true],
  ] as const) {
    await action(page, "train-slot").filter({ hasText: label }).click();
    await expect(page).toHaveURL(new RegExp(`#/train/${route}/learn(/c/.+)?$`));
    await expect(action(page, "train-set-open")).toHaveText("F2L");
    // The same 41, numbered the same; a slot's drills are its own.
    await expect(part(page, "train-case-list").locator("li")).toHaveCount(41);
    await expect(
      part(page, "train-case-list")
        .locator("li")
        .filter({ has: page.locator('button[aria-label="F2L 13"]') })
        .locator('[data-action="train-pick"]'),
      label,
    ).not.toBeChecked();
    // A case: the slot drawn from above its corner, its algorithms,
    // and one line that says what it does.
    await expect(part(page, "train-case").locator("h2")).toHaveText("F2L 13");
    await action(page, "train-add").click();
    await expect(action(page, "train-add")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const picture = part(page, "train-case-head").locator(
      'svg[data-shape="slot"]',
    );
    await expect(picture).toBeVisible();
    if (mirrored) await expect(picture).toHaveAttribute("data-mirrored", "");
    else await expect(picture).not.toHaveAttribute("data-mirrored");
    // Among its algorithms is one in the slot's own faces, with no turn of the cube.
    await action(page, "train-alg-more").click();
    await expect(
      action(page, "train-alg")
        .locator('[data-part="train-moves"]')
        .filter({ hasText: letters })
        .first(),
    ).toBeAttached();
    await expect(part(page, "train-recognise")).not.toBeEmpty();
    // Drilled by picture, then by a scramble that leads to the case.
    await action(page, "train-mode").filter({ hasText: "Drill" }).click();
    await expect(page).toHaveURL(new RegExp(`#/train/${route}/drill$`));
    await expect(
      part(page, "train-picture").locator('svg[data-shape="slot"]'),
    ).toBeVisible();
    await attempt(page);
    await expect(part(page, "train-label")).toHaveText("F2L 13");
    await page.keyboard.press("Space");
    await drillBy(page, "scramble");
    await expect(part(page, "train-scramble")).toHaveAttribute(
      "data-ready",
      "true",
      { timeout: 20_000 },
    );
    await drillBy(page, "picture");
    await action(page, "train-mode").filter({ hasText: "Learn" }).click();
  }
  // F2L remembers the last slot.
  await openSet(page, "pll");
  await openF2l(page);
  await expect(page).toHaveURL(/#\/train\/f2l-back-left\/learn(\/c\/.+)?$/);
});

test("the 2×2: its sets from the page's plate, learnt and drilled like the 3×3's", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/train/pll/learn");
  // The plate names the set in view; behind it stand every puzzle's sets.
  await expect(action(page, "train-set-open")).toHaveText("PLL");
  for (const [set, count] of [
    ["two-oll", 7],
    ["two-pbl", 5],
    ["two-cll", 42],
  ] as const) {
    await openSet(page, set);
    await expect(part(page, "train-case-list").locator("li")).toHaveCount(
      count,
    );
  }
  await openSet(page, "two-pbl");
  await addCase(page, "PBL 1");
  // Both layers matter: each side drawn whole, folded out from the top.
  await expect(
    part(page, "train-case").locator('svg[data-shape="two-net"]'),
  ).toBeVisible();
  await expect(
    action(page, "train-alg").first().locator('[data-part="train-moves"]'),
  ).toHaveText(/^[RUF'2\s]+$/);
  // Drilled by picture, then by a scramble shipped with the case.
  await action(page, "train-mode").filter({ hasText: "Drill" }).click();
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText("PBL 1");
  await page.keyboard.press("Space");
  await drillBy(page, "scramble");
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(part(page, "train-scramble")).toHaveText(/^[RUFLBD'2\s]+$/);
  await drillBy(page, "picture");
  await openSet(page, "pll");
  await expect(page).toHaveURL(/#\/train\/pll\/drill$/);
});

test("one-handed: PLL and OLL for the left hand, mirrored for the right", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/train/pll/learn");
  await openSet(page, "oh-pll");
  await expect(page).toHaveURL(/#\/train\/oh-pll\/learn$/);
  await expect(part(page, "train-case-list").locator("li")).toHaveCount(21);
  const moves = part(page, "train-alg")
    .first()
    .locator('[data-part="train-moves"]');
  await addCase(page, "Ua");
  // No slice turn in a one-handed algorithm.
  await expect(moves).toHaveText(/^[^MES]+$/);
  const left = (await moves.textContent()) ?? "";
  // The other hand: the same cases, every algorithm mirrored left to right.
  await openSet(page, "oh-pll-right");
  await expect(page).toHaveURL(/#\/train\/oh-pll-right\/learn$/);
  await expect(part(page, "train-case-list").locator("li")).toHaveCount(21);
  await part(page, "train-case-list")
    .locator('li button[aria-label="Ub"]')
    .click();
  await expect(moves).not.toHaveText(left);
  await expect(moves).toHaveText(/^[^MES]+$/);
  await openSet(page, "oh-oll-right");
  await expect(page).toHaveURL(/#\/train\/oh-oll-right\/learn$/);
  await expect(part(page, "train-case-list").locator("li")).toHaveCount(57);
});

test("the 4×4 and the 5×5: parity, last two centres and last two edges, drawn at their size", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/train/pll/learn");
  for (const [set, count, shape, size] of [
    ["four-parity", 23, "top", "4"],
    ["four-l2c", 4, "slot", "4"],
    ["four-l2e", 2, "top", "4"],
  ] as const) {
    await openSet(page, set);
    const list = part(page, "train-case-list");
    await expect(list.locator("li")).toHaveCount(count);
    await expect(
      list.locator(`svg[data-shape="${shape}"][data-size="${size}"]`),
    ).toHaveCount(count);
  }
  await openSet(page, "four-parity");
  await addCase(page, "OLL");
  // Wide turns as the WCA writes them.
  await expect(
    action(page, "train-alg").first().locator('[data-part="train-moves"]'),
  ).toHaveText(/Rw/);
  // Drilled by picture, then by a scramble shipped with the case.
  await action(page, "train-mode").filter({ hasText: "Drill" }).click();
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText("OLL");
  await page.keyboard.press("Space");
  await drillBy(page, "scramble");
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(part(page, "train-scramble")).toHaveText(/^[RUFLBDw'23\s]+$/);
  await drillBy(page, "picture");
  await openSet(page, "five-l2c");
  await expect(page).toHaveURL(/#\/train\/five-l2c\/drill$/);
  await action(page, "train-mode").filter({ hasText: "Learn" }).click();
  await expect(
    part(page, "train-case-list").locator('svg[data-size="5"]'),
  ).toHaveCount(19);
  await openSet(page, "five-l2e");
  await expect(part(page, "train-case-list").locator("li")).toHaveCount(13);
});

test("the chooser of sets: each a picture, one press or a few keys away", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/train/pll/learn");
  const sheet = part(page, "train-set-sheet");
  const card = (set: string) =>
    sheet.locator(`[data-action="train-set"][data-set="${set}"]`);
  const open = async () => {
    await action(page, "train-set-open").click();
    await expect(sheet).toBeVisible();
  };
  await open();
  // Every card is a picture, and all of them fit without scrolling.
  await expect(sheet.locator('[data-action="train-set"]')).toHaveCount(26);
  await expect(
    sheet.locator('[data-action="train-set"] [data-part="case-diagram"]'),
  ).toHaveCount(26);
  expect(await sheet.evaluate((e) => e.scrollHeight - e.clientHeight)).toBe(0);
  // The set in view is marked; the arrows go across and down from it.
  await expect(card("pll")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowRight");
  await expect(card("oll")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(card("sb")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(card("two-pbl")).toBeFocused();
  // A word typed goes to its set, and leaves the page behind alone.
  await page.keyboard.type("ollc");
  await expect(card("ollcp")).toBeFocused();
  await expect(page).toHaveURL(/#\/train\/pll\/learn$/);
  // Esc closes the chooser and nothing else.
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/#\/train\/pll\/learn$/);
  await expect(action(page, "train-set-open")).toBeFocused();
  // Opened with a key, the set in view is in hand.
  await page.keyboard.press("Enter");
  await expect(card("pll")).toBeFocused();
  await page.keyboard.type("4x4 l2e");
  await expect(card("four-l2e")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/#\/train\/four-l2e\/learn$/);
});

test("the chooser on a phone opens with the set in view in sight", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const sheet = part(page, "train-set-sheet");
  for (const set of ["pll", "five-l2e"]) {
    await page.goto(`/#/train/${set}/learn`);
    await action(page, "train-set-open").click();
    await expect(
      sheet.locator(`[data-action="train-set"][data-set="${set}"]`),
    ).toBeInViewport({ ratio: 1 });
    if (set === "pll") {
      // The first group whole, and the next one begun: more follows.
      for (const each of ["oll", "coll", "f2l", "ls-right"])
        await expect(
          sheet.locator(`[data-action="train-set"][data-set="${each}"]`),
        ).toBeInViewport({ ratio: 1 });
      expect(
        await sheet.evaluate((e) => e.scrollWidth - e.clientWidth),
      ).toBeLessThanOrEqual(0);
    }
    await action(page, "dialog-close").click();
    await expect(sheet).toHaveCount(0);
  }
});

/** F2L is one word in the sheet; it opens the slot last chosen. */
async function openF2l(page: Page) {
  await action(page, "train-set-open").click();
  await part(page, "train-set-sheet")
    .locator('[data-action="train-set"]')
    .filter({ hasText: /^F2L$/ })
    .click();
}

/** Review: what is due, each case followed at once by its look-alike, then nothing. */
async function reviewInOrder(page: Page, labels: readonly string[]) {
  await action(page, "train-mode").filter({ hasText: "Drill" }).click();
  await drawFrom(page, "weak");
  await expect(page.locator('main[data-part="train"]')).toHaveAttribute(
    "data-mode",
    "review",
  );
  for (const label of labels) {
    await attempt(page);
    await expect(part(page, "train-label")).toHaveText(label);
    await page.keyboard.press("Space");
  }
  await expect(part(page, "train-empty")).toBeVisible();
}

test("last slot: two inserts, each learnt, drilled and reviewed", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/train/pll/learn");
  await openSet(page, "ls-right");
  await expect(page).toHaveURL(/#\/train\/ls-right\/learn$/);
  await expect(part(page, "train-case-list").locator("li")).toHaveCount(26);
  // A case: its top as it is read, and beside it the cube from above the slot.
  await addCase(page, "WV 1");
  await expect(
    part(page, "train-case").locator('svg[data-part="case-diagram"]'),
  ).toHaveCount(2);
  await expect(
    part(page, "train-case").locator('svg[data-shape="slot"]'),
  ).toBeVisible();
  await expect(
    action(page, "train-alg").first().locator('[data-part="train-moves"]'),
  ).toHaveText(/^[RUF'2\s]+$/);
  // WV 14 looks like WV 1; WV 2 like neither.
  await addCase(page, "WV 2");
  await addCase(page, "WV 14");
  await reviewInOrder(page, ["WV 1", "WV 14", "WV 2"]);
  // Drilled by picture, then by a scramble that leads to the case.
  await drawFrom(page, "mine");
  await expect(page).toHaveURL(/#\/train\/ls-right\/drill$/);
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText(/^WV (1|2|14)$/);
  await page.keyboard.press("Space");
  await drillBy(page, "scramble");
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20_000 },
  );
  await expect(part(page, "train-scramble")).toHaveText(/^[RUFLBD'2\s]+$/);
  await attempt(page);
  await page.keyboard.press("Space");
  await drillBy(page, "picture");
  // The other insert is a set of its own.
  await action(page, "train-mode").filter({ hasText: "Learn" }).click();
  await openSet(page, "ls-front");
  await expect(page).toHaveURL(/#\/train\/ls-front\/learn$/);
  await expect(part(page, "train-case-list").locator("li")).toHaveCount(26);
});

test("the 2×2's top in one go: CLL, EG-1, EG-2 and Anti-CLL", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/train/two-cll/learn");
  for (const route of ["two-diag", "two-anti", "two-adj"]) {
    await openSet(page, route);
    await expect(page).toHaveURL(new RegExp(`#/train/${route}/learn$`));
    await expect(part(page, "train-case-list").locator("li")).toHaveCount(43);
  }
  // A case shows both layers' sides and how to tell it.
  await addCase(page, "U 1");
  await expect(
    part(page, "train-case").locator('svg[data-shape="two-net"]'),
  ).toBeVisible();
  await expect(part(page, "train-recognise")).not.toBeEmpty();
  // U 3 looks like U 1; O 1 does not come first among its look-alikes.
  await addCase(page, "O 1");
  await addCase(page, "U 3");
  await reviewInOrder(page, ["U 1", "U 3", "O 1"]);
  await drawFrom(page, "mine");
  await attempt(page);
  await page.keyboard.press("Space");
  await drillBy(page, "scramble");
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(part(page, "train-scramble")).toHaveText(/^[RUFLBD'2\s]+$/);
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText(/^(U 1|U 3|O 1)$/);
  await page.keyboard.press("Space");
  await drillBy(page, "picture");
});

test("Anti-CLL plays the CLL algorithm chosen for the case, and drills it", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/train/two-cll/learn");
  const open = (name: string) =>
    part(page, "train-case-list")
      .getByRole("button", { name, exact: true })
      .click();
  await open("U 1");
  const second = action(page, "train-alg").nth(1);
  const moves = await second.locator('[data-part="train-moves"]').innerText();
  await second.click();
  await page.goto("/#/train/two-anti/learn");
  await addCase(page, "U 1");
  // The state and, beside it, the CLL case it is played as.
  await expect(part(page, "train-case-head").locator("svg")).toHaveCount(2);
  await expect(part(page, "train-recognise")).toContainText(/Play CLL\sU\s1/);
  const chosen = action(page, "train-alg").and(
    page.locator('[aria-checked="true"], [aria-pressed="true"]'),
  );
  const start = moves.replace(/\s+/g, " ").trim().split(" ").slice(0, -1);
  await expect(chosen.locator('[data-part="train-moves"]')).toContainText(
    start.join(" "),
  );
  await action(page, "train-mode").filter({ hasText: "Drill" }).click();
  await drawFrom(page, "mine");
  await drillBy(page, "scramble");
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText("U 1");
});

test("a split drill times recognition and execution in one run, and Learn shows the case's figures", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/train/pll/learn");
  await addCase(page, "T");
  await action(page, "train-mode").filter({ hasText: "Drill" }).click();
  const drill = part(page, "train-drill");
  // Off by default; a switch in the drill's panel turns it on, and it is remembered.
  await inSetup(page, async (panel) => {
    const split = panel.locator('[data-action="train-split"]');
    await expect(split).toHaveAttribute("aria-checked", "false");
    await split.click();
    await expect(split).toHaveAttribute("aria-checked", "true");
  });
  // A picture: the clock runs from the moment the case shows, no hold.
  for (let i = 0; i < 3; i++) {
    await expect(drill).toHaveAttribute("data-phase", "recognising");
    await expect(part(page, "train-picture").locator("svg")).toBeVisible();
    await page.waitForTimeout(200);
    await page.keyboard.press("Space");
    await expect(drill).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(300);
    await page.keyboard.press("Space");
    await expect(drill).toHaveAttribute("data-phase", "stopped");
    await expect(part(page, "train-numbers")).toContainText("recognition");
    const time = Number(await part(page, "train-time").textContent());
    expect(time).toBeGreaterThanOrEqual(0.25);
    expect(time).toBeLessThan(2);
    await page.keyboard.press("Space");
  }
  await page.reload();
  await expect(drill).toHaveAttribute("data-phase", "recognising");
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
  await expect(drill).toHaveAttribute("data-phase", "recognising");
  await page.waitForTimeout(150);
  await page.keyboard.press("Space");
  await expect(drill).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(200);
  await page.keyboard.press("Space");
  await expect(part(page, "train-numbers")).toContainText("recognition");

  // Learn: the case's usual time beside its name.
  await action(page, "train-mode").filter({ hasText: "Learn" }).click();
  await part(page, "train-case-list")
    .locator('li button[aria-label="T"]')
    .click();
  await expect(part(page, "train-case-time")).toHaveText(/^\d+\.\d\d$/);

  // ? lists the trainer's keys; Esc closes the list, not the trainer.
  await page.keyboard.press("Shift+Slash");
  const keys = page.locator('[data-part="keys-help"]');
  await expect(keys).toContainText("Split: the case is recognised");
  await page.keyboard.press("Escape");
  await expect(keys).toHaveCount(0);
  await expect(part(page, "train-case").locator("h2")).toHaveText("T");
});

test("the drill's clock runs as the timer's does, in whole seconds", async ({
  page,
}) => {
  await page.goto("/#/train/pll/learn");
  await expect(part(page, "train-case-list").locator("li")).toHaveCount(21);
  await addCase(page, "T");
  await action(page, "train-mode").filter({ hasText: "Drill" }).click();
  const drill = part(page, "train-drill");
  const time = part(page, "train-time");
  await expect(drill).toHaveAttribute("data-phase", "shown");
  await page.keyboard.down("Space");
  await page.waitForTimeout(400);
  await page.keyboard.up("Space");
  await expect(drill).toHaveAttribute("data-phase", "running");
  // Never a frozen zero: the figures count up while the clock runs.
  await expect(time).toHaveText("0");
  await expect(time).toHaveText("1", { timeout: 3_000 });
  await page.keyboard.press("Space");
  await expect(drill).toHaveAttribute("data-phase", "stopped");
  expect(Number(await time.textContent())).toBeGreaterThanOrEqual(1);
});

test("hovering the session offers no result entry choice, and Algorithms opens from the keyboard", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await sessionButton(page).hover();
  await expect(part(page, "status-line").getByLabel("Time entry")).toHaveCount(
    0,
  );
  await page.locator('[data-action="train"]').focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("h1")).toHaveText("Algorithms");
});

test("wide Learn tabs between the picked tile and its case controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/train/pll/learn");
  const tile = part(page, "train-case-list").getByRole("button", {
    name: "Ga",
    exact: true,
  });
  await tile.focus();
  await page.keyboard.press("Enter");
  const algs = action(page, "train-alg");
  await expect(algs.first()).toBeVisible();
  // The setup, the marked algorithm, the rest of them, a new one, the case's drill, adding it; the arrows
  // go through the other algorithms.
  const stops = [
    action(page, "train-setup"),
    algs.first(),
    action(page, "train-alg-more"),
    action(page, "train-own-add"),
    action(page, "train-drill-case"),
    action(page, "train-add"),
  ];
  for (const stop of stops) {
    await page.keyboard.press("Tab");
    await expect(stop).toBeFocused();
  }
  // The case's last control, then the picked tile's ring.
  const picks = part(page, "train-case-list").getByRole("checkbox", {
    name: "Ga",
    exact: true,
  });
  await page.keyboard.press("Tab");
  await expect(picks).toBeFocused();
  for (const stop of [...stops].reverse()) {
    await page.keyboard.press("Shift+Tab");
    await expect(stop).toBeFocused();
  }
  await page.keyboard.press("Shift+Tab");
  await expect(tile).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowDown");
  await expect(algs.nth(1)).toBeFocused();
  await expect(algs.nth(1)).toHaveAttribute("aria-checked", "true");
});

test("OLLCP: the OLL tiles open a group, its cases open and go into a drill", async ({
  page,
}) => {
  await page.goto("/#/train/oll/learn");
  await openSet(page, "ollcp");
  await expect(page).toHaveURL(/#\/train\/ollcp\/learn$/);
  // The first list: the 57 OLL cases and the one with nothing to orient.
  const tiles = part(page, "train-case-list").locator("li");
  await expect(tiles).toHaveCount(58);
  await expect(tiles.last().locator("label")).toHaveText("Skip");

  // A group opens in the list's place; opened from the keyboard, it takes the keyboard.
  const group = tiles.locator('button[aria-label="OLL 27"]');
  await group.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/train\/ollcp\/learn\/27$/);
  await expect(part(page, "train-group-name")).toHaveText("OLL 27");
  await expect(part(page, "train-group-name")).toBeFocused();
  await expect(tiles).toHaveCount(6);
  await expect(tiles.nth(1).locator("label")).toHaveText("2");

  // A case: its full name, its algorithm once the group has loaded, no recognition line.
  const tile = tiles.locator('button[aria-label="OLL 27-2"]');
  await tile.click();
  await expect(part(page, "train-case").locator("h2")).toHaveText("OLL 27-2");
  await expect(action(page, "train-alg").first()).toBeVisible();
  await expect(part(page, "train-recognise")).toHaveCount(0);
  await tiles.nth(1).locator('[data-action="train-pick"]').check();

  // Escape: back to the case's tile, then to the group's tile in the first list.
  await page.keyboard.press("Escape");
  await expect(part(page, "train-case")).toHaveCount(0);
  await expect(tile).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/train\/ollcp\/learn$/);
  await expect(tiles).toHaveCount(58);
  await expect(group).toBeFocused();

  // From the first list a drill holds the cases put in the drills, here the one.
  await action(page, "train-mode").filter({ hasText: "Drill" }).click();
  await expect(page).toHaveURL(/#\/train\/ollcp\/drill$/);
  await expect(part(page, "train-picture").locator("svg")).toBeVisible();
  await attempt(page);
  await expect(part(page, "train-label")).toHaveText("OLL 27-2");
  await expect(part(page, "train-answer")).toContainText("R");
});

// The first five draws with the same seeds: the whole set's drill drawn by the memory
// model since 2026-12-08 (a case never drilled each time), Review's queue as before.
const ollcpDraws = {
  drill: {
    file: "oll-01-03",
    labels: ["OLL 2-3", "OLL 37-2", "OLL 29-4", "OLL 45-3", "OLL 55-3"],
  },
  review: {
    file: "oll-07-09",
    labels: ["OLL 7-2", "OLL 28-3", "OLL 42-5", "OLL 41-2", "OLL 49-1"],
  },
};

for (const mode of ["drill", "review"] as const) {
  test(`whole OLLCP ${mode} keeps the seeded order with other files delayed`, async ({
    browser,
    baseURL,
  }) => {
    const { file, labels } = ollcpDraws[mode];
    const context = await browser.newContext({
      ...(baseURL ? { baseURL } : {}),
      serviceWorkers: "block",
      timezoneId: "UTC",
    });
    const page = await context.newPage();
    let releaseFiles = () => {};
    const otherFiles = new Promise<void>((resolve) => {
      releaseFiles = resolve;
    });
    const files = new Set<string>();
    try {
      await enableAlgorithms(page);
      // The first trainer navigation must load a document for the seed script to run.
      await page.goto("about:blank");
      await page.clock.setFixedTime(new Date("2026-11-24T12:00:00Z"));
      await page.addInitScript(() => {
        let seed = 12345;
        const original = crypto.getRandomValues.bind(crypto);
        crypto.getRandomValues = (array) => {
          if (array instanceof Uint32Array && array.length === 1) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            array[0] = seed;
            return array;
          }
          return original(array);
        };
      });
      if (mode === "review") {
        // Choose All while Review is empty, then make every card due.
        await page.goto("/#/train/ollcp/review");
        const whole = page.locator(
          '[data-action="train-pool"][data-pool="all"]',
        );
        await whole.click();
        await expect(whole).toHaveAttribute("aria-checked", "true");
        await page
          .locator('[data-action="train-mode"][data-mode="learn"]')
          .click();
        await choose(action(page, "train-held"), "all");
        await page.goto("/#/train/ollcp/review");
        await expect(part(page, "train-picture")).toBeVisible();
      }
      await page.route(/\/oll-(?:\d\d-\d\d|skip)-[^/]+\.js$/, async (route) => {
        const path = new URL(route.request().url()).pathname;
        files.add(path);
        if (!path.includes(`/${file}-`)) await otherFiles;
        await route.continue();
      });
      if (mode === "drill") {
        await page.goto("/#/train/ollcp/drill");
        await action(page, "train-drill-all").click();
      } else {
        await page.reload();
      }
      await expect(part(page, "train-picture")).toBeVisible();
      await expect.poll(() => files.size).toBe(20);
      for (const [i, label] of labels.entries()) {
        if (i > 0) await action(page, "train-next").click();
        await attempt(page);
        await expect(part(page, "train-label")).toHaveText(label);
        await expect(part(page, "train-answer")).toContainText(/\s[A-Z]/);
        if (i === 0) releaseFiles();
      }
    } finally {
      releaseFiles();
      await context.close();
    }
  });
}

test("the way in from a 2×2 session opens the 2×2's sets", async ({ page }) => {
  await page.goto("/");
  await createSession(page, "Two", "222");
  await page.locator('[data-action="train"]').click();
  await expect(page).toHaveURL(/#\/train\/two-oll\/learn$/);
});

test("beside the list, the open case's switch puts it in the drills", async ({
  page,
}) => {
  await page.goto("/#/train/pll/learn");
  await part(page, "train-case-list")
    .locator('li button[aria-label="T"]')
    .click();
  const pick = part(page, "train-case-list")
    .locator("li")
    .filter({ has: page.locator('button[aria-label="T"]') })
    .locator('[data-action="train-pick"]');
  await expect(pick).toHaveAttribute("title", "Add to drills");
  await action(page, "train-add").click();
  await expect(pick).toBeChecked();
  await expect(action(page, "train-add")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("Drill this case runs that case alone, names it, goes on to the pool, and Learn opens on it again", async ({
  page,
}) => {
  await page.goto("/#/train/pll/learn");
  const tile = part(page, "train-case-list")
    .locator("li")
    .filter({ has: page.locator('button[aria-label="T"]') });
  const id = await tile.getAttribute("data-case-id");
  await tile.locator("button").click();
  // The one primary of the case, in sight without a scroll.
  const drillCase = action(page, "train-drill-case");
  await expect(
    part(page, "train-case").locator('[data-weight="primary"]'),
  ).toHaveCount(1);
  await expect(drillCase).toHaveText("Drill case");
  await expect(drillCase).toBeInViewport();
  await drillCase.click();
  await expect(page).toHaveURL(/#\/train\/pll\/drill\/c\/.+$/);
  await expect(part(page, "train-only")).toContainText("Drilling T");
  // Not one of the person's cases, and still the case drawn, twice running.
  for (let round = 0; round < 2; round++) {
    await expect(part(page, "train-drill")).toHaveAttribute(
      "data-case-id",
      id ?? "",
    );
    await attempt(page);
    await page.keyboard.press("Space");
  }
  await expect(action(page, "train-pool")).toHaveCount(0);

  // Learn again: the same case's page.
  await page.locator('[data-action="train-mode"][data-mode="learn"]').click();
  await expect(part(page, "train-case").locator("h2")).toHaveText("T");
  // And from the timer and back through the dock: the set, the mode and the case kept.
  await page.locator('[data-action="train-mode"][data-mode="drill"]').click();
  await expect(page.locator('main[data-part="train"]')).toHaveAttribute(
    "data-mode",
    "drill",
  );
  await expect(part(page, "train-only")).toHaveCount(0);
  await page.goto("/#/");
  await page.locator('[data-action="train"]').click();
  await expect(page).toHaveURL(/#\/train\/pll\/drill$/);
  await page.locator('[data-action="train-mode"][data-mode="learn"]').click();
  await expect(part(page, "train-case").locator("h2")).toHaveText("T");

  // The way on: the pool, without the case's name.
  await action(page, "train-drill-case").click();
  await action(page, "train-only-pool").click();
  await expect(part(page, "train-only")).toHaveCount(0);
});

test("a wide window: the cases keep a grid's width and the open case takes the rest", async ({
  page,
}) => {
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/train/pll/learn");
    const list = part(page, "train-case-list").filter({
      has: page.locator('button[aria-label="T"]'),
    });
    await expect(list).toBeVisible();
    await list.locator('li button[aria-label="T"]').click();
    const box = await part(page, "train-case").boundingBox();
    expect((await list.boundingBox())?.width ?? 0).toBeLessThanOrEqual(800);
    const listBox = await list.boundingBox();
    expect(box && listBox && box.x > listBox.x + listBox.width).toBe(true);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(360);
    await expect(action(page, "train-drill-case")).toBeInViewport();
  }
});

test("F2L on a small phone: changing the slot keeps the number and one Back returns to the list", {
  tag: "@smoke",
}, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/#/train/f2l/learn");
  const tiles = part(page, "train-case-list").locator("li");
  await tiles.locator('button[aria-label="F2L 38"]').click();
  for (const name of ["BL", "FR", "FL"]) {
    await action(page, "train-slot").filter({ hasText: name }).click();
    await expect(
      action(page, "train-slot").filter({ hasText: name }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(part(page, "train-case").locator("h2")).toHaveText("F2L 38");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
  }
  await page.goBack();
  await expect(tiles).toHaveCount(41);
  await expect(tiles.first()).toBeVisible();
  await expect(part(page, "train-case")).toHaveCount(0);
});

test("COLL lists six matching previews per shape and opens the actual case", {
  tag: "@smoke",
}, async ({ page }) => {
  await page.goto("/#/train/coll/learn");
  await expect(part(page, "train-group-name")).toHaveText([
    "T",
    "L",
    "Sune",
    "Antisune",
    "U",
    "Pi",
    "H",
  ]);
  const lists = part(page, "train-case-list");
  for (const index of [2, 3]) {
    const cards = lists.nth(index).locator("li button");
    await expect(cards).toHaveCount(6);
    for (const card of await cards.all()) {
      const rects = card.locator("svg rect");
      await expect(rects.nth(8)).toHaveAttribute("fill", "var(--pz-D)");
    }
  }
  const item = lists.nth(2).locator("li").first();
  const id = await item.getAttribute("data-case-id");
  await item.locator("button").click();
  await expect(part(page, "train-case")).toHaveAttribute(
    "data-case-id",
    id ?? "",
  );
  await expect(
    part(page, "train-case-head").locator("svg").first(),
  ).toBeVisible();
});

test("repeat survives a reload and the open case returns after two other draws", async ({
  page,
}) => {
  await page.goto("/#/train/pll/learn");
  for (const name of ["T", "Y", "Ua"]) await addCase(page, name);
  await action(page, "train-mode").filter({ hasText: "Drill" }).click();
  const drill = part(page, "train-drill");
  await attempt(page);
  const first = await drill.getAttribute("data-case-id");
  if (!first) throw Error("missing case id");
  await action(page, "train-later").click();
  await expect(action(page, "train-later")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await action(page, "train-next").click();
  await expect(drill).toHaveAttribute("data-phase", "shown");
  await expect(drill).not.toHaveAttribute("data-case-id", first);
  const next = await drill.getAttribute("data-case-id");
  const picture = await part(page, "train-picture").locator("svg").innerHTML();
  await page.reload();
  await expect(drill).toHaveAttribute("data-case-id", next ?? "");
  expect(await part(page, "train-picture").locator("svg").innerHTML()).toEqual(
    picture,
  );
  await page.keyboard.press("ArrowRight");
  await expect(drill).not.toHaveAttribute("data-case-id", next ?? "");
  await expect(drill).not.toHaveAttribute("data-case-id", first);
  await page.keyboard.press("ArrowRight");
  await expect(drill).toHaveAttribute("data-case-id", first);
});

test("an F2L lesson keeps the slot and its search filters only matching cases", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // Opened cold, from a link: the lesson stands on its list.
  await page.goto("about:blank");
  await page.goto("/#/train/f2l/learn/scdb/1/BL");
  await expect(
    part(page, "pair-cards").locator('button[aria-pressed="true"]'),
  ).toHaveAttribute("data-slot", "bl");
  await expect(action(page, "pair-share")).toBeVisible();
  await action(page, "train-case-close").click();
  await part(page, "pair-search").fill("SCDB 1");
  const tiles = part(page, "train-case-list").locator("li");
  await expect(tiles).toHaveCount(1);
  await expect(tiles).toHaveAttribute("data-case-id", "f2l-back-left-0101");
  await tiles.locator('[data-action="train-pick"]').check();
  await part(page, "pair-search").fill("");
  await expect(tiles).toHaveCount(41);
  await expect(
    part(page, "train-case-list").locator("li[data-learning]"),
  ).toHaveCount(1);
});

// The way to Algorithms taken while the history opens, its answers held back as on a slow
// machine: the list was drawn from the store, taken away when the view said the database
// is open, and drawn again.
test("the list of cases, once drawn, stays while the history opens", async ({
  page,
}) => {
  // The held answers alone take most of the usual limit on a slow machine.
  test.setTimeout(60_000);
  await enableAlgorithms(page);
  await page.addInitScript(() => {
    const seen = window as unknown as { answers: number; listGone: boolean };
    seen.answers = 0;
    seen.listGone = false;
    let slow = false;
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: unknown) {
      // The first thing read once the store is there: from here the opening is slow.
      if (!slow && JSON.stringify(message)?.includes('"keymap.v1"')) {
        slow = true;
        location.hash = "#/train/pll/learn";
      }
      if (!slow) return post.call(this, message);
      setTimeout(() => {
        seen.answers++;
        post.call(this, message);
      }, 120);
    } as typeof post;
    let drawn = false;
    new MutationObserver(() => {
      const now = !!document.querySelector('[data-part="train-case-list"]');
      if (drawn && !now) seen.listGone = true;
      drawn = now;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await expect(
    page.locator('[data-part="train-case-list"]').first(),
  ).toBeVisible({ timeout: 20_000 });
  // Open once nothing more is read.
  let answers = -1;
  await expect
    .poll(
      async () => {
        const was = answers;
        answers = await page.evaluate(
          () => (window as unknown as { answers: number }).answers,
        );
        return answers > 0 && answers === was;
      },
      { intervals: [1000], timeout: 20_000 },
    )
    .toBe(true);
  expect(
    await page.evaluate(
      () => (window as unknown as { listGone: boolean }).listGone,
    ),
  ).toBe(false);
});
