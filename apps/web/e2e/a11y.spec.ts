import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  choose,
  enableAlgorithms,
  inspectionOff,
  keyboardSolve,
  spaceStarts,
} from "./helpers";

// axe-core (MPL-2.0), injected as its own script: every screen, both built-in themes.
// Evaluated, not added as a <script>: the page's Content-Security-Policy refuses inline
// scripts, and the preview sends the live policy.
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

type Violation = {
  id: string;
  help: string;
  nodes: { target: string[]; failureSummary?: string }[];
};

async function audit(page: Page): Promise<string[]> {
  await page.evaluate(axeSource);
  // Let fades and the landing finish: contrast is read from what rests on screen.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((animation) => animation.playState !== "running"),
  );
  const violations = await page.evaluate(async () => {
    const axe = (
      window as unknown as {
        axe: {
          run(
            context: unknown,
            options: unknown,
          ): Promise<{ violations: Violation[] }>;
        };
      }
    ).axe;
    const result = await axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      },
    });
    return result.violations;
  });
  return violations.flatMap((v) =>
    v.nodes.map(
      (n) => `${v.id}: ${n.target.join(" ")} (${n.failureSummary ?? v.help})`,
    ),
  );
}

const ready = (page: Page) =>
  page
    .locator('[data-part="scramble"] [data-move]')
    .first()
    .waitFor({ timeout: 15_000 });

type Screen = { name: string; open(page: Page): Promise<void> };

const screens: Screen[] = [
  {
    name: "empty timer",
    open: async (page) => {
      await page.goto("/?state=empty&lang=en&theme=THEME");
      await ready(page);
    },
  },
  {
    name: "timer with solves",
    open: async (page) => {
      await page.goto("/?state=session&lang=en&theme=THEME");
      await ready(page);
    },
  },
  {
    name: "a past solve on show",
    open: async (page) => {
      await page.goto("/?state=session&lang=en&theme=THEME");
      await ready(page);
      await page.keyboard.press("ArrowUp");
      await expect(page.locator("main[data-shown-no]")).toBeVisible();
    },
  },
  {
    name: "a penalty to clear",
    open: async (page) => {
      await page.goto("/?state=stopped-plus2&lang=en&theme=THEME");
      await ready(page);
      await expect(page.locator('[data-action="penalty-ok"]')).toBeVisible();
    },
  },
  {
    name: "session switch",
    open: async (page) => {
      await page.goto("/?state=session&lang=en&theme=THEME");
      await ready(page);
      await page.keyboard.press("s");
      await expect(page.locator('dialog[data-part="switch"]')).toBeVisible();
    },
  },
  {
    name: "keys",
    open: async (page) => {
      await page.goto("/?state=session&lang=en&theme=THEME");
      await ready(page);
      await page.keyboard.press("Shift+Slash");
      await expect(page.locator('[data-part="keys-help"]')).toBeVisible();
    },
  },
  {
    name: "settings",
    open: async (page) => {
      await page.goto("/?state=settings&lang=en&theme=THEME#/settings");
      await expect(page.locator("h1")).toBeVisible();
    },
  },
  {
    name: "progress",
    open: async (page) => {
      await page.goto(
        "/?state=progress&lang=en&theme=THEME&now=2026-11-22T12:00#/progress",
      );
      await expect(
        page.locator('[data-part="progress-average"]'),
      ).toBeVisible();
    },
  },
  {
    name: "algorithms, learn",
    open: async (page) => {
      await page.goto(
        "/?state=train-case&lang=en&theme=THEME&now=2026-11-22T12:00#/train/pll/learn",
      );
      await expect(
        page.locator('[data-part="train-case-list"] li').first(),
      ).toBeVisible();
    },
  },
  {
    name: "algorithms, a ZBLL shape",
    open: async (page) => {
      await page.goto(
        "/?state=session&algorithms=1&lang=en&theme=THEME#/train/zbll/learn/pi",
      );
      await expect(
        page.locator('[data-part="train-case-list"] li').first(),
      ).toBeVisible();
    },
  },
  {
    name: "practice, a case of a set in groups",
    open: async (page) => {
      await page.goto(
        "/?state=session&algorithms=1&lang=en&theme=THEME#/train/vls/learn/ub-ul/c/vls-0110-1020",
      );
      await expect(
        page.locator('[data-action="train-alg"]').first(),
      ).toBeVisible();
    },
  },
  {
    name: "algorithms, an OLLCP group",
    open: async (page) => {
      await page.goto(
        "/?state=train-ollcp-group&lang=en&theme=THEME&now=2026-11-22T12:00#/train/ollcp/learn/2",
      );
      await expect(
        page.locator('[data-part="train-case-list"] li').first(),
      ).toBeVisible();
    },
  },
  {
    name: "algorithms, drill",
    open: async (page) => {
      await page.goto(
        "/?state=train-drill&lang=en&theme=THEME&now=2026-11-22T12:00&test-turn=0#/trainers/pll/practice/cube",
      );
      await expect(
        page.locator('[data-part="train-picture"] svg'),
      ).toBeVisible();
    },
  },
];

