import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { keyboardSolve, still } from "./helpers";

// A solve entered by confirming (coach/Guide.tsx; DESIGN.md section 8d): the app says what
// comes next, one press agrees, and the solve is its reconstruction at every step.
const at = (more = "", state = "solve-window") =>
  `/?state=${state}&lang=en&theme=dark&now=2026-11-22T12:00${more}`;
const guide = (page: Page) => page.locator('[data-part="guide"]');
const cell = (page: Page) => page.locator('[data-part="solve-advice"]');
const lit = (page: Page) => page.locator('[data-part="guide-way"][data-lit]');
const step = (page: Page) =>
  page.locator('[data-action="guide-step"][aria-current="step"]');
const analysis = (page: Page) => page.locator('[data-part="solve-analysis"]');
/** The step stands there with its ways worked out. */
async function asks(page: Page, name: string) {
  await expect(step(page)).toHaveText(name);
  await expect(guide(page)).not.toHaveAttribute("aria-busy");
  await expect(lit(page)).toBeVisible();
}
async function begin(page: Page) {
  await expect(cell(page)).toContainText("Which cross?");
  await cell(page).click();
  await asks(page, "Cross");
}
const STEPS = ["Cross", "1", "2", "3", "4", "OLL", "PLL"];

test("a whole solve by Enter alone, the cube following, and its analysis at the end", async ({
  page,
}) => {
  await page.goto(at());
  await begin(page);
  const plate = page.locator('[data-part="solve-plate"]');
  const cube = page.locator('[data-part="solve-window-picture"] svg').first();
  const heights = new Set<number>();
  let picture = await cube.innerHTML();
  for (let guard = 0; guard < 9; guard++) {
    await expect(guide(page)).not.toHaveAttribute("aria-busy");
    await expect(lit(page)).toBeFocused();
    if (guard > 0)
      heights.add(Math.round((await plate.boundingBox())?.height ?? 0));
    const from = await guide(page).getAttribute("data-at");
    await page.keyboard.press("Enter");
    if (from === "6") break;
    await expect.poll(() => guide(page).getAttribute("data-at")).not.toBe(from);
    expect(await cube.innerHTML()).not.toBe(picture);
    picture = await cube.innerHTML();
  }
  // Nothing moved from step to step, and the plate goes on to what the solve was worth.
  expect([...heights]).toHaveLength(1);
  await expect(analysis(page)).toBeVisible();
  await expect(guide(page)).toHaveCount(0);
  // The last press taken back: the last step is asked for again.
  await page.locator('[data-action="guide-undo"]').click();
  await asks(page, "PLL");
});

