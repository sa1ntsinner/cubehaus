import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action } from "./helpers";

// Nothing a person looks at or presses moves between the states of an exercise: its box is
// measured in each (DESIGN.md section 14c). Named `-layout` so WebKit runs it too.
const at = (hash: string, lang = "ru") =>
  `/?state=learn-ten&algorithms=1&test-seed=5&lang=${lang}&theme=dark${hash}`;
const part = (page: Page, name: string) =>
  page.locator(`main [data-part="${name}"]`).first();
const ready = (page: Page) =>
  expect(
    page.locator("main [data-phase=loading], main [aria-busy=true]"),
  ).toHaveCount(0, { timeout: 30_000 });
/** What comes next: the last of the bright plates. */
const next = (page: Page) =>
  page
    .locator('main [data-look="plate"][data-weight="primary"]:visible')
    .last();

/** The box of each part, to the pixel: its left, top, width and height. */
async function boxes(page: Page, names: readonly string[]) {
  const all: Record<string, number[]> = {};
  for (const name of names) {
    // Behind the round plate on a phone.
    if (!(await part(page, name).isVisible())) continue;
    const box = await part(page, name).boundingBox();
    if (box) all[name] = [box.x, box.y, box.width, box.height].map(Math.round);
  }
  return all;
}
const near = (was: number[], now: number[], what: string) => {
  for (const [i, value] of was.entries())
    expect(
      Math.abs(value - (now[i] as number)),
      `${what}: ${was} and ${now}`,
    ).toBeLessThanOrEqual(1);
};

const SIZES = [
  [320, 568],
  [390, 844],
  [844, 390],
  [768, 1024],
  [1440, 900],
] as const;

