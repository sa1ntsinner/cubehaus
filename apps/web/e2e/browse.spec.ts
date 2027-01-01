import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { keyboardSolve, setResultEntry, tapNewestSolve } from "./helpers";

// ↑ ↓ show a past solve in the middle and every edit goes to it; a click on a line opens
// that solve in its window, over the timer as it was.

const moveButton = (page: Page) =>
  page.locator('[data-part="last-actions"] [data-action="solve-move"]');
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const solves = (page: Page) => part(page, "solves").locator("[data-solve-id]");
const shownRow = (page: Page) => part(page, "solves").locator("li[data-shown]");
/** The timer's page: it carries the number of the past solve on show, if any. */
const stage = (page: Page) => page.locator("main[data-phase]");
const solveWindow = (page: Page) =>
  page.locator('dialog[data-part="solve-window"]');

/** A session of `count` synthetic solves, one every two minutes from 1 January 2025. */
async function openHistory(page: Page, count: number) {
  await page.goto(`/?seed=${count}`);
  await expect(part(page, "solve-no").first()).toHaveText(String(count), {
    timeout: 30_000,
  });
  await expect(part(page, "scramble")).toHaveAttribute("data-ready", "true");
  await page.locator("main").focus();
}

async function press(page: Page, key: string, times: number) {
  for (let i = 0; i < times; i++) await page.keyboard.press(key);
}

async function addTypedSolve(page: Page, time: string) {
  await expect(part(page, "scramble")).toHaveAttribute("data-ready", "true");
  const input = part(page, "entry-input");
  await input.fill(time);
  await input.press("Enter");
  await expect(part(page, "solve-time").first()).toHaveText(time);
}

test("↑ walks past the newest page; C, 2, D and Backspace edit the solve on show", {
  tag: "@smoke",
}, async ({ page }) => {
  test.setTimeout(90_000);
  // 205 solves: the newest 200 are in memory, the rest come from the database.
  await openHistory(page, 205);
  const time = part(page, "time");
  // The file draws only the rows near its scroll: the newest is found by its ID, the
  // count by the size every row reports.
  const newestId = await solves(page).first().getAttribute("data-solve-id");
  const newest = part(page, "solves").locator(`[data-solve-id="${newestId}"]`);
  const newestTime = await newest
    .locator('[data-part="solve-time"]')
    .textContent();
  const count = solves(page).first();

  await press(page, "ArrowUp", 202);
  await expect(stage(page)).toHaveAttribute("data-shown-no", "3", {
    timeout: 30_000,
  });
  await expect(time).toHaveAttribute("data-browsing", "true");
  // The file follows: the row on show is drawn and marked, its time the one in the middle.
  await expect(shownRow(page).locator('[data-part="solve-no"]')).toHaveText(
    "3",
  );
  await expect(shownRow(page)).toBeInViewport();
  const pastTime = await shownRow(page)
    .locator('[data-part="solve-time"]')
    .textContent();
  await expect(time).toHaveText(pastTime ?? "");

  // C opens the comment in place; Enter keeps it.
  await page.keyboard.press("KeyC");
  const field = part(page, "time-comment-input");
  await expect(field).toBeFocused();
  await field.pressSequentially("Lost the cross");
  await field.press("Enter");
  await expect(field).toHaveCount(0);
  await expect(part(page, "time-comment")).toHaveText("// Lost the cross");
  await expect(
    shownRow(page).locator('[data-part="solve-noted"]'),
  ).toHaveAttribute("title", "// Lost the cross");

  // 2 and D twice each: on and off again, on the past solve only.
  await page.keyboard.press("Digit2");
  await expect(time).toHaveAttribute("data-penalty", "plus2");
  await expect(part(page, "time-note")).toHaveText(/ \+ 2$/);
  await expect(shownRow(page)).toHaveAttribute("data-penalty", "plus2");
  await page.keyboard.press("Digit2");
  await expect(time).toHaveAttribute("data-penalty", "ok");
  await expect(shownRow(page)).toHaveAttribute("data-penalty", "ok");
  await page.keyboard.press("KeyD");
  await expect(time).toHaveText("DNF");
  await expect(part(page, "time-note")).toHaveText(`(${pastTime})`);
  await expect(shownRow(page)).toHaveAttribute("data-penalty", "dnf");
  await page.keyboard.press("KeyD");
  await expect(time).toHaveText(pastTime ?? "");
  await expect(count).toHaveAttribute("aria-setsize", "205");

  // Backspace takes the past solve away and shows the one before; Mod+Z brings it back.
  await page.keyboard.press("Backspace");
  await expect(stage(page)).toHaveAttribute("data-shown-no", "2");
  await expect(count).toHaveAttribute("aria-setsize", "204");
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(stage(page)).toHaveAttribute("data-shown-no", "3");
  await expect(part(page, "time-comment")).toHaveText("// Lost the cross");
  await expect(count).toHaveAttribute("aria-setsize", "205");

  // Past the first solve there is nothing: the time says so and stays.
  await press(page, "ArrowUp", 2);
  await expect(stage(page)).toHaveAttribute("data-shown-no", "1");
  await page.keyboard.press("ArrowUp");
  await expect(time).toHaveAttribute("data-feedback", "unavailable");
  await expect(part(page, "time-status")).toHaveText("No earlier solve");
  await expect(stage(page)).toHaveAttribute("data-shown-no", "1");

  await page.keyboard.press("ArrowDown");
  await expect(stage(page)).toHaveAttribute("data-shown-no", "2");
  await expect(shownRow(page)).toBeInViewport();
  // A scroll by hand stays where the hand left it, though pages load around it.
  const file = part(page, "solves");
  const scrolled = () => file.evaluate((list) => list.scrollTop);
  const before = await scrolled();
  await file.hover();
  await page.mouse.wheel(0, -1500);
  await expect.poll(scrolled).toBeLessThan(before - 1000);
  // A smooth scroll may still be settling.
  await page.waitForTimeout(400);
  const after = await scrolled();
  await page.waitForTimeout(400);
  expect(await scrolled()).toBe(after);
  await expect(stage(page)).toHaveAttribute("data-shown-no", "2");
  // Esc is back to now: the newest time, the file at its newest row.
  await page.keyboard.press("Escape");
  await expect(time).not.toHaveAttribute("data-browsing");
  await expect(stage(page)).not.toHaveAttribute("data-shown-no");
  await expect(time).toHaveText(newestTime ?? "");
  await expect(newest).toBeInViewport();
  await expect(newest).toHaveAttribute("data-penalty", "ok");
  await page.keyboard.press("ArrowDown");
  await expect(part(page, "time-status")).toHaveText(
    "This is the newest solve",
  );
});