// The keyboard and axe are the same code in every engine: Chromium runs them.
test.skip(
  ({ browserName }) => browserName !== "chromium",
  "one engine is enough",
);

// Russian words are longer: they move and wrap controls, so each screen is read in both.
for (const lang of ["en", "ru"] as const)
  for (const theme of ["dark", "light"] as const)
    test(`every screen passes axe in the ${theme} theme, ${lang}`, async ({
      page,
    }) => {
      // Each screen loads and runs a full axe scan in the same test.
      test.setTimeout(90_000);
      const goto = page.goto.bind(page);
      page.goto = (url, options) =>
        goto(
          url.replace("THEME", theme).replace("lang=en", `lang=${lang}`),
          options,
        );
      for (const screen of screens) {
        await screen.open(page);
        expect(await audit(page), screen.name).toEqual([]);
      }
    });

/** The focused element, and whether a ring or outline is drawn for it. */
const focusState = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return { tag: "body", ring: false };
    const style = getComputedStyle(el);
    const drawn = (s: CSSStyleDeclaration) =>
      s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
    // A ring may be drawn round the glyph's own target (the scramble's chevrons).
    const ring =
      drawn(style) ||
      drawn(getComputedStyle(el, "::before")) ||
      style.boxShadow !== "none";
    const box = el.getBoundingClientRect();
    return {
      tag: `${el.tagName.toLowerCase()}[${el.getAttribute("data-action") ?? el.getAttribute("data-part") ?? el.textContent?.trim().slice(0, 20)}]`,
      ring,
      // A zero-width box may draw its glyph beside it (the scramble's ›).
      visible: box.height > 0,
    };
  });

test("Tab walks the timer's controls with a visible ring on each", async ({
  page,
}) => {
  await page.goto("/?state=session&lang=en&theme=dark");
  await ready(page);
  const seen: string[] = [];
  for (let i = 0; i < 300; i++) {
    await page.keyboard.press("Tab");
    const state = await focusState(page);
    if (state.tag === "body") continue;
    // The places come first, then the timer's own: all round, back to the first of them.
    if (state.tag === seen[0]) break;
    seen.push(state.tag);
    expect(state, state.tag).toMatchObject({ ring: true, visible: true });
  }
  // The file is one stop: its lines are walked with arrows.
  expect(seen.filter((tag) => tag.includes("solve-show"))).toHaveLength(1);
  // The status line's links and the session are among them.
  expect(seen.join(" ")).toContain("session-switch");
  expect(seen.join(" ")).toContain("progress");
  expect(seen.join(" ")).toContain("settings");
});