test("another way, another pair, one step back, and back to any step", async ({
  page,
}) => {
  await page.goto(at());
  await begin(page);
  // The X-cross stands under the first cross; it brings its pair, so the second is next.
  await page.keyboard.press("ArrowDown");
  await expect(lit(page)).toContainText("X-cross");
  await page.keyboard.press("Enter");
  await asks(page, "2");
  await page.keyboard.press("Backspace");
  await asks(page, "Cross");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator('[data-part="guide-way"]').nth(2)).toHaveAttribute(
    "data-lit",
    "true",
  );
  await page.keyboard.press("Enter");
  await asks(page, "1");
  // What the start was worth, in one line.
  await expect(page.locator("[data-verdict]")).not.toBeEmpty();
  const pairs = page.locator('[data-action="guide-which"]');
  await expect(pairs).toHaveCount(4);
  const first = await pairs.evaluateAll((all) =>
    all.findIndex((each) => each.getAttribute("aria-pressed") === "true"),
  );
  await page.keyboard.press("ArrowRight");
  await expect(pairs.nth((first + 1) % 4)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(lit(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await asks(page, "2");
  await expect(pairs).toHaveCount(3);
  await page.keyboard.press("Backspace");
  await asks(page, "1");
  await page.keyboard.press("Enter");
  await asks(page, "2");
  await page.locator('[data-action="guide-step"]').first().click();
  await asks(page, "Cross");
});

test("moves typed: from the person's own holding, narrowed to a way, and what is no move said", async ({
  page,
}) => {
  await page.goto(at());
  await begin(page);
  const field = page.locator('[data-part="guide-field"]');
  // A letter goes straight to the field, and its beginning finds the way.
  const start = (await lit(page).locator("[data-cells] > *").allTextContents())
    .slice(0, 3)
    .join(" ");
  await page.keyboard.type(start);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(start);
  await page.keyboard.press("Enter");
  await asks(page, "1");
  await page.keyboard.type("R U");
  await page.keyboard.type(" hm");
  await page.keyboard.press("Enter");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator('[data-part="guide-line"]')).toHaveText(
    "“hm” is not a move of a 3×3.",
  );
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("");
  // An empty field: one step back, like everywhere on the plate.
  await page.keyboard.press("Backspace");
  await asks(page, "Cross");
});

test("a solve left half way is found where it was left, and Esc goes one level up", async ({
  page,
}) => {
  await page.goto(at());
  await begin(page);
  for (const name of STEPS.slice(1, 3)) {
    await page.keyboard.press("Enter");
    await asks(page, name);
  }
  const dialog = page.locator('dialog[data-part="solve-window"]');
  await page.keyboard.press("Escape");
  await expect(guide(page)).toHaveCount(0);
  await expect(cell(page)).toContainText("Next: pair 2");
  // Half a reconstruction says how long it is, and gets no verdict.
  await expect(
    page.locator('[data-part="solve-recon"] [data-part="recon-totals"]'),
  ).toHaveText(/^\d+ STM$/);
  await dialog.locator('[data-action="solve-earlier"]').click();
  await expect(cell(page)).not.toContainText("Next: pair 2");
  await dialog.locator('[data-action="solve-later"]').click();
  await expect(cell(page)).toContainText("Next: pair 2");
  await cell(page).click();
  await asks(page, "2");
});

for (const [width, height, touch] of [
  [1440, 900, false],
  [1024, 768, false],
  [390, 844, true],
  [320, 568, true],
  [844, 390, true],
  [568, 320, true],
] as const)
  test(`every part of a step is in sight at ${width} × ${height}`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
    });
    const page = await context.newPage();
    await page.goto(at("&type=1.35").replace("lang=en", "lang=ru"));
    await cell(page).click();
    for (const last of [false, true]) {
      await expect(guide(page)).not.toHaveAttribute("aria-busy");
      await expect(lit(page)).toBeInViewport({ ratio: 0.99 });
      const cut = await guide(page).evaluate((root) => {
        const box = root.closest('[data-part="solve-plate"]') as HTMLElement;
        const edge = box.getBoundingClientRect();
        const body = root.closest(
          '[data-part="solve-window-body"]',
        ) as HTMLElement;
        const out = [
          ...root.querySelectorAll<HTMLElement>("[data-cell], input"),
        ].filter((each) => {
          const at = each.getBoundingClientRect();
          return (
            at.bottom > edge.bottom + 0.5 ||
            at.right > edge.right + 0.5 ||
            each.scrollWidth > each.clientWidth + 1
          );
        });
        return {
          out: out.map((each) => each.textContent),
          body: body.scrollHeight - body.clientHeight,
          ways: (root.querySelector('[data-part="guide-ways"]') as HTMLElement)
            .clientHeight,
        };
      });
      expect(cut.out).toEqual([]);
      expect(cut.body).toBe(0);
      expect(cut.ways).toBeGreaterThan(70);
      if (!last) {
        await lit(page).click();
        await expect(step(page)).toHaveText("1");
      }
    }
    await context.close();
  });

