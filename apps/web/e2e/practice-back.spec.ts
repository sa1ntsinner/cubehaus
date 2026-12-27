import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action } from "./helpers";

/**
 * Back from a case (DESIGN.md section 17c, *The way back*): one step to the screen the
 * person left, at its place, from every way in there is. On a phone and beside the list.
 */
const at = (state: string, hash = "") =>
  `/?state=${state}&algorithms=1&lang=en&theme=dark${hash}`;
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const caseOpen = (page: Page) => part(page, "train-case").locator("h2");
const scrolled = (page: Page) =>
  page.evaluate(() => Math.round(document.scrollingElement?.scrollTop ?? 0));
const openPractice = async (page: Page, state: string, section = "learn") => {
  await page.goto(at(state));
  await action(page, "trainers").click();
  await expect(part(page, "practice")).toHaveAttribute("data-for", /./);
  await page.locator(`[role="tab"][data-section="${section}"]`).click();
};
/** Nothing moves: the screen has slid in and the copy under it has gone. */
const still = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        // A slide begins some frames after its press, when the next screen is there: a
        // look before that finds nothing moving. So nothing moves for a while on end.
        let quiet = performance.now();
        const look = () => {
          const now = performance.now();
          const moving =
            document.documentElement.dataset.nav !== undefined ||
            document
              .getAnimations()
              .some(
                (each) =>
                  each.playState === "running" &&
                  Number.isFinite(
                    Number(each.effect?.getComputedTiming().endTime),
                  ),
              );
          if (moving) quiet = now;
          if (now - quiet > 250) done();
          else requestAnimationFrame(look);
        };
        look();
      }),
  );
/** Well down a list, and where that is. */
async function down(page: Page, tile: string) {
  await expect(page.locator(tile)).toBeVisible();
  await still(page);
  await page
    .locator(tile)
    .evaluate((each) => each.scrollIntoView({ block: "center" }));
  await expect.poll(() => scrolled(page)).toBeGreaterThan(100);
  // The browser tells of a scroll with the next frame.
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
  return scrolled(page);
}

