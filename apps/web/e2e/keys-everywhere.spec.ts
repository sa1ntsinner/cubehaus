import { expect, test } from "./fixtures";

// `?` lists the keys of the screen in view, wherever it has keys of its own.
const SCREENS = [
  ["Progress", "session&bulk=300", "#/progress", "Close progress"],
  ["the cross", "train-learn", "#/trainers/cross/practice", "Not solved"],
  ["X-cross", "train-learn", "#/trainers/xcross/practice", "Missed"],
  [
    "the first pair",
    "train-learn",
    "#/trainers/pair/practice",
    "Check, then go on",
  ],
  ["F2L cases", "train-learn", "#/trainers/f2l/practice/cases", "it worked"],
  [
    "the order of pairs",
    "train-learn",
    "#/trainers/f2l/practice/first",
    "Pick a slot",
  ],
  [
    "keyhole",
    "train-learn",
    "#/trainers/f2l/practice/keyhole",
    "Show the answer",
  ],
  [
    "a case at one look",
    "train-learn",
    "#/trainers/pll/practice/recognise",
    "Pick an answer",
  ],
  [
    "PLL prediction",
    "train-learn",
    "#/trainers/pll/practice/predict",
    "Pick an answer",
  ],
  [
    "time attack",
    "train-learn",
    "#/trainers/pll/practice/attack",
    "any key to stop",
  ],
  [
    "the metronome",
    "train-learn",
    "#/trainers/slow/practice",
    "Faster, slower",
  ],
] as const;

for (const [name, state, hash, line] of SCREENS)
  test(`? lists the keys of ${name}, and Escape gives the screen back`, async ({
    page,
  }) => {
    await page.goto(`/?state=${state}${hash}`);
    const screen = page.locator(
      hash === "#/progress"
        ? 'main[data-part="progress"]'
        : 'main[data-trainers]:has([data-phase]:not([data-phase="loading"]))',
    );
    await expect(screen).toBeVisible();
    const phase = screen.locator("[data-phase]").first();
    const was =
      hash === "#/progress" ? null : await phase.getAttribute("data-phase");
    await page.keyboard.press("Shift+Slash");
    const list = page.locator('[data-part="keys-help"]');
    await expect(list).toBeVisible();
    await expect(list).toContainText(line);
    // The list's keys are its own: Space starts nothing under it.
    await page.keyboard.press("Space");
    await expect(list).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(screen).toBeVisible();
    if (was !== null) await expect(phase).toHaveAttribute("data-phase", was);
    expect(new URL(page.url()).hash).toBe(hash);
  });

for (const [name, state, hash, control, ready] of [
  [
    "an exercise",
    "train-learn",
    "#/trainers/cross",
    "tr-setup",
    '[data-phase="ready"]',
  ],
  [
    "competition",
    "session",
    "#/competition",
    "competition-start",
    '[data-action="competition-start"]',
  ],
  [
    "the lessons",
    "train-learn",
    "#/train/pll/learn",
    "train-close",
    'main[data-part="train"] [data-action="part-go"]',
  ],
] as const)
  test(`the key list closed, the focus is where it was: ${name}`, async ({
    page,
  }) => {
    await page.goto(`/?state=${state}${hash}`);
    const here = page.locator(
      `:is([data-action="${control}"], [data-part="${control}"]):visible`,
    );
    // The screen is all there: what loads later may take the place of what has the focus.
    await expect(page.locator(ready).first()).toBeVisible();
    await here.first().focus();
    await page.keyboard.press("?");
    await expect(page.locator('[data-part="keys-help"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-part="keys-help"]')).toHaveCount(0);
    await expect(here.first()).toBeFocused();
  });

// A Russian keyboard types a comma with Shift and the key of the slash.
const RUSSIAN = { key: ",", code: "Slash", shiftKey: true };
for (const [name, state, hash, ready] of [
  ["Progress", "session&bulk=300", "#/progress", "main h1"],
  ["an exercise", "train-learn", "#/trainers/cross", '[data-phase="ready"]'],
  [
    "the lessons",
    "train-learn",
    "#/train/pll/learn",
    'main[data-part="train"] [data-action="part-go"]',
  ],
  ["competition", "session", "#/competition", "main h1"],
] as const)
  test(`the key of the list is the same in any layout, and held down it does not close it: ${name}`, async ({
    page,
  }) => {
    await page.goto(`/?state=${state}${hash}`);
    const list = page.locator('[data-part="keys-help"]');
    await expect(page.locator(ready).first()).toBeVisible();
    const press = (repeat: boolean) =>
      page.evaluate(
        (init) =>
          (document.activeElement ?? document.body).dispatchEvent(
            new KeyboardEvent("keydown", {
              ...init,
              bubbles: true,
              cancelable: true,
            }),
          ),
        { ...RUSSIAN, repeat },
      );
    await press(false);
    await expect(list).toBeVisible();
    await press(true);
    await page.waitForTimeout(300);
    await expect(list).toBeVisible();
    // In its search a question mark is a letter, and Escape empties the field first.
    const search = list.locator("input");
    await search.fill("ba");
    await search.press("?");
    await expect(list).toBeVisible();
    await search.press("Escape");
    await expect(search).toHaveValue("");
    await expect(list).toBeVisible();
    await search.press("Escape");
    await expect(list).toHaveCount(0);
  });

test("while X-cross counts the plan, ? opens nothing over it", async ({
  page,
}) => {
  await page.goto("/?state=train-learn#/trainers/xcross");
  await page.getByRole("button", { name: "Start inspection" }).click();
  await expect(
    page.locator('[data-trainer="xcross"][data-phase="plan"]'),
  ).toBeVisible();
  await page.keyboard.press("?");
  await page.waitForTimeout(400);
  await expect(page.locator('[data-part="keys-help"]')).toHaveCount(0);
});
