import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { choose } from "./helpers";

// No control is drawn with a line under it (owner, 2026-12-06 and 2026-12-07; DESIGN.md
// section 17b): no field is a bottom line, no link or button is underlined, no selected
// tab is marked by a line, at rest, under the pointer, with the keyboard in it or pressed.
// Every screen with a field is opened; on each, every field, link and button (and the
// element round a field, where an underline used to hang) is read at rest and with the
// keyboard in it. The states a page cannot be put in one by one (hover, active) are read
// from the rules themselves: no rule for such a state may draw a line under anything.

const at = (state: string, hash = "", extra = "") =>
  `/?state=${state}&lang=en&theme=dark&now=2026-11-22T12:00${extra}${hash}`;
let seed = 0;
const trainer = (id: string) =>
  at("train-learn", `#/trainers/${id}/practice`, `&test-seed=${++seed}`);
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`).first();

type Screen = { name: string; open(page: Page): Promise<void> };

const screens: Screen[] = [
  {
    name: "the timer",
    open: async (page) => {
      await page.goto(at("session"));
      await expect(page.locator("main[data-phase]")).toBeVisible();
    },
  },
  {
    name: "typed times",
    open: async (page) => {
      await page.goto(at("entry"));
      await expect(part(page, "entry-input")).toBeVisible();
    },
  },
  {
    name: "Multi-Blind's entry",
    open: async (page) => {
      await page.goto(at("mbld"));
      await expect(part(page, "cubes-solved")).toBeVisible();
    },
  },
  {
    name: "a comment being written",
    open: async (page) => {
      await page.goto(at("comment"));
      await expect(part(page, "time-comment-input")).toBeVisible();
    },
  },
  {
    name: "a solve's window",
    open: async (page) => {
      await page.goto(at("solve-window"));
      await expect(part(page, "solve-window-comment")).toBeVisible();
    },
  },
  {
    name: "your own scramble",
    open: async (page) => {
      await page.goto(at("own"));
      await expect(part(page, "own-scramble-field")).toBeVisible();
    },
  },
  {
    name: "the reconstruction editor",
    open: async (page) => {
      await page.goto(at("recon-partial"));
      await expect(part(page, "recon-field")).toBeVisible();
    },
  },
  {
    name: "the command palette",
    open: async (page) => {
      await page.goto(at("palette"));
      await expect(part(page, "palette-query")).toBeVisible();
    },
  },
  {
    name: "the move sheet",
    open: async (page) => {
      await page.goto(at("move"));
      await expect(part(page, "switch-query")).toBeVisible();
    },
  },
  {
    name: "the session grid",
    open: async (page) => {
      await page.goto(at("switch"));
      await expect(part(page, "switch")).toBeVisible();
    },
  },
  ...(["timer", "look", "look/shown", "keys", "data", "account"] as const).map(
    (section): Screen => ({
      name: `settings, ${section}`,
      open: async (page) => {
        await page.goto(at("session", `#/settings/${section}`));
        await expect(page.locator("h1").first()).toBeVisible();
        // Splits on: each split's name is a field.
        if (section === "timer")
          await choose(
            page.locator('[data-setting="splits"] [data-part="choice"]'),
            "custom",
          );
      },
    }),
  ),
  {
    name: "a shortcut being recorded",
    open: async (page) => {
      await page.goto(at("keymap", "#/settings/keys"));
      await page.locator('[data-action="binding-change"]').first().click();
      await expect(page.locator("[data-binding][data-capturing]")).toHaveCount(
        1,
      );
    },
  },
  {
    name: "the timer's capture",
    open: async (page) => {
      await page.goto(at("settings", "#/capture"));
      await expect(part(page, "hardware-capture")).toBeVisible();
    },
  },
  {
    name: "today, adding a goal",
    open: async (page) => {
      await page.goto(
        `/?state=goals-mid&lang=en&theme=dark&now=2026-12-08T18:00#/today`,
      );
      await page.locator('[data-action="today-edit"]').click();
      await expect(part(page, "goal-typed")).toBeVisible();
    },
  },
  {
    name: "the gear guide",
    open: async (page) => {
      await page.goto(at("gear-gan16", "#/gear/pros"));
      await expect(part(page, "gear-steps")).toBeVisible();
    },
  },
  {
    name: "a cube being chosen",
    open: async (page) => {
      await page.goto(at("gear-gan16", "#/gear/mine"));
      await page.locator('[data-action="gear-cube"]').click();
      await expect(part(page, "case-search")).toBeVisible();
    },
  },
  {
    name: "progress with a target",
    open: async (page) => {
      await page.goto(at("progress-target", "#/progress"));
      await expect(part(page, "progress-target")).toBeVisible();
    },
  },
  {
    name: "progress, patterns",
    open: async (page) => {
      await page.goto(at("progress-coach", "#/progress"));
      await expect(part(page, "progress-coach")).toBeVisible();
    },
  },
  {
    name: "the drill's case sheet",
    open: async (page) => {
      await page.goto(at("session"));
      await expect(page.locator("main[data-phase]")).toBeVisible();
      await expect(part(page, "scramble")).toHaveAttribute(
        "data-ready",
        "true",
        { timeout: 15_000 },
      );
      await page.keyboard.press("KeyL");
      await page
        .locator(
          'dialog[data-part="training"] input[type="radio"][value="oll"]',
        )
        .check();
      await expect(part(page, "training-query")).toBeVisible();
    },
  },
  {
    name: "the xcross trainer's moves",
    open: async (page) => {
      await page.goto(trainer("xcross"));
      await page.locator('[data-action="tr-primary"]').click();
      await page.locator('[data-action="tr-enter"]').click();
      await expect(part(page, "tr-field")).toBeVisible();
    },
  },
  {
    name: "the profile",
    open: async (page) => {
      await page.goto(at("long", "#/profile"));
      await expect(part(page, "profile-view")).toBeVisible();
    },
  },
  {
    name: "people",
    open: async (page) => {
      await page.goto(at("long", "#/people"));
      await expect(page.locator('[data-view="people"]')).toBeVisible();
    },
  },
  {
    name: "the privacy page",
    open: async (page) => {
      await page.goto("/privacy.html");
      await expect(page.locator("h1")).toBeVisible();
    },
  },
];

