import type { Page } from "@playwright/test";
import { ACTIONS } from "../src/keys/actions";
import { expect, test } from "./fixtures";

// Release-candidate walk: every action the timer offers at rest, reached the way a person
// would, with real key presses. Bound actions use their first default key; unbound ones are
// found in the palette by their title and run with Enter. Each has to do its own thing: what
// it leaves on the page is named below, is not there before the key, and is there after it.
// Then Escape brings the timer back, with no page error on the way, and the solves are all
// still there: one the key took away comes back with Undo.
// The timer's own start keys are walked in timer.spec.ts; the contextual keys of
// the sheet, palette, progress chart, entry and stat list in their own specs.

const press = (key: string) => key.replace(/^Mod\+/, "ControlOrMeta+");

const atRest = ACTIONS.filter(
  (action) =>
    !action.input &&
    action.when.includes("idle") &&
    action.id !== "palette" &&
    action.id !== "escape",
);

/** Twelve 3×3 solves, the newest `eyes-solve-11`. */
const TWELVE = "state=event-333&rows=12";
/** The session in view and two more. */
const THREE = "state=switch-few";
const solve = (n: number) =>
  `[data-part="solves"] [data-solve-id="eyes-solve-${n}"]`;
const without = (part: string) => `main[data-phase]:not(:has(${part}))`;
const sized = (percent: number) =>
  `main[style*="--size-time: ${percent / 100};"]`;
const onTheTime = (page: Page) =>
  page.locator('main > output[data-part="time"]').hover();

const SCRAMBLE = 'main > [data-part="scramble"] [data-part="scramble-moves"]';

interface Effect {
  /** What is on the page once the action has run: a part of it, or `#` and an address. */
  sees: string;
  /** The words that part then has, or `another`: not those it had. */
  says?: string;
  /** Where it can act; twelve solves of 3×3 otherwise. */
  at?: string;
  /** What comes before the key: other keys, or a hand on the mouse. */
  first?: string[] | ((page: Page) => Promise<void>);
}
const sessionNamed = (says: string, first: string[] = []): Effect => ({
  sees: '[data-action="session-switch"]',
  says,
  at: THREE,
  first,
});
const mark = (name: string): Effect => ({
  sees: `[data-part="time-mark"][data-mark="${name}"]`,
});