test("a step slower than the person's level says by how much, and the one thing to train opens on it", async ({
  page,
}) => {
  await page.goto(at("&splits=steps&algorithms=1", "recon"));
  await expect(cell(page)).toHaveAttribute("data-state", "review");
  await cell(page).click();
  const slow = analysis(page).locator("li:has([data-slow])");
  await expect(slow).toHaveCount(1);
  await expect(slow.locator("[data-slow]")).toHaveText(/^\+\d\.\d s$/);
  await slow.locator("button").click();
  await expect(slow.locator('[data-part="advice-detail"]')).toContainText(
    /\d\.\d s, your level \d\.\d s/,
  );
  const train = page.locator('[data-action="analysis-train"]');
  await expect(train).toHaveCount(1);
  await expect(train).toHaveText("Practise pair 3");
  await train.click();
  await expect(page).toHaveURL(/#\/trainers\//);
  await expect(page.locator('dialog[data-part="solve-window"]')).toHaveCount(0);
  await page.goBack();
  await expect(train).toBeVisible();
});

const enter = (page: Page) => page.locator('[data-action="analysis-enter"]');

test("a solve with step times and no moves is set against the level, its moves a level deeper", async ({
  page,
}) => {
  await page.goto(at("&splits=steps"));
  await expect(cell(page)).toContainText("pairs");
  await cell(page).click();
  const third = analysis(page).locator("button", { hasText: "Pair 3" }).last();
  await expect(third).toContainText(/\+\d/);
  await third.click();
  await expect(analysis(page)).toContainText("your level");
  await enter(page).click();
  await expect(guide(page)).toBeVisible();
  // One level at a time: to the analysis, to the plate, and only then out.
  await page.keyboard.press("Escape");
  await expect(enter(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cell(page)).toBeVisible();
  await expect(page.locator('dialog[data-part="solve-window"]')).toBeVisible();
});

test("a cross by its count: two presses, and what a shorter one was", async ({
  page,
}) => {
  await page.goto(at("&algorithms=1"));
  await cell(page).click();
  await expect(lit(page)).toBeVisible();
  await page.locator('[data-action="guide-by-count"]').click();
  const counts = page.locator('[data-action="guide-count"]');
  await expect(counts).toHaveCount(12);
  // The keys stand on the first count there can be and walk the grid from it.
  await expect(
    page.locator('[data-action="guide-count"]:enabled').first(),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(lit(page)).toBeFocused();
  await page.locator('[data-action="guide-by-count"]').click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  const row = analysis(page).locator('[data-step="cross"]');
  await expect(row).toContainText(/\+\d+ moves?/);
  await expect(page.locator('[data-action="analysis-train"]')).toContainText(
    "cross",
  );
  // Counted, it is still there to be entered, and the count is remembered.
  await enter(page).click();
  await page.locator('[data-action="guide-by-count"]').click();
  await expect(
    page.locator('[data-action="guide-count"][aria-pressed="true"]'),
  ).toHaveCount(1);
  await page.keyboard.press("Escape");
  await lit(page).click();
  await expect(step(page)).toHaveText("1");
});

test("Undo held while a penalised solve is analysed takes back exactly the last step", async ({
  page,
}) => {
  // Hold only the completed solve's request until the pointer is down on Undo.
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...rest) {
      if (message?.method === "analyseSolve" && message.args[0].solution) {
        window.addEventListener("analyse", () => send.call(this, message), {
          once: true,
        });
      } else Reflect.apply(send, this, [message, ...rest]);
    };
  });
  await page.goto(at());
  await begin(page);
  const cube = page.locator('[data-part="solve-window-picture"] svg').first();
  for (const name of STEPS.slice(1)) {
    await page.keyboard.press("Enter");
    await asks(page, name);
  }
  const before = await cube.innerHTML();
  const undo = page.locator('[data-action="guide-undo"]');
  await page.keyboard.press("Enter");
  await expect(analysis(page)).toHaveAttribute("data-state", "working");
  await undo.hover();
  await page.mouse.down();
  await page.evaluate(() => window.dispatchEvent(new Event("analyse")));
  await expect(analysis(page)).toHaveAttribute("data-state", "review");
  await expect(analysis(page)).not.toContainText("Clean solve");
  await page.mouse.up();
  await asks(page, "PLL");
  expect(await cube.innerHTML()).toBe(before);
  await expect(lit(page)).toBeFocused();
});