/** Finite animations and transitions (a ring or a fill coming in) at their end. */
const settled = (page: Page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    ),
  );

/** Every visible control (and a field's wrapper) drawn with a line under it, now. */
const underlined = (page: Page, phase: string) =>
  page.evaluate((phase) => {
    const found: string[] = [];
    const name = (el: Element) =>
      `${el.tagName.toLowerCase()}${["data-part", "data-action", "data-look"]
        .map((a) => (el.getAttribute(a) ? `[${a}=${el.getAttribute(a)}]` : ""))
        .join("")}`;
    const seen = (c: string) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return c !== "transparent";
      const parts = (m[1] ?? "").split(/[ ,/]+/).filter(Boolean);
      return parts.length < 4 || parseFloat(parts[3] ?? "1") > 0;
    };
    const lineUnder = (el: Element): string | null => {
      const s = getComputedStyle(el);
      if (s.textDecorationLine.includes("underline")) return "underline";
      const bottom =
        parseFloat(s.borderBottomWidth) > 0 &&
        s.borderBottomStyle !== "none" &&
        seen(s.borderBottomColor);
      const top =
        parseFloat(s.borderTopWidth) > 0 &&
        s.borderTopStyle !== "none" &&
        seen(s.borderTopColor);
      if (bottom && !top) return "bottom border";
      // A shadow drawn as a line: inset and lifted, or dropped with no blur or spread.
      for (const shadow of s.boxShadow.split(/,(?![^(]*\))/)) {
        if (shadow.trim() === "none") continue;
        const colour = shadow.match(/rgba?\([^)]+\)/)?.[0] ?? "";
        const [x = 0, y = 0, blur = 0, spread = 0] = (
          shadow.replace(colour, "").match(/-?[\d.]+px/g) ?? []
        ).map(parseFloat);
        if (!seen(colour) || x !== 0 || blur !== 0) continue;
        if (shadow.includes("inset") ? y < 0 : y > 0 && spread === 0)
          return "shadow line";
      }
      return null;
    };
    const visible = (el: Element) => {
      const box = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return (
        box.width > 2 &&
        box.height > 2 &&
        s.visibility !== "hidden" &&
        s.opacity !== "0"
      );
    };
    const fields = [
      ...document.querySelectorAll<HTMLElement>(
        "input:not([type=hidden], [type=checkbox], [type=radio], [type=range], [type=color], [type=file]), textarea",
      ),
    ];
    const controls = new Set<Element>(
      document.querySelectorAll(
        "input:not([type=hidden], [type=checkbox], [type=radio], [type=range], [type=color], [type=file]), textarea, select, a, button, [role=tab], [data-look=field]",
      ),
    );
    // The element round a field, and the one round that: where a line hung for the field.
    for (const field of fields) {
      let up = field.parentElement;
      for (let i = 0; i < 2 && up && up !== document.body; i++) {
        controls.add(up);
        up = up.parentElement;
      }
    }
    // Words inside a control: a line under them is the control's own.
    for (const control of [...controls])
      if (control.matches("a, button, [role=tab]"))
        for (const inner of control.querySelectorAll("*")) controls.add(inner);
    const focused = document.activeElement;
    const fieldNow =
      focused?.matches("input, textarea") && focused !== document.body;
    if (fieldNow)
      for (let el: Element | null = focused, i = 0; el && i < 3; i++) {
        controls.add(el);
        el = el.parentElement;
      }
    for (const el of controls)
      if (visible(el)) {
        const why = lineUnder(el);
        if (why) found.push(`${phase}: ${name(el)} ${why}`);
      }
    return found;
  }, phase);

