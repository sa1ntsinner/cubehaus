import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";

export const action = (page: Page, name: string) =>
  page.locator(`[data-action="${name}"]`);

/** Both lines belong to one result, announced together by the card's button. */
export async function expectCardResult(
  button: Locator,
  result: string,
  note: string,
  spoken = `${result} ${note}`,
) {
  const figure = button.locator('[data-part="solve-time"]');
  const detail = button.locator('[data-part="card-note"]');
  await expect(figure).toHaveText(result);
  await expect(detail).toHaveText(note);
  for (const line of [figure, detail]) {
    await expect(line).toBeVisible();
    await expect(line).toBeInViewport({ ratio: 1 });
  }
  await expect(button).toHaveAccessibleName(spoken);
}

/** Desktop rows take 44 px plus a 4 px gap and the list fits whole rows.
 * A new layout is measured after its first frame. The grid has settled once its
 * figures stay the same past the next measuring and every card that fits is built. */
export async function timerCardCapacity(list: Locator) {
  let capacity = 0;
  await expect(async () => {
    const [before, now] = await list.evaluate(async (el) => {
      const read = () => ({
        columns: getComputedStyle(el).gridTemplateColumns.split(" ").length,
        width: el.clientWidth,
        height: el.clientHeight,
        built: el.querySelectorAll("li[data-solve-id]").length,
        count: Number(
          el.querySelector("li[data-solve-id]")?.getAttribute("aria-setsize"),
        ),
      });
      const before = read();
      // ResizeObserver answers in the first frame and React draws by the second.
      await new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      );
      return [before, read()] as const;
    });
    expect(now).toEqual(before);
    capacity = now.columns * (now.height / 48);
    expect(capacity).toBeGreaterThan(0);
    expect(Number.isInteger(capacity)).toBe(true);
    // The oldest row can be short.
    expect(now.built).toBeGreaterThan(
      Math.min(capacity, now.count) - now.columns,
    );
  }).toPass({ timeout: 5000 });
  return capacity;
}

/** Read a short session in order, including the cards below the first screen. */
export async function readTimerCards(page: Page, count: number) {
  const list = page.locator('[data-part="solves"]');
  const cards = list.locator("li[data-solve-id]");
  await expect(cards.first()).toHaveAttribute("aria-setsize", String(count));
  const capacity = await timerCardCapacity(list);
  await expect(cards).toHaveCount(Math.min(capacity, count));

  const results = [];
  for (let i = 0; i < count; i++) {
    if (i && i % capacity === 0)
      await list.evaluate((el) => {
        el.scrollTop += el.clientHeight;
      });
    const card =
      i < capacity
        ? cards.nth(i)
        : list.locator(`li[data-solve-id][value="${count - i}"]`);
    await expect(card).toHaveAttribute("aria-posinset", String(i + 1));
    await expect(card).toBeInViewport({ ratio: 1 });
    await expect(card).toHaveAttribute("value", String(count - i));
    const time = card.locator('[data-part="solve-time"]');
    await expect(time).toBeVisible();
    const id = await card.getAttribute("data-solve-id");
    if (!id) throw new Error("Missing solve ID");
    results.push({ id, time: await time.textContent() });
  }
  expect(new Set(results.map(({ id }) => id)).size).toBe(count);
  if (count > capacity) {
    await list.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect(cards.first()).toHaveAttribute("aria-posinset", "1");
  }
  return results;
}

/**
 * A device that has had its first run: the tour does not open by itself (e2e/fixtures.ts
 * does this for every spec built on it).
 */
export async function tourSeen(context: BrowserContext) {
  await context.addInitScript(() => {
    try {
      localStorage.setItem("cubehaus.welcome", "seen");
    } catch {}
  });
}

/** What moves and ends has ended: a thing measured next stands where it stays. */
export const still = (page: Page) =>
  page.evaluate(async () => {
    for (;;) {
      for (let i = 0; i < 2; i++)
        await new Promise((done) => requestAnimationFrame(done));
      const moving = document
        .getAnimations()
        .filter(
          ({ playState, effect }) =>
            playState === "running" &&
            Number.isFinite(Number(effect?.getComputedTiming().endTime)),
        );
      if (moving.length === 0) return;
      await Promise.all(moving.map((each) => each.finished.catch(() => {})));
    }
  });

