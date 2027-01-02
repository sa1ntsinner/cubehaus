import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { still } from "./helpers";

// What a hand does faster than the window answers, and what it does while the plate is
// turned (screens/SolveWindow.tsx): no press lands on another thing than the one pressed.
const at = (state: string, more = "") =>
  `/?state=${state}&lang=en&theme=dark&now=2026-11-22T12:00${more}`;
const win = (page: Page) => page.locator('dialog[data-part="solve-window"]');
const comment = (page: Page) => page.locator('textarea[name="solve-comment"]');
const analysis = (page: Page) => page.locator('[data-part="solve-analysis"]');
const dnf = (page: Page) =>
  win(page).locator('[data-part="plate-row"] [data-action="penalty-dnf"]');
async function turnOver(page: Page) {
  await expect(page.locator('[data-part="solve-advice"]')).toHaveAttribute(
    "data-state",
    "review",
  );
  await page.locator('[data-action="advice-open"]').click();
  await expect(analysis(page)).toBeVisible();
}

test("C over the analysis writes a comment: no letter of it is a shortcut", async ({
  page,
}) => {
  await page.goto(at("recon"));
  await turnOver(page);
  await analysis(page).locator("li > button").first().focus();
  await page.keyboard.press("c");
  await page.keyboard.type("d2 dropped it");
  await expect(comment(page)).toHaveValue("d2 dropped it");
  await page.keyboard.press("Enter");
  await expect(dnf(page)).toHaveAttribute("aria-pressed", "false");
  await expect(
    win(page).locator('[data-action="penalty-plus2"]'),
  ).toHaveAttribute("aria-pressed", "false");
});

test("a key that belongs to the input method finishes no comment", async ({
  page,
}) => {
  await page.goto(at("recon"));
  await comment(page).click();
  await page.keyboard.type("draft");
  for (const key of ["Enter", "Escape"]) {
    const taken = await comment(page).evaluate(
      (area, name) =>
        !area.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: name,
            bubbles: true,
            cancelable: true,
            isComposing: true,
          }),
        ),
      key,
    );
    expect(taken, key).toBe(false);
    await expect(comment(page)).toBeFocused();
    await expect(comment(page)).toHaveValue("draft");
  }
  await expect(win(page)).toBeVisible();
  // The next plain key is the field's own again.
  await page.keyboard.press("Enter");
  await expect(comment(page)).not.toBeFocused();
  await expect(comment(page)).toHaveValue("draft");
});

test("More opened again after Copy stays open, and a comment begun keeps its keys", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "the clipboard's permission");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(at("recon"));
  const more = page.locator('[data-action="solve-more"]');
  const menu = page.locator('[data-part="solve-more-place"] [role="menu"]');
  const copy = page.locator('[data-action="solve-copy"]');
  await more.click();
  await copy.click();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await more.click();
  await page.waitForTimeout(900);
  await expect(menu).toBeVisible();
  await copy.click();
  await page.keyboard.press("Escape");
  await comment(page).focus();
  await page.waitForTimeout(900);
  await expect(comment(page)).toBeFocused();
  // Left alone the list goes by itself, back to its plate.
  await more.click();
  await copy.click();
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
});

const lit = (page: Page) =>
  win(page).locator('[data-part="guide-way"][data-lit]');
async function ways(page: Page) {
  await expect(lit(page)).toBeVisible();
  await expect(win(page).locator('[data-part="guide"]')).not.toHaveAttribute(
    "aria-busy",
  );
}

// Wait for the answer that might take the keys before trying the next arrow.
async function browsing(
  page: Page,
  number: string,
  side: "guide" | "review" = "guide",
) {
  await expect(win(page).locator('[data-part="solve-window-no"]')).toHaveText(
    number,
  );
  if (side === "guide") await ways(page);
  else await expect(analysis(page)).toHaveAttribute("data-state", "review");
  await expect(win(page).locator("[data-window-box]")).toBeFocused();
}

async function startGuide(page: Page) {
  await win(page).locator('[data-part="solve-advice"]').click();
  await ways(page);
  await expect(lit(page)).toBeFocused();
}