/**
 * Every rule for a state that cannot be set from a script (hover, active, focus) that
 * draws a line under its element: an underline, a bottom border with a width, or a shadow
 * set as a line. A rule that only recolours a line is left to the computed check.
 */
const stateRules = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const lineValue = (v: string) =>
      v.trim() !== "" &&
      !/^(0|0px|none|hidden)\b/.test(v.trim()) &&
      !/^(initial|unset|inherit|revert)$/.test(v.trim());
    const walk = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if ("cssRules" in rule && !(rule instanceof CSSStyleRule)) {
          walk((rule as CSSGroupingRule).cssRules);
          continue;
        }
        if (!(rule instanceof CSSStyleRule)) continue;
        if (
          !/:(hover|active|focus|focus-visible|focus-within)\b/.test(
            rule.selectorText,
          )
        )
          continue;
        const s = rule.style;
        const bad =
          /underline/.test(s.textDecoration + s.textDecorationLine) ||
          lineValue(s.borderBottomWidth) ||
          lineValue(s.borderBlockEndWidth) ||
          /inset\s+0(px)?\s+-[\d.]+px\s+0|0(px)?\s+-[\d.]+px\s+0(px)?\s+[^,]*inset/.test(
            s.boxShadow,
          );
        if (bad) found.push(`${rule.selectorText} { ${s.cssText} }`);
        if (rule.cssRules?.length) walk(rule.cssRules);
      }
    };
    for (const sheet of [
      ...document.styleSheets,
      ...document.adoptedStyleSheets,
    ]) {
      try {
        walk(sheet.cssRules);
      } catch {}
    }
    return found;
  });

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "the rules are the same in every engine",
);

test("no field, link, button or tab is drawn with a line under it", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const found = new Set<string>();
  for (const size of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    for (const screen of screens) {
      await screen.open(page);
      await settled(page);
      for (const line of await underlined(page, screen.name)) found.add(line);
      // With the keyboard in each field in turn.
      const fields = page.locator(
        "input:not([type=hidden], [type=checkbox], [type=radio], [type=range], [type=color], [type=file]):visible:enabled, textarea:visible:enabled",
      );
      const count = await fields.count();
      for (let i = 0; i < count; i++) {
        await fields.nth(i).focus();
        await settled(page);
        for (const line of await underlined(page, `${screen.name}, focused`))
          found.add(line);
      }
      for (const line of await stateRules(page))
        found.add(`${screen.name}: rule ${line}`);
    }
  }
  expect([...found]).toEqual([]);
});

test("the check sees a line under a field and an underlined link", async ({
  page,
}) => {
  await page.goto(at("progress-target", "#/progress"));
  await expect(part(page, "progress-target")).toBeVisible();
  // A constructed sheet: the page's policy refuses a <style> added to it.
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      [data-action="progress-target"] { border: 0 !important; border-bottom: 1px solid currentColor !important; }
      button { text-decoration: underline !important; }
      button:hover { box-shadow: inset 0 -1px 0 currentColor; }
    `);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
  const lines = await underlined(page, "planted");
  expect(lines.join("\n")).toContain(
    "[data-action=progress-target] bottom border",
  );
  expect(lines.join("\n")).toMatch(/: button\S* underline/);
  expect((await stateRules(page)).join("\n")).toContain("button:hover");
});
