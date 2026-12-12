import type { Page } from "@playwright/test";
import { test as base, expect } from "./fixtures";
import { enableAlgorithms } from "./helpers";

// PLL's time attack (DESIGN.md section 14c): every PLL in a row on the real cube against
// one clock, timed as the timer times. All at once the cases stay in view and one press
// stops; one by one each press is the next case and the last one stops.
const test = base.extend({
  page: async ({ page }, use) => {
    await enableAlgorithms(page);
    await use(page);
  },
});

const PLL = "Aa Ab E F Ga Gb Gc Gd H Ja Jb Na Nb Ra Rb T Ua Ub V Y Z".split(
  " ",
);

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const screen = (page: Page) =>
  page.locator('[data-part="tr-task"][data-trainer="attack"]');
const names = (page: Page) =>
  part(page, "atk-cases").locator('[data-part="atk-name"]').allTextContents();

async function open(page: Page) {
  await page.evaluate(() => {
    location.hash = "#/trainers/pll/practice/attack";
  });
  await expect(screen(page)).toHaveAttribute("data-phase", "idle");
}

/** A hold on Space and its release start the run, as on the timer. */
async function start(page: Page) {
  await page.keyboard.down("Space");
  await expect(screen(page)).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(screen(page)).toHaveAttribute("data-phase", "running");
}

async function choose(page: Page, action: string, value: string) {
  const plate = page.locator(
    `[data-action="${action}"][data-${action.slice(4)}="${value}"]`,
  );
  await plate.click();
  await expect(plate).toHaveAttribute("aria-checked", "true");
}