test("a row in the file shows its solve; the newest row, Esc and a start go back to now", async ({
  page,
}) => {
  await page.goto("/");
  await setResultEntry(page, "typing");
  for (const value of ["12.34", "10.00", "11.50"])
    await addTypedSolve(page, value);
  await setResultEntry(page, "timer");
  const time = part(page, "time");
  const show = (no: string) =>
    solves(page)
      .filter({ has: page.locator(`[data-part="solve-no"]:text-is("${no}")`) })
      .locator('[data-action="solve-show"]');

  const win = solveWindow(page);
  const shownTime = win.locator('[data-part="solve-window-time"]');
  const number = win.locator('[data-part="solve-window-no"]');

  // Enter on its line opens that solve in its window; the timer behind it stays on the newest.
  await show("1").press("Enter");
  await expect(win).toBeVisible();
  await expect(shownTime).toHaveText("12.34");
  await expect(number).toHaveText("1");
  await expect(time).toHaveText("11.50");
  await expect(time).not.toHaveAttribute("data-browsing");
  await expect(stage(page)).not.toHaveAttribute("data-shown-no");
  // This year's solve has no year in its date (on the top line of More).
  await win.locator('[data-action="solve-more"]').click();
  await expect(win.locator("time")).not.toHaveText(
    new RegExp(`\\b${new Date().getFullYear()}\\b`),
  );
  await page.keyboard.press("Escape");
  await expect(win.locator('[data-part="pop-menu"]')).toHaveCount(0);
  await expect(win).toBeVisible();
  await expect(
    win.locator('[data-part="solve-window-scramble"]'),
  ).toBeVisible();
  await expect(
    win.locator('[data-part="solve-window-picture"] svg'),
  ).toBeVisible();

  // → steps to the solve after, ← to the one before; past either end it stays.
  await page.keyboard.press("ArrowRight");
  await expect(shownTime).toHaveText("10.00");
  await expect(number).toHaveText("2");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(number).toHaveText("1");
  await expect(win.locator('[data-action="solve-earlier"]')).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await win.locator('[data-action="solve-later"]').click();
  await expect(number).toHaveText("2");

  // Esc closes it: the timer is where it was, and the focus is on the line of the solve last read.
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  await expect(time).toHaveText("11.50");
  await expect(shownRow(page)).toHaveCount(0);
  await expect(show("2")).toBeFocused();

  // A press on the page behind it closes it too, and so does its ×.
  await show("2").press("Enter");
  await expect(win).toBeVisible();
  await page.mouse.click(8, 8);
  await expect(win).toHaveCount(0);
  await show("2").press("Enter");
  await win.locator('[data-action="dialog-close"]').click();
  await expect(win).toHaveCount(0);

  // Enter on the timer opens the newest solve; on a line walked to with Tab, that line's.
  await page.locator("main").focus();
  await page.keyboard.press("Enter");
  await expect(number).toHaveText("3");
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);

  // Holding Space to start goes back to now first, with the scramble to be timed.
  const scramble = part(page, "scramble");
  const live = await scramble.textContent();
  await page.locator("main").focus();
  await page.keyboard.press("ArrowUp");
  await expect(time).toHaveText("10.00");
  await expect(stage(page)).toHaveAttribute("data-shown-no", "2");
  await expect(scramble).not.toHaveText(live ?? "");
  // Opened while a past solve is on show, the window leaves the timer on that solve.
  await page.keyboard.press("Enter");
  await expect(number).toHaveText("2");
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  await expect(stage(page)).toHaveAttribute("data-shown-no", "2");
  await page.locator("main").focus();
  await page.keyboard.down("Space");
  await expect(stage(page)).not.toHaveAttribute("data-shown-no");
  await expect(time).not.toHaveAttribute("data-browsing");
  await expect(scramble).toHaveText(live ?? "");
  await page.keyboard.up("Space");
  await page.keyboard.press("Escape");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  await expect(solves(page)).toHaveCount(3);
});