test("discarding the other moves clears their error as well", async ({
  page,
}) => {
  await page.goto(at());
  await begin(page);
  const field = page.locator('[data-part="guide-field"]');
  await field.fill("R hm");
  await field.press("Enter");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await field.press("Escape");
  await expect(field).toHaveValue("");
  await expect(field).not.toHaveAttribute("aria-invalid");
  await expect(guide(page).getByRole("status")).toBeEmpty();
  await field.fill("R hm");
  await field.press("Enter");
  await lit(page).click();
  await asks(page, "1");
  await expect(field).toHaveValue("");
  await expect(field).not.toHaveAttribute("aria-invalid");
});

async function finishGuide(page: Page) {
  await begin(page);
  for (const name of STEPS.slice(1)) {
    await page.keyboard.press("Enter");
    await asks(page, name);
  }
  await page.keyboard.press("Enter");
  await expect(analysis(page)).toHaveAttribute("data-state", "review");
}

test("Backspace after the last step takes back PLL and keeps the solve", async ({
  page,
}) => {
  await page.goto(at());
  await finishGuide(page);
  await page.keyboard.press("Backspace");
  await asks(page, "PLL");
  await page.keyboard.press("Enter");
  await page.locator('[data-action="guide-undo"]').click();
  await page.keyboard.press("Backspace");
  await expect(step(page)).toHaveText(/^(OLL|PLL)$/);
  await expect(page.locator('dialog[data-part="solve-window"]')).toBeVisible();
});

for (const penalty of ["plus2", "dnf"]) {
  test(`a finished ${penalty} with no findings keeps Undo and leaves no blank Analysis row`, async ({
    page,
  }) => {
    await page.goto(at());
    const button = page.locator(
      `[data-part="plate-row"] [data-action="penalty-${penalty}"]`,
    );
    if (penalty === "dnf") await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await finishGuide(page);
    await expect(page.locator('[data-action="guide-undo"]')).toBeVisible();
    await expect(analysis(page)).not.toContainText("Clean solve");
    const back = page.locator('[data-action="analysis-back"]');
    await expect(
      analysis(page).locator('[data-part="analysis-head"]'),
    ).toHaveCSS("box-shadow", /inset/);
    // The Back cell must let the head's inset hairline show through.
    await expect(back).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await back.click();
    await expect(cell(page)).toHaveCount(0);
    await expect(page.locator('[data-part="solve-recon"]')).toBeVisible();
  });
}

async function openStoredSolve(page: Page) {
  const scramble = "D2 B2 U' L2 F2 D' R2 U2 F2 U' B' L' U2 F D' L2 B' R D2 F'";
  await page.goto(`/?test-scramble=${encodeURIComponent(scramble)}`);
  await keyboardSolve(page);
  // The timer can stop before the saved card mounts and starts moving.
  const card = page
    .locator('[data-part="solves"] [data-action="solve-show"]')
    .first();
  await expect(card).toBeVisible();
  await still(page);
  // A press on the newly mounted card can land before it accepts input.
  const dialog = page.locator('dialog[data-part="solve-window"]');
  await expect(async () => {
    if (!(await dialog.isVisible())) await card.press("Enter");
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 5000 });
}

