import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  action,
  createSession,
  expectCardResult,
  sessionButton,
  switchSession,
} from "./helpers";

// Where the keys go, on a Russian layout too, and what a screen reader is told.
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);

/** A key as another layout sends it: its own letter from the same place. */
const press = (page: Page, key: string, code: string, more = {}) =>
  page.evaluate(
    ({ key, code, more }) => {
      const event = new KeyboardEvent("keydown", {
        key,
        code,
        bubbles: true,
        cancelable: true,
        ...more,
      });
      (document.activeElement ?? document.body).dispatchEvent(event);
      return event.defaultPrevented;
    },
    { key, code, more },
  );

async function timedMulti(page: Page) {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await createSession(page, "333mbf", "333mbf");
  return time(page);
}

async function time(page: Page) {
  await expect(part(page, "scramble")).toHaveAttribute("data-ready", "true");
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  const main = page.locator("main");
  await page.keyboard.down("Space");
  await expect(main).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(main).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(300);
  await page.keyboard.press("Space");
  await expect(part(page, "entry-input")).toHaveValue(/^\d+\.\d{3}$/);
  return part(page, "entry-input").inputValue();
}

test("a timed Multi-Blind let go with Escape comes back with Undo", async ({
  page,
}) => {
  const time = await timedMulti(page);
  await part(page, "cubes-solved").fill("2");
  await page.keyboard.press("Escape");
  await expect(part(page, "entry-input")).toHaveValue("");
  await action(page, "undo-discard").click();
  await expect(part(page, "entry-input")).toHaveValue(time);
  await part(page, "cubes-solved").fill("2");
  await action(page, "entry-save").click();
  await expectCardResult(
    action(page, "solve-show").first(),
    "2/2",
    String(Math.floor(Number(time))),
  );
});

test("cancelled and another count asked for, a timed Multi-Blind still comes back whole", async ({
  page,
}) => {
  const time = await timedMulti(page);
  const scramble = await part(page, "scramble").textContent();
  await part(page, "entry").getByRole("button", { name: "Cancel" }).click();
  await expect(part(page, "entry-input")).toHaveValue("");
  await part(page, "cubes-attempted").fill("3");
  await action(page, "entry-scrambles").click();
  await expect(part(page, "cube-scramble")).toHaveCount(3);
  await part(page, "entry-input").focus();
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(part(page, "entry-input")).toHaveValue(time);
  await expect(part(page, "cube-scramble")).toHaveCount(2);
  await expect(part(page, "scramble")).toHaveText(scramble ?? "");
});

test("Undo by the key at once after Escape, from the count's field", async ({
  page,
}) => {
  const time = await timedMulti(page);
  await part(page, "cubes-solved").fill("2");
  await page.keyboard.press("Escape");
  await expect(part(page, "entry-input")).toHaveValue("");
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(part(page, "entry-input")).toHaveValue(time);
});

test("two Multi-Blind sessions each keep their own time and count", async ({
  page,
}) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await createSession(page, "first", "333mbf");
  await part(page, "cubes-attempted").fill("3");
  await action(page, "entry-scrambles").click();
  await expect(part(page, "cube-scramble")).toHaveCount(3);
  const first = await time(page);
  const scramble = await part(page, "scramble").textContent();
  await createSession(page, "second", "333mbf");
  await expect(part(page, "entry-input")).toHaveValue("");
  await expect(part(page, "cube-scramble")).toHaveCount(2);
  await part(page, "cubes-attempted").fill("4");
  await action(page, "entry-scrambles").click();
  await expect(part(page, "cube-scramble")).toHaveCount(4);
  const second = await time(page);
  await part(page, "cubes-solved").fill("4");
  await action(page, "entry-save").click();
  await expectCardResult(
    action(page, "solve-show").first(),
    "4/4",
    String(Math.floor(Number(second))),
  );
  await switchSession(page, "first");
  await expect(part(page, "entry-input")).toHaveValue(first);
  await expect(part(page, "cube-scramble")).toHaveCount(3);
  await expect(part(page, "scramble")).toHaveText(scramble ?? "");
});

test("a PLL's name is typed on a Russian layout", async ({ page }) => {
  await page.goto(
    "/?state=train-learn&lang=ru#/trainers/pll/practice/recognise",
  );
  const all = page.locator('[data-action="rec-mode"][data-mode="all"]');
  await all.click();
  await all.blur();
  const task = page.locator('[data-part="tr-task"][data-trainer="pll"]');
  await expect(task).toHaveAttribute("data-answer", "all");
  await expect(task).toHaveAttribute("data-phase", "ask");
  await press(page, "е", "KeyT");
  await expect(task).not.toHaveAttribute("data-phase", "ask");
});

