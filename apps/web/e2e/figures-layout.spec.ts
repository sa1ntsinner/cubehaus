import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * The figures (design/index.css, scripts/fonts/build-figures.py): every figure one
 * advance, so a running time never moves as its figures change, solid or hollow, at any
 * text size. And the time's figures are the figures' own face, the letters Roboto's.
 */
const time = (page: Page) => page.locator('main > output[data-part="time"]');

/** The width each string takes in the time's box, as the running time would set it. */
async function widths(page: Page, texts: readonly string[]) {
  return time(page).evaluate((output, all) => {
    const before = output.textContent;
    const out = all.map((text) => {
      output.textContent = text;
      const range = document.createRange();
      range.selectNodeContents(output);
      return range.getBoundingClientRect().width;
    });
    output.textContent = before;
    return out;
  }, texts);
}

const shapes: readonly (readonly string[])[] = [
  ["0.00", "1.11", "4.07", "7.47", "8.88", "9.99"],
  ["11.92", "19.69", "58.60", "10.01", "44.44", "77.17"],
  ["1:47.03", "1:11.11", "9:59.99", "4:04.74"],
  ["11.920", "19.691", "58.607"],
  ["1:02:03", "1:11:11", "9:59:59"],
  ["4:02", "1:11", "9:59"],
];

for (const { name, url } of [
  { name: "solid", url: "/?state=stopped&final=11920" },
  { name: "hollow", url: "/?state=stopped-dnf&final=11920" },
])
  for (const type of ["1", "1.35"])
    test(`a ${name} time keeps its width as its figures change, type ${type}`, async ({
      page,
    }) => {
      await page.goto(`${url}&type=${type}`);
      await expect(time(page)).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      // The figures are the figures' face, loaded.
      expect(
        await page.evaluate(() =>
          document.fonts.check(
            '700 40px "Cubehaus Figures Solid"',
            "0123456789",
          ),
        ),
      ).toBe(true);
      for (const shape of shapes) {
        const measured = await widths(page, shape);
        const first = measured[0] ?? 0;
        for (const [index, width] of measured.entries())
          expect(
            Math.abs(width - first),
            `${shape[index]} against ${shape[0]}`,
          ).toBeLessThanOrEqual(0.5);
      }
    });

test("the figures of the UI are the figures' face, the words Roboto", async ({
  page,
}) => {
  await page.goto("/?state=stopped&final=11920");
  await expect(time(page)).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const faces = await page.evaluate(() =>
    [...document.fonts]
      .filter((face) => face.status === "loaded")
      .map((face) => face.family.replaceAll('"', "")),
  );
  expect(faces).toContain("Cubehaus Figures Solid");
  expect(faces).toContain("Cubehaus Figures");
  expect(faces).toContain("Roboto");
});

/** Before and after: Roboto's figures over the figures' face, large and in words. */
async function drawSheet(page: Page) {
  await page.evaluate(async () => {
    // Built through the style objects: the page's policy refuses style attributes.
    const times = ["11.92", "19.69", "1:47.03", "58.60", "0.00", "DNF", "+2"];
    const make = (
      tag: string,
      text: string,
      style: Partial<CSSStyleDeclaration>,
    ) => {
      const element = document.createElement(tag);
      element.textContent = text;
      Object.assign(element.style, style);
      return element;
    };
    const sheet = make("div", "", {
      padding: "48px",
      background: "#0b0b0b",
      color: "#fff",
      minHeight: "100vh",
    });
    for (const [solid, words, title] of [
      ['"Roboto Solid"', '"Roboto"', "Before: Roboto"],
      [
        "var(--font-solid)",
        "var(--font-ui)",
        "After: Inter Display figures, Roboto letters",
      ],
    ] as const) {
      sheet.append(
        make("div", title, {
          font: "500 16px var(--font-ui)",
          color: "#999",
          margin: "0 0 8px",
        }),
      );
      const line = make("div", "", {
        display: "flex",
        gap: "56px",
        alignItems: "baseline",
        flexWrap: "wrap",
      });
      for (const text of times)
        line.append(
          make("span", text, {
            font: `700 112px/1 ${solid}`,
            letterSpacing: "-0.035em",
          }),
        );
      sheet.append(line);
      sheet.append(
        make(
          "div",
          "ao5 12.03 · ao12 13.47 · 3×3 · +2 · DNF (11.92) · 1:47.03 · sub-12 · 4.07 TPS",
          { font: `500 24px ${words}`, color: "#ccc", margin: "14px 0 52px" },
        ),
      );
    }
    document.body.replaceChildren(sheet);
    await document.fonts.ready;
  });
}