for (const revisit of ["reload", "another solve"]) {
  test(`Backspace in a finished analysis after ${revisit} keeps the solve and reopens PLL`, async ({
    page,
  }) => {
    if (revisit === "reload") {
      await openStoredSolve(page);
    } else {
      await page.goto(at());
      await page
        .locator('[data-part="plate-row"] [data-action="penalty-plus2"]')
        .click();
    }
    await begin(page);
    // Add two turns to the cross so there is advice to open after reload.
    const moves = await lit(page).locator("[data-cells] > *").allTextContents();
    const field = page.locator('[data-part="guide-field"]');
    await field.fill(`R R' ${moves.join(" ")}`);
    await field.press("Enter");
    for (const name of STEPS.slice(1)) {
      await asks(page, name);
      await page.keyboard.press("Enter");
    }
    await expect(analysis(page).locator('[data-step="cross"]')).toBeVisible();
    if (revisit === "reload") {
      await page.reload();
      await page.locator('[data-part="solves"] > li').first().click();
      await page.locator('[data-action="advice-open"]').click();
    } else {
      await page.locator('[data-action="solve-earlier"]').click();
      await asks(page, "Cross");
      await lit(page).click();
      await expect(guide(page)).not.toHaveAttribute("data-at", "0");
      await page.locator('[data-action="solve-later"]').click();
    }
    await expect(analysis(page)).toHaveAttribute("data-state", "review");
    await page.keyboard.press("Backspace");
    await asks(page, "PLL");
    await expect(
      page.locator('dialog[data-part="solve-window"]'),
    ).toBeVisible();
  });
}

test("Backspace after reopening a partial Guide and browsing takes back one pair on the same solve", async ({
  page,
}) => {
  await page.goto(at("&test-seed=7&algorithms=1", "session"));
  const card = page.locator('main li[value="56"] [data-action="solve-show"]');
  const no = page.locator('[data-part="solve-window-no"]');
  await card.click();
  await begin(page);
  for (const name of ["1", "2"]) {
    await page.keyboard.press("Enter");
    await asks(page, name);
  }
  await page.keyboard.press("Escape");
  await expect(cell(page)).toContainText("Next: pair 2");
  await page.keyboard.press("Escape");
  await expect(no).toHaveCount(0);
  await card.click();
  await cell(page).click();
  await asks(page, "2");
  await page.locator('[data-action="solve-earlier"]').click();
  await expect(no).toHaveText("55");
  await page.locator('[data-action="solve-later"]').click();
  await expect(no).toHaveText("56");
  await asks(page, "2");
  await expect(page.locator('[data-part="solve-window-box"]')).toBeFocused();
  await page.keyboard.press("Backspace");
  await asks(page, "1");
  await expect(no).toHaveText("56");
});

test("Backspace keeps a hand-written last line even when its name matches PLL", async ({
  page,
}) => {
  await page.goto(at("", "recon-edit"));
  const field = page.locator('[data-part="recon-field"]');
  const text = (await field.inputValue()).split("\n").slice(0, -2);
  await field.fill(
    [...text, "R U' R U R U R U' R' U' R2 U2 // PLL"].join("\n"),
  );
  const written = await field.inputValue();
  await field.press("Escape");
  await expect(cell(page)).toHaveAttribute("data-state", "review");
  await cell(page).click();
  await expect(analysis(page)).toHaveAttribute("data-state", "review");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  await page.locator('[data-action="recon-open"]').click();
  await expect(field).toHaveValue(written);
});

test("Backspace on a suggestion keeps a hand-written comment after the cross", async ({
  page,
}) => {
  await page.goto(at("", "recon-empty"));
  const field = page.locator('[data-part="recon-field"]');
  await field.fill("z2 R' F D2 L' B' D' // cross\n// PLL");
  const written = await field.inputValue();
  await field.press("Escape");
  await cell(page).click();
  await asks(page, "1");
  await expect(lit(page)).toBeFocused();
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  await page.locator('[data-action="recon-open"]').click();
  await expect(field).toHaveValue(written);
});