test("a session picked while a deep page of the file loads stays picked", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await setResultEntry(page, "typing");
  await addTypedSolve(page, "9.87");
  const switcher = page.locator('[data-action="session-switch"]');
  const first = await switcher.getAttribute("data-id");
  expect(first).toBeTruthy();

  // The history session opens second in the list; [ goes back to the first.
  await openHistory(page, 205);
  const history = await switcher.getAttribute("data-id");
  expect(history).not.toBe(first);

  for (const wait of [false, true]) {
    // Scroll to the oldest solves, which only the database has, and switch at once:
    // in the same task, or one frame later with the page read in flight.
    await page.evaluate(async (wait) => {
      const list = document.querySelector<HTMLElement>('[data-part="solves"]');
      if (!list) throw new Error("no file");
      list.scrollTop = list.scrollHeight;
      list.dispatchEvent(new Event("scroll"));
      if (wait) await new Promise(requestAnimationFrame);
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          code: "BracketLeft",
          key: "[",
          bubbles: true,
          cancelable: true,
        }),
      );
    }, wait);
    await expect(switcher).toHaveAttribute("data-id", first ?? "");
    await expect(solves(page)).toHaveCount(1);
    await expect(part(page, "solve-time")).toHaveText("9.87");
    // A late page of the other session changes nothing.
    await page.waitForTimeout(300);
    await expect(switcher).toHaveAttribute("data-id", first ?? "");
    await expect(part(page, "solve-time")).toHaveText("9.87");

    await page.locator("main").focus();
    await page.keyboard.press("BracketRight");
    await expect(switcher).toHaveAttribute("data-id", history ?? "");
    await expect(part(page, "solve-no").first()).toHaveText("205");
  }
});