for (const [width, height] of SIZES)
  test.describe(`at ${width}×${height}`, () => {
    test.use({ viewport: { width, height } });

    test("the cube of Cross and X-cross keeps its place and size until the answer", async ({
      page,
    }) => {
      for (const [route, presses] of [
        ["cross/practice/cross", 3],
        ["xcross/practice", 1],
      ] as const) {
        await page.goto(at(`#/trainers/${route}`));
        await ready(page);
        await expect(part(page, "cube-3d")).toBeVisible();
        const first = await boxes(page, ["cube-3d"]);
        const choices = await page
          .locator('main [data-part="tr-options"]:visible')
          .count();
        const rail = choices ? await boxes(page, ["tr-options"]) : {};
        const foot = (await next(page).boundingBox())?.y ?? -1;
        for (let n = 1; n <= presses; n++) {
          await next(page).click();
          await page.waitForTimeout(300);
          const now = await boxes(page, ["cube-3d"]);
          near(
            first["cube-3d"] as number[],
            now["cube-3d"] as number[],
            `${route} after ${n}`,
          );
          if (choices)
            near(
              rail["tr-options"] as number[],
              (await boxes(page, ["tr-options"]))["tr-options"] as number[],
              `${route}, its choices after ${n}`,
            );
          expect(
            Math.abs(((await next(page).boundingBox())?.y ?? -9) - foot),
            `${route}, the plate after ${n}`,
          ).toBeLessThanOrEqual(1);
        }
      }
    });

    test("the cubes of F2L keep their place when the answer comes", async ({
      page,
    }) => {
      for (const way of ["keyhole", "free", "cases", "first"]) {
        await page.goto(at(`#/trainers/f2l/practice/${way}`));
        await ready(page);
        const cube = page.locator('main [data-part="tr-views"] figure').first();
        await expect(cube).toBeVisible();
        const was = await cube.boundingBox();
        if (way === "first")
          await page
            .locator('main [data-action="f2l-pick"]:enabled')
            .first()
            .click();
        else await next(page).click();
        await expect(part(page, "f2l-answer")).toBeVisible();
        await page.waitForTimeout(300);
        // On its side a long list runs under the edge, and what comes next stays over it.
        await expect(next(page), `${way}, what comes next`).toBeInViewport({
          ratio: 1,
        });
        const now = await cube.boundingBox();
        for (const side of ["x", "y", "width"] as const)
          expect(
            Math.abs((was?.[side] ?? -9) - (now?.[side] ?? -99)),
            `${way}, ${side}`,
          ).toBeLessThanOrEqual(1);
      }
    });

    test("an answer in Name the case moves neither its choices nor the head", async ({
      page,
    }) => {
      await page.goto(at("#/trainers/pll/practice/recognise"));
      await ready(page);
      await expect(action(page, "rec-pick").first()).toBeVisible();
      const names = ["tr-options", "trainers-tools"];
      const was = await boxes(page, names);
      const right = (await page
        .locator("main [data-test-answer]")
        .getAttribute("data-test-answer")) as string;
      await page
        .locator(`main [data-action="rec-pick"][data-case="${right}"]`)
        .click();
      await expect(part(page, "tr-time")).toContainText(right);
      await page.waitForTimeout(300);
      const now = await boxes(page, names);
      for (const name of Object.keys(was))
        near(was[name] as number[], now[name] as number[], name);
    });

    test("the head of Predict PLL stands still when its first figures come", async ({
      page,
    }) => {
      await page.goto(at("#/trainers/pll/practice/predict"));
      await ready(page);
      const name = page.locator("main h1");
      const was = await name.boundingBox();
      await action(page, "tr-predict").first().click();
      await expect(next(page)).toBeVisible();
      await page.waitForTimeout(300);
      expect(
        Math.abs(((await name.boundingBox())?.x ?? -9) - (was?.x ?? 0)),
      ).toBeLessThanOrEqual(1);
    });

    test("the cases of a time attack stand still from before it to its result", async ({
      page,
    }) => {
      await page.goto(at("#/trainers/pll/practice/attack"));
      await ready(page);
      await expect(page.locator('[data-shown="wait"]')).toBeVisible();
      const was = await boxes(page, ["atk-cases"]);
      await page.keyboard.press("Space", { delay: 700 });
      await expect(page.locator('[data-shown="run"]')).toBeVisible();
      near(
        was["atk-cases"] as number[],
        (await boxes(page, ["atk-cases"]))["atk-cases"] as number[],
        "running",
      );
      await page.waitForTimeout(400);
      await page.keyboard.press("Space");
      await expect(page.locator('[data-shown="result"]')).toBeVisible();
      near(
        was["atk-cases"] as number[],
        (await boxes(page, ["atk-cases"]))["atk-cases"] as number[],
        "done",
      );
    });

    test("the metronome's figure and its paces stand still whatever is said of a run, and a pace on offer stays clear of the one in use", async ({
      page,
    }) => {
      const names = ["slow-figure", "slow-rates"];
      let was: Record<string, number[]> | null = null;
      for (const [n, ticks] of [
        [66, 64, 68, 71],
        [66, 64, 68, 62, 65],
        [88, 90, 86, 95, 74, 91, 92],
      ].entries()) {
        await page.goto(at("#/trainers/slow/practice"));
        await page.evaluate(
          ([n, ticks]) => {
            for (const [i, count] of ticks.entries()) {
              const id = `run-${n}-${i}`;
              localStorage.setItem(
                `cubehaus.pending-attempt.${id}`,
                JSON.stringify({
                  id,
                  setId: "tr-slow",
                  // A pace of its own for each, so that the runs do not add up.
                  caseId: "3",
                  mode: "scramble",
                  auf: 0,
                  scramble: "R U R' U'",
                  recogMs: null,
                  execMs: Math.round(((count - 0.5) * 1000) / 3),
                  missed: count > 70,
                  grade: count > 70 ? "again" : "good",
                  at: Date.now() - (3 - n) * 86_400_000 - (9 - i) * 60_000,
                }),
              );
            }
          },
          [n, ticks] as const,
        );
        await page.reload();
        await expect(part(page, "slow-figure")).toHaveText(
          String(ticks.at(-1)),
        );
        await page.waitForTimeout(500);
        const now = await boxes(page, names);
        for (const name of was ? names : [])
          near(
            (was as Record<string, number[]>)[name] as number[],
            now[name] as number[],
            `${name} ${n}`,
          );
        was ??= now;
        const lit = page.locator("main [data-offer]");
        if (n === 0) continue;
        await expect(lit).toHaveCount(1);
        const one = await lit.boundingBox();
        const used = await page
          .locator('main [data-action="tr-rate"][aria-checked="true"]')
          .boundingBox();
        if (!one || !used) throw new Error("no plates");
        const gap =
          Math.max(one.x, used.x) -
          Math.min(one.x + one.width, used.x + used.width);
        expect(gap).toBeGreaterThanOrEqual(4);
      }
    });
  });

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [667, 375],
  [844, 390],
  [768, 1024],
] as const)
  test(`the longest scrambles stand clear of the time and the answer of the buttons, ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const set of ["four-l2e", "four-parity", "five-l2e", "oll", "coll"]) {
      await page.goto(
        at(`#/trainers/${set}/practice${set === "oll" ? "/cube" : ""}`),
      );
      const scramble = part(page, "train-scramble");
      await expect(scramble, set).toHaveAttribute("data-ready", "true", {
        timeout: 30_000,
      });
      const over = await scramble.boundingBox();
      const time = await part(page, "train-time").boundingBox();
      expect(
        (over?.y ?? 999) + (over?.height ?? 0),
        `${set}, the scramble over the time`,
      ).toBeLessThanOrEqual((time?.y ?? 0) + 2);
    }
  });