test("Backspace stops at a hand-written cross after taking back a confirmed pair", async ({
  page,
}) => {
  await page.goto(at("", "recon-empty"));
  const field = page.locator('[data-part="recon-field"]');
  await field.fill("z2 R' F D2 L' B' D' // cross");
  const written = await field.inputValue();
  await field.press("Escape");
  await cell(page).click();
  await asks(page, "1");
  await lit(page).click();
  await asks(page, "2");
  await page.keyboard.press("Backspace");
  await asks(page, "1");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  await expect(cell(page)).toContainText("Next: pair 1");
  await page.locator('[data-action="recon-open"]').click();
  await expect(field).toHaveValue(written);
});

test("Backspace in a new tab asks for pair 1 and then the cross on the saved solve", async ({
  page,
}) => {
  await openStoredSolve(page);
  await begin(page);
  for (const name of ["1", "2"]) {
    await page.keyboard.press("Enter");
    await asks(page, name);
  }
  const next = await page.context().newPage();
  await page.close();
  await next.goto("/");
  await next.locator('[data-part="solves"] > li').first().click();
  await cell(next).click();
  await asks(next, "2");
  for (const name of ["1", "Cross", "Cross"]) {
    await next.keyboard.press("Backspace");
    await asks(next, name);
  }
  await expect(next.locator('[data-part="solve-window-no"]')).toHaveText("1");
});

test("Backspace still takes back a pair restored by Mod+Z after reload", async ({
  page,
}) => {
  await openStoredSolve(page);
  await begin(page);
  for (const name of ["1", "2", "3"]) {
    await page.keyboard.press("Enter");
    await asks(page, name);
  }
  await page.reload();
  await page.locator('[data-part="solves"] > li').first().click();
  await cell(page).click();
  await asks(page, "3");
  await page.keyboard.press("Backspace");
  await asks(page, "2");
  await page.keyboard.press("ControlOrMeta+z");
  await asks(page, "3");
  await page.keyboard.press("Backspace");
  await asks(page, "2");
});

const box = (page: Page) => page.locator('[data-part="solve-window-box"]');
const dnf = (page: Page) =>
  expect(page.locator('dialog[data-part="solve-window"]')).toHaveAttribute(
    "data-penalty",
    "dnf",
  );

test("Backspace after Mod+Z with a penalty between steps keeps the penalty", async ({
  page,
}) => {
  await page.goto(at());
  await begin(page);
  await page.keyboard.press("Enter");
  await asks(page, "1");
  await box(page).press("d");
  await dnf(page);
  await lit(page).press("Enter");
  await asks(page, "2");
  await page.keyboard.press("ControlOrMeta+z");
  await asks(page, "1");
  await page.keyboard.press("Backspace");
  await asks(page, "Cross");
  await dnf(page);
});

test("Backspace after Mod+Z on a finished DNF asks for PLL again", async ({
  page,
}) => {
  await page.goto(at());
  await finishGuide(page);
  await box(page).press("d");
  await dnf(page);
  await page.keyboard.press("Backspace");
  await asks(page, "PLL");
  await box(page).press("ControlOrMeta+z");
  await expect(guide(page)).toHaveCount(0);
  await page.keyboard.press("Backspace");
  await asks(page, "PLL");
  await dnf(page);
});

test("Backspace still works after leaving the editor with the original Guide text", async ({
  page,
}) => {
  await page.goto(at());
  await begin(page);
  await page.keyboard.press("Enter");
  await asks(page, "1");
  await page.keyboard.press("Escape");
  const field = page.locator('[data-part="recon-field"]');
  for (const edit of [false, true]) {
    await page.locator('[data-action="recon-open"]').click();
    const original = await field.inputValue();
    if (edit) {
      await field.fill(`${original} x`);
      // Let the editor save the temporary change.
      await page.waitForTimeout(750);
      await field.fill(original);
    }
    await field.press("Escape");
    await expect(cell(page)).toContainText("Next: pair 1");
  }
  await cell(page).click();
  await asks(page, "1");
  await page.keyboard.press("Backspace");
  await asks(page, "Cross");
});

