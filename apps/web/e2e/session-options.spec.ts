import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, sessionButton } from "./helpers";

/**
 * Sessions are the one place where a session is chosen, set up and given solves
 * (DESIGN.md sections 10 and 17h), and the smart cube is the timer's.
 */
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const card = (page: Page, name: string) =>
  part(page, "switch")
    .locator('[data-part="switch-tiles"] > li')
    .filter({ has: page.getByText(name, { exact: true }) });

async function sessions(page: Page) {
  await sessionButton(page).click();
  await expect(part(page, "switch")).toBeVisible();
}
/** Where it stands once it has stopped: the popover grows as it opens. */
async function atRest(what: Locator) {
  // Two readings alike may both be from before the window has set off.
  await what.evaluate((it) =>
    Promise.all(
      (it.closest("dialog") ?? it)
        .getAnimations({ subtree: true })
        .map(({ finished }) => finished.catch(() => {})),
    ),
  );
  let last = await what.boundingBox();
  await expect
    .poll(async () => {
      const was = last;
      last = await what.boundingBox();
      return was !== null && was.y === last?.y;
    })
    .toBe(true);
  return last;
}
async function options(page: Page, name: string) {
  await card(page, name).hover();
  await card(page, name).locator('[data-action="switch-more"]').click();
  await expect(part(page, "switch-menu")).toBeVisible();
}
/** Two sessions of 3×3, the second, `Edges`, not the open one. */
async function two(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?lang=en");
  await expect(sessionButton(page)).toBeEnabled();
  await sessions(page);
  await action(page, "switch-new").click();
  await page
    .locator('[data-part="switch"] li', { hasText: "3×3" })
    .first()
    .click();
  await expect(part(page, "switch")).toHaveCount(0);
  // F2 names the open session: the new one, once it is open.
  await expect(sessionButton(page)).toContainText("3×3 2");
  await page.keyboard.press("F2");
  await part(page, "switch-rename").fill("Edges");
  await part(page, "switch-rename").press("Enter");
  await expect(sessionButton(page)).toContainText("Edges");
}

test("a session's menu sets how its times are taken, and the other sessions keep theirs", async ({
  page,
}) => {
  await two(page);
  await sessions(page);
  await options(page, "Edges");
  await action(page, "switch-entry").click();
  const choice = (entry: string) =>
    page.locator(`[data-action="switch-entry-choice"][data-entry="${entry}"]`);
  await expect(choice("timer")).toHaveAttribute("aria-checked", "true");
  await choice("typing").click();
  await expect(choice("typing")).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(part(page, "switch")).toHaveCount(0);
  await expect(part(page, "entry")).toBeVisible();
  await sessions(page);
  await card(page, "3×3").locator('[data-action="switch-pick"]').click();
  await expect(sessionButton(page)).toContainText("3×3");
  await expect(part(page, "entry")).toHaveCount(0);
});

test("a session's menu opens its scrambles, chosen for it alone", async ({
  page,
}) => {
  await two(page);
  await sessions(page);
  await options(page, "3×3");
  await action(page, "switch-scrambles").click();
  // In the session it was asked of.
  await expect(part(page, "training")).toBeVisible();
  await page.locator('input[name="drill"][value="edges-only"]').check();
  await page.keyboard.press("Escape");
  await expect(part(page, "training")).toHaveCount(0);
  await expect(sessionButton(page)).not.toContainText("Edges");
  await expect(part(page, "drill")).toBeVisible();
  await sessions(page);
  await card(page, "Edges").locator('[data-action="switch-pick"]').click();
  await expect(sessionButton(page)).toContainText("Edges");
  await expect(part(page, "drill")).toHaveCount(0);
});