for (const [width, height] of [
  [320, 568],
  [667, 375],
  [390, 844],
] as const)
  test(`the boards of Follow a pair stay when a place is asked for first, ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(at("#/trainers/pair/practice"));
    await ready(page);
    const boards = part(page, "tr-pickers");
    const was = await boards.boundingBox();
    await next(page).click();
    await page.waitForTimeout(300);
    expect(
      Math.abs(((await boards.boundingBox())?.y ?? -9) - (was?.y ?? 99)),
    ).toBeLessThanOrEqual(1);
  });

test.describe("under a finger", () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const [width, height] of [
    [667, 375],
    [844, 390],
  ] as const)
    test(`Follow a pair is whole on a phone's side in Russian, ${width}×${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      // The first time, with how to hold the cube over it.
      await page.goto(
        "/?state=learn-fast&test-seed=7&lang=ru#/trainers/pair/practice",
      );
      await ready(page);
      await expect(part(page, "tr-how")).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("lang", "ru");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollHeight - innerHeight,
        ),
      ).toBeLessThanOrEqual(0);
    });
});

test("on a phone's side what comes next in Cross stands where the metronome has it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const tops: number[] = [];
  for (const route of ["slow", "cross", "xcross"]) {
    await page.goto(at(`#/trainers/${route}/practice`));
    await ready(page);
    tops.push(Math.round((await next(page).boundingBox())?.y ?? -1));
  }
  expect(new Set(tops).size, tops.join(", ")).toBe(1);
});

test("on a computer the cube of Follow a pair and its question stand in the middle together", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(at("#/trainers/pair/practice"));
  await ready(page);
  const cube = await part(page, "tr-stage").boundingBox();
  const aside = await part(page, "tr-aside").boundingBox();
  if (!cube || !aside) throw new Error("no boxes");
  // Of the ground beside the rail of places, 80 px wide.
  expect(
    Math.abs((cube.x + aside.x + aside.width) / 2 - (80 + (1440 - 80) / 2)),
  ).toBeLessThanOrEqual(2);
  // All of it on one screen.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    ),
  ).toBeLessThanOrEqual(0);
});