const EFFECTS: Record<string, Effect> = {
  "solve.plus2": { sees: 'main > output[data-penalty="plus2"]' },
  "solve.dnf": { sees: 'main > output[data-penalty="dnf"]' },
  "solve.delete": { sees: without(solve(11)) },
  undo: { sees: solve(11), first: ["Backspace"] },
  "solve.comment": { sees: "main[data-commenting]" },
  "solve.mark.cross": mark("cross"),
  "solve.mark.f2l": mark("f2l"),
  "solve.mark.oll": mark("oll"),
  "solve.mark.pll": mark("pll"),
  "solve.mark.lockup": mark("lockup"),
  "solve.mark.clear": {
    sees: without('[data-part="time-mark"]'),
    first: ["Digit1"],
  },
  "solve.f2lCase": { sees: 'main[data-modal="f2l"]' },
  "solve.reconstruct": {
    sees: 'dialog[open][data-part="solve-window"] textarea',
  },
  "recon.own": { sees: 'main[data-modal="own"]' },
  "solve.earlier": { sees: 'main[data-shown-no="11"]' },
  "solve.later": {
    sees: 'main[data-shown-no="11"]',
    first: ["ArrowUp", "ArrowUp"],
  },
  "solve.selectEarlier": { sees: "main li[data-selected]" },
  "solve.selectLater": {
    sees: "main li[data-selected]",
    first: ["ArrowUp", "ArrowUp"],
  },
  "solve.move": { sees: '[data-part="switch-query"][placeholder*="ove"]' },
  "solve.split": { sees: without(solve(10)) },
  "solve.open": { sees: 'dialog[open][data-part="solve-window"]' },
  "solve.repeat": { sees: 'main [data-part="time-under"][data-repeat]' },
  "drill.open": { sees: 'main[data-modal="drills"]' },
  "drill.solution": {
    sees: '[data-action="drill-solution"][aria-expanded="true"]',
    at: "state=drill-cross",
  },
  "cross.lengths": { sees: '[data-part="time-cross"]' },
  "scramble.next": { sees: SCRAMBLE, says: "another" },
  "scramble.previous": {
    sees: SCRAMBLE,
    says: "another",
    first: ["ArrowRight"],
  },
  "scramble.copy": { sees: '[data-part="notice"]', says: "Scramble copied" },
  "solve.copy": { sees: '[data-part="notice"]', says: "Solve copied" },
  "average.inspect": { sees: 'dialog[open][data-part="average-window"]' },
  "session.switch": { sees: 'main[data-modal="switch"]' },
  "session.previous": sessionNamed("Practice", ["BracketRight"]),
  "session.next": sessionNamed("2×2"),
  "session.1": sessionNamed("Practice", ["BracketRight"]),
  "session.2": sessionNamed("2×2"),
  "session.3": sessionNamed("OH"),
  "session.history": { sees: 'main[data-modal="history"]' },
  "session.rename": { sees: 'input[data-part="switch-rename"]' },
  "inspection.toggle": { sees: 'main[data-inspection="off"]' },
  "picture.toggle": { sees: without('[data-part="scramble-picture"]') },
  "picture.zoom": { sees: '[data-part="picture-zoom"]' },
  "view.fullscreen": { sees: "html:fullscreen" },
  "theme.system": {
    sees: 'html[data-theme="light"]',
    at: `${TWELVE}&theme=dark`,
  },
  "theme.dark": { sees: 'html[data-theme="dark"]' },
  "theme.light": {
    sees: 'html[data-theme="light"]',
    at: `${TWELVE}&theme=dark`,
  },
  "theme.custom": { sees: "#/settings" },
  "size.larger": { sees: sized(110), first: onTheTime },
  "size.smaller": { sees: sized(90), first: onTheTime },
  "size.reset": {
    sees: sized(100),
    first: async (page) => {
      await onTheTime(page);
      await page.keyboard.press("Minus");
      await expect(page.locator(sized(90))).toBeAttached();
    },
  },
  "settings.open": { sees: "#/settings" },
  "layout.lift": {
    sees: 'main[data-layout="lift"]',
    at: "state=layout-times",
  },
  "layout.times": { sees: 'main[data-layout="times"]' },
  "layout.focus": { sees: 'main[data-layout="focus"]' },
  "record.toggle": {
    sees: "main > output[data-record]",
    at: "state=quiet-record",
  },
  progress: { sees: "#/progress" },
  practice: { sees: "#/trainers", at: `${TWELVE}&algorithms=1` },
  "practice.run": {
    sees: "#/trainers/worst",
    at: `${TWELVE}&algorithms=1`,
  },
  today: { sees: "#/today" },
  competition: { sees: "#/competition" },
  help: { sees: 'main[data-modal="help"]' },
  tour: { sees: '[data-part="tour"]' },
};

/** Alt+4 to Alt+9 are Alt+3 with another number. */
const SAME = /^session\.[4-9]$/;
const walked = atRest.filter(({ id }) => !SAME.test(id));

test("every action at rest has its effect named", () => {
  expect(walked.length).toBeGreaterThan(40);
  expect(Object.keys(EFFECTS).sort()).toEqual(
    walked.map(({ id }) => id).sort(),
  );
});

/** The solves the list shows. */
const solves = (page: Page) =>
  page
    .locator('[data-part="solves"] [data-solve-id]')
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute("data-solve-id")),
    );

/** Finds the action by its title in the palette and runs it. */
async function fromPalette(page: Page, id: string) {
  await page.keyboard.press("ControlOrMeta+KeyK");
  const query = page.locator('[data-part="palette-query"]');
  await expect(query).toBeFocused();
  await query.pressSequentially(
    ACTIONS.find((action) => action.id === id)?.title.en ?? id,
  );
  const ids = await page
    .locator('[data-part="palette-results"] li')
    .evaluateAll((items) =>
      items.map((item) => item.getAttribute("data-action-id")),
    );
  const place = ids.indexOf(id);
  expect(place, `${id} in the palette`).toBeGreaterThanOrEqual(0);
  for (let i = 0; i < place; i++) await query.press("ArrowDown");
  await query.press("Enter");
}

