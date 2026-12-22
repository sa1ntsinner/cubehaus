import type { Page } from "@playwright/test";
import { test as base, expect } from "./fixtures";
import { chooseExercise, enableAlgorithms, inSetup } from "./helpers";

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

async function shuffle(page: Page) {
  await inSetup(page, async (panel) => {
    const order = panel.locator('[data-action="atk-order"]');
    await order.click();
    await expect(order).toHaveAttribute("aria-checked", "true");
  });
}

test("PLL offers a time attack among its exercises, at its own address", async ({
  page,
}) => {
  await page.evaluate(() => {
    location.hash = "#/trainers/pll/practice";
  });
  await chooseExercise(page, "attack");
  await expect(page).toHaveURL(/#\/trainers\/pll\/practice\/attack$/);
  await expect(screen(page)).toHaveAttribute("data-phase", "idle");
  // Every PLL, in the standard order, each its picture and its name; no algorithm.
  expect(await names(page)).toEqual(PLL);
  await expect(
    part(page, "atk-cases").locator('[data-part="case-diagram"]'),
  ).toHaveCount(21);
  await expect(part(page, "atk-time")).toHaveAttribute("data-look", "empty");
  // OLL has a time attack too.
  await page.evaluate(() => {
    location.hash = "#/trainers/oll/practice";
  });
  await page.locator('[data-action="tr-exercise"]').click();
  await expect(
    page.locator('[data-part="choice-list"] [data-value="attack"]'),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  // The way is remembered: PLL opens on it again.
  await page.evaluate(() => {
    location.hash = "#/trainers/pll/practice";
  });
  await expect(page).toHaveURL(/#\/trainers\/pll\/practice\/attack$/);
});

test("the mouse held on the empty ground under the time starts it; on the cases it does not", async ({
  page,
}) => {
  await open(page);
  const cases = await part(page, "atk-cases").boundingBox();
  const time = await part(page, "atk-time").boundingBox();
  if (!cases || !time) throw new Error("the stage has no box");
  await page.mouse.move(cases.x + 60, cases.y + 40);
  await page.mouse.down();
  await page.waitForTimeout(450);
  await page.mouse.up();
  await expect(screen(page)).toHaveAttribute("data-phase", "idle");
  await page.mouse.move(time.x + time.width / 2, time.y + time.height + 60);
  await page.mouse.down();
  await expect(screen(page)).toHaveAttribute("data-phase", "ready");
  await page.mouse.up();
  await expect(screen(page)).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(500);
  await page.mouse.down();
  await expect(screen(page)).toHaveAttribute("data-shown", "result");
  await page.mouse.up();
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
  // The discarded run left no row: this one is the only one, so the best, drawn as a
  // record with no second figure.
  await expect(part(page, "atk-time")).toHaveAttribute("data-record", "true");
  await expect(part(page, "atk-best")).toHaveCount(0);
  // Again goes back to the cases; Space starts the next run from the result too.
  await page.locator('[data-action="atk-again"]').click();
  await expect(screen(page)).toHaveAttribute("data-shown", "wait");
  await start(page);
  await page.waitForTimeout(900);
  await page.keyboard.press("KeyK");
  // Slower than the first: the best is named under it, with its word.
  await expect(part(page, "atk-time")).not.toHaveAttribute("data-record");
  await expect(part(page, "atk-best")).toHaveText(`best ${time}`);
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
  // The first run of a kind is its best, drawn so, but beats nothing: no word.
  await run(900);
  await expect(part(page, "atk-time")).toHaveAttribute("data-record", "true");
  await expect(part(page, "atk-record")).toHaveCount(0);
  await expect(part(page, "atk-best")).toHaveCount(0);
  await run(200);
  await expect(part(page, "atk-time")).toHaveAttribute("data-record", "true");
  await expect(part(page, "atk-record")).toHaveText("Record");
  await expect(part(page, "atk-best")).toHaveCount(0);
  const best = await part(page, "atk-time").textContent();
  await run(900);
  await expect(part(page, "atk-time")).not.toHaveAttribute("data-record");
  await expect(part(page, "atk-best")).toHaveText(`best ${best}`);
  // Another order is another record book.
  await page.locator('[data-action="atk-again"]').click();
  await shuffle(page);
  await run(900);
  await expect(part(page, "atk-time")).toHaveAttribute("data-record", "true");
  await expect(part(page, "atk-best")).toHaveCount(0);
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
  await shuffle(page);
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

test("OLL: all 57 one by one, the case to do and how far the run is always in view, the slowest named", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    location.hash = "#/trainers/oll/practice/attack";
  });
  await expect(screen(page)).toHaveAttribute("data-phase", "idle");
  await expect(screen(page)).toHaveAttribute("data-pace", "one");
  // One pace only: no choice of it.
  await expect(page.locator('[data-action="atk-pace"]')).toHaveCount(0);
  const cases = part(page, "atk-cases").locator('[data-part="atk-case"]');
  await expect(cases).toHaveCount(57);
  // The small cards draw the number; the name reads whole.
  await expect(cases.first().locator('[data-part="atk-name"]')).toHaveText(
    "OLL 1",
  );
  // The page stays one screen: the cases scroll in their own place.
  const fits = () =>
    page.evaluate(
      () => document.documentElement.scrollHeight <= window.innerHeight,
    );
  expect(await fits()).toBe(true);
  await start(page);
  const inView = async (name: string) => {
    const box = await part(page, name).boundingBox();
    expect(box && box.y >= 0 && box.y + box.height <= 844).toBe(true);
  };
  const current = part(page, "atk-current").locator('[data-part="atk-name"]');
  for (let index = 1; index < 57; index++) {
    await page.waitForTimeout(index === 30 ? 700 : 260);
    await page.keyboard.press("KeyJ");
    if (index % 14 === 0 || index === 56) {
      await expect(part(page, "atk-count")).toHaveText(`${index + 1} / 57`);
      await expect(current).toHaveText(`OLL ${index + 1}`);
      await inView("atk-current");
      await inView("atk-count");
      await inView("atk-progress");
    }
    if (index === 14) {
      // The block stands in the middle of the screen; the next case's picture starts at
      // the current one's top, and the two names share a baseline.
      const at = await page.evaluate(() => {
        const box = (s: string) =>
          (document.querySelector(s) as HTMLElement).getBoundingClientRect();
        const base = (s: string) => {
          const name = document.querySelector(s) as HTMLElement;
          const mark = document.createElement("span");
          mark.style.cssText = "display:inline-block;width:0;height:0";
          name.append(mark);
          const y = mark.getBoundingClientRect().top;
          mark.remove();
          return y;
        };
        const top = box('[data-part="atk-time"]').top;
        const bottom = box('[data-part="atk-now"]').bottom;
        return {
          middle: (top + bottom) / 2,
          tops: [
            box('[data-part="atk-current"] [data-part="case-diagram"]').top,
            box('[data-part="atk-next"] [data-part="case-diagram"]').top,
          ],
          bases: [
            base('[data-part="atk-current"] [data-part="atk-name"]'),
            base('[data-part="atk-next"] [data-part="atk-name"]'),
          ],
        };
      });
      expect(Math.abs(at.middle - 422)).toBeLessThan(12);
      expect(Math.abs((at.tops[0] ?? 0) - (at.tops[1] ?? 0))).toBeLessThan(1);
      expect(Math.abs((at.bases[0] ?? 0) - (at.bases[1] ?? 0))).toBeLessThan(1);
    }
  }
  await page.waitForTimeout(260);
  await page.keyboard.press("KeyJ");
  await expect(screen(page)).toHaveAttribute("data-shown", "result");
  await expect(
    part(page, "atk-cases").locator('[data-part="atk-split"]'),
  ).toHaveCount(57);
  await expect(
    part(page, "atk-cases").locator('[data-case="OLL 30"][data-slow]'),
  ).toHaveCount(1);
  await expect(part(page, "atk-slowest")).toContainText("OLL 30");
  expect(await fits()).toBe(true);
  // Kept as OLL's own run, read back as such: its first, so its best.
  await expect(part(page, "atk-time")).toHaveAttribute("data-record", "true");
});