/** Copy stays in the test document, even when a sweep tries every control. */
export async function stubClipboard(context: BrowserContext) {
  await context.addInitScript(() => {
    let text = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          text = value;
        },
        readText: async () => text,
      },
    });
    document.addEventListener("copy", (event) => event.preventDefault());
    document.addEventListener("cut", (event) => event.preventDefault());
  });
}

/**
 * Picks a line of one of the app's own menus of choices (screens/Choice.tsx), as
 * `selectOption` did on the system's: opens the control and presses the line.
 */
/**
 * Set a Settings control to a value, whatever its look: a switch (pressed until its value
 * reads), a segmented choice (its option pressed), a stepper (stepped toward the value) or
 * the menu (opened and its option picked). Each carries its value in `data-value`.
 */
export async function choose(control: Locator, value: string) {
  await expect(control).toBeVisible();
  await expect(control).not.toHaveAttribute("aria-disabled", "true");
  if ((await control.getAttribute("data-value")) === value) return;
  const role = await control.getAttribute("role");
  const look = await control.getAttribute("data-look");
  if (role === "switch") {
    await expect(control).toBeEnabled();
    await control.click();
  } else if (role === "radiogroup") {
    await control.locator(`[role="radio"][data-value="${value}"]`).click();
  } else if (look === "stepper") {
    const target = Number(value);
    for (let i = 0; i < 100; i++) {
      const now = Number(await control.getAttribute("data-value"));
      if (now === target) break;
      await control
        .locator(`[data-step="${now < target ? "up" : "down"}"]`)
        .click();
      await expect(control).not.toHaveAttribute("data-value", String(now));
    }
  } else {
    await expect(control).toBeEnabled();
    await control.click();
    await control
      .page()
      .locator(
        `[data-part="choice-list"] [role="option"][data-value="${value}"]`,
      )
      .click();
  }
  await expect(control).toHaveAttribute("data-value", value);
}

/** Practice is one of the app's places on every device: the timer, with its way there. */
export async function enableAlgorithms(page: Page) {
  await page.goto("/#/");
  await expect(action(page, "trainers")).toBeVisible();
}

export async function setResultEntry(page: Page, mode: "typing" | "timer") {
  await page.evaluate(() => {
    location.hash = "#/settings/timer";
  });
  await choose(page.getByLabel("Time entry"), mode);
  await page.locator('[data-place="timer"]').click();
  await expect(page.locator("main[data-phase]")).toBeVisible();
  await expect(page.locator('[data-part="entry-input"]')).toHaveCount(
    mode === "timer" ? 0 : 1,
  );
}

/** The open session's name on the status line; it opens the switch. */
export const sessionButton = (page: Page) => action(page, "session-switch");

const switchSheet = (page: Page) => page.locator('[data-part="switch"]');

export async function openSwitch(page: Page) {
  await expect(sessionButton(page)).toBeEnabled();
  await sessionButton(page).click();
  await expect(switchSheet(page)).toBeVisible();
  // On a touch screen the sheet rises from the foot first (design/motion.css).
  await settledSheet(page, switchSheet(page));
}

/** Waits until a sheet stands still in its place, so its parts can be measured. */
export async function settledSheet(page: Page, sheet = switchSheet(page)) {
  await sheet.evaluate((element) =>
    // One that is let go for the next is over too.
    Promise.all(
      element.getAnimations().map(({ finished }) => finished.catch(() => {})),
    ),
  );
}

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A session's tile in the open switch, by its name. */
export function switchRow(page: Page, name: string) {
  return page
    .locator('[data-part="switch-grid"] li[data-tile="session"]')
    .filter({
      has: page.locator('[data-part="switch-label"]', {
        hasText: new RegExp(`^${escapeRegExp(name)}$`),
      }),
    });
}