for (const side of ["front", "Guide", "Analysis"]) {
  for (const key of ["Enter", "Space"]) {
    for (const direction of ["earlier", "later"]) {
      test(`${key} keeps stepping ${direction} from the ${side}`, async ({
        page,
        browserName,
      }) => {
        await page.goto(at(side === "Analysis" ? "recon" : "solve-window"));
        if (side === "Guide") await startGuide(page);
        if (side === "Analysis") await turnOver(page);
        const button = win(page).locator(`[data-action="solve-${direction}"]`);
        const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
        await win(page).locator("[data-window-box]").focus();
        await page.keyboard.press(tab);
        if (direction === "later") await page.keyboard.press(tab);
        await expect(button).toBeFocused();

        const numbers = direction === "earlier" ? [55, 54, 53] : [57, 58, 59];
        for (const number of numbers) {
          await page.keyboard.press(key);
          await expect(
            win(page).locator('[data-part="solve-window-no"]'),
          ).toHaveText(String(number));
          if (side !== "front") await ways(page);
          await expect(button).toBeFocused();
        }
      });
    }
  }
}

test("the window takes focus when the step button reaches either end", async ({
  page,
}) => {
  await page.goto(at("two"));
  await page.locator('[data-action="solve-show"]').first().click();
  const number = win(page).locator('[data-part="solve-window-no"]');
  await expect(number).toHaveText("2");
  for (const direction of ["earlier", "later"]) {
    const button = win(page).locator(`[data-action="solve-${direction}"]`);
    await button.press("Enter");
    await expect(number).toHaveText(direction === "earlier" ? "1" : "2");
    await expect(button).toHaveAttribute("aria-disabled", "true");
    await expect(win(page).locator("[data-window-box]")).toBeFocused();
  }
});

for (const penalty of ["ok", "plus2", "dnf"]) {
  test(`the arrows keep moving after finishing a Guide solve (${penalty}) and coming back`, async ({
    page,
  }) => {
    await page.goto(at("solve-window"));
    // Solve 56 starts with a +2.
    if (penalty === "ok")
      await win(page).locator('[data-action="penalty-plus2"]').click();
    if (penalty === "dnf") await dnf(page).click();
    await expect(win(page)).toHaveAttribute("data-penalty", penalty);
    await startGuide(page);
    const step = win(page).locator(
      '[data-action="guide-step"][aria-current="step"]',
    );
    for (const name of ["Cross", "1", "2", "3", "4", "OLL", "PLL"]) {
      await expect(step).toHaveText(name);
      await ways(page);
      await expect(lit(page)).toBeFocused();
      await page.keyboard.press("Enter");
    }
    const undo = win(page).locator('[data-action="guide-undo"]');
    const finished = async () => {
      await browsing(page, "56", "review");
      await expect(undo).toBeVisible();
      if (penalty === "ok")
        await expect(analysis(page)).toContainText("Clean solve");
      else await expect(analysis(page)).not.toContainText("Clean solve");
    };
    await finished();
    await page.keyboard.press("ArrowLeft");
    await browsing(page, "55");
    await page.keyboard.press("ArrowRight");
    await finished();
    await page.keyboard.press("ArrowLeft");
    await browsing(page, "55");
    await page.keyboard.press("ArrowLeft");
    await browsing(page, "54");
    await page.keyboard.press("ArrowRight");
    await browsing(page, "55");
    await page.keyboard.press("ArrowRight");
    await finished();
    await undo.click();
    await expect(step).toHaveText("PLL");
    await expect(lit(page)).toBeFocused();
    // A partial reconstruction also keeps its place without taking the keys.
    await win(page).locator('[data-action="solve-earlier"]').click();
    await browsing(page, "55");
    await page.keyboard.press("ArrowRight");
    await browsing(page, "56");
    await expect(step).toHaveText("PLL");
    await page.keyboard.press("ArrowLeft");
    await browsing(page, "55");
  });
}

test("the arrows keep moving after leaving move entry over a counted cross", async ({
  page,
}) => {
  await page.goto(at("solve-window"));
  await startGuide(page);
  await win(page).locator('[data-action="guide-by-count"]').click();
  await win(page).locator('[data-action="guide-count"]:enabled').last().click();
  const cross = analysis(page).locator('[data-step="cross"]');
  await expect(cross).toBeVisible();
  await win(page).locator('[data-action="analysis-enter"]').click();
  await ways(page);
  await expect(lit(page)).toBeFocused();
  await win(page).locator('[data-action="solve-earlier"]').click();
  await browsing(page, "55");
  await page.keyboard.press("ArrowRight");
  await browsing(page, "56", "review");
  await expect(cross).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await browsing(page, "57");
  await page.keyboard.press("ArrowLeft");
  await browsing(page, "56", "review");
  await expect(cross).toBeVisible();
});