test("inside the file the arrows walk the lines and Enter opens the line's solve", async ({
  page,
}) => {
  await page.goto("/?state=session&lang=en&theme=dark");
  await ready(page);
  const rows = page.locator('[data-part="solves"] [data-solve-id]');
  const time = (n: number) => rows.nth(n).locator('[data-action="solve-show"]');
  const win = page.locator('dialog[data-part="solve-window"]');
  // The stop is the line on show: the newest while nothing is scrubbed.
  for (let i = 0; i < 300; i++) {
    await page.keyboard.press("Tab");
    if ((await focusState(page)).tag.includes("solve-show")) break;
  }
  await expect(time(0)).toBeFocused();
  expect(await focusState(page)).toMatchObject({ ring: true, visible: true });
  // Up shows the line before, and the keyboard goes with it.
  await page.keyboard.press("ArrowUp");
  await expect(rows.nth(1)).toHaveAttribute("data-shown", "true");
  await expect(time(1)).toBeFocused();
  // Enter opens that line's solve in its window; the keys stay inside it, and Escape
  // gives the focus back to the line.
  await page.keyboard.press("Enter");
  await expect(win).toBeVisible();
  await expect(win.locator('[data-part="solve-window-no"]')).toHaveText(
    (await rows.nth(1).locator('[data-part="solve-no"]').textContent()) ?? "",
  );
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    const state = await focusState(page);
    // Past the last control the browser's own bar takes a turn; the page behind never does.
    if (state.tag === "body") continue;
    // The comment's field shows its focus as a caret and a line under it.
    if (!state.tag.startsWith("textarea"))
      expect(state, state.tag).toMatchObject({ ring: true, visible: true });
    expect(
      await page.evaluate(
        () => !!document.activeElement?.closest('[data-part="solve-window"]'),
      ),
    ).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  await expect(time(1)).toBeFocused();
  await expect(rows.nth(1)).toHaveAttribute("data-shown", "true");
  // Tab leaves the file at once, past every other line.
  await time(1).focus();
  await page.keyboard.press("Tab");
  const next = (await focusState(page)).tag;
  expect(next).not.toContain("solve-show");
  // Shift+Tab comes back to the same line.
  await page.keyboard.press("Shift+Tab");
  await expect(time(1)).toBeFocused();
});

test("Escape closes each sheet and gives focus back to what opened it", async ({
  page,
}) => {
  await page.goto("/?state=session&lang=en&theme=dark");
  await ready(page);
  for (const [opener, sheet] of [
    ['[data-action="session-switch"]', 'dialog[data-part="switch"]'],
    ['[data-part="stats-now"] button', '[data-part="stat-picker"]'],
  ] as const) {
    const control = page.locator(opener).first();
    await control.focus();
    // A slot's Enter opens its average; Shift+Enter, its list of statistics.
    await page.keyboard.press(
      opener.includes("stats-now") ? "Shift+Enter" : "Enter",
    );
    await expect(page.locator(sheet)).toBeVisible();
    // Focus is inside the sheet while it is open.
    expect(
      await page.evaluate(
        (s) => document.querySelector(s)?.contains(document.activeElement),
        sheet,
      ),
      sheet,
    ).toBe(true);
    // The key list covers the page: Tab stays in it, never on the controls under it.
    if (sheet.includes("keys-help"))
      for (const key of ["Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab"]) {
        await page.keyboard.press(key);
        expect(
          await page.evaluate(
            (s) => document.querySelector(s)?.contains(document.activeElement),
            sheet,
          ),
          key,
        ).toBe(true);
      }
    await page.keyboard.press("Escape");
    await expect(page.locator(sheet)).toHaveCount(0);
    await expect(control).toBeFocused();
  }
});

