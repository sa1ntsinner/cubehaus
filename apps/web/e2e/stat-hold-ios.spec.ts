import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Native contacts in Chromium; WebKit's driver exposes taps only. The separate
// event sequence below covers its handlers without claiming a native hold.
test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
const centre = async (control: Locator) => {
  const box = await control.boundingBox();
  if (!box) throw Error("Missing touch target");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
async function contact(page: Page, native: boolean) {
  if (native) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setTouchEmulationEnabled", {
      enabled: true,
      maxTouchPoints: 5,
    });
    return async (
      type: "touchStart" | "touchMove" | "touchEnd",
      point: { x: number; y: number },
    ) => {
      await cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [point],
      });
    };
  }
  return async (
    type: "touchStart" | "touchMove" | "touchEnd",
    point: { x: number; y: number },
  ) => {
    await page.evaluate(
      ({ type, point }) => {
        const target =
          document.elementFromPoint(point.x, point.y) ?? document.body;
        target.dispatchEvent(
          new PointerEvent(
            {
              touchStart: "pointerdown",
              touchMove: "pointermove",
              touchEnd: "pointerup",
            }[type],
            {
              bubbles: true,
              cancelable: true,
              isPrimary: true,
              pointerType: "touch",
              pointerId: 71,
              button: 0,
              buttons: type === "touchEnd" ? 0 : 1,
              clientX: point.x,
              clientY: point.y,
            },
          ),
        );
        if (type === "touchEnd")
          target.dispatchEvent(
            new MouseEvent("click", {
              bubbles: true,
              cancelable: true,
              detail: 1,
              clientX: point.x,
              clientY: point.y,
            }),
          );
      },
      { type, point },
    );
  };
}
for (const native of [true, false])
  test(`a held statistic stays after release and accepts a new tap or a slide${native ? " with native touch" : " in the pointer sequence"}`, async ({
    page,
    browserName,
  }) => {
    test.skip(
      native && browserName !== "chromium",
      "WebKit exposes native taps but no native held contacts",
    );
    await page.goto("/?state=stat-picker");
    const slot = page.locator('[data-part="stats-now"] [data-slot]').first();
    await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
    );
    await page.waitForTimeout(700);
    const send = await contact(page, native);
    const menu = page.locator('[data-part="stat-picker"]');
    const hold = async () => {
      const point = await centre(slot);
      await send("touchStart", point);
      await page.waitForTimeout(600);
      await expect(menu).toBeVisible();
      return point;
    };
    await send("touchEnd", await hold());
    await page.waitForTimeout(500);
    await expect(menu).toBeVisible();
    await menu.locator('[data-stat-choice="ao12"]').tap();
    await expect(menu).toHaveCount(0);
    await expect(slot).toHaveAttribute("data-slot", "ao12");
    const outsideFrom = await hold();
    for (let i = 1; i <= 8; i++) {
      await send("touchMove", {
        x: outsideFrom.x + ((4 - outsideFrom.x) * i) / 8,
        y: outsideFrom.y + ((120 - outsideFrom.y) * i) / 8,
      });
      await page.waitForTimeout(16);
    }
    await send("touchEnd", { x: 4, y: 120 });
    await page.waitForTimeout(500);
    await expect(menu).toBeVisible();
    await page.touchscreen.tap(4, 120);
    await expect(menu).toHaveCount(0);
    const from = await hold();
    const to = await centre(menu.locator('[data-stat-choice="ao5"]'));
    for (let i = 1; i <= 8; i++) {
      await send("touchMove", {
        x: from.x + ((to.x - from.x) * i) / 8,
        y: from.y + ((to.y - from.y) * i) / 8,
      });
      await page.waitForTimeout(16);
    }
    await send("touchEnd", to);
    await expect(menu).toHaveCount(0);
    await expect(slot).toHaveAttribute("data-slot", "ao5");
    await expect(
      page.locator('dialog[data-part="average-window"]'),
    ).toHaveCount(0);
  });

test("a system context menu during a statistic hold does not make its release a new press", async ({
  page,
}) => {
  await page.goto("/?state=stat-picker");
  const slot = page.locator('[data-part="stats-now"] [data-slot]').first();
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.waitForTimeout(700);
  const send = await contact(page, false);
  const point = await centre(slot);
  await send("touchStart", point);
  await page.waitForTimeout(200);
  await slot.dispatchEvent("contextmenu", { bubbles: true, cancelable: true });
  await page.waitForTimeout(400);
  await send("touchEnd", point);
  await page.waitForTimeout(500);
  await expect(page.locator('[data-part="stat-picker"]')).toBeVisible();
});