/** The sessions' names in their order, read from the switch, which closes again. */
export async function sessionNames(page: Page): Promise<string[]> {
  await openSwitch(page);
  const names = await page
    .locator(
      '[data-part="switch-grid"] li[data-tile="session"] [data-part="switch-label"]',
    )
    .allTextContents();
  await page.keyboard.press("Escape");
  await expect(switchSheet(page)).toHaveCount(0);
  return names;
}

/** Opens the session called `name` through the switch. */
export async function switchSession(page: Page, name: string) {
  await openSwitch(page);
  await switchRow(page, name).locator('[data-action="switch-pick"]').click();
  await expect(switchSheet(page)).toHaveCount(0);
  await expect(sessionButton(page)).toHaveText(name);
}

/** The find line of the open switch: typed into with keys, or `Find` on a touch screen. */
export async function findInSwitch(page: Page, text: string) {
  const query = page.locator('[data-part="switch-query"]');
  if (!(await query.isVisible())) {
    const find = page.locator('[data-action="switch-find"]');
    if (await find.isVisible()) await find.click();
    else await page.keyboard.type(text.slice(0, 1));
  }
  await query.fill(text);
}

/** Creates a session called `name` in `event`: typed, then the event stepped to. */
export async function createSession(page: Page, name: string, event: string) {
  await openSwitch(page);
  await findInSwitch(page, name);
  const create = page.locator(
    '[data-part="switch-grid"] li[data-tile="create"]',
  );
  await expect(create).toHaveCount(1);
  for (let step = 0; step < 18; step++) {
    if ((await create.getAttribute("data-event")) === event) break;
    await create.locator('[data-action="switch-event"]').click();
  }
  await expect(create).toHaveAttribute("data-event", event);
  await create.locator('[data-action="switch-pick"]').click();
  await expect(switchSheet(page)).toHaveCount(0);
  await expect(sessionButton(page)).toHaveText(name);
  await expect(sessionButton(page)).toHaveAttribute("data-event", event);
}

/** The open session's tile menu in the switch (a right click): Rename or Delete. */
export async function currentSessionAction(
  page: Page,
  name: "switch-rename" | "switch-delete",
) {
  await openSwitch(page);
  const tile = page.locator(
    '[data-part="switch-grid"] li[data-tile="session"][data-current]',
  );
  await tile.locator('[data-action="switch-pick"]').click({ button: "right" });
  // The menu stands beside the cards, not in one.
  await page
    .locator(`[data-part="switch-grid"] [data-action="${name}"]`)
    .click();
}

export async function renameCurrentSession(page: Page, name: string) {
  await currentSessionAction(page, "switch-rename");
  const field = page.locator('[data-part="switch-rename"]');
  await expect(field).toBeFocused();
  await field.fill(name);
  await field.press("Enter");
  await expect(
    page.locator(
      '[data-part="switch-grid"] li[data-current] [data-part="switch-label"]',
    ),
  ).toHaveText(name);
  await page.keyboard.press("Escape");
  await expect(switchSheet(page)).toHaveCount(0);
  await expect(sessionButton(page)).toHaveText(name);
}

export async function deleteCurrentSession(page: Page) {
  const before = await sessionButton(page).getAttribute("data-id");
  await currentSessionAction(page, "switch-delete");
  await expect(
    page.locator(`[data-part="switch-grid"] li[data-id="${before}"]`),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(switchSheet(page)).toHaveCount(0);
}

// Inspection is on by default (as at a competition). Specs about the plain
// timer flow switch it off for the session with the I key, as a person would.
// The database must be open, since the choice is stored with the session.
export async function inspectionOff(page: Page) {
  const main = page.locator("main");
  await expect(sessionButton(page)).toBeEnabled();
  if ((await main.getAttribute("data-inspection")) === "off") return;
  // Keys are ignored for 200 ms after a stop, so a bounce cannot act.
  await page.waitForTimeout(250);
  await page.keyboard.press("KeyI");
  await expect(main).toHaveAttribute("data-inspection", "off");
}

// One keyboard solve in whatever flow the session has: with inspection, a
// press and release starts it first. A real 100 ms passes between start and
// stop, since a stop under 0.06 s is not a solve (A6b1).
export async function keyboardSolve(page: Page) {
  const timer = page.locator("main");
  await expect(timer).toHaveAttribute("data-phase", /^(idle|stopped)$/);
  // No attempt starts without a scramble on screen.
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  if ((await timer.getAttribute("data-inspection")) !== "off") {
    await page.keyboard.down("Space");
    await page.keyboard.up("Space");
    await expect(timer).toHaveAttribute("data-phase", "inspecting");
  }
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(100);
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "stopped");
  await page.keyboard.up("Space");
}