test("a finished solve and a penalty are heard once each, the running time never", async ({
  page,
}) => {
  await page.goto("/?state=session&lang=en&theme=dark");
  await ready(page);
  const time = page.locator('[data-part="time"]');
  const said = page.locator('[data-part="time-said"]');
  await expect(time).toHaveAttribute("aria-live", "off");
  await expect(said).toHaveAttribute("aria-live", "polite");
  await expect(said).toHaveText("");
  // Inspection off, so one hold and release starts the clock.
  await inspectionOff(page);
  await page.keyboard.down("Space");
  await expect(page.locator("[data-timer-surface]")).toHaveAttribute(
    "data-phase",
    "ready",
  );
  await page.keyboard.up("Space");
  await expect(page.locator("[data-timer-surface]")).toHaveAttribute(
    "data-phase",
    "running",
  );
  await page.waitForTimeout(1200);
  await expect(said).toHaveText("");
  await page.keyboard.press("Space");
  // A second and a bit beats the session's best: the hue on screen is said in words.
  await expect(said).toHaveText(/^\d+\.\d\d, session best$/);
  const result = (await said.textContent())?.split(",")[0];
  // Keys rest for 200 ms after a stop, so a bounce cannot act.
  await page.waitForTimeout(250);
  await page.keyboard.press("2");
  await expect(said).toHaveText(/, \+2$/);
  await page.keyboard.press("d");
  await expect(said).toHaveText(`DNF, ${result}`);
  // A4: a delete is said, and the deleted time is not left in the line.
  await page.keyboard.press("Backspace");
  await expect(said).toHaveText("Deleted.");
});

test("a past solve, undo and a mistake are heard as they come", async ({
  page,
}) => {
  await page.goto("/?state=session&lang=en&theme=dark");
  await ready(page);
  const said = page.locator('[data-part="time-said"]');
  const status = page.locator('p[data-heard][role="status"]');
  await page.keyboard.press("ArrowUp");
  await expect(said).toHaveText(/^(DNF|\d+\.\d\d).*, solve \d+$/);
  await page.keyboard.press("ArrowDown");
  await expect(said).toHaveText(/^\d+\.\d\d[^s]*$/);
  await page.keyboard.press("1");
  await expect(status).toHaveText("Mistake: Cross");
  await page.keyboard.press("0");
  await expect(status).toHaveText("No mistake");
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(status).toHaveText("Undone.");
});

test("a session gone to with [ or ] is heard by its name", async ({ page }) => {
  await page.goto("/?lang=en");
  await keyboardSolve(page);
  // No key counts for 700 ms after a stop.
  await page.waitForTimeout(800);
  await page.keyboard.press("KeyM");
  const query = page.locator('[data-part="switch-query"]');
  await query.fill("Second");
  await query.press("Enter");
  await expect(page.locator('[data-part="switch"]')).toHaveCount(0);
  await expect(page.locator('[data-part="solve-time"]')).toHaveCount(0);
  await page.keyboard.press("BracketRight");
  await expect(page.locator('[data-action="session-switch"]')).toContainText(
    "Second",
  );
  // Also while the line that says where the solve went still stands.
  await expect(page.locator('p[data-heard][role="status"]')).toHaveText(
    "Second",
  );
});

test("A4: the first solve of an empty session is heard", async ({ page }) => {
  await page.goto("/?lang=en");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  const said = page.locator('[data-part="time-said"]');
  await inspectionOff(page);
  await page.locator("main").focus();
  await page.keyboard.down("Space");
  await expect(page.locator("[data-timer-surface]")).toHaveAttribute(
    "data-phase",
    "ready",
  );
  await page.keyboard.up("Space");
  await page.waitForTimeout(300);
  await page.keyboard.press("Space");
  await expect(said).toHaveText(/^\d+\.\d\d/);
});

/**
 * Notes every animation the page has in any frame, from its first one on: looked at only
 * now and then, one that began a moment after the look was never seen. What may run with
 * reduced motion is a single short fade in a move's place (a window, the sessions, the
 * large picture; DESIGN.md section 15), opacity alone and over within 180 ms.
 */