test.describe("picking lines on a touch screen", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("a long press picks a line, a tap picks another, × drops them", async ({
    page,
  }) => {
    await page.goto("/");
    // The phone keeps the entry mode in Settings: three timed solves instead.
    for (let i = 0; i < 3; i++) await keyboardSolve(page);
    await expect(solves(page)).toHaveCount(3);
    const time = (no: string) =>
      solves(page)
        .filter({
          has: page.locator(`[data-part="solve-no"]:text-is("${no}")`),
        })
        .locator('[data-action="solve-show"]');
    const picked = part(page, "solves").locator("li[data-selected]");

    // Not in the moment after a stop, when the other hand may still be coming down.
    await page.waitForTimeout(750);
    // Held 450 ms without moving: picked; the tap that ends the press shows nothing.
    const held = time("3");
    await held.scrollIntoViewIfNeeded();
    const box = await held.boundingBox();
    if (!box) throw new Error("no line");
    const at = { clientX: box.x + box.width / 2, clientY: box.y + 4 };
    await held.dispatchEvent("pointerdown", {
      pointerType: "touch",
      isPrimary: true,
      ...at,
    });
    await expect(picked).toHaveCount(1);
    await held.dispatchEvent("pointerup", { pointerType: "touch", ...at });
    await held.dispatchEvent("click");
    await expect(stage(page)).not.toHaveAttribute("data-shown-no");
    await expect(moveButton(page)).toHaveText("Move 1");
    await expect(picked.first()).toBeInViewport({ ratio: 1 });

    // While any are picked a tap picks another, or drops it again.
    await time("2").tap();
    await expect(picked).toHaveCount(2);
    await expect(moveButton(page)).toHaveText("Move 2");
    await expect(picked.nth(1)).toBeInViewport({ ratio: 1 });
    await time("2").tap();
    await expect(picked).toHaveCount(1);
    await time("2").tap();
    await expect(picked).toHaveCount(2);

    await page.setViewportSize({ width: 852, height: 393 });
    await expect(picked.first()).toBeInViewport({ ratio: 0.98 });
    await page.locator('[data-action="selection-clear"]').tap();
    await expect(picked).toHaveCount(0);
    await expect(part(page, "last-actions")).not.toHaveAttribute(
      "data-selecting",
    );
    // With nothing picked the card is one control again: it opens every past solve.
    await time("2").tap();
    await expect(
      page.locator('dialog[data-part="solve-history"]'),
    ).toBeVisible();
  });
});

test("R times a past scramble again; its attempts stay with it and out of the averages", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await openHistory(page, 12);
  const time = part(page, "time");
  const scramble = part(page, "scramble");
  const attempts = part(page, "attempts").locator("li");
  const ao5 = part(page, "stats-now").locator('[data-stat="ao5"]');
  const sessionAo5 = await ao5.textContent();

  await press(page, "ArrowUp", 3);
  await expect(stage(page)).toHaveAttribute("data-shown-no", "9");
  const rootTime = await time.textContent();
  const rootScramble = await scramble.textContent();
  await page.keyboard.press("KeyR");
  await expect(part(page, "time-meta")).toHaveText(/^No\. 9 again/);
  await expect(time).not.toHaveAttribute("data-browsing");
  await expect(attempts).toHaveCount(1);
  await expect(scramble).toHaveText(rootScramble ?? "");

  // Two attempts by Space, inspection included; the scramble stays for the next one.
  await keyboardSolve(page);
  await expect(attempts).toHaveCount(2);
  await keyboardSolve(page);
  await expect(attempts).toHaveCount(3);
  await expect(scramble).toHaveText(rootScramble ?? "");
  await expect(
    attempts.first().locator('[data-part="attempt-result"]'),
  ).toHaveText(rootTime ?? "");
  await expect(attempts.nth(2)).toHaveAttribute("data-shown", "");
  await expect(ao5).toHaveText(sessionAo5 ?? "");
  await expect(
    solves(page).first().locator('[data-part="solve-no"]'),
  ).toHaveText("12");
  const root = part(page, "solves").locator("li[data-shown]");
  await expect(root.locator('[data-part="solve-no"]')).toHaveText("9");
  await expect(root.locator('[data-part="solve-repeats"]')).toHaveText("×3");

  // Kept over a reload, with the root's line counting them.
  await page.reload();
  await expect(part(page, "solve-no").first()).toHaveText("12", {
    timeout: 30_000,
  });
  await page.locator("main").focus();
  await expect(ao5).toHaveText(sessionAo5 ?? "");
  await press(page, "ArrowUp", 3);
  await expect(stage(page)).toHaveAttribute("data-shown-no", "9");
  // The pointer's way in: Solve again in the solve window's More.
  await page.keyboard.press("Enter");
  await solveWindow(page).locator('[data-action="solve-more"]').click();
  await solveWindow(page).locator('[data-action="solve-repeat"]').click();
  await expect(solveWindow(page)).toHaveCount(0);
  await expect(attempts).toHaveCount(3);

  // ↑ picks the attempt before; Backspace deletes it, undo puts it back.
  await page.locator("main").focus();
  await page.keyboard.press("ArrowUp");
  await expect(attempts.nth(1)).toHaveAttribute("data-shown", "");
  const second = await attempts
    .nth(1)
    .locator('[data-part="attempt-result"]')
    .textContent();
  await page.keyboard.press("Backspace");
  await expect(attempts).toHaveCount(2);
  await expect(attempts.nth(0)).toHaveAttribute("data-shown", "");
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(attempts).toHaveCount(3);
  await expect(
    attempts.nth(1).locator('[data-part="attempt-result"]'),
  ).toHaveText(second ?? "");
  await expect(ao5).toHaveText(sessionAo5 ?? "");

  // Esc brings the waiting scramble back; the next solve is an ordinary one.
  await page.keyboard.press("Escape");
  await expect(attempts).toHaveCount(0);
  await expect(stage(page)).not.toHaveAttribute("data-shown-no");
  await expect(scramble).not.toHaveText(rootScramble ?? "");
  await keyboardSolve(page);
  await expect(
    solves(page).first().locator('[data-part="solve-no"]'),
  ).toHaveText("13");
});