for (const [width, height] of [
  [1024, 768],
  [1180, 820],
] as const)
  test(`the cube of Cross and X-cross stands in the middle until the answer at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const [route, presses] of [
      ["cross/practice/cross", 2],
      ["xcross/practice", 1],
    ] as const) {
      await page.goto(at(`#/trainers/${route}`));
      await ready(page);
      for (let n = 0; n <= presses; n++) {
        if (n) {
          await next(page).click();
          await page.waitForTimeout(300);
        }
        const cube = await part(page, "cube-3d").boundingBox();
        if (!cube) throw new Error("no cube");
        // The middle of the ground beside the rail of places, 80 px wide.
        expect(
          Math.abs(cube.x + cube.width / 2 - (80 + (width - 80) / 2)),
          `${route} after ${n}`,
        ).toBeLessThanOrEqual(2);
      }
    }
  });

test("on a phone every exercise has the same way back: the chevron, its word only read out", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of [
    "slow/practice",
    "pll/practice/cube",
    "f2l/practice/free",
  ]) {
    await page.goto(at(`#/trainers/${route}`));
    await ready(page);
    const word = part(page, "back-word");
    expect((await word.textContent())?.length, route).toBeGreaterThan(0);
    expect((await word.boundingBox())?.width, route).toBeLessThanOrEqual(1);
    const back = await action(page, "train-close").boundingBox();
    expect(back?.width ?? 0, route).toBeGreaterThanOrEqual(32);
  }
});

test("an exercise whose data is still on its way says so instead of an empty screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => {
    window.Worker = class extends window.Worker {
      override postMessage() {}
    };
  });
  for (const route of [
    "cross/practice/cross",
    "xcross/practice",
    "pair/practice",
    "f2l/practice/first",
    "f2l/practice/cases",
    "pll/practice/recognise",
    "pll/practice/predict",
    "pll/practice/cube",
    "pll/practice/attack",
    "slow/practice",
  ]) {
    await page.goto(at(`#/trainers/${route}`));
    const said = part(page, "tr-note");
    await expect(said, route).toBeVisible();
    await expect(said, route).toHaveText(/^(Готовим скрамбл|Открываем)…$/);
    await expect(said, route).toBeInViewport({ ratio: 1 });
  }
});

test("the frame of a case being learned ends on the page's margin on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ["#/train/pll/learn", "#/train/coll/learn"]) {
    await page.goto(
      `/?state=learn-fast&algorithms=1&test-seed=5&lang=en&theme=dark${route}`,
    );
    const framed = page.locator(
      'main [data-know="learning"] > :is([data-part="know-picture"], [data-part="know-diagram"])',
    );
    await expect(framed.first()).toBeVisible();
    const right = await framed.evaluateAll((all) =>
      Math.max(
        ...all.map((each) => {
          const style = getComputedStyle(each);
          const size = Number.parseFloat(style.scale) || 1;
          const frame =
            Number.parseFloat(style.outlineWidth) +
            Number.parseFloat(style.outlineOffset);
          return each.getBoundingClientRect().right + frame * size;
        }),
      ),
    );
    expect(right, route).toBeLessThanOrEqual(390 - 16 + 1);
  }
});

test("every picture and plate on Practice gives under the press", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const section of ["learn", "exercises"]) {
    await page.goto(
      `/?state=learn-fast&algorithms=1&test-seed=5&lang=en&theme=dark#/trainers/${section}`,
    );
    const links = page.locator("main li > a");
    await expect(links.first(), section).toBeVisible();
    // One of each kind: the first of every list.
    const lists = page.locator("main ul:has(> li > a)");
    for (let n = 0; n < (await lists.count()); n++) {
      const link = lists.nth(n).locator(":scope > li > a").first();
      // In the middle of the window: at its foot the button would lie over it.
      await link.evaluate((each) => each.scrollIntoView({ block: "center" }));
      const box = await link.boundingBox();
      if (!box) continue;
      await page.mouse.move(box.x + box.width / 2, box.y + 12);
      await page.mouse.down();
      await expect
        .poll(() => link.evaluate((each) => getComputedStyle(each).scale), {
          message: `${section}, list ${n}`,
        })
        .toBe("0.96");
      // Let go beside it: nothing is opened.
      await page.mouse.move(5, 895);
      await page.mouse.up();
    }
  }
});