async function watchMotion(page: Page) {
  await page.addInitScript(() => {
    const host = window as unknown as { moved: Set<string>; frames: number };
    host.moved = new Set();
    host.frames = 0;
    const own = ["offset", "computedOffset", "easing", "composite"];
    const note = (a: Animation) => {
      // A drawing held still at its telling moment.
      if (a.playState === "paused") return;
      const timing = a.effect?.getComputedTiming();
      // From its start to its end, every repeat of it counted: endless is Infinity.
      const lasts = Number(timing?.endTime ?? 0);
      if (lasts <= 1) return;
      const name =
        (a as CSSAnimation).animationName ??
        (a as CSSTransition).transitionProperty ??
        "script";
      // A wait, not a motion: the words of a slow scramble are held back, then shown.
      // So are a hold that has been long enough, a button off for longer than a moment, and
      // the word that an exercise is still on its way.
      const waits = ["scramble-wait", "train-ready", "cube-wait", "tr-late"];
      if (waits.includes(name)) return;
      const fades =
        name === "script" &&
        a.effect instanceof KeyframeEffect &&
        a.effect
          .getKeyframes()
          .every((frame) =>
            Object.keys(frame).every((key) =>
              [...own, "opacity", "pointerEvents"].includes(key),
            ),
          );
      if (fades && lasts <= 180) return;
      const { target, pseudoElement } = (a.effect ?? {}) as KeyframeEffect;
      const on =
        (target as HTMLElement | null)?.dataset?.part ?? target?.nodeName;
      host.moved.add(`${name} ${lasts} on ${on}${pseudoElement ?? ""}`);
    };
    const look = () => {
      host.frames++;
      for (const animation of document.getAnimations()) note(animation);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
    // One made and gone between two frames.
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...how) {
      const made = animate.apply(this, how);
      note(made);
      return made;
    };
  });
  /** What has moved so far, once the page has drawn what was just asked of it. */
  return () =>
    page.evaluate(async () => {
      const host = window as unknown as { moved: Set<string>; frames: number };
      const until = host.frames + 3;
      while (host.frames < until)
        await new Promise((done) => requestAnimationFrame(done));
      return [...host.moved];
    });
}

test("with reduced motion nothing moves, and only a short fade outlasts a frame", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const moved = await watchMotion(page);
  await page.goto("/?state=session&lang=en&theme=dark");
  await ready(page);
  await inspectionOff(page);
  await page.keyboard.down("Space");
  await expect(page.locator("[data-timer-surface]")).toHaveAttribute(
    "data-phase",
    "ready",
  );
  await page.keyboard.up("Space");
  await page.waitForTimeout(300);
  await page.keyboard.press("Space");
  // Keys rest for 200 ms after a stop: pressed sooner, the next ones opened nothing.
  await page.waitForTimeout(250);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("s");
  const sessions = page.locator('dialog[data-part="switch"]');
  await expect(sessions).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sessions).toHaveCount(0);
  const picture = page.locator('[data-part="picture-zoom"]');
  await page.keyboard.press("f");
  await expect(picture).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picture).toHaveCount(0);
  expect(await moved()).toEqual([]);
  await page.goto(
    "/?state=progress&lang=en&theme=dark&now=2026-11-22T12:00#/progress",
  );
  await expect(page.locator('[data-part="progress-average"]')).toBeVisible();
  expect(await moved()).toEqual([]);
  await page.goto(
    "/?state=train-drill&lang=en&theme=dark&now=2026-11-22T12:00&test-turn=0#/trainers/pll/practice/cube",
  );
  await expect(page.locator('[data-part="train-picture"] svg')).toBeVisible();
  await page.keyboard.down("Space");
  await expect(
    page.locator('[data-part="train-drill"][data-phase="holding"]'),
  ).toBeVisible();
  // The time fills when the hold has been long enough and no sooner, motion or none.
  expect(
    await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => (a as CSSAnimation).animationName === "train-ready")
        .map((a) => a.effect?.getComputedTiming().delay),
    ),
  ).toEqual([300]);
  await page.waitForTimeout(400);
  await page.keyboard.up("Space");
  await page.waitForTimeout(200);
  await page.keyboard.press("Space");
  await expect(page.locator('[data-part="train-result"]')).toBeVisible();
  expect(await moved()).toEqual([]);
});