test("scrolling the file brings older solves into view without a button", async ({
  page,
}) => {
  await openHistory(page, 240);
  const file = part(page, "solves");
  const oldest = file.locator('li[data-solve-id][aria-posinset="240"]');
  await expect(oldest).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Load more solves" }),
  ).toHaveCount(0);
  await file.hover();
  // Past the first 200 solves, a page read supplies the visible rows.
  await page.mouse.wheel(0, 67 * 48);
  await expect(file.locator('li[aria-posinset="202"]')).toBeInViewport();
  await page.mouse.wheel(0, 50_000);
  await expect(oldest).toBeInViewport();
  await expect(page.getByText("Load more solves", { exact: true })).toHaveCount(
    0,
  );
});

test("an older solve opened from its line takes the comment, +2, DNF and delete; the newest keeps nothing", async ({
  page,
}) => {
  await page.goto("/");
  await setResultEntry(page, "typing");
  for (const value of ["12.34", "10.00"]) await addTypedSolve(page, value);
  await setResultEntry(page, "timer");
  const row = (no: string) =>
    solves(page).filter({
      has: page.locator(`[data-part="solve-no"]:text-is("${no}")`),
    });
  await row("1").locator('[data-action="solve-show"]').press("Enter");
  const win = solveWindow(page);
  await expect(win.locator('[data-part="solve-window-time"]')).toHaveText(
    "12.34",
  );

  // C goes to the comment; Enter keeps it and gives the keys back to the window.
  await page.keyboard.press("KeyC");
  const field = win.locator("textarea");
  await expect(field).toBeFocused();
  await field.pressSequentially("old one");
  await field.press("Enter");
  await expect(field).not.toBeFocused();
  await expect(row("1").locator('[data-part="solve-noted"]')).toHaveAttribute(
    "title",
    "// old one",
  );
  await expect(row("2").locator('[data-part="solve-noted"]')).toHaveCount(0);
  // Esc in the field leaves the comment as it was and the window open.
  await field.click();
  await field.pressSequentially(" and more");
  await field.press("Escape");
  await expect(win).toBeVisible();
  await expect(field).toHaveValue("old one");

  await win.locator('[data-action="penalty-plus2"]').click();
  await expect(row("1")).toHaveAttribute("data-penalty", "plus2");
  await expect(row("2")).toHaveAttribute("data-penalty", "ok");
  await expect(win.locator('[data-part="solve-window-time"]')).toHaveText(
    "14.34+",
  );
  await page.keyboard.press("KeyD");
  await expect(row("1")).toHaveAttribute("data-penalty", "dnf");
  await expect(row("2")).toHaveAttribute("data-penalty", "ok");
  // Delete last in More, set apart.
  await win.locator('[data-action="solve-more"]').click();
  await expect(
    win.locator('[data-part="pop-menu"] > :last-child'),
  ).toHaveAttribute("data-action", "solve-delete");
  await win.locator('[data-action="solve-delete"]').click();
  await expect(win).toHaveCount(0);
  await expect(solves(page)).toHaveCount(1);
  await expect(part(page, "solve-time").first()).toHaveText("10.00");
});