// The strip still asks for OLL after the first look. The stickers distinguish them.
const stickers = (page: Page) =>
  page
    .locator('[data-part="solve-window-picture"] [data-sticker]')
    .evaluateAll((tiles) =>
      tiles.map((tile) => tile.getAttribute("data-sticker")).join(""),
    );

async function typeLine(page: Page, moves: string, next: string) {
  const before = await stickers(page);
  const field = page.locator('[data-part="guide-field"]');
  await field.fill(moves);
  await field.press("Enter");
  await expect.poll(() => stickers(page)).not.toBe(before);
  await asks(page, next);
}

async function takeBack(page: Page, next: string, picture: string) {
  await page.keyboard.press("Backspace");
  await asks(page, next);
  await expect.poll(() => stickers(page)).toBe(picture);
}

for (const visit of ["same window", "reopening", "reload", "new tab"]) {
  test(`Backspace takes back each look of a two-look OLL separately (${visit})`, async ({
    page,
  }) => {
    await openStoredSolve(page);
    await begin(page);
    for (const name of STEPS.slice(1, 6)) {
      await page.keyboard.press("Enter");
      await asks(page, name);
    }
    const before = await stickers(page);
    await typeLine(page, "f R U R' U' f'", "OLL");
    const first = await stickers(page);
    await page.keyboard.press("Enter");
    await asks(page, "PLL");

    let current = page;
    if (visit !== "same window") {
      if (visit === "reopening") {
        await page.keyboard.press("Escape");
        await expect(cell(page)).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(box(page)).toHaveCount(0);
      } else if (visit === "reload") await page.reload();
      else {
        current = await page.context().newPage();
        await page.close();
        await current.goto("/");
      }
      await current.locator('[data-part="solves"] > li').first().click();
      await cell(current).click();
      await asks(current, "PLL");
    }

    await takeBack(current, "OLL", first);
    await takeBack(current, "OLL", before);
  });
}

test("Backspace takes back a pair typed in two parts one line at a time", async ({
  page,
}) => {
  await page.goto(at());
  await begin(page);
  await page.keyboard.press("Enter");
  await asks(page, "1");
  const cross = await stickers(page);
  await typeLine(page, "U R L' U2", "Cross");
  const first = await stickers(page);
  await typeLine(page, "U' L R'", "2");
  await takeBack(page, "Cross", first);
  await takeBack(page, "1", cross);
});

test("Backspace works after removing a note on a later editor visit", async ({
  page,
}) => {
  await page.goto(at());
  await begin(page);
  await page.keyboard.press("Enter");
  await asks(page, "1");
  await page.keyboard.press("Escape");
  const field = page.locator('[data-part="recon-field"]');
  const edit = page.locator('[data-action="recon-open"]');
  await edit.click();
  const original = await field.inputValue();
  await field.fill(`${original}\n// note`);
  const annotated = await field.inputValue();
  await field.press("Escape");
  await edit.click();
  await expect(field).toHaveValue(annotated);
  await field.fill(original);
  await field.press("Escape");
  await cell(page).click();
  await asks(page, "1");
  await page.keyboard.press("Backspace");
  await asks(page, "Cross");
});

test("Backspace keeps bare moves written in this tab after a reload", async ({
  page,
}) => {
  await openStoredSolve(page);
  const field = page.locator('[data-part="recon-field"]');
  const edit = page.locator('[data-action="recon-open"]');
  await box(page).press("e");
  await field.fill("// start\n\nL' F D2 L D' L'  ");
  const written = await field.inputValue();
  await field.press("Escape");
  await expect(cell(page)).toContainText("Next: pair 1");
  await page.reload();
  await page.locator('[data-part="solves"] > li').first().click();
  await cell(page).click();
  await asks(page, "1");
  await page.keyboard.press("Enter");
  await asks(page, "2");
  await page.keyboard.press("Backspace");
  await asks(page, "1");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  await edit.click();
  await expect(field).toHaveValue(written);
});