/** How each drawing's own motion is held: its state, and whether past its first frame. */
const poses = (page: Page, part: string) =>
  page.evaluate((name) => {
    const drawing = `[data-part="${name}"]`;
    const all = document
      .getAnimations()
      .filter(({ effect }) =>
        (effect as KeyframeEffect).target?.closest(drawing),
      )
      .map((a) =>
        [a.playState, a.effect?.getComputedTiming().progress !== 0].join(),
      );
    return [...new Set(all)];
  }, part);

test("with reduced motion the tour's drawings stand still at a telling moment", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?state=session&lang=en&theme=dark#/tour");
  await expect(page.locator('[data-part="tour-picture"]')).toBeVisible();
  expect(await poses(page, "tour-picture")).toEqual(["paused,true"]);
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("with reduced motion the gestures' drawings stand still at a telling moment", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(
      "/?state=settings&algorithms=1&lang=en&theme=dark#/settings/timer",
    );
    await page.locator('[data-action="settings-gestures"]').click();
    await expect(page.locator('dialog[data-part="welcome"]')).toBeVisible();
    expect(await poses(page, "welcome")).toEqual(["paused,true"]);
  });
});

test("the watch for motion sees an endless fade, one that came and went, and a move in a style", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const moved = await watchMotion(page);
  await page.goto("/?state=session&lang=en&theme=dark");
  await ready(page);
  const make = (kind: string) =>
    page.evaluate((how) => {
      const at = document.createElement("i");
      at.dataset.part = how;
      document.body.append(at);
      const fade = [{ opacity: 0 }, { opacity: 1 }];
      if (how === "short") at.animate(fade, 150);
      if (how === "endless")
        at.animate(fade, {
          duration: 100,
          iterations: Number.POSITIVE_INFINITY,
        });
      if (how === "gone") at.animate([{ translate: "9px" }], 50).cancel();
      if (how === "styled") {
        const style = new CSSStyleSheet();
        style.replaceSync(
          "@keyframes nudge { from { translate: 9px } } html [data-part=styled] { display: block; animation: nudge 60ms !important }",
        );
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, style];
      }
    }, kind);
  await make("short");
  expect(await moved()).toEqual([]);
  await make("endless");
  expect(await moved()).toEqual(["script Infinity on endless"]);
  await make("gone");
  expect(await moved()).toContain("script 50 on gone");
  await make("styled");
  expect(await moved()).toContain("nudge 60 on styled");
});

test("Escape leaves Progress, Settings and Practice and the timer takes the keyboard back", async ({
  page,
}) => {
  await page.goto("/?state=session&lang=en&theme=dark&algorithms=1");
  await ready(page);
  for (const [link, heading] of [
    ["progress", "Progress"],
    ["settings", "Settings"],
    ["trainers", "Practice"],
  ] as const) {
    await page.locator(`[data-action="${link}"]`).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("h1")).toHaveText(heading);
    // The keyboard is on the new screen, not left on the page's body.
    await page.keyboard.press("Tab");
    expect((await focusState(page)).tag, heading).not.toBe("body");
    await page.keyboard.press("Escape");
    await ready(page);
    // On the timer itself, so Space times the next solve at once.
    await expect(page.locator("[data-timer-surface]")).toBeFocused();
  }
});