type ChosenFile = Parameters<
  import("@playwright/test").Locator["setInputFiles"]
>[0];

/**
 * A file chosen in Settings › Data (a backup or another timer's) and its preview
 * read: `Import N solves` pressed when anything is new, else `Close`. Returns the line
 * saying what is already here, if any.
 */
export async function chooseDataFile(
  page: Page,
  file: ChosenFile,
): Promise<string | null> {
  const input = page.locator('[data-action="import-file"] input');
  // The control is off until the history is open; Playwright sets files on a disabled
  // input all the same, and nothing then comes of it (a fresh load under a slow CPU, as
  // on the CI runner, reached it first: no preview).
  await expect(input).toBeEnabled({ timeout: 15_000 });
  await input.setInputFiles(file);
  const preview = page.locator('[data-part="import-preview"]');
  await expect(preview).toBeVisible();
  const here = preview.locator('[data-part="import-here"]');
  const said = (await here.count()) ? await here.textContent() : null;
  const confirm = preview.locator('[data-action="import-confirm"]');
  if (await confirm.count()) await confirm.click();
  else await preview.locator('[data-action="import-cancel"]').click();
  await expect(preview).toHaveCount(0);
  return said;
}

/**
 * Space held right now, on the timer's screen: does an attempt begin? Says what stood in
 * the way if not; null when it began, or when Space is not the timer's here (another
 * screen, a typed result, an attempt under way). For the sweep and the monkey.
 */