test("the arrows keep moving past a saved clean reconstruction on the front", async ({
  page,
}) => {
  await page.goto(at("clean-solve"));
  const cell = win(page).locator('[data-part="solve-advice"]');
  await expect(cell).toContainText("Clean solve");
  await win(page).locator('[data-action="solve-earlier"]').click();
  await startGuide(page);
  await win(page).locator('[data-action="solve-earlier"]').click();
  await browsing(page, "54");
  await page.keyboard.press("ArrowRight");
  await browsing(page, "55");
  await page.keyboard.press("ArrowRight");
  await expect(win(page).locator('[data-part="solve-window-no"]')).toHaveText(
    "56",
  );
  await expect(cell).toContainText("Clean solve");
  await expect(win(page).locator("[data-window-box]")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await browsing(page, "55");
  await page.keyboard.press("ArrowLeft");
  await browsing(page, "54");
});

test("the arrows go on from solve to solve over the analysis", async ({
  page,
}) => {
  await page.goto(at("recon"));
  await turnOver(page);
  const no = win(page).locator('[data-part="solve-window-no"]');
  await analysis(page).locator("li > button").first().focus();
  await expect(no).toHaveText("56");
  for (const next of ["55", "54"]) {
    await page.keyboard.press("ArrowLeft");
    await expect(no).toHaveText(next);
    await browsing(page, next);
    await expect
      .poll(() =>
        win(page).evaluate((dialog) => dialog.contains(document.activeElement)),
      )
      .toBe(true);
  }
  for (const next of ["55", "56", "57"]) {
    await page.keyboard.press("ArrowRight");
    await expect(no).toHaveText(next);
    await browsing(page, next, next === "56" ? "review" : "guide");
  }
});

test("a comment still being written goes with a step, and with the window", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(at("recon"));
  const step = (to: "earlier" | "later") =>
    win(page)
      .locator(`[data-action="solve-${to}"]`)
      // Pressed with no focus change, as a swipe steps.
      .evaluate((button: HTMLButtonElement) => button.click());
  const no = win(page).locator('[data-part="solve-window-no"]');
  await comment(page).click();
  await page.keyboard.type("stepped away");
  await step("earlier");
  await expect(no).toHaveText("55");
  await expect(comment(page)).not.toHaveValue("stepped away");
  await step("later");
  await expect(no).toHaveText("56");
  await expect(comment(page)).toHaveValue("stepped away");
  await comment(page).fill("closed over it");
  await win(page)
    .locator('[data-action="dialog-close"]')
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect(win(page)).toHaveCount(0);
  await page
    .locator('main li[data-solve-id] [data-action="solve-show"]')
    .nth(4)
    .press("Enter");
  await expect(no).toHaveText("56");
  await expect(comment(page)).toHaveValue("closed over it");
});

// The comment is still on its way to the disk as the window goes, and the timer goes back
// to live only behind it (screens/SolveList.tsx).
for (const way of ["at once", "after the timer is live again"] as const)
  test(`Enter ${way} as the window closes opens the card that has the ring`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (
        this: Worker,
        ...args: Parameters<Worker["postMessage"]>
      ) {
        const wait = Number(document.documentElement.dataset.slowDisk ?? 0);
        if (wait) setTimeout(() => send.apply(this, args), wait);
        else send.apply(this, args);
      } as Worker["postMessage"];
    });
    await page.goto(at("recon"));
    const no = win(page).locator('[data-part="solve-window-no"]');
    const main = page.locator("main[data-phase]");
    await comment(page).fill("on its way");
    const pressed = await page.evaluate(
      (now) =>
        new Promise<number | undefined>((resolve) => {
          document.documentElement.dataset.slowDisk = "600";
          const ringed = () =>
            document.activeElement?.closest<HTMLLIElement>("li[data-solve-id]")
              ?.value;
          new MutationObserver((_, watch) => {
            if (document.querySelector('dialog[data-part="solve-window"]'))
              return;
            watch.disconnect();
            // What was sent already still comes late.
            document.documentElement.dataset.slowDisk = "0";
            const card = ringed();
            if (now) (document.activeElement as HTMLElement).click();
            resolve(card);
          }).observe(document.body, { subtree: true, childList: true });
          document
            .querySelector<HTMLElement>(
              'dialog[data-part="solve-window"] [data-action="dialog-close"]',
            )
            ?.click();
        }),
      way === "at once",
    );
    expect(pressed).toBe(56);
    if (way !== "at once") {
      await expect(page.locator("main li[data-shown]")).toHaveCount(0);
      await expect(
        page.locator('main li[value="56"] [data-action="solve-show"]'),
      ).toBeFocused();
      await page.keyboard.press("Enter");
    }
    await expect(no).toHaveText("56");
    // The timer behind it was live, and is live again after.
    await expect(main).not.toHaveAttribute("data-shown-no");
    await page.keyboard.press("Escape");
    await expect(win(page)).toHaveCount(0);
    await expect(main).not.toHaveAttribute("data-shown-no");
    await expect(page.locator("main li[data-shown]")).toHaveCount(0);
  });