test("Undo in the reconstruction editor works on a Russian layout", async ({
  page,
}) => {
  await page.goto("/?state=recon-partial&lang=ru");
  const field = part(page, "recon-field");
  await expect(field).toBeVisible();
  await field.focus();
  const was = await field.inputValue();
  await page.keyboard.press("End");
  await page.keyboard.type(" R");
  await expect(field).not.toHaveValue(was);
  await press(page, "я", "KeyZ", { ctrlKey: true });
  await expect(field).toHaveValue(was);
});

test("moves are typed into the guide on a Russian layout", async ({ page }) => {
  await page.goto(
    "/?state=solve-window&lang=ru&theme=dark&now=2026-11-22T12:00",
  );
  await part(page, "solve-advice").click();
  await expect(page.locator('[data-part="guide-way"][data-lit]')).toBeFocused();
  await press(page, "К", "KeyR", { shiftKey: true });
  const field = part(page, "guide-field");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("R");
  // The browser's own typing is held back: each key types once.
  expect(await press(page, "э", "Quote")).toBe(true);
  expect(await press(page, "г", "KeyU")).toBe(true);
  await expect(field).toHaveValue("R'u");
});

for (const exercise of ["keyhole", "free"])
  test(`the options of F2L ${exercise} closed, Space is the exercise's`, async ({
    page,
  }) => {
    await page.goto(
      `/?state=train-learn&lang=en#/trainers/f2l/practice/${exercise}`,
    );
    const task = (phase: string) =>
      page.locator(`main[data-trainers] [data-phase="${phase}"]`);
    await expect(task("asking")).toBeVisible();
    await action(page, "tr-setup").click();
    await expect(part(page, "tr-setup-panel")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(part(page, "tr-setup-panel")).toHaveCount(0);
    await page.keyboard.press("Space");
    await expect(task("shown")).toBeVisible();
    await expect(part(page, "tr-setup-panel")).toHaveCount(0);
  });

test("Other ways pressed with the mouse in F2L cases, Space goes on to the next case", async ({
  page,
}) => {
  await page.goto("/?state=train-learn&lang=en#/trainers/f2l/practice/cases");
  const task = (phase: string) =>
    page.locator(`main[data-trainers] [data-phase="${phase}"]`);
  const others = action(page, "f2l-others");
  // Not every case has other ways: on to one that has.
  for (let i = 0; i < 12; i++) {
    await expect(task("asking")).toBeVisible();
    await page.keyboard.press("Space");
    await expect(task("shown")).toBeVisible();
    if (await others.isVisible()) break;
    await page.keyboard.press("Space");
  }
  await others.click();
  await expect(others).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Space");
  await expect(task("asking")).toBeVisible();
});

test("a control reached with Tab keeps its Space in F2L", async ({
  page,
  browserName,
}) => {
  await page.goto("/?state=train-learn&lang=en#/trainers/f2l/practice/keyhole");
  await expect(
    page.locator('main[data-trainers] [data-phase="asking"]'),
  ).toBeVisible();
  const setup = action(page, "tr-setup");
  for (let i = 0; i < 30; i++) {
    // Safari includes buttons in the Tab order with Option held.
    await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
    if (await setup.evaluate((it) => it === document.activeElement)) break;
  }
  await expect(setup).toBeFocused();
  await page.keyboard.press("Space");
  await expect(part(page, "tr-setup-panel")).toBeVisible();
});

test("the event and the rounds chosen with the mouse, Space starts the competition", async ({
  page,
}) => {
  await page.goto("/?state=session#/competition");
  const screen = page.locator('main[data-part="competition"]');
  await expect(screen).toHaveAttribute("data-stage", "start");
  await page
    .locator('[data-action="competition-length"][data-length="1"]')
    .click();
  await action(page, "competition-event").click();
  await page.getByRole("option", { name: "2×2" }).click();
  await expect(part(page, "choice-list")).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect(screen).toHaveAttribute("data-stage", "solving");
  await expect(screen).toHaveAttribute("data-event", "222");
});

test("the event list closed with nothing chosen, Space starts the competition", async ({
  page,
}) => {
  await page.goto("/?state=session#/competition");
  const screen = page.locator('main[data-part="competition"]');
  await action(page, "competition-event").click();
  await expect(part(page, "choice-list")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(part(page, "choice-list")).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect(screen).toHaveAttribute("data-stage", "solving");
});

test("a French layout answers with the digits' own keys", async ({ page }) => {
  await page.goto("/?state=train-learn&lang=en#/trainers/f2l/practice/cases");
  const task = (phase: string) =>
    page.locator(`main[data-trainers] [data-phase="${phase}"]`);
  await expect(task("asking")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(task("shown")).toBeVisible();
  await press(page, "&", "Digit1");
  await expect(task("asking")).toBeVisible();
});

test("Practice's tabs are one stop, and the arrows carry the keyboard with the section", async ({
  page,
}) => {
  await page.goto("/?state=train-learn&lang=en#/trainers/learn");
  const tab = (section: string) =>
    page.locator(`[data-part="practice-sections"] [data-section="${section}"]`);
  await expect(tab("learn")).toHaveAttribute("aria-selected", "true");
  await expect(tab("exercises")).toHaveAttribute("tabindex", "-1");
  await tab("learn").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab("exercises")).toBeFocused();
  await expect(tab("exercises")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(tab("exercises")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tab("learn")).toBeFocused();
  await expect(tab("learn")).toHaveAttribute("aria-selected", "true");
  await expect(tab("exercises")).toHaveAttribute("tabindex", "-1");
});

test("a scramble in Practice is read as English moves in Russian too", async ({
  page,
}) => {
  await page.goto("/?state=train-learn&lang=ru#/trainers/cross/practice");
  await expect(
    page.locator('[data-part="tr-scramble"][lang="en"]'),
  ).toBeVisible();
});

test("a round count pressed with the mouse does not keep Space", async ({
  page,
}) => {
  await page.goto("/?state=session#/competition");
  const screen = page.locator('main[data-part="competition"]');
  await page
    .locator('[data-action="competition-length"][data-length="1"]')
    .click();
  await page.keyboard.press("Space");
  await expect(screen).toHaveAttribute("data-stage", "solving");
});

for (const [name, url, open, sheet] of [
  ["the key list", "/?state=session", "Shift+Slash", "keys-help"],
  ["the commands", "/?state=session", "ControlOrMeta+KeyK", "palette"],
  ["the scramble choice", "/?state=session#/drills", "", "training"],
  [
    "the choice of cases",
    "/?state=train-learn#/trainers/f2l/practice/cases",
    "tr-cases",
    "case-picker",
  ],
] as const)
  test(`${name} says it is modal`, async ({ page }) => {
    await page.goto(url);
    if (/\+/.test(open)) {
      await expect(sessionButton(page)).toBeEnabled();
      await page.keyboard.press(open);
    } else if (open) await action(page, open).first().click();
    const dialog = page.locator(`dialog[data-part="${sheet}"]`);
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
  });

test.describe("a touch screen", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("the gestures say they are modal", async ({ page }) => {
    await page.goto("/?state=settings#/settings/timer");
    await action(page, "settings-gestures").click();
    await expect(page.locator('dialog[data-part="welcome"]')).toHaveAttribute(
      "aria-modal",
      "true",
    );
  });
});

test.describe("the tour", () => {
  test.use({ welcome: true });

  test("Tab stays on the tour's card", async ({ page }) => {
    await page.goto("/");
    await expect(part(page, "tour")).toBeVisible();
    for (const key of ["Tab", "Shift+Tab"])
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press(key);
        expect(
          await page.evaluate(
            () =>
              document.activeElement?.closest('[data-part="tour"]') !== null,
          ),
        ).toBe(true);
      }
  });

  test("closed, the timer has the focus", async ({ page }) => {
    await page.goto("/");
    await expect(part(page, "tour")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(part(page, "tour")).toHaveCount(0);
    await expect(page.locator("main[data-timer-surface]")).toBeFocused();
  });

  test("with reduced motion the drawing of the hold stands with its bar full", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const bar = part(page, "tour-fill");
    await expect(bar).toBeAttached();
    // Held and full, a moment before it is let go and fades.
    const [scale, opacity] = await bar.evaluate((it) => {
      const style = getComputedStyle(it);
      return [Number.parseFloat(style.scale), Number(style.opacity)];
    });
    expect(scale).toBeGreaterThan(0.8);
    expect(opacity).toBe(1);
  });
});

test("the solves of a session are one stop of Tab, and the arrows walk them", async ({
  page,
}) => {
  await page.goto("/?state=history&bulk=400&lang=en");
  await expect(part(page, "stats-now")).toBeVisible();
  await page.keyboard.press("KeyH");
  const sheet = page.locator('dialog[data-part="solve-history"]');
  const lines = sheet.locator('[data-action="history-show"]');
  await expect(lines.first()).toBeVisible();
  const stops = sheet.locator('[data-action="history-show"][tabindex="0"]');
  await expect(stops).toHaveCount(1);
  await stops.focus();
  const first = await stops.getAttribute("aria-label");
  await page.keyboard.press("ArrowRight");
  await expect(stops).toBeFocused();
  await expect(stops).toHaveCount(1);
  expect(await stops.getAttribute("aria-label")).not.toBe(first);
  // Scrolled far from it, the list can still be entered.
  await sheet.locator('[data-part="history-scroll"]').evaluate((list) => {
    list.scrollTop = 6000;
  });
  await expect(stops).toHaveCount(1);
  await stops.focus();
  expect(
    await sheet
      .locator('[data-part="history-scroll"]')
      .evaluate((list) => list.scrollTop),
  ).toBeGreaterThan(5600);
});

test("whatever key types a question mark lists the keys on the timer", async ({
  page,
}) => {
  await page.goto("/?state=session");
  await expect(sessionButton(page)).toBeEnabled();
  await press(page, "?", "Digit7", { shiftKey: true });
  await expect(part(page, "keys-help")).toBeVisible();
});

test("the penalties of a competition print the keys the person chose", async ({
  page,
}) => {
  await page.goto("/#/settings/keys");
  await part(page, "keymap")
    .locator('[data-binding="solve.dnf"] [data-action="binding-change"]')
    .click();
  await page.keyboard.press("KeyJ");
  await page.goto("/#/competition");
  await action(page, "competition-start").click();
  const dnf = action(page, "competition-dnf");
  await expect(dnf).toHaveAttribute("aria-keyshortcuts", "J");
  await expect(dnf).toHaveAttribute("title", /· J$/);
});

test("scrambles are read as moves whatever the app's language", async ({
  page,
}) => {
  await page.goto("/?state=session&lang=ru");
  await expect(part(page, "scramble-heard")).toHaveAttribute("lang", "en");
});

test("a finger, then Tab out of a field: the ring is drawn", async ({
  page,
}) => {
  await page.goto("/?state=history&bulk=20&lang=en");
  await expect(part(page, "stats-now")).toBeVisible();
  await page.keyboard.press("KeyH");
  const field = part(page, "history-find").locator("input");
  await field.dispatchEvent("pointerdown", { pointerType: "touch" });
  await field.focus();
  const root = page.locator("html");
  await expect(root).toHaveAttribute("data-input", "touch");
  await page.keyboard.press("KeyA");
  await expect(root).toHaveAttribute("data-input", "touch");
  await page.keyboard.press("Tab");
  await expect(root).not.toHaveAttribute("data-input", "touch");
});

test("G on a set's page keeps to a plain press", async ({ page }) => {
  await page.goto("/?state=learn-ten&lang=en#/train/pll");
  await expect(action(page, "mark-open")).toBeVisible();
  await page.keyboard.press("Shift+KeyG");
  await page.keyboard.press("Alt+KeyG");
  await expect(action(page, "mark-open")).toBeVisible();
  await expect(part(page, "mark-sheet")).toHaveCount(0);
  await page.keyboard.press("KeyG");
  await expect(part(page, "mark-sheet")).toBeVisible();
});

test("signing out a device asks in the app, with the keyboard on Cancel", async ({
  page,
}) => {
  await page.goto("/?account-fixture=rich&lang=en#/settings/account");
  const devices = page.locator('[data-group="account-devices"]');
  const out = devices.getByRole("button", { name: "Sign out", exact: true });
  await expect(out.first()).toBeVisible();
  const asks = await out.count();
  await out.first().focus();
  await page.keyboard.press("Enter");
  const question = part(page, "ask-first");
  // It is asked by its two answers alone; what it asks is heard.
  await expect(question).toHaveAttribute("aria-label", /^Sign out on .+\?$/);
  await expect(question).toHaveText("Sign outCancel");
  await expect(action(page, "ask-no")).toBeFocused();
  // The question stands under the device's name and takes none of its room.
  const name = devices
    .locator('li:has([data-part="ask-first"])')
    .locator('[data-part="item-title"]');
  expect((await name.boundingBox())?.height).toBeLessThan(40);
  await page.keyboard.press("Enter");
  await expect(question).toHaveCount(0);
  await expect(out).toHaveCount(asks);
  await expect(out.first()).toBeFocused();
  // Asked by the keyboard, the button is still the keyboard's.
  await page.keyboard.press("Enter");
  await expect(question).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  // Escape closed the question and nothing behind it.
  await expect(devices).toBeVisible();
});

test("the F2L cases say they are modal", async ({ page }) => {
  await page.goto("/?state=session&lang=en");
  await expect(sessionButton(page)).toBeEnabled();
  await page.keyboard.press("KeyK");
  await expect(page.locator('dialog[data-part="f2l-cases"]')).toHaveAttribute(
    "aria-modal",
    "true",
  );
});
