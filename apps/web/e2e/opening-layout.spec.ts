import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// What is read while a part of the timer opens and closes, frame by frame
// (DESIGN.md section 8, *Past solves are cards* and *The solve window*).

const ready = async (page: Page, query: string) => {
  await page.goto(`/?${query}`);
  await expect(page.locator('main > [data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.evaluate(() => document.fonts.ready);
};

test.describe("the past solves open as one grid", () => {
  for (const [width, height, touch] of [
    [1440, 900, false],
    [1280, 800, false],
    [1024, 768, true],
    [768, 1024, true],
  ] as const)
    test.describe(`at ${width}×${height}`, () => {
      test.use({ viewport: { width, height }, hasTouch: touch });
      test("no card lies on another and none is pressed flat, opening and closing", async ({
        page,
      }) => {
        await ready(page, "state=event-333&rows=40&bulk=400");
        const watch = () =>
          page.evaluate(() => {
            const faults: string[] = [];
            Object.assign(window, { foldFaults: faults });
            const look = () => {
              if (Reflect.get(window, "foldFaults") !== faults) return;
              const sheet = document.querySelector(
                'dialog[data-part="solve-history"]',
              );
              const seen = [
                ...(sheet?.querySelectorAll<HTMLElement>(
                  '[data-action="history-show"]',
                ) ?? []),
              ]
                .map((card) => {
                  let opacity = 1;
                  for (
                    let at: Element | null = card;
                    at && at !== sheet?.parentElement;
                    at = at.parentElement
                  )
                    opacity *= Number(getComputedStyle(at).opacity);
                  return { opacity, box: card.getBoundingClientRect() };
                })
                .filter(
                  ({ opacity, box }) =>
                    opacity > 0.1 && box.bottom > 0 && box.top < innerHeight,
                );
              for (const [i, { box }] of seen.entries()) {
                if (box.height < 36)
                  faults.push(`a card ${Math.round(box.height)} px high`);
                for (const { box: other } of seen.slice(i + 1))
                  if (
                    Math.min(box.right, other.right) -
                      Math.max(box.left, other.left) >
                      2 &&
                    Math.min(box.bottom, other.bottom) -
                      Math.max(box.top, other.top) >
                      2
                  )
                    faults.push("a card over another");
              }
              requestAnimationFrame(look);
            };
            requestAnimationFrame(look);
          });
        const faults = () =>
          page.evaluate(() => {
            const all = [...new Set<string>(Reflect.get(window, "foldFaults"))];
            Reflect.set(window, "foldFaults", undefined);
            return all;
          });
        const sheet = page.locator('dialog[data-part="solve-history"]');
        await watch();
        await page.locator('main [data-action="solves-history"]').click();
        await expect(sheet).toBeVisible();
        await page.waitForTimeout(700);
        expect(await faults()).toEqual([]);
        await watch();
        await page.keyboard.press("Escape");
        await expect(sheet).toHaveCount(0);
        expect(await faults()).toEqual([]);
      });
    });
});