test("PLL offers a time attack as its third way, at its own address", async ({
  page,
}) => {
  await page.evaluate(() => {
    location.hash = "#/trainers/pll/practice";
  });
  await page.locator('[data-action="tr-way"][data-way="attack"]').click();
  await expect(page).toHaveURL(/#\/trainers\/pll\/practice\/attack$/);
  await expect(screen(page)).toHaveAttribute("data-phase", "idle");
  // Every PLL, in the standard order, each its picture and its name; no algorithm.
  expect(await names(page)).toEqual(PLL);
  await expect(
    part(page, "atk-cases").locator('[data-part="case-diagram"]'),
  ).toHaveCount(21);
  await expect(part(page, "atk-time")).toHaveAttribute("data-look", "empty");
  // OLL keeps its two ways.
  await page.evaluate(() => {
    location.hash = "#/trainers/oll/practice";
  });
  await expect(page.locator('[data-action="tr-way"]')).toHaveCount(2);
  // The way is remembered: PLL opens on it again.
  await page.evaluate(() => {
    location.hash = "#/trainers/pll/practice";
  });
  await expect(page).toHaveURL(/#\/trainers\/pll\/practice\/attack$/);
});

test("all at once: the cases stay in view while the time runs, one press stops, Esc keeps nothing", async ({
  page,
}) => {
  await open(page);
  await start(page);
  expect(await names(page)).toEqual(PLL);
  await expect(part(page, "atk-controls")).toBeHidden();
  // Esc lets go of the run: no result, nothing kept.
  await page.keyboard.press("Escape");
  await expect(screen(page)).toHaveAttribute("data-phase", "idle");
  await expect(screen(page)).toHaveAttribute("data-shown", "wait");
  await expect(page).toHaveURL(/attack$/);

  await start(page);
  await page.waitForTimeout(600);
  await page.keyboard.press("KeyK");
  await expect(screen(page)).toHaveAttribute("data-shown", "result");
  const time = await part(page, "atk-time").textContent();
  expect(Number(time)).toBeGreaterThan(0.5);
  // The time a case: the run over 21, in the app's format.
  await expect(part(page, "atk-per-case")).toHaveText(
    `${(Math.round((Number(time) * 1000) / 21 / 10) / 100).toFixed(2)} a case`,
  );
  // The discarded run left no row: the list holds this one alone.
  await expect(part(page, "atk-run")).toHaveCount(1);
  // Again goes back to the cases; Space starts the next run from the result too.
  await page.locator('[data-action="atk-again"]').click();
  await expect(screen(page)).toHaveAttribute("data-shown", "wait");
  await start(page);
  await page.waitForTimeout(300);
  await page.keyboard.press("KeyK");
  await expect(part(page, "atk-run")).toHaveCount(2);
});

test("a record is the fastest run of its pace and order, and says so", async ({
  page,
}) => {
  await open(page);
  const run = async (ms: number) => {
    await start(page);
    await page.waitForTimeout(ms);
    await page.keyboard.press("KeyK");
    await expect(screen(page)).toHaveAttribute("data-shown", "result");
  };
  // The first run of a kind beats nothing.
  await run(900);
  await expect(part(page, "atk-time")).not.toHaveAttribute("data-record");
  await expect(part(page, "atk-record")).toHaveCount(0);
  await run(200);
  await expect(part(page, "atk-time")).toHaveAttribute("data-record", "true");
  await expect(part(page, "atk-record")).toHaveText("Record");
  await expect(part(page, "atk-run").first()).toHaveAttribute(
    "data-best",
    "true",
  );
  await run(900);
  await expect(part(page, "atk-time")).not.toHaveAttribute("data-record");
  await expect(part(page, "atk-run").nth(1)).toHaveAttribute(
    "data-best",
    "true",
  );
  // Another order is another record book.
  await page.locator('[data-action="atk-again"]').click();
  await choose(page, "atk-order", "shuffle");
  await run(900);
  await expect(part(page, "atk-run")).toHaveCount(1);
  await expect(part(page, "atk-record")).toHaveCount(0);
});

test("one by one: the case to do and the next, a press each, the last press stops; the splits come back", async ({
  page,
}) => {
  await open(page);
  await choose(page, "atk-pace", "one");
  await start(page);
  const current = part(page, "atk-current").locator('[data-part="atk-name"]');
  const next = part(page, "atk-next").locator('[data-part="atk-name"]');
  await expect(part(page, "atk-count")).toHaveText("1 / 21");
  await expect(current).toHaveText("Aa");
  await expect(next).toHaveText("Ab");
  for (let index = 1; index < 21; index++) {
    await page.waitForTimeout(index === 5 ? 700 : 280);
    await page.keyboard.press("KeyJ");
    await expect(part(page, "atk-count")).toHaveText(`${index + 1} / 21`);
    await expect(current).toHaveText(PLL[index] as string);
  }
  await expect(part(page, "atk-next")).toHaveCount(0);
  await page.waitForTimeout(280);
  await page.keyboard.press("KeyJ");
  await expect(screen(page)).toHaveAttribute("data-shown", "result");
  // Every case with its time, the three slowest marked; the slow one is among them.
  const splits = part(page, "atk-cases").locator('[data-part="atk-split"]');
  await expect(splits).toHaveCount(21);
  await expect(
    part(page, "atk-cases").locator('[data-part="atk-case"][data-slow]'),
  ).toHaveCount(3);
  await expect(
    part(page, "atk-cases").locator('[data-case="Ga"][data-slow]'),
  ).toHaveCount(1);
  const sum = (await splits.allTextContents()).reduce(
    (total, text) => total + Number(text),
    0,
  );
  expect(
    Math.abs(sum - Number(await part(page, "atk-time").textContent())),
  ).toBeLessThan(0.25);
});

test("both choices are remembered, and shuffled draws every case once in a new order", async ({
  page,
}) => {
  await open(page);
  await choose(page, "atk-order", "shuffle");
  await choose(page, "atk-pace", "one");
  await page.reload();
  await expect(screen(page)).toHaveAttribute("data-order", "shuffle");
  await expect(screen(page)).toHaveAttribute("data-pace", "one");
  await choose(page, "atk-pace", "all");
  await start(page);
  const drawn = await names(page);
  expect([...drawn].sort()).toEqual([...PLL].sort());
  expect(drawn).not.toEqual(PLL);
  await page.keyboard.press("Escape");
});