for (const [where, use] of [
  ["on a phone", { viewport: { width: 390, height: 844 }, hasTouch: true }],
  ["on a desktop", { viewport: { width: 1440, height: 900 } }],
] as const)
  test.describe(where, () => {
    test.use(use);

    test("from the other sets: the set, then their page, then Practice", async ({
      page,
    }) => {
      await openPractice(page, "learn-fast");
      await action(page, "practice-sets").click();
      await expect(page).toHaveURL(/#\/trainers\/sets$/);
      await page.locator('[data-entry="coll"]').click();
      await expect(part(page, "part-title").locator("h1")).toHaveText("COLL");
      await still(page);
      await page.goBack();
      await expect(part(page, "sets")).toBeVisible();
      await still(page);
      await page.goBack();
      await expect(part(page, "practice-parts")).toBeVisible();
      await still(page);
      await page.goBack();
      await expect(part(page, "practice")).toHaveCount(0);
      await expect(page).not.toHaveURL(/#\/tr/);
    });

    test("from a part's page: the list where it was, then Practice, then the timer", async ({
      page,
    }) => {
      await openPractice(page, "learn-fast");
      await page.locator('[data-solve-part="oll"]').click();
      await expect(part(page, "part-title").locator("h1")).toHaveText("OLL");
      const tile = '[data-part="train-cases"] li[data-case-id="oll-20"] button';
      const id = await part(page, "train-cases")
        .locator("li[data-case-id]")
        .nth(45)
        .getAttribute("data-case-id");
      const wanted = tile.replace("oll-20", id as string);
      const left = await down(page, wanted);
      await page.locator(wanted).click();
      await expect(caseOpen(page)).toBeVisible();
      await still(page);
      if (use.viewport.width < 900) {
        await page.goBack();
        await expect(part(page, "train-case")).toHaveCount(0);
        await expect.poll(() => scrolled(page)).toBe(left);
        await still(page);
        expect(await scrolled(page)).toBe(left);
      }
      // Beside the list a case is no screen of its own: Back leaves the page.
      await page.goBack();
      await expect(page).toHaveURL(/#\/trainers(\/learn)?$/);
      await expect(part(page, "practice-parts")).toBeVisible();
      await still(page);
      await page.goBack();
      await expect(part(page, "practice")).toHaveCount(0);
    });

    // A case gives the list its place back itself (learn/Part.tsx). Another screen opened
    // from the list does not: this place is feel/page-return.ts's alone.
    test("from a part's page to another screen: the list where it was, and it stays there", async ({
      page,
    }) => {
      await openPractice(page, "learn-fast");
      await page.locator('[data-solve-part="oll"]').click();
      await expect(part(page, "part-title").locator("h1")).toHaveText("OLL");
      const id = await part(page, "train-cases")
        .locator("li[data-case-id]")
        .nth(45)
        .getAttribute("data-case-id");
      const left = await down(page, `li[data-case-id="${id}"] button`);
      await page
        .locator('a[href="#/train/paste"]')
        .first()
        .evaluate((link: HTMLElement) => link.click());
      await expect(page).toHaveURL(/#\/train\/paste/);
      await still(page);
      await page.goBack();
      await expect(part(page, "part-title").locator("h1")).toHaveText("OLL");
      await expect.poll(() => scrolled(page)).toBe(left);
      await still(page);
      expect(await scrolled(page)).toBe(left);
    });

    test("from Find: what was looked for is still there", async ({ page }) => {
      await openPractice(page, "learn-fast");
      await action(page, "practice-find").click();
      const field = part(page, "everything-field");
      await field.fill("sune");
      const found = page.locator('[data-section="cases"] a');
      await expect(found.first()).toBeVisible();
      const names = await found.allTextContents();
      await found.first().click();
      await expect(caseOpen(page)).toBeVisible();
      await still(page);
      await page.goBack();
      await expect(field).toHaveValue("sune");
      await expect(found).toHaveText(names);
      await still(page);
      // Opened anew it asks anew.
      await page.goBack();
      await expect(part(page, "practice-parts")).toBeVisible();
      await still(page);
      await action(page, "practice-find").click();
      await expect(field).toHaveValue("");
    });

    test("from the other sets through a set of groups: each level back at its place", async ({
      page,
    }) => {
      await openPractice(page, "learn-fast");
      await action(page, "practice-sets").click();
      await expect(part(page, "sets")).toBeVisible();
      await still(page);
      const set = '[data-part="sets"] a[data-set="zbll"]';
      // Its row is near the top: a little of the page is enough to tell its place by.
      await page.evaluate(() => scrollTo(0, 60));
      await page.waitForTimeout(100);
      const find = await scrolled(page);
      await page.locator(set).click();
      await still(page);
      await page.locator('[data-group="pi"] button').click();
      await expect(part(page, "part-title").locator("h1")).toHaveText("Pi");
      const id = await part(page, "train-cases")
        .locator("li[data-case-id]")
        .nth(50)
        .getAttribute("data-case-id");
      const tile = `li[data-case-id="${id}"] button`;
      const left = await down(page, tile);
      await page.locator(tile).click();
      await expect(caseOpen(page)).toBeVisible();
      await still(page);
      if (use.viewport.width < 900) {
        await page.goBack();
        await expect(part(page, "train-case")).toHaveCount(0);
        await expect.poll(() => scrolled(page)).toBe(left);
        await still(page);
        expect(await scrolled(page)).toBe(left);
      }
      await page.goBack();
      await expect(page.locator('[data-group="pi"]')).toBeVisible();
      await still(page);
      await page.goBack();
      await expect(part(page, "sets")).toBeVisible();
      await expect.poll(() => scrolled(page)).toBe(find);
      await still(page);
      expect(await scrolled(page)).toBe(find);
    });

    test("a case looked up in a set goes back to the set as it stood", async ({
      page,
    }) => {
      await page.goto(at("learn-pairs"));
      await expect(action(page, "trainers")).toBeVisible();
      await action(page, "trainers").click();
      await action(page, "practice-go").click();
      const progress = part(page, "run-progress");
      await expect(progress).toHaveAttribute("aria-valuenow", "0");
      const yes = async () => {
        if (await action(page, "case-try").isVisible())
          await action(page, "case-try").click();
        await action(page, "case-done").click();
        await page.waitForTimeout(400);
        await action(page, "case-worked").click();
      };
      await yes();
      await expect(progress).toHaveAttribute("aria-valuenow", "1");
      const door = action(page, "run-case");
      const name = await door.textContent();
      await door.click();
      await expect(caseOpen(page)).toContainText(name as string);
      // The word said there holds in the set.
      await part(page, "train-case")
        .locator('[data-action="know"][data-know="learning"]')
        .click();
      await still(page);
      await page.goBack();
      await expect(progress).toHaveAttribute("aria-valuenow", "1");
      await expect(door).toHaveText(name as string);
      await still(page);
      await page.goBack();
      await expect(part(page, "run-progress")).toHaveCount(0);
      await expect(part(page, "practice")).toBeVisible();
    });
  });

test("a set not on the path keeps its place too, and an algorithm chosen on the case's page is the one it asks for", async ({
  page,
}) => {
  await page.goto(at("learn-fast", "#/train/zbll/drill/t"));
  const door = action(page, "run-case");
  await expect(door).toBeVisible();
  const name = await door.textContent();
  const moves = part(page, "play-moves");
  const was = ((await moves.textContent()) ?? "").trim();
  await door.click();
  const other = part(page, "train-case")
    .locator('[data-part="train-alg-list"] [aria-checked="false"]')
    .first();
  await other.click();
  await page.goBack();
  await expect(door).toHaveText(name as string);
  await expect
    .poll(async () => ((await moves.textContent()) ?? "").trim())
    .not.toBe(was);
});

test("an address of an older build opens what it named, one step from where that stands", async ({
  page,
}) => {
  await page.goto(at("learn-ten", "#/train/pll/learn"));
  const id = await part(page, "train-cases")
    .locator("li[data-case-id]")
    .nth(8)
    .getAttribute("data-case-id");
  for (const [old, now, over] of [
    ["#/train", "#/trainers", null],
    ["#/train/an-old-name", "#/trainers", null],
    ["#/train/pll", "#/train/pll/learn", "#/trainers/learn"],
    ["#/train/f2l", "#/train/f2l/learn", "#/trainers/learn"],
    ["#/train/coll", "#/train/coll/learn", "#/trainers/learn"],
    ["#/train/oll/learn", "#/train/oll/learn", "#/trainers/learn"],
    ["#/train/zbll/learn/t", "#/train/zbll/learn/t", "#/train/zbll/learn"],
    ["#/train/zbll/drill/t", "#/train/zbll/drill/t", "#/train/zbll/learn/t"],
    ["#/train/oll/drill", "#/train/oll/drill", "#/trainers/learn"],
    ["#/train/oll/review", "#/train/oll/review", "#/trainers/learn"],
    [`#/train/pll/learn/c/${id}`, null, "#/train/pll/learn"],
    [`#/train/pll/drill/c/${id}`, null, "#/train/pll/learn"],
    [
      "#/trainers/xcross/practice",
      "#/trainers/xcross/practice",
      "#/trainers/exercises",
    ],
    [
      "#/trainers/cross/guide",
      "#/trainers/cross/guide",
      "#/trainers/exercises",
    ],
    ["#/trainers/oll/guide", "#/trainers/oll/guide", "#/trainers/review/oll"],
    ["#/trainers/review/pll", "#/trainers/review/pll", "#/train/pll/learn"],
  ] as const) {
    await page.goto("about:blank");
    await page.goto(at("learn-ten", old));
    const hash = () => page.evaluate(() => location.hash);
    await expect
      .poll(hash, { message: old })
      .toBe(now ?? `#/train/pll/learn/c/${id}`);
    await expect(page.locator("main").last()).toBeVisible();
    if (!now) await expect(caseOpen(page)).toBeVisible();
    if (!over) {
      // Practice itself stands on nothing here.
      await expect(part(page, "practice")).toHaveAttribute("data-for", /./);
      await page.goBack();
      expect(page.url(), `Back from ${old}`).toBe("about:blank");
      continue;
    }
    // The steps under an address opened cold are laid after its first paint; what a Back
    // before that does is the next check's.
    await page.waitForFunction(
      () => (history.state?.cubehausSteps?.length ?? 0) > 0,
    );
    await page.goBack();
    await expect.poll(hash, { message: `Back from ${old}` }).toBe(over);
  }
});

test("Back pressed as soon as a page opened by its address is seen goes one step up, not out of the app", async ({
  page,
}) => {
  await page.goto("about:blank");
  // A slow device: what React leaves for after the first frame comes a second after it.
  await page.addInitScript(() => {
    const post = MessagePort.prototype.postMessage;
    let seen = 0;
    MessagePort.prototype.postMessage = function (...message: unknown[]) {
      if (!seen && document.querySelector("main")) seen = performance.now();
      const send = () => Reflect.apply(post, this, message);
      const left = seen + 1000 - performance.now();
      if (seen && left > 0) setTimeout(send, left);
      else send();
    };
  });
  await page.goto(at("learn-ten", "#/train/pll/learn"));
  await expect(page.locator("main")).toBeVisible();
  await page.goBack();
  await expect
    .poll(() => page.evaluate(() => location.hash || location.href))
    .toBe("#/trainers/learn");
});