/** Runs the action; the solves there were before any key. */
async function run(page: Page, action: (typeof walked)[number]) {
  const { sees, says, at = TWELVE, first = [] } = EFFECTS[action.id] as Effect;
  const { id } = action;
  await page.goto(`/?${at}&lang=en`);
  const main = page.locator("main[data-phase]");
  await expect(main).toHaveAttribute("data-phase", /^(idle|stopped)$/);
  await expect(page.locator('main > [data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(page.locator('[data-action="session-switch"]')).toBeEnabled();
  if (at === THREE) {
    // This state opens with the switch over the timer.
    await expect(page.locator("dialog[open]")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  }
  await expect.poll(async () => (await solves(page)).length).toBeGreaterThan(1);
  const before = await solves(page);
  await main.focus();
  if (typeof first === "function") await first(page);
  else for (const key of first) await page.keyboard.press(key);
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );

  // Not there yet: seen afterwards, it is this key's doing.
  const part = page.locator(sees.startsWith("#") ? "html" : sees);
  const had = says === "another" ? ((await part.textContent()) ?? "") : "";
  if (sees.startsWith("#")) expect(page.url(), id).not.toContain("#/");
  else if (says === undefined) await expect(part, id).toHaveCount(0);
  else if (says !== "another")
    await expect(part.filter({ hasText: says }), id).toHaveCount(0);

  const key = action.keys[0];
  if (key) await page.keyboard.press(press(key));
  else await fromPalette(page, id);

  if (sees.startsWith("#"))
    await expect(page, id).toHaveURL((url) => url.hash.startsWith(sees));
  else if (says === "another") await expect(part, id).not.toHaveText(had);
  else if (says) await expect(part, id).toContainText(says);
  else await expect(part.first(), id).toBeAttached();
  return before;
}

/** Every solve is where it was, in the session it was in. */
async function whole(page: Page, id: string, before: (string | null)[]) {
  if (/^solve\.(delete|split)$/.test(id))
    await page.keyboard.press("ControlOrMeta+KeyZ");
  if (/^session\.(previous|next|\d)$/.test(id))
    await page.keyboard.press("Alt+Digit1");
  // This layout shows no list: the solves are looked for in the one the walk began in.
  if (id === "layout.focus") await fromPalette(page, "layout.lift");
  await expect
    .poll(() => solves(page), { message: `the solves after ${id}` })
    .toEqual(before);
  await stepsOff(page, id);
}

/** The entries of the windows that were open are off the history: the last goes a moment later. */
const stepsOff = (page: Page, id: string) =>
  expect
    .poll(() => page.evaluate(() => history.state?.cubehausWindows ?? 0), {
      message: `the windows' entries after ${id}`,
    })
    .toBe(0);

/** Back at the timer: nothing open, no other screen, no attempt. */
async function leave(page: Page, id: string) {
  const away = () =>
    page.evaluate(
      () =>
        !!document.querySelector(
          "dialog[open], [role='dialog'], main[data-modal]",
        ) ||
        !/^#?\/?$/.test(location.hash) ||
        !/^(idle|stopped)$/.test(
          document.querySelector("main")?.dataset.phase ?? "",
        ),
    );
  // An Escape while another screen's code still loads is the timer's, and leaves the
  // address as it is: each try waits for the screen to come back or for one more.
  await expect(async () => {
    if (await away()) await page.keyboard.press("Escape");
    await expect.poll(away, { timeout: 2500 }).toBe(false);
  }, `Escape after ${id}`).toPass({ timeout: 20_000 });
  await stepsOff(page, id);
}

// A page of its own for each action, a few actions to a check.
const SHARE = 8;
for (let from = 0; from < walked.length; from += SHARE) {
  const share = walked.slice(from, from + SHARE);
  test(`from the keyboard each does its thing and Escape returns: ${share.map(({ id }) => id).join(", ")}`, async ({
    page,
    context,
    browserName,
  }) => {
    test.setTimeout(60_000);
    if (browserName === "chromium")
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    for (const action of share)
      await test.step(action.id, async () => {
        const before = await run(page, action);
        await leave(page, action.id);
        await whole(page, action.id, before);
        expect(errors, action.id).toEqual([]);
      });
  });
}

// On a slow device or network a sheet's code arrives after the key that asked for it.
// An Escape pressed meanwhile is a no: the sheet does not come up afterwards.
test("an Escape before a sheet's code has arrived keeps the sheet away", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator('[data-action="session-switch"]')).toBeEnabled();
  await page.locator("main[data-phase]").focus();
  let held = 0;
  let letGo = () => {};
  const arrived = new Promise<void>((done) => {
    letGo = done;
  });
  await page.route("**/assets/*.js", async (route) => {
    held++;
    await arrived;
    await route.continue();
  });
  await page.keyboard.press("KeyL");
  await expect(page.locator("main")).toHaveAttribute("data-modal", "drills");
  await expect.poll(() => held).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(page.locator("main")).not.toHaveAttribute("data-modal");
  letGo();
  await page.waitForLoadState("networkidle");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator("main")).not.toHaveAttribute("data-modal");
});
