import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * Everything is found by its name from every screen (DESIGN.md section 17h): the key of the
 * commands, or `/` where the screen has no search of its own.
 */
const at = (hash: string) =>
  `/?state=session&algorithms=1&lang=en&theme=dark${hash}`;
const query = (page: Page) => page.locator('[data-part="palette-query"]');
const here = (page: Page) => page.evaluate(() => location.hash);

test.use({ viewport: { width: 1440, height: 900 } });

for (const [name, hash, key] of [
  ["Settings", "#/settings/look", "/"],
  ["Progress", "#/progress", "ControlOrMeta+KeyK"],
  ["Compete", "#/people", "/"],
  ["Practice", "#/trainers", "ControlOrMeta+KeyK"],
] as const)
  test(`from ${name} a key finds anything, and Escape leads back there`, async ({
    page,
  }) => {
    await page.goto(at(hash));
    await expect(page.locator("main h1").last()).toBeAttached();
    await page.keyboard.press(key);
    await expect(query(page)).toBeFocused();
    await expect(
      page.locator('[data-part="palette"] [data-action="dialog-close"]'),
    ).toHaveText(name);
    await page.keyboard.press("Escape");
    await expect.poll(() => here(page)).toBe(hash);
    await expect(page.locator('[data-part="palette"]')).toHaveCount(0);
    await page.keyboard.press(key);
    await query(page).fill("results");
    await page.keyboard.press("Enter");
    await expect.poll(() => here(page)).toBe("#/competition/results");
  });

test("a session, an exercise and the days are found by their names", async ({
  page,
}) => {
  for (const [words, hash] of [
    ["calendar", "#/progress/days"],
    ["eyes closed", "#/trainers/cross-blind/practice"],
  ] as const) {
    await page.goto(at("#/settings"));
    await page.locator('[data-action="settings-search"]').click();
    await query(page).fill(words);
    await page.keyboard.press("Enter");
    if (hash.startsWith("#/progress"))
      await expect.poll(() => here(page)).toBe(hash);
    else await expect.poll(() => here(page)).toMatch(/^#\/trainers\/cross/);
  }
});

async function commandsOverSettings(page: Page) {
  await page.goto(at(""));
  await expect(page.locator("[data-place]")).toHaveCount(5);
  // Both keys before anything is drawn of the first.
  await page.evaluate(() => {
    const press = (code: string, key: string, mod = false) =>
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", {
          code,
          key,
          ctrlKey: mod && !/Mac/.test(navigator.platform),
          metaKey: mod && /Mac/.test(navigator.platform),
          bubbles: true,
          cancelable: true,
        }),
      );
    press("Comma", ",");
    press("KeyK", "k", true);
  });
  await expect(query(page)).toBeFocused();
  await expect(
    page.locator('[data-part="palette"] [data-action="dialog-close"]'),
  ).toHaveText("Settings");
}