export async function spaceStarts(
  page: Page,
  again = true,
): Promise<string | null> {
  const before = await page.evaluate(() => {
    const time = document.querySelector('main [data-part="time"]');
    const box = time?.getBoundingClientRect();
    const top = box
      ? document.elementFromPoint(
          box.left + box.width / 2,
          box.top + box.height / 2,
        )
      : null;
    return {
      hash: location.hash,
      typing: !!document.querySelector('[data-part="entry-input"]'),
      phase: document.querySelector("main")?.getAttribute("data-phase"),
      // Something still stands over the time (a sheet one level up, the session grid).
      covered:
        !top?.closest("main") ||
        !!document.querySelector(
          // The enlarged picture too: Space closes it (section 18), inside `main`.
          'dialog[open]:not([data-leaving]), [data-part="switch"], [data-part="picture-zoom"][data-no-timer]',
        ),
    };
  });
  // Another screen, a covered timer, or a session whose result is typed: Space is not
  // the timer's there.
  if (before.typing || before.covered || !/^(#\/?)?$/.test(before.hash))
    return null;
  if (before.phase !== "idle" && before.phase !== "stopped") return null;
  await page.keyboard.down("Space");
  const began = await page
    .locator("main[data-phase]")
    .evaluate(
      (element) =>
        new Promise<boolean>((resolve) => {
          const started = () =>
            /^(holding|ready|inspecting|running)$/.test(
              element.getAttribute("data-phase") ?? "",
            );
          if (started()) return resolve(true);
          const watch = new MutationObserver(() => {
            if (started()) {
              watch.disconnect();
              resolve(true);
            }
          });
          watch.observe(element, { attributes: true });
          setTimeout(() => {
            watch.disconnect();
            resolve(started());
          }, 900);
        }),
    )
    .catch(() => false);
  // An official inspection begins on the release, not on the press.
  await page.keyboard.up("Space");
  if (began) return null;
  await page.waitForTimeout(120);
  const after = await page.evaluate(() => ({
    phase: document.querySelector("main")?.getAttribute("data-phase"),
    dialog:
      document.querySelector("dialog[open]")?.getAttribute("data-part") ?? null,
    focus:
      document.activeElement?.getAttribute("data-action") ??
      document.activeElement?.getAttribute("data-part") ??
      document.activeElement?.tagName ??
      null,
    hash: location.hash,
    // What the timer's page says of itself, for whoever reads the finding.
    page: ["main", '[data-part="scramble"]', 'main [data-part="time"]']
      .map((selector) =>
        [...(document.querySelector(selector)?.attributes ?? [])]
          .filter(
            (attribute) => attribute.name !== "style" && attribute.value !== "",
          )
          .map((attribute) => `${attribute.name}=${attribute.value}`)
          .join(" "),
      )
      .join(" / "),
  }));
  if (/^(inspecting|running|ready|holding)$/.test(after.phase ?? ""))
    return null;
  // A page seeded as stopped (?state=stopped) never saw the key that stopped it come up,
  // and takes the first press for that one: the second is the question.
  if (again && before.phase === "stopped" && after.phase === "idle")
    return spaceStarts(page, false);
  return `Space did not start: phase ${after.phase}, dialog ${after.dialog}, focus ${after.focus}, hash ${after.hash} [${after.page}]`;
}

/**
 * Whether a sweep's way out of an average opened from a solve's window went back to that
 * solve, as DESIGN.md section 8 has it ("closing that one comes back to the solve"): one
 * Escape or a press beside it is a step back, not a way out, so Space is the window's.
 * The average's window opens once its solves are read: a press beside that comes before
 * then closes the solve's window, and the average's does not open.
 */
export async function backToTheSolve(
  page: Page,
  path: string,
): Promise<boolean> {
  if (!/solve-average(#\d+)?$/.test(path)) return false;
  // A sheet goes down and the solve's comes up on their springs: up to a second and a half.
  return page
    .waitForFunction(
      () =>
        /^(solve|average)-window$/.test(
          document
            .querySelector("dialog[open]:not([data-leaving])")
            ?.getAttribute("data-part") ?? "",
        ),
      undefined,
      { timeout: 1500 },
    )
    .then(
      () => true,
      () => false,
    );
}

/**
 * The newest solve's window on a phone: the card of last times opens into every past solve
 * (DESIGN.md section 8, *Past solves*), and the newest is the first line there.
 */
export async function tapNewestSolve(page: Page) {
  await page
    .locator('main > [data-part="file"] li[data-newest]')
    .click({ position: { x: 30, y: 10 } });
  const list = page.locator('dialog[data-part="solve-history"]');
  await expect
    .poll(() =>
      list.evaluate((element) =>
        (element as HTMLElement).style.getPropertyValue("--p"),
      ),
    )
    .toBe("1");
  await list
    .locator('li[data-index="0"] > [data-action="history-show"]')
    .click();
}

/** Every group of Practice's first screen open: which are folded is the person's. */
export async function unfold(page: Page) {
  const groups = page.locator('[data-part="practice-puzzles"]');
  await expect(groups).toBeVisible();
  const folded = groups.locator(
    '[data-action="practice-fold"][aria-expanded="false"]',
  );
  for (let left = await folded.count(); left > 0; left--)
    await folded.first().click();
  await expect(folded).toHaveCount(0);
}

/** Opens one set of the algorithms from the learning section of Practice. */
export async function openSet(page: Page, set: string) {
  await page.evaluate(() => {
    location.hash = "#/trainers/learn";
  });
  await unfold(page);
  await page
    .locator(`[data-part="practice-puzzles"] a[href="#/train/${set}/learn"]`)
    .first()
    .click();
  await expect(page.locator('[data-part="part-title"] h1')).toBeVisible();
}

/** An exercise from Practice's section of them; `id` is `<part>-<exercise>`. */
export async function openExercise(page: Page, id: string) {
  await page.locator('[data-section="exercises"][role="tab"]').click();
  await page.locator(`[data-exercise="${id}"]`).click();
}

/** What is set once for a drill stands in a panel behind the foot's round plate. */
export async function inSetup(
  page: Page,
  work: (panel: Locator) => Promise<unknown>,
) {
  await action(page, "tr-setup").click();
  const panel = page.locator('[data-part="tr-setup-panel"]');
  await expect(panel).toBeVisible();
  await work(panel);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
}

/** The drill shows a picture of the case, or a scramble that leads to it. */
export async function drillBy(page: Page, view: "picture" | "scramble") {
  await inSetup(page, async (panel) => {
    const choice = panel.locator(
      `[data-action="train-view"][data-view="${view}"]`,
    );
    await choice.click();
    await expect(choice).toHaveAttribute("aria-checked", "true");
  });
}

/** Which cases the drill draws: those that need it, the person's own, or all. */
export async function drawFrom(page: Page, pool: "weak" | "mine" | "all") {
  await page.locator(`[data-action="train-pool"][data-pool="${pool}"]`).click();
}

/** Another exercise of the stage in view, by its address; its guide by the book over it. */
export async function chooseExercise(page: Page, id: string) {
  if (id === "guide") {
    await action(page, "guide-open").click();
    return;
  }
  const tab = await page
    .locator("main[data-trainers]")
    .getAttribute("data-trainers");
  await page.evaluate(
    (route) => {
      location.hash = route;
    },
    id === "xcross"
      ? "#/trainers/xcross/practice"
      : `#/trainers/${tab === "xcross" ? "cross" : tab}/practice/${id}`,
  );
}

/** Takes the keyboard off the control just used, so the keys are the exercise's own. */
export async function letGo(page: Page) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
  });
}

/** The screen that was opened has slid in: a finger lands on it, not beside it. */
export const arrived = (page: Page) =>
  page.waitForFunction(() => !document.documentElement.dataset.nav);

/**
 * A finger's double tap. The app tells one by the times of its touches, and two taps sent
 * one after the other come as far apart as the machine is busy: in Chromium each touch says
 * its own time, a quick finger's.
 */
export async function tapTwice(page: Page, x: number, y: number) {
  if (page.context().browser()?.browserType().name() !== "chromium") {
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const now = Date.now() / 1000;
  for (const [type, after] of [
    ["touchStart", 0],
    ["touchEnd", 0.05],
    ["touchStart", 0.14],
    ["touchEnd", 0.19],
  ] as const)
    await cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchStart" ? [{ x, y }] : [],
      timestamp: now + after,
    });
  await cdp.detach();
  // The gesture takes its time: what is tapped next comes after it.
  await page.waitForTimeout(200);
}