for (const pause of [0, 800])
  test(`Enter ${pause} ms after Escape opens the solve the window ended on again`, async ({
    page,
  }) => {
    await page.goto(at("event-333", "&rows=60"));
    const no = win(page).locator('[data-part="solve-window-no"]');
    const card = (value: number) =>
      page.locator(`main li[value="${value}"] [data-action="solve-show"]`);
    await card(56).press("Enter");
    await expect(no).toHaveText("56");
    await page.keyboard.press("ArrowLeft");
    await expect(no).toHaveText("55");
    await page.keyboard.press("Escape");
    await expect(win(page)).toHaveCount(0);
    if (pause) await page.waitForTimeout(pause);
    await expect(card(55)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(no).toHaveText("55");
    // Space is the timer's all the same.
    await page.keyboard.press("Escape");
    await expect(win(page)).toHaveCount(0);
    await page.keyboard.press("Space");
    await expect(page.locator("main[data-phase]")).toHaveAttribute(
      "data-phase",
      "inspecting",
    );
    await expect(win(page)).toHaveCount(0);
  });

test("an average asked for from a window that has gone opens nothing", async ({
  page,
}) => {
  // The answer held back, as a slow module or a slow history would.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.goto(at("session"));
  await page.route(/AverageWindow/, async (route) => {
    await held;
    await route.continue();
  });
  await page
    .locator('[data-action="solves-history"]')
    .evaluate((column: HTMLElement) => column.click());
  const list = page.locator('dialog[data-part="solve-history"]');
  await list.locator("li[data-solve-id] button").first().click();
  await expect(win(page)).toBeVisible();
  await win(page).locator('[data-action="solve-average"]').first().click();
  await win(page).locator('[data-action="dialog-close"]').click();
  await expect(win(page)).toHaveCount(0);
  release();
  await page.waitForTimeout(1500);
  await expect(page.locator('[data-part="average-window"]')).toHaveCount(0);
  await expect(page.locator("dialog[open]")).toHaveCount(1);
});

test("the analysis's way back says where it goes", async ({ page }) => {
  await page.goto(at("recon"));
  await turnOver(page);
  await expect(
    page.locator('[data-action="analysis-back"]'),
  ).toHaveAccessibleName("Analysis, back to the solve");
});

test("on a phone the cube stands beside the time, its box no taller than its picture", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=solve-window&lang=en&now=2026-11-22T12:00");
  const box = page.locator('[data-part="solve-window-picture"]');
  const cube = box.locator("svg").first();
  await expect(cube).toBeVisible();
  // A base sheet loaded after the window's own once gave the box half as much again.
  const [outer, inner] = [await box.boundingBox(), await cube.boundingBox()];
  expect(outer?.height).toBeLessThanOrEqual((inner?.height ?? 0) + 2);
});

test.describe("keyboard on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 800 } });

  test("Enter reopens the newest solve after each undo", async ({ page }) => {
    await page.goto(at("learn-fast", "&algorithms=1&test-seed=118"));
    const newest = page.locator('[data-part="timer-layer"] li[data-newest]');
    await expect(newest).toHaveAttribute("aria-setsize", "160");
    await still(page);
    for (const [key, penalty] of [
      ["2", "plus2"],
      ["d", "dnf"],
    ] as const) {
      await page.keyboard.press("Enter");
      await expect(win(page)).toBeVisible();
      await still(page);
      await page.keyboard.press(key);
      await expect(newest).toHaveAttribute("data-penalty", penalty);
      await still(page);
      await page.keyboard.press("Escape");
      await expect(win(page)).toBeHidden();
      await still(page);
      await page.keyboard.press("ControlOrMeta+z");
      await expect(newest).toHaveAttribute("data-penalty", "ok");
      await still(page);
    }
    await page.keyboard.press("Enter");
    await expect(win(page)).toBeVisible();
    await expect(win(page)).toHaveAccessibleName(/160/);
  });
});