for (const [name, dialog] of [
  ["the list", "solve-history"],
  ["a solve", "solve-window"],
] as const)
  test(`${name} opened with the pointer and closed with Esc leaves Space to the timer`, async ({
    page,
  }) => {
    await openHistory(page, 5);
    const win = page.locator(`dialog[data-part="${dialog}"]`);
    if (dialog === "solve-history")
      await page.locator('[data-action="solves-history"]').click();
    else
      await solves(page).nth(2).locator('[data-action="solve-show"]').click();
    await expect(win).toBeVisible();
    // Space comes at once: the hold is the timer's, no line is picked and nothing opens
    // again (owner, 2026-12-02).
    await page.keyboard.press("Escape");
    await page.keyboard.down("Space");
    await expect(stage(page)).toHaveAttribute("data-phase", "ready");
    await page.keyboard.up("Space");
    await expect(stage(page)).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(100);
    await page.keyboard.down("Space");
    await page.keyboard.up("Space");
    await expect(part(page, "solve-no").first()).toHaveText("6");
    await expect(win).toHaveCount(0);
    await expect(page.locator("main")).toBeFocused();
  });

test("a press anywhere on a card opens its solve, not only on the figures", async ({
  page,
}) => {
  await openHistory(page, 5);
  const line = solves(page).nth(2);
  const box = await line.boundingBox();
  if (!box) throw new Error("no line");
  // The line's start, far from the time: pressed, the target must not shrink to the time.
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height / 2);
  await expect(solveWindow(page)).toBeVisible();
  await expect(solveWindow(page)).toHaveAccessibleName(/^Solve 3,/);
});

/** Every point of a line the pointer may press: its edges, the number, the gap, the time. */
const linePoints = (box: {
  x: number;
  y: number;
  width: number;
  height: number;
}) =>
  [0.5, 8, box.width * 0.25, box.width * 0.5, box.width * 0.8, box.width - 0.5]
    .flatMap((x) => [0.5, box.height / 2, box.height - 0.5].map((y) => [x, y]))
    .map(([x, y]) => ({ x: box.x + (x ?? 0), y: box.y + (y ?? 0) }));

test("a card opens from its edges, its figure and the gap without a hover plate", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openHistory(page, 6);
  // A comment gives the line its `//` mark beside the time.
  await solves(page)
    .nth(2)
    .locator('[data-action="solve-show"]')
    .press("Enter");
  await expect(solveWindow(page)).toBeVisible();
  await page.keyboard.press("c");
  await page.keyboard.type("Lost the cross");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(solveWindow(page)).toHaveCount(0);
  const line = solves(page).nth(2);
  await expect(line.locator('[data-part="solve-marks"]')).toHaveText("//");
  // One control a line: no button inside a button, none beside it.
  await expect(line.locator("button")).toHaveCount(1);
  await page.mouse.move(700, 300);

  // No dead pixel between the lines, and the pointer's hand over all of each.
  const dead = await page.evaluate(() => {
    const lines = [
      ...document.querySelectorAll<HTMLElement>(
        '[data-part="solves"] > li[data-solve-id]',
      ),
    ];
    const out: string[] = [];
    lines.forEach((li, at) => {
      const box = li.getBoundingClientRect();
      const above = lines[at - 3]?.getBoundingClientRect();
      const left = at % 3 ? lines[at - 1]?.getBoundingClientRect() : undefined;
      if (left && Math.abs(box.left - left.right - 4) > 0.01)
        out.push(`gap before card ${at}`);
      if (above && Math.abs(box.top - above.bottom - 4) > 0.01)
        out.push(`gap over line ${at}: ${box.top - above.bottom}`);
      for (const x of [
        ...(left ? [-1] : []),
        0.5,
        8,
        box.width / 4,
        box.width / 2,
        box.width - 0.5,
      ])
        for (const y of [
          ...(above ? [-1] : []),
          0.5,
          box.height / 2,
          box.height - 0.5,
        ]) {
          const hit = document.elementFromPoint(box.left + x, box.top + y);
          if (
            hit?.closest("li") !== li ||
            !hit.matches('[data-action="solve-show"]') ||
            getComputedStyle(hit).cursor !== "pointer"
          )
            out.push(`line ${at} at ${x}, ${y}`);
        }
    });
    return out;
  });
  expect(dead).toEqual([]);

  const box = await line.boundingBox();
  if (!box) throw new Error("no line");
  const fill = () =>
    line.evaluate((card) => [
      getComputedStyle(card).backgroundColor,
      getComputedStyle(
        document.querySelector('[data-action="solves-history"]') as Element,
      ).backgroundColor,
    ]);
  // The pointer must not replace the result colour or add a plate behind it.
  const ground = await fill();
  for (const point of linePoints(box)) {
    await page.mouse.move(point.x, point.y);
    expect(await fill()).toEqual(ground);
    await page.mouse.click(point.x, point.y);
    const at = `${point.x - box.x}, ${point.y - box.y}`;
    await expect(solveWindow(page), at).toBeVisible();
    await expect(
      solveWindow(page).locator('[data-part="solve-window-comment"]'),
      at,
    ).toContainText("Lost the cross");
    await page.keyboard.press("Escape");
    await expect(solveWindow(page)).toHaveCount(0);
    await page.mouse.move(700, 300);
    await expect.poll(fill).toEqual(ground);
  }
});

