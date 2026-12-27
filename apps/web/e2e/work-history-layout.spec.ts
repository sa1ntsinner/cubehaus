import { expect, test } from "./fixtures";
import { sessionButton } from "./helpers";

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

// A line of the solve list writes its day once each time it is drawn, so the days written
// are the lines drawn. A count, never a time.
test("scrolling the solve list draws the lines that come in, not those already there", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const own = Object.getOwnPropertyDescriptor(
      Intl.DateTimeFormat.prototype,
      "format",
    ) as PropertyDescriptor;
    Object.assign(window, { written: 0 });
    Object.defineProperty(Intl.DateTimeFormat.prototype, "format", {
      ...own,
      get() {
        (window as unknown as { written: number }).written++;
        return own.get?.call(this);
      },
    });
  });
  await page.goto("/?seed=2000&history=heavy");
  await expect(page.locator('[data-part="file"] li[data-newest]')).toBeVisible({
    timeout: 30_000,
  });
  await expect(sessionButton(page)).toBeEnabled();
  await page
    .locator('main > [data-part="file"] li[data-newest]')
    .click({ position: { x: 30, y: 10 } });
  const list = page.locator('dialog[data-part="solve-history"]');
  await expect(list.locator('li[data-index="5"]')).toBeVisible();
  await page.waitForTimeout(1000);
  const seen = await page.evaluate(async () => {
    const scroller = document.querySelector(
      '[data-part="history-scroll"]',
    ) as HTMLElement;
    const row = (
      scroller.querySelector("li") as HTMLElement
    ).getBoundingClientRect().height;
    const count = window as unknown as { written: number };
    const before = count.written;
    const start = scroller.scrollTop;
    for (let step = 1; step <= 120; step++) {
      scroller.scrollTop = start + step * row;
      await new Promise((next) => requestAnimationFrame(next));
    }
    await new Promise((next) => setTimeout(next, 300));
    const box = scroller.getBoundingClientRect();
    return {
      written: count.written - before,
      // The line in the middle is there and is the right one.
      index: Number(
        document
          .elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
          ?.closest<HTMLElement>("li[data-index]")?.dataset.index,
      ),
    };
  });
  expect(seen.index).toBeGreaterThan(120);
  // About 120 lines came into view; each is drawn with its day and its tip.
  expect(seen.written).toBeLessThan(120 * 4);
});

test("the list opens without a measurement after every style it sets", async ({
  page,
}) => {
  // A read of the layout after a style was written has the browser style and lay the page
  // out on the spot; the same read before it is free.
  await page.addInitScript(() => {
    const host = window as unknown as { again: number };
    host.again = 0;
    let written = false;
    const write = CSSStyleDeclaration.prototype.setProperty;
    CSSStyleDeclaration.prototype.setProperty = function (...args) {
      // The list's own two; what its opening move writes a frame is not counted.
      if (args[0] === "--time-fold" || args[0] === "--dock") written = true;
      write.apply(this, args);
    };
    const read = () => {
      if (written) host.again++;
      written = false;
    };
    const rect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      read();
      return rect.call(this);
    };
    const top = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop");
    if (!top?.get || !top.set) throw new Error("scrollTop is not an accessor");
    const { get, set } = top;
    Object.defineProperty(Element.prototype, "scrollTop", {
      configurable: true,
      get() {
        read();
        return get.call(this);
      },
      set(value) {
        read();
        set.call(this, value);
      },
    });
  });
  await page.goto("/?seed=300&history=heavy");
  const newest = page.locator('main > [data-part="file"] li[data-newest]');
  await expect(newest).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await newest.tap({ position: { x: 30, y: 10 } });
  await expect(
    page.locator('dialog[data-part="solve-history"] li').first(),
  ).toBeVisible();
  await page.waitForTimeout(900);
  // Opened once: what is counted is its own opening, with its code there.
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  const again = () =>
    page.evaluate(() => (window as unknown as { again: number }).again);
  const before = await again();
  await newest.tap({ position: { x: 30, y: 10 } });
  await expect(
    page.locator('dialog[data-part="solve-history"] li').first(),
  ).toBeVisible();
  // Both are written, then the page is measured once.
  expect((await again()) - before).toBe(1);
});