for (const [where, width, height] of [
  ["a computer", 1440, 900],
  ["a phone", 390, 844],
] as const)
  test(`the open session's own scrambles stay open on ${where}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?state=session&lang=en");
    await expect(sessionButton(page)).toBeEnabled();
    await sessions(page);
    const open = part(page, "switch").locator("li[data-current]");
    await open.hover();
    await open.locator('[data-action="switch-more"]').click();
    await action(page, "switch-scrambles").click();
    await expect(part(page, "training")).toBeVisible();
    await expect(part(page, "switch")).toHaveCount(0);
    // Past the way down of the sessions' own sheet.
    await page.waitForTimeout(900);
    await expect(part(page, "training")).toBeVisible();
    await page.goBack();
    await expect(part(page, "training")).toHaveCount(0);
    await expect(sessionButton(page)).toBeVisible();
  });

test("solves move by the same sheet, into a new session too", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=session&lang=en");
  await expect(sessionButton(page)).toBeEnabled();
  await page.locator("main").focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("main[data-shown-no]")).toHaveCount(1);
  await page.keyboard.press("KeyM");
  const sheet = page.locator('dialog[data-layout="grid"][data-purpose="move"]');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('[data-action="switch-more"]')).toHaveCount(0);
  await part(page, "switch-query").fill("Good ones");
  await sheet.locator('[data-action="switch-new"]').click();
  await expect(sheet).toHaveCount(0);
  await expect(part(page, "notice")).toHaveText("Moved to Good ones");
});

test("the smart cube is one row in the menu of a 3×3 session's name, and nothing of it is on the timer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // A browser without Bluetooth, where no cube was ever connected.
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "bluetooth", {
      configurable: true,
      value: undefined,
    }),
  );
  await page.goto("/?state=session&lang=en#/rooms");
  await expect(part(page, "room")).toBeVisible();
  await expect(page.locator('main a[href="#/rooms/practice"]')).toHaveCount(0);
  await page.goto("/?state=session&lang=en#/settings/timer");
  await expect(page.locator('main a[href="#/rooms/practice"]')).toBeVisible();
  await page.goto("/?state=session&lang=en");
  await sessionButton(page).click({ button: "right" });
  await expect(part(page, "session-menu")).toBeVisible();
  await expect(action(page, "cube-practice")).toHaveCount(0);
  // How its times are taken is in the session's own menu alone.
  await expect(action(page, "session-entry")).toHaveCount(0);
  // As the first connection leaves it (rooms/cube-known.ts).
  await page.evaluate(() => localStorage.setItem("cubehaus.smart-cube", "1"));
  await page.reload();
  await expect(sessionButton(page)).toBeEnabled();
  await expect(action(page, "cube-practice")).toHaveCount(0);
  await sessionButton(page).click({ button: "right" });
  await expect(action(page, "cube-practice")).toHaveText("Smart cube");
  await action(page, "cube-practice").click();
  await expect(page).toHaveURL(/#\/rooms\/practice$/);
  await page.goBack();
  await expect(sessionButton(page)).toBeEnabled();
  // The sessions sheet has no second shortcut beside New session.
  await sessionButton(page).click();
  await expect(part(page, "switch-places")).toBeVisible();
  await expect(action(page, "switch-cube")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(part(page, "switch")).toHaveCount(0);
  await expect(page).toHaveURL(/#\/$|\/[^#]*$/);
  await expect(sessionButton(page)).toBeEnabled();
  await expect(action(page, "cube-practice")).toHaveCount(0);
});

test("on a phone the field over the sessions a solve can move to stands clear of them", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?state=switch-groups&lang=en");
  await expect(sessionButton(page)).toBeEnabled();
  await page.locator("main").focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("KeyM");
  const field = page.locator('label[data-part="switch-find"]');
  await expect(field).toBeVisible();
  const gap = await field.evaluate(
    (label) =>
      (document
        .querySelector('[data-part="switch-grid"] li')
        ?.getBoundingClientRect().top ?? 0) -
      label.getBoundingClientRect().bottom,
  );
  expect(gap).toBeGreaterThanOrEqual(8);
});

test("what is done with picked sessions is in the menu of any of them, and nothing stands over the cards for it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=switch-groups&lang=en");
  // This state opens with the sessions up.
  const sheet = part(page, "switch");
  await expect(sheet).toBeVisible();
  const cards = sheet.locator('li[data-tile="session"]');
  const names = await cards
    .locator('[data-part="switch-label"]')
    .allTextContents();
  const controls = () =>
    sheet.locator("button:visible:not(li button, section button)").count();
  const before = await atRest(cards.first());
  const plates = await controls();
  for (const at of [1, 2])
    await cards
      .nth(at)
      .locator('[data-action="switch-pick"]')
      .click({ modifiers: ["ControlOrMeta"] });
  await expect(sheet.locator("li[data-picked]")).toHaveCount(2);
  expect(await controls()).toBe(plates);
  expect((await atRest(cards.first()))?.y).toBeCloseTo(before?.y ?? 0, 0);
  const more = (at: number) =>
    cards.nth(at).locator('[data-action="switch-more"]').click();
  // Of a session that is not picked, its menu says and does that one alone.
  const forOne = ["switch-rename", "switch-entry", "switch-records"];
  await cards.nth(3).hover();
  await more(3);
  await expect(action(page, "switch-delete")).toHaveText("Delete");
  for (const name of forOne) await expect(action(page, name)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await cards.nth(2).hover();
  await more(2);
  await expect(action(page, "switch-delete")).toHaveText("Delete 2");
  // Every row acts on both: what would be done to the one card is not there.
  for (const name of [...forOne, "switch-scrambles"])
    await expect(action(page, name)).toHaveCount(0);
  await action(page, "switch-delete").click();
  const undo = action(page, "switch-undo");
  await expect(undo).toBeVisible();
  await expect(cards).toHaveCount(names.length - 2);
  await atRest(cards.first());
  // The popover grows shorter by the cards that went: both are read in one frame.
  const under = () =>
    undo.evaluate(
      (it) =>
        it.getBoundingClientRect().top -
        (it.closest('[data-part="switch"]')?.getBoundingClientRect().top ??
          Number.NaN),
    );
  await expect.poll(under).toBeGreaterThanOrEqual(0);
  expect(await under()).toBeLessThan(60);
  await undo.click();
  await expect(undo).toHaveCount(0);
  await expect(cards).toHaveCount(names.length);
});

test("a menu's lines are one size in every menu, and Delete is red only as it is pressed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=session&lang=en");
  await expect(sessionButton(page)).toBeEnabled();
  const look = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((line) => {
        const { fontSize, color } = getComputedStyle(line);
        return { fontSize, color, height: line.getBoundingClientRect().height };
      });
  await sessionButton(page).click({ button: "right" });
  await expect(part(page, "session-menu")).toBeVisible();
  await page.waitForTimeout(200);
  const own = await look('[data-part="session-menu"] > button');
  await page.keyboard.press("Escape");
  await sessions(page);
  const open = part(page, "switch").locator("li[data-current]");
  await open.hover();
  await open.locator('[data-action="switch-more"]').click();
  const rename = '[data-part="switch-menu"] > [data-action="switch-rename"]';
  const remove = '[data-part="switch-menu"] > [data-action="switch-delete"]';
  await expect(page.locator(remove)).toBeVisible();
  await page.waitForTimeout(200);
  expect(await look(rename)).toEqual(own);
  expect((await look(remove)).color).toBe(own.color);
  await page.locator(remove).hover();
  await page.mouse.down();
  await expect.poll(async () => (await look(remove)).color).not.toBe(own.color);
  await page.mouse.move(5, 5);
  await page.mouse.up();
});

test("a session is kept out of the records in its menu, and its card says nothing of it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=session&lang=en");
  await expect(sessionButton(page)).toBeEnabled();
  await sessions(page);
  const open = part(page, "switch").locator("li[data-current]");
  const figures = open.locator('[data-part="switch-figures"]');
  await expect(figures).toHaveText(/^[\d,\s]+ solves?$/);
  const says = (await figures.textContent()) ?? "";
  await open.hover();
  await open.locator('[data-action="switch-more"]').click();
  const choice = action(page, "switch-records");
  await expect(choice).toHaveAttribute("aria-checked", "true");
  await choice.click();
  await expect(choice).toHaveAttribute("aria-checked", "false");
  await expect(figures).toHaveText(says);
});

test("an undo in the archive stands clear of the way back, and the trash stays in sight", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=switch-archive&lang=en");
  const sheet = part(page, "switch");
  const first = sheet.locator('li[data-tile="session"]').first();
  await first.hover();
  await first.locator('[data-action="switch-more"]').click();
  await action(page, "switch-delete").click();
  const undo = part(page, "switch-undo");
  await expect(undo).toBeVisible();
  const clear = await undo.evaluate((line) => {
    const back = document.querySelector('[data-action="switch-back"]');
    const words = line.firstElementChild;
    return back && words
      ? words.getBoundingClientRect().left - back.getBoundingClientRect().right
      : null;
  });
  expect(clear).toBeGreaterThanOrEqual(0);
  const trash = sheet.locator('[data-part="switch-places"] > button').first();
  await expect(trash).toBeVisible();
  await expect(trash).toHaveCSS("opacity", "1");
});