type StorageHost = { letGo: () => void; came: boolean };

/** Storage answers nothing until `answerStorage`. */
export async function holdStorage(page: Page) {
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage;
    const held: (() => void)[] = [];
    const host = Object.assign(window as unknown as StorageHost, {
      came: false,
      letGo: () => {
        Worker.prototype.postMessage = send;
        for (const go of held) go();
      },
    });
    Worker.prototype.postMessage = function (
      this: Worker,
      ...args: Parameters<Worker["postMessage"]>
    ) {
      held.push(() => send.apply(this, args));
    } as Worker["postMessage"];
    new MutationObserver(() => {
      if (document.querySelector("dialog[open]")) host.came = true;
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
}
export const answerStorage = (page: Page) =>
  page.evaluate(() => (window as unknown as StorageHost).letGo());
/** Whether a window has shown since `holdStorage`. */
export const came = (page: Page) =>
  page.evaluate(() => (window as unknown as StorageHost).came);

/** Larger letters, as the system's setting makes them. */
export const enlarge = (page: Page) =>
  page.route("**/*.css", async (route) => {
    try {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        /(font-size:|font:(?:[1-9]00 )?)((?:[\d.]+px|(?:var|calc|max|min|clamp)\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)))/g,
        "$1calc($2 * 1.3)",
      );
      await route.fulfill({ response, body });
    } catch {
      // The page closed with a sheet on its way.
      await route.abort().catch(() => {});
    }
  });
