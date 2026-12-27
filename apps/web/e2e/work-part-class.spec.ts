import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { sessionButton } from "./helpers";

// The styles as built pick elements by the class of their hook (src/part-class): an
// element without it would lose its look, and a style that brings the whole page in would
// slow every change on every screen.
const bare = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("[data-part], [data-action]")].flatMap(
      (element) => {
        const part = element.getAttribute("data-part");
        const act = element.getAttribute("data-action");
        const lost =
          (part && !element.classList.contains(`part-${part}`)) ||
          (act && !element.classList.contains(`act-${act}`));
        return lost ? [`${part} ${act}`] : [];
      },
    ),
  );

test("every named part of every screen carries the class its styles look for", async ({
  page,
}) => {
  await page.goto("/?seed=300&history=heavy");
  await expect(sessionButton(page)).toBeEnabled({ timeout: 30_000 });
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  expect(await bare(page)).toEqual([]);
  for (const route of [
    "progress",
    "today",
    "settings",
    "settings/look",
    "settings/data",
    "trainers",
    "trainers/cross/practice",
    "train/pll/learn",
    "train/f2l/learn",
    "profile",
    "competition",
  ]) {
    await page.evaluate((to) => {
      location.hash = `#/${to}`;
    }, route);
    await page.waitForTimeout(700);
    expect(await bare(page), route).toEqual([]);
  }
});

// The rules of a phone, tall, short and on its side, are others than a computer's.
for (const [on, viewport] of [
  ["", { width: 1280, height: 720 }],
  [" on a phone", { width: 390, height: 844 }],
  [" on a short phone", { width: 375, height: 667 }],
  [" on a phone on its side", { width: 844, height: 390 }],
] as const)
  test(`a line put into a list restyles its neighbours, not the whole page${on}`, async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "the counts come from Chromium");
    await page.setViewportSize(viewport);
    await page.goto("/?seed=300&history=heavy");
    await expect(sessionButton(page)).toBeEnabled({ timeout: 30_000 });
    // With the styles of Practice, which is read ahead.
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...document.styleSheets].some(({ href }) =>
            /\/learn-/.test(href ?? ""),
          ),
        ),
      )
      .toBe(true);
    await page.waitForTimeout(1500);
    const cdp = await context.newCDPSession(page);
    const events: { name: string; args: { elementCount?: number } }[] = [];
    cdp.on("Tracing.dataCollected", ({ value }) =>
      events.push(...(value as unknown as typeof events)),
    );
    const complete = new Promise((done) =>
      cdp.once("Tracing.tracingComplete", done),
    );
    await cdp.send("Tracing.start", {
      transferMode: "ReportEvents",
      traceConfig: { includedCategories: ["devtools.timeline"] },
    });
    const size = await page.evaluate(() => {
      const list = document.querySelector(
        '[data-part="solves"]',
      ) as HTMLElement;
      const line = list.querySelector("li[data-solve-id]") as HTMLElement;
      void document.body.offsetHeight;
      const copy = line.cloneNode(true) as HTMLElement;
      list.append(copy);
      void document.body.offsetHeight;
      copy.remove();
      return document.querySelectorAll("body *").length;
    });
    await cdp.send("Tracing.end");
    await complete;
    const most = Math.max(
      0,
      ...events
        .filter(({ name }) => name === "UpdateLayoutTree")
        .map(({ args }) => args.elementCount ?? 0),
    );
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThan(size / 2);
  });