test.describe("a finger on the last times", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 393, height: 852 },
  });

  test("a tap anywhere on the card opens the past solves", async ({ page }) => {
    await openHistory(page, 6);
    const box = await page.locator('main > [data-part="file"]').boundingBox();
    if (!box) throw new Error("no card");
    const list = page.locator('dialog[data-part="solve-history"]');
    // Inside its line: a touch at the very edge is rounded to a pixel outside it.
    const whole = {
      x: box.x + 2,
      y: box.y + 2,
      width: box.width - 4,
      height: box.height - 4,
    };
    for (const point of linePoints(whole)) {
      await page.touchscreen.tap(point.x, point.y);
      await expect(
        list,
        `${point.x - box.x}, ${point.y - box.y}`,
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(list).toHaveCount(0);
    }
  });
});

// The solve window leads with the time and its scramble (owner, 2026-12-14: "too
// overloaded"): no date on its face, the penalty one small choice, the rest behind More.
test.describe("the solve window on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("the date and the rarer actions are behind More; the penalty is one choice", async ({
    page,
  }) => {
    await page.goto("/?state=stat-picker&lang=en");
    await tapNewestSolve(page);
    const win = solveWindow(page);
    await expect(win).toBeVisible();
    await expect(win.locator("time")).toHaveCount(0);
    // The penalty: none lit, +2 a tap away, shown on the time at once and on its own cell
    // as what it is made of. The same tap takes it off.
    const plus2 = win.locator('[data-action="penalty-plus2"]');
    const time = win.locator('[data-part="solve-window-time"]');
    await expect(plus2).toHaveAttribute("aria-pressed", "false");
    await plus2.tap();
    await expect(time).toHaveAttribute("data-penalty", "plus2");
    await expect(plus2).toHaveAttribute("aria-pressed", "true");
    await expect(plus2).toHaveText(/^[\d.:]+ \+ 2$/);
    await plus2.tap();
    await expect(time).toHaveAttribute("data-penalty", "ok");
    await expect(plus2).toHaveText("+2");
    // More: the date on top, then the actions, Delete last after a hairline.
    await win.locator('[data-action="solve-more"]').tap();
    const menu = win.locator('[data-part="pop-menu"]');
    await expect(
      menu.locator('[data-part="pop-menu-heading"] time'),
    ).toBeVisible();
    await expect(menu.locator('[role="menuitem"]').first()).toHaveAttribute(
      "data-action",
      "solve-repeat",
    );
    await expect(menu.locator(":scope > :last-child")).toHaveAttribute(
      "data-action",
      "solve-delete",
    );
    await expect(
      menu.locator(
        '[data-part="pop-menu-rule"] + [data-action="solve-delete"]',
      ),
    ).toHaveCount(1);
    // A tap beside it closes it and does nothing else: the window stays.
    await page.touchscreen.tap(340, 300);
    await expect(menu).toHaveCount(0);
    await expect(win).toBeVisible();
  });
});