test("a case opened from the keyboard closes on Escape onto its tile", async ({
  page,
}) => {
  await enableAlgorithms(page);
  await page.goto("/#/train/pll/learn");
  // The list is drawn again once the stored cases arrive: wait for them.
  await expect(page.locator('[data-part="train-case-list"] li')).toHaveCount(
    21,
  );
  const tile = page
    .locator('[data-part="train-case-list"] li button[aria-label^="T,"]')
    .first();
  await tile.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-part="train-case"] h2')).toContainText("T");
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-part="train-case"]')).toHaveCount(0);
  await expect(tile).toBeFocused();
  // Narrow, the case takes the list's place and the tile goes with it: the keyboard
  // goes into the case, and comes back to the tile.
  await page.setViewportSize({ width: 800, height: 900 });
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-part="train-case"] h2')).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tile).toBeFocused();
  // A second Escape goes back to where the list was opened from: the timer.
  await page.keyboard.press("Escape");
  await expect(page.locator('main[data-part="train"]')).toHaveCount(0);
  await expect(page.locator("main[data-phase]")).toBeVisible();
});

test("the page title follows the screen and language", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("cubehaus");
  // Practice is always there.
  await expect(page.locator('[data-action="train"]')).toHaveCount(0);
  await expect(page.locator('[data-action="trainers"]')).toHaveCount(1);
  await page.locator('[data-action="progress"]').click();
  await expect(page).toHaveTitle("Progress · cubehaus");
  await page.evaluate(() => {
    location.hash = "#/train/pll/learn";
  });
  await expect(page).toHaveTitle("Practice · cubehaus");
  await page.evaluate(() => {
    location.hash = "#/settings/look";
  });
  await expect(page).toHaveTitle("Settings · cubehaus");
  await choose(page.locator("#setting-language"), "ru");
  await expect(page).toHaveTitle("Настройки · cubehaus");
  await page.evaluate(() => {
    location.hash = "#/progress";
  });
  await expect(page).toHaveTitle("Прогресс · cubehaus");
  await page.evaluate(() => {
    location.hash = "#/train/pll/learn";
  });
  await expect(page).toHaveTitle("Тренировка · cubehaus");
  await page.evaluate(() => {
    location.hash = "#/";
  });
  await expect(page).toHaveTitle("cubehaus");
});

test("the line on show and the picked lines say so to a screen reader", async ({
  page,
}) => {
  await page.goto("/?state=session&lang=en&theme=dark");
  await ready(page);
  const lines = page.locator('[data-part="solves"] [data-solve-id]');
  const time = (n: number) =>
    lines.nth(n).locator('[data-action="solve-show"]');
  // The newest is on show: it is the current line, and the only one.
  await expect(time(0)).toHaveAttribute("aria-current", "true");
  await expect(page.locator('[data-part="solves"] [aria-current]')).toHaveCount(
    1,
  );
  // Shift+Up picks two lines; each picked line says it is picked, in its own name.
  await page.keyboard.press("Shift+ArrowUp");
  await expect(lines.nth(1)).toHaveAttribute("data-selected", "true");
  await expect(time(1)).toHaveAttribute("aria-current", "true");
  await expect(time(0)).not.toHaveAttribute("aria-current");
  await expect(time(0)).toHaveAccessibleName(/, picked$/);
  await expect(time(1)).toHaveAccessibleName(/, picked$/);
  await expect(time(2)).not.toHaveAccessibleName(/picked/);
  // Esc drops the pick, and the words with it.
  await page.keyboard.press("Escape");
  await expect(time(0)).not.toHaveAccessibleName(/picked/);
});