// Shots for the eye (FIG_SHOTS=folder/prefix): the times, the timer at rest, running
// hidden, the setting, a list and Progress.
const shots = process.env.FIG_SHOTS;
test.describe("shots", () => {
  test.skip(!shots, "FIG_SHOTS names the folder and the prefix");
  const views = [
    { width: 390, height: 844, lang: "en", theme: "dark" },
    { width: 320, height: 568, lang: "ru", theme: "light" },
    { width: 1280, height: 800, lang: "en", theme: "dark" },
  ] as const;
  for (const view of views) {
    const tag = `${view.width}-${view.theme}-${view.lang}`;
    const at = `lang=${view.lang}&theme=${view.theme}`;
    test(`timer and screens ${tag}`, async ({ page, browser }) => {
      test.setTimeout(120_000);
      await page.setViewportSize(view);
      const shoot = async (name: string) => {
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${shots}-${name}-${tag}.png` });
      };
      await page.goto(`/?state=stopped&final=11920&${at}`);
      await expect(time(page)).toHaveText("11.92");
      await shoot("timer-11.92");
      for (const [final, label] of [
        [19690, "19.69"],
        [107030, "1:47.03"],
        [58600, "58.60"],
      ] as const) {
        await page.goto(`/?state=stopped&final=${final}&${at}`);
        await expect(time(page)).toHaveText(label);
        await shoot(`timer-${label.replace(":", "m")}`);
      }
      await page.goto(`/?state=stopped-dnf&final=11920&${at}`);
      await expect(time(page)).toBeVisible();
      await shoot("timer-dnf");
      await page.goto(`/?state=stopped-plus2&final=11920&${at}`);
      await expect(time(page)).toBeVisible();
      await shoot("timer-plus2");
      await page.goto(`/?state=one&${at}`);
      await expect(time(page)).toBeVisible();
      await shoot("timer-0.00");
      await page.goto(`/?state=running&running=hidden&${at}`);
      const dots = time(page).locator('[data-part="running-dots"]');
      await expect(dots.locator("> span")).toHaveCount(3);
      await shoot("running-hidden-a");
      await page.waitForTimeout(1100);
      await page.screenshot({ path: `${shots}-running-hidden-b-${tag}.png` });
      await page.goto(`/?${at}#/settings/timer`);
      const row = page.locator("#setting-running");
      await expect(row).toBeVisible();
      await row.scrollIntoViewIfNeeded();
      await shoot("settings-running");
      // The whole session's list: on a phone the sheet pulled up from the file (a touch
      // screen's), on a desktop the file beside the time.
      if (view.width < 500) {
        const phone = await browser.newContext({
          viewport: { width: view.width, height: view.height },
          hasTouch: true,
          isMobile: true,
        });
        const touch = await phone.newPage();
        await touch.goto(`/?state=progress&now=2026-11-22T12:00&${at}`);
        // A small phone has no room for the grabber; the list opens all the same.
        await expect(
          touch.locator('[data-action="solves-history"]'),
        ).toHaveCount(1);
        await touch.evaluate(() =>
          document
            .querySelector<HTMLButtonElement>('[data-action="solves-history"]')
            ?.click(),
        );
        await touch.waitForTimeout(900);
        await touch.evaluate(() => document.fonts.ready.then(() => undefined));
        await touch.screenshot({ path: `${shots}-list-${tag}.png` });
        await phone.close();
      } else {
        await page.goto(`/?state=progress&now=2026-11-22T12:00&${at}`);
        await shoot("list");
      }
      await page.goto(`/?state=progress&now=2026-11-22T12:00&${at}#/progress`);
      await page.waitForTimeout(1200);
      await shoot("progress");
    });
  }

  test("figure sheet", async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    await page.goto("/?state=one&theme=dark");
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await drawSheet(page);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shots}-figure-sheet.png` });
  });
});

// Density checks (FIG_HI=folder): the key shots at device scale 2 and 3, and crops of the
// figures, the hollow time, the dots and the held inspection count at 1 to 3 device pixels
// per CSS pixel, Roboto beside them for the small sizes.
const hi = process.env.FIG_HI;
test.describe("density", () => {
  test.skip(!hi, "FIG_HI names the folder");
  const engine = (name: string) => name;

  for (const scale of [2, 3])
    test(`key shots at scale ${scale}`, async ({ browser, browserName }) => {
      test.skip(browserName !== "chromium", "the key shots once");
      test.setTimeout(180_000);
      for (const view of [
        { width: 1280, height: 800 },
        { width: 390, height: 844 },
      ]) {
        const context = await browser.newContext({
          viewport: view,
          deviceScaleFactor: scale,
        });
        const page = await context.newPage();
        const shoot = async (name: string) => {
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          await page.waitForTimeout(400);
          await page.screenshot({
            path: `${hi}/${name}-${view.width}-x${scale}.png`,
          });
        };
        await page.goto("/?state=stopped&final=11920&theme=dark");
        await expect(time(page)).toHaveText("11.92");
        await shoot("timer-11.92");
        if (view.width === 390) {
          await page.goto("/?state=stopped&final=19690&theme=dark");
          await expect(time(page)).toHaveText("19.69");
          await shoot("timer-19.69");
        }
        await page.goto("/?state=running&running=hidden&theme=dark");
        await expect(
          time(page).locator("[data-part='running-dots'] > span"),
        ).toHaveCount(3);
        await shoot("running-hidden-a");
        await page.waitForTimeout(1100);
        await page.screenshot({
          path: `${hi}/running-hidden-b-${view.width}-x${scale}.png`,
        });
        await page.goto("/?theme=dark#/settings/timer");
        await page.locator("#setting-running").scrollIntoViewIfNeeded();
        await shoot("settings-running");
        await page.goto("/?state=progress&now=2026-11-22T12:00&theme=dark");
        await shoot("list");
        if (view.width === 1280) {
          await page.setViewportSize({ width: 1500, height: 900 });
          await page.goto("/?state=one&theme=dark");
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          await drawSheet(page);
          await page.waitForTimeout(500);
          await page.screenshot({ path: `${hi}/figure-sheet-x${scale}.png` });
        }
        await context.close();
      }
    });

  for (const scale of [1, 1.25, 1.5, 2, 3])
    test(`crops at scale ${scale}`, async ({ browser, browserName }) => {
      test.setTimeout(120_000);
      const tag = `${engine(browserName)}-x${scale}`;
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: scale,
      });
      const page = await context.newPage();
      // The big time, solid and hollow.
      await page.goto("/?state=stopped&final=107030&theme=dark");
      await expect(time(page)).toHaveText("1:47.03");
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await time(page).screenshot({ path: `${hi}/crop-solid-${tag}.png` });
      await page.goto("/?state=stopped-dnf&final=11920&theme=dark");
      await expect(time(page)).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await time(page).screenshot({ path: `${hi}/crop-hollow-${tag}.png` });
      // The held inspection count (it sinks while held).
      await page.goto("/?state=inspect-8&theme=dark");
      await expect(time(page)).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await time(page).screenshot({ path: `${hi}/crop-inspect-${tag}.png` });
      // Held: the state a press during inspection gives (the count sinks to 0.94).
      // The page's own rule needs a real press; its value is set here the same way.
      await page.evaluate(() => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(
          'main > output[data-part="time"][data-phase="inspecting"] { scale: 0.94; }',
        );
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      });
      await expect(time(page)).toHaveCSS("scale", "0.94");
      await page.waitForTimeout(500);
      await time(page).screenshot({
        path: `${hi}/crop-inspect-held-${tag}.png`,
      });
      // Small sizes: Roboto before, the figures' face after.
      await page.goto("/?state=one&theme=dark");
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.evaluate(async () => {
        const sheet = document.createElement("div");
        Object.assign(sheet.style, {
          position: "fixed",
          inset: "0",
          zIndex: "9",
          padding: "16px",
          background: "#0b0b0b",
          color: "#e8e8e8",
        });
        sheet.dataset.part = "density-sheet";
        for (const size of [11, 12, 13, 14])
          for (const [family, name] of [
            ['"Roboto"', "before"],
            ["var(--font-ui)", "after"],
          ] as const) {
            const line = document.createElement("div");
            line.textContent = `${name} ${size}px  ao5 12.03 · ao12 13.47 · 1:47.03 · 19.69 · 58.60 · +2 · DNF (11.92) · 3×3`;
            Object.assign(line.style, {
              font: `500 ${size}px/1.6 ${family}`,
              fontVariantNumeric: "tabular-nums",
            });
            sheet.append(line);
          }
        document.body.append(sheet);
        await document.fonts.ready;
      });
      await page
        .locator('[data-part="density-sheet"]')
        .screenshot({ path: `${hi}/crop-small-${tag}.png` });
      await context.close();
    });

  for (const scale of [1, 1.5])
    for (const type of ["1", "1.35"])
      test(`dots at scale ${scale}, type ${type}`, async ({
        browser,
        browserName,
      }) => {
        const context = await browser.newContext({
          viewport: { width: 390, height: 844 },
          deviceScaleFactor: scale,
        });
        const page = await context.newPage();
        await page.goto(
          `/?state=running&running=hidden&theme=dark&type=${type}`,
        );
        const dots = time(page).locator("[data-part='running-dots']");
        await expect(dots.locator("> span")).toHaveCount(3);
        // A circle: a square box with a full radius, no transform, no filter.
        const shapes = await dots.locator("> span").evaluateAll((items) =>
          items.map((item) => {
            const box = item.getBoundingClientRect();
            const style = getComputedStyle(item);
            return {
              width: box.width,
              height: box.height,
              radius: style.borderRadius,
              transform: style.transform,
              filter: style.filter,
            };
          }),
        );
        for (const shape of shapes) {
          expect(Math.abs(shape.width - shape.height)).toBeLessThan(0.01);
          expect(shape.transform).toBe("none");
          expect(shape.filter).toBe("none");
        }
        await dots.screenshot({
          path: `${hi}/crop-dots-${engine(browserName)}-x${scale}-type${type}.png`,
          animations: "disabled",
        });
        await context.close();
      });
});
