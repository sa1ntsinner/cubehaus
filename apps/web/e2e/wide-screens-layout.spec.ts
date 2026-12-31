import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, arrived } from "./helpers";

/**
 * Tablets and computers: what stands together on a screen stands on one line, from one screen
 * to the next too. Named `-layout` so WebKit runs it as well.
 */
const at = (hash: string, lang = "en") =>
  `/?state=event-333&rows=40&algorithms=1&test-seed=42&lang=${lang}&theme=dark${hash}`;
const box = async (what: Locator) => {
  const found = await what.boundingBox();
  if (!found) throw new Error("no box");
  return found;
};
const middle = ({ y, height }: { y: number; height: number }) => y + height / 2;
/** A fresh load: another hash alone would leave the screen before it in place for a while. */
const go = async (page: Page, hash: string) => {
  await page.goto("about:blank");
  await page.goto(at(hash));
  if (hash !== "#/") {
    await expect(page.locator('[data-part="screen-layer"] main')).toBeVisible();
    await arrived(page);
  }
};

test("the title of Compete stands where the other places have theirs on a wide screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const lefts: number[] = [];
  for (const hash of [
    "#/settings",
    "#/competition",
    "#/rooms",
    "#/competition/results",
    "#/people",
  ]) {
    await go(page, hash);
    const title = page.locator('[data-part="screen-layer"] h1').first();
    await expect(title).toBeVisible();
    lefts.push((await box(title)).x);
  }
  expect(new Set(lefts.map(Math.round)).size, lefts.join(", ")).toBe(1);
});

for (const [width, height] of [
  [1024, 768],
  [1440, 900],
] as const)
  test(`every section of Compete starts level with the first of their names at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const [hash, first] of [
      ["#/rooms", "form li"],
      ["#/competition/results", '[data-part="results-empty"]'],
      ["#/people", '[data-part="profile-actions"]'],
    ] as const) {
      await go(page, hash);
      const what = page
        .locator(`[data-part="compete-section"] ${first}`)
        .first();
      await expect(what).toBeVisible();
      const name = page.locator('main[data-compete] [role="tab"]').first();
      // A row is taller than a name by a few pixels, as in Settings.
      await expect
        .poll(
          async () =>
            Math.abs(middle(await box(what)) - middle(await box(name))),
          { message: hash },
        )
        .toBeLessThanOrEqual(4.5);
    }
  });

for (const [width, height] of [
  [768, 1024],
  [820, 1180],
] as const)
  test(`the way back from a case stands where its set has it at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await go(page, "#/train/pll/learn");
    const set = await box(page.locator('main [data-look="back"]:visible'));
    await go(page, "#/train/pll/learn/c/pll-01231032");
    const back = await box(action(page, "train-case-close"));
    expect(Math.abs(back.x - set.x), `${back.x}, ${set.x}`).toBeLessThanOrEqual(
      1,
    );
  });

for (const [width, height] of [
  [768, 1024],
  [1024, 768],
] as const)
  test.describe(`a tablet's sessions at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });
    test("one session alone stands in the middle, over New session", async ({
      page,
    }) => {
      await go(page, "#/");
      await action(page, "session-switch").click();
      const card = page.locator('[data-part="switch-tiles"] > li');
      await expect(card).toHaveCount(1);
      const add = action(page, "switch-new");
      await expect(add).toBeVisible();
      await expect
        .poll(async () => {
          const [a, b] = [await box(card), await box(add)];
          return Math.abs(a.x + a.width / 2 - (b.x + b.width / 2));
        })
        .toBeLessThanOrEqual(1);
    });
  });

for (const [width, height] of [
  [1024, 768],
  [1440, 900],
] as const)
  test(`the first picture of a part stands on the edge of its title at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const [hash, picture] of [
      ["#/train/cross/learn", '[data-part="steps"] svg'],
      ["#/trainers/review/pll", '[data-part="drill-picture"]'],
    ] as const) {
      await go(page, hash);
      const first = await box(page.locator(`main ${picture}`).first());
      const title = await box(
        page.locator('[data-part="screen-layer"] h1').first(),
      );
      expect(Math.abs(first.x - title.x), hash).toBeLessThanOrEqual(1);
    }
  });

test("the keyboard's ring is whole round every control that stands by an edge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [hash, control] of [
    ["#/", '[data-action="solves-history"]'],
    ["#/settings/look", '[data-part="theme-choices"] > [role="radio"]'],
    ["#/settings/keys", '[data-action="binding-remove"]:enabled'],
    ["#/train/pll/learn", '[data-part="train-case-list"] button'],
  ] as const) {
    await go(page, hash);
    const one = page.locator(control).first();
    // The screen that opens takes the focus for itself once; the key comes after it.
    await expect(async () => {
      await page.keyboard.press("Tab");
      await one.focus();
      await page.waitForTimeout(100);
      await expect(one).toBeFocused({ timeout: 100 });
    }).toPass();
    const cut = await one.evaluate((e) => {
      const style = getComputedStyle(e);
      if (style.outlineStyle === "none") return ["no ring"];
      const by =
        Number.parseFloat(style.outlineWidth) +
        Number.parseFloat(style.outlineOffset);
      const own = e.getBoundingClientRect();
      const ring = {
        left: own.left - by,
        right: own.right + by,
        top: own.top - by,
        bottom: own.bottom + by,
      };
      const out: string[] = [];
      if (ring.left < 0 || ring.right > innerWidth) out.push("the window");
      for (let p = e.parentElement; p; p = p.parentElement) {
        const { overflowX, overflowY } = getComputedStyle(p);
        const edge = p.getBoundingClientRect();
        if (
          (overflowX !== "visible" &&
            (ring.left < edge.left - 0.5 || ring.right > edge.right + 0.5)) ||
          (overflowY !== "visible" &&
            (ring.top < edge.top - 0.5 || ring.bottom > edge.bottom + 0.5))
        )
          out.push(p.dataset.part ?? p.tagName);
      }
      // A picture as wide as its button is drawn over what is inside the button.
      const picture = e.querySelector(":scope > svg")?.getBoundingClientRect();
      if (picture && picture.left - 0.5 < ring.left + 2 && e.closest("ul"))
        out.push("its picture");
      return out;
    });
    expect(cut, hash).toEqual([]);
  }
});