test("picked sessions in the grid say so to a screen reader", async ({
  page,
}) => {
  await page.goto("/?state=switch&lang=ru&theme=dark");
  const grid = page.locator('dialog[data-part="switch"]');
  // The keys are the grid's once a tile holds the focus.
  await expect(grid.locator("[data-action='switch-pick']:focus")).toHaveCount(
    1,
  );
  const picked = grid.locator("[data-picked] [data-action='switch-pick']");
  await expect(picked).toHaveCount(0);
  // Shift with an arrow picks from the selected tile: the first two sessions.
  await grid
    .locator("li[data-tile='session'] [data-action='switch-pick']")
    .first()
    .focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(picked).toHaveCount(2);
  for (const tile of await picked.all())
    await expect(tile).toHaveAccessibleName(/, выбрано$/);
  await expect(
    grid
      .locator(
        "li[data-tile='session']:not([data-picked]) [data-action='switch-pick']",
      )
      .first(),
  ).not.toHaveAccessibleName(/выбрано/);
});

// Found by the sweep (2026-12-04): an average opened from a solve's window goes back to
// that window on Escape, and a second Escape pressed while it went (within 170 ms) was
// lost, so the solve's window stood open again over the timer.
test("two quick Escapes out of an average opened from a solve close both", async ({
  page,
}) => {
  await page.goto("/?state=session&lang=en&theme=dark");
  await ready(page);
  const line = page.locator('[data-action="solve-show"]').nth(2);
  await line.focus();
  await page.keyboard.press("Enter");
  const solve = page.locator('dialog[data-part="solve-window"]');
  const average = page.locator('dialog[data-part="average-window"]');
  await expect(solve).toBeVisible();
  await page.locator('[data-action="solve-average"]').first().focus();
  await page.keyboard.press("Enter");
  await expect(average).toBeVisible();
  // One Escape: back to the solve, as DESIGN.md section 8 has it.
  await page.keyboard.press("Escape");
  await expect(solve).toBeVisible();
  await expect(average).toHaveCount(0);
  // Into the average again; this time two Escapes at once leave both.
  await page.locator('[data-action="solve-average"]').first().focus();
  await page.keyboard.press("Enter");
  await expect(average).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(average).toHaveCount(0);
  await expect(solve).toHaveCount(0);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  // And the keys are the timer's again: Space starts the next attempt.
  expect(await spaceStarts(page)).toBeNull();
});

// High contrast (Windows): the system's colours take the place of the page's. The plate
// behind the chosen word is the system's highlight; the word on it has to be its text.
test("under forced colours the chosen tab is read on the highlight", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/?state=session&lang=en#/settings/timer");
  const system = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"));
    const read = (colour: string) => {
      probe.style.cssText = `forced-color-adjust: none; color: ${colour}`;
      return getComputedStyle(probe).color;
    };
    const colours = {
      ground: read("Highlight"),
      word: read("HighlightText"),
      rest: read("CanvasText"),
    };
    probe.remove();
    return colours;
  });
  expect(system.word).not.toBe(system.rest);
  const rows = page.locator(
    '[data-look="segmented"]:visible > [data-part="plate-list"][data-placed]:not([data-none])',
  );
  await expect(rows.first()).toBeVisible();
  for (const row of await rows.all()) {
    await expect(row.locator("> [data-on]")).toHaveCSS("color", system.word);
    await expect(row.locator('> [data-part="plate-ground"]')).toHaveCSS(
      "background-color",
      system.ground,
    );
  }
  await expect(
    rows.first().locator('> [data-part="plate-option"]:not([data-on])').first(),
  ).not.toHaveCSS("color", system.word);
});

test("under forced colours OK stands on its highlight while the keyboard is on it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/?state=session&lang=en");
  await ready(page);
  const ok = page.locator('[data-action="penalty-ok"][data-on]');
  const ground = page.locator(
    '[data-part="penalty"] [data-part="plate-ground"]',
  );
  await expect(ground).toHaveCSS("opacity", "0");
  // Reached with the keyboard, as only that shows it.
  await page.keyboard.press("Tab");
  await ok.focus();
  await expect(ok).toHaveCSS("opacity", "1");
  await expect(ground).toHaveCSS("opacity", "1");
  await expect(ground).toHaveCSS("visibility", "visible");
});