test("Escape still cancels a loading screen after closing commands", async ({
  page,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/assets\/Settings-[^/]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  try {
    await commandsOverSettings(page);
    await page.keyboard.press("Escape");
    await expect(query(page)).toHaveCount(0);
    await expect.poll(() => here(page)).toBe("#/settings");
    await page.keyboard.press("Escape");
    await expect.poll(() => here(page)).toMatch(/^(#\/)?$/);
  } finally {
    release();
  }
});

test("the key of the commands counts from the moment a place opens", async ({
  page,
}) => {
  await commandsOverSettings(page);
  // Enter belongs to the commands even if Settings never finished opening.
  await query(page).fill("following");
  await page.keyboard.press("Enter");
  await expect.poll(() => here(page)).toBe("#/people");
  await page.goBack();
  await expect.poll(() => here(page)).toMatch(/^(#\/)?$/);
  await expect(page.locator("main[data-phase] > h1")).toBeVisible();
});

test("a slash typed in a field is a slash", async ({ page }) => {
  await page.goto(at("#/rooms"));
  const name = page.locator("#room-name");
  await name.focus();
  await page.keyboard.press("/");
  await expect(name).toHaveValue("/");
  await expect(query(page)).toHaveCount(0);
});

test("a colour theme chosen there is seen on the screen one stands on", async ({
  page,
}) => {
  // No theme in the address: that one would hold.
  await page.goto("/#/settings/look");
  await expect(page.locator("main h1").last()).toBeAttached();
  await page.keyboard.press("/");
  await query(page).fill("light");
  await page.keyboard.press("Enter");
  await expect.poll(() => here(page)).toBe("#/settings/look");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("after a place found by its name Back leads to the timer, not to the screen before", async ({
  page,
}) => {
  await page.goto(at(""));
  await expect(page.locator("[data-place]")).toHaveCount(5);
  await page.keyboard.press("Comma");
  await expect.poll(() => here(page)).toMatch(/^#\/settings/);
  await page.keyboard.press("ControlOrMeta+KeyK");
  await query(page).fill("following");
  await page.keyboard.press("Enter");
  await expect.poll(() => here(page)).toBe("#/people");
  await page.goBack();
  await expect.poll(() => here(page)).toMatch(/^(#\/)?$/);
});

test("the smart cube is found, and so is anything from a drill", async ({
  page,
}) => {
  await page.goto(at("#/train/pll/learn"));
  await expect(page.locator("main h1").last()).toBeAttached();
  await page.keyboard.press("ControlOrMeta+KeyK");
  await query(page).fill("smart cube");
  await expect(
    page.locator('[data-part="palette-results"] > li').first(),
  ).toContainText("Smart cube");
});

test("loaded again over a screen, the search still leads back to it", async ({
  page,
}) => {
  await page.goto(at(""));
  await expect(page.locator("[data-place]")).toHaveCount(5);
  await page.keyboard.press("Comma");
  await expect.poll(() => here(page)).toMatch(/^#\/settings/);
  // In view, not only asked for: until then the keys are the timer's.
  await expect(page.locator('main[data-part="settings"] h1')).toBeInViewport();
  await page.waitForFunction(() => !document.documentElement.dataset.nav);
  const from = await here(page);
  await page.keyboard.press("ControlOrMeta+KeyK");
  await expect(query(page)).toBeFocused();
  await page.reload();
  await expect(query(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect.poll(() => here(page)).toBe(from);
});

for (const [name, hash] of [
  ["Progress", "#/progress"],
  ["Compete", "#/competition"],
] as const)
  test(`on a phone ${name} opens the search by a press`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(at(hash));
    const find = page.getByRole("link", { name: "Find", exact: true });
    await expect(find).toBeInViewport({ ratio: 1 });
    await find.click();
    await expect(query(page)).toBeVisible();
  });

test("what is typed in a field is not lost to the key of the search", async ({
  page,
}) => {
  await page.goto(at("#/rooms"));
  const name = page.locator("#room-name");
  await name.fill("Two");
  await page.keyboard.press("ControlOrMeta+KeyK");
  await page.waitForTimeout(300);
  await expect(query(page)).toHaveCount(0);
  await expect(name).toHaveValue("Two");
  await name.fill("");
  await page.keyboard.press("ControlOrMeta+KeyK");
  await expect(query(page)).toBeFocused();
});

test("the commands asked for again the moment they are left open again", async ({
  page,
}) => {
  await page.goto(at("#/settings/look"));
  await expect(page.locator("main h1").last()).toBeAttached();
  await page.keyboard.press("/");
  await expect(query(page)).toBeFocused();
  // The key comes once the address is Settings' again, before its screen is drawn: on a
  // busy page the next address is told before that too.
  await page.evaluate(() =>
    window.addEventListener(
      "hashchange",
      () => {
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", {
            code: "Slash",
            key: "/",
            bubbles: true,
            cancelable: true,
          }),
        );
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      },
      { once: true },
    ),
  );
  await page.keyboard.press("Escape");
  await expect.poll(() => here(page)).toBe("#/commands");
  await expect(query(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect.poll(() => here(page)).toBe("#/settings/look");
  await expect(page.locator('[data-part="palette"]')).toHaveCount(0);
});

test("Enter on the empty field does nothing, and over another screen no command changes a solve", async ({
  page,
}) => {
  const penalties = () =>
    page.locator("li[data-solve-id]").first().getAttribute("data-penalty");
  const chosen = page.locator('[data-part="palette-results"] [data-selected]');
  await page.goto(at(""));
  await expect(page.locator("li[data-solve-id]").first()).toBeVisible();
  const was = await penalties();
  await page.locator('[data-place="progress"]').click();
  await expect(page.locator('main[data-part="progress"] h1')).toBeVisible();
  await page.keyboard.press("ControlOrMeta+KeyK");
  await expect(query(page)).toBeFocused();
  await expect(chosen).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(query(page)).toBeFocused();
  for (const word of ["+2", "DNF", "Delete solve", "Divide session"]) {
    await query(page).fill(word);
    await expect(page.locator('[data-action-id^="solve."]')).toHaveCount(0);
  }
  await query(page).fill("pra");
  await expect(chosen).toHaveText(/^Practice/);
  await page.keyboard.press("Escape");
  await expect.poll(() => here(page)).toBe("#/progress");
  // Over the timer the list is whole, and still nothing of it is chosen.
  await page.locator('[data-place="timer"]').click();
  await page.locator("main[data-timer-surface]").focus();
  await page.keyboard.press("ControlOrMeta+KeyK");
  await expect(page.locator('[data-action-id="solve.plus2"]')).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(query(page)).toBeFocused();
  // An arrow chooses.
  await page.keyboard.press("ArrowDown");
  await expect(chosen).toHaveCount(1);
  await page.keyboard.press("Escape");
  expect(await penalties()).toBe(was);
});
