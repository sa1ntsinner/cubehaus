import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { tapNewestSolve } from "./helpers";

// The iPhone's text size (feel/type-size.ts): with the largest factor phase 1 follows,
// 1.35, forced by a test build's `?type=`, every screen that follows it still holds on a
// 320 px phone in Russian and at 390 in English: no word cut, no words over one
// another, nothing past the screen's edge, and its choices still 44 px to a finger.
// Named to end in `layout.spec.ts`, so WebKit runs it too (playwright.config.ts).
test.use({
  hasTouch: true,
  isMobile: ({ browserName }, use) => use(browserName === "chromium"),
});

const TYPE = 1.35;

type Screen = {
  name: string;
  open: (page: Page, lang: string) => Promise<void>;
};

const at = (state: string, lang: string, hash = "", extra = "") =>
  `/?state=${state}&lang=${lang}&type=${TYPE}${extra}${hash}`;

const screens: Screen[] = [
  ...[
    "timer",
    "timer/device",
    "look",
    "look/shown",
    "look/sizes",
    "data",
    "data/about",
  ].map(
    (section): Screen => ({
      name: `Settings › ${section}`,
      open: async (page, lang) => {
        await page.goto(
          at(
            section === "data" ? "settings-data" : "settings",
            lang,
            `#/settings/${section}`,
          ),
        );
        await expect(page.locator('main[data-part="settings"]')).toBeVisible();
      },
    }),
  ),
  {
    name: "a menu of choices",
    open: async (page, lang) => {
      await page.goto(at("settings", lang, "#/settings/look"));
      await page.locator("#setting-holdingTop").click();
      await expect(page.locator('[data-part="choice-list"]')).toBeVisible();
    },
  },
  {
    name: "the gestures list",
    open: async (page, lang) => {
      await page.goto(at("settings", lang, "#/settings/timer"));
      await page.locator('[data-action="settings-gestures"]').click();
      await expect(page.locator('dialog[data-part="welcome"]')).toBeVisible();
    },
  },
  {
    name: "Today",
    open: async (page, lang) => {
      await page.goto(
        at("goals-mid", lang, "#/today", "&now=2026-12-08T18:00"),
      );
      await expect(page.locator('main[data-part="today"]')).toBeVisible();
    },
  },
  {
    name: "the session switch",
    open: async (page, lang) => {
      await page.goto(at("switch", lang));
      await expect(page.locator('[data-part="switch"]')).toBeVisible();
    },
  },
  {
    name: "the solve window",
    open: async (page, lang) => {
      await page.goto(at("stat-picker", lang));
      await expect(page.locator("li[data-solve-id]").first()).toBeVisible();
      await tapNewestSolve(page);
      await expect(
        page.locator('dialog[data-part="solve-window"]'),
      ).toBeVisible();
    },
  },
  {
    name: "the average window",
    open: async (page, lang) => {
      await page.goto(at("stat-picker", lang));
      await expect(page.locator("li[data-solve-id]").first()).toBeVisible();
      await tapNewestSolve(page);
      const solve = page.locator('dialog[data-part="solve-window"]');
      await solve.locator('[data-action="solve-average"]').first().click();
      await expect(
        page.locator('dialog[data-part="average-window"]'),
      ).toBeVisible();
    },
  },
  {
    name: "the scramble choice",
    open: async (page, lang) => {
      await page.goto(at("session", lang, "#/drills"));
      await expect(page.locator('dialog[data-part="training"]')).toBeVisible();
    },
  },
  {
    name: "the drill's results",
    open: async (page, lang) => {
      await page.goto(
        at("train-mastery", lang, "#/trainers/pll/practice/cube", "&phone"),
      );
      await expect(
        page.locator('[data-part="train-picture"] svg').first(),
      ).toBeVisible();
      await page.locator('[data-action="tr-setup"]').click();
      await page.locator('[data-action="train-results"]').click();
      await expect(page.locator('[data-part="results-table"]')).toBeVisible();
    },
  },
];

/**
 * What does not hold, looked for in what is on top (the open window or menu, else the
 * page): a box whose words are cut, a word past the screen's edge outside a row that
 * scrolls, two words over one another, a choice shorter than 44 px to a finger.
 */
function problems(page: Page) {
  return page.evaluate(async () => {
    // The windows and menus come in with a short move: measured where they rest.
    // (A demonstration that loops, the gestures list's, never ends: not waited for.)
    await Promise.all(
      document
        .getAnimations()
        .filter(
          (move) => move.effect?.getComputedTiming().iterations !== Infinity,
        )
        .map(({ finished }) => finished.catch(() => {})),
    );
    const found: string[] = [];
    const top =
      document.querySelector<HTMLElement>(
        '[data-part="choice-layer"]:popover-open',
      ) ??
      [...document.querySelectorAll<HTMLElement>("dialog[open]")].at(-1) ??
      document.querySelector<HTMLElement>('main[data-look="page"]') ??
      document.body;
    const name = (el: Element) =>
      `${el.tagName.toLowerCase()}${
        el.getAttribute("data-part") ? `[${el.getAttribute("data-part")}]` : ""
      }${el.getAttribute("data-action") ? `[${el.getAttribute("data-action")}]` : ""} "${(el.textContent ?? "").trim().slice(0, 30)}"`;
    const shown = (el: Element) =>
      el.getClientRects().length > 0 &&
      // A closed list's lines (`details`) keep their boxes but are not drawn.
      el.checkVisibility({ contentVisibilityAuto: true }) &&
      !el.closest("[hidden],[inert],[aria-hidden='true'],[data-heard]") &&
      getComputedStyle(el).visibility !== "hidden";
    /** The part of a box left in sight by the boxes round it that clip (a closed list,
     *  a split preview); null when none is. */
    const inSight = (el: Element) => {
      const r = el.getBoundingClientRect();
      let left = r.left;
      let right = r.right;
      let top = r.top;
      let bottom = r.bottom;
      for (let at = el.parentElement; at; at = at.parentElement) {
        const style = getComputedStyle(at);
        if (style.overflowX === "visible" && style.overflowY === "visible")
          continue;
        const c = at.getBoundingClientRect();
        if (style.overflowX !== "visible") {
          left = Math.max(left, c.left);
          right = Math.min(right, c.right);
        }
        if (style.overflowY !== "visible") {
          top = Math.max(top, c.top);
          bottom = Math.min(bottom, c.bottom);
        }
      }
      return right - left > 1 && bottom - top > 1
        ? { left, right, top, bottom }
        : null;
    };
    const scrolls = (el: Element) => {
      for (let at = el.parentElement; at; at = at.parentElement) {
        const x = getComputedStyle(at).overflowX;
        if (x === "auto" || x === "scroll") return true;
      }
      return false;
    };
    // Boxes that hold words of their own.
    const words = [...top.querySelectorAll<HTMLElement>("*")].filter(
      (el) =>
        shown(el) &&
        inSight(el) !== null &&
        [...el.childNodes].some(
          (node) =>
            node.nodeType === Node.TEXT_NODE &&
            (node.textContent ?? "").trim() !== "",
        ),
    );
    for (const el of words) {
      const style = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (
        (style.overflowX === "hidden" || style.overflowX === "clip") &&
        el.scrollWidth > el.clientWidth + 1
      )
        found.push(`cut: ${name(el)}`);
      if ((r.right > innerWidth + 1 || r.left < -1) && !scrolls(el))
        found.push(`past the edge: ${name(el)}`);
    }
    const clipped = (el: Element) => {
      for (let at: Element | null = el; at; at = at.parentElement)
        if (getComputedStyle(at).clipPath !== "none") return true;
      return false;
    };
    const bar = (el: Element) => {
      for (let at: Element | null = el; at; at = at.parentElement) {
        const style = getComputedStyle(at);
        if (
          style.position === "sticky" &&
          (style.backgroundImage !== "none" ||
            !/, 0\)$|transparent/.test(style.backgroundColor))
        )
          return at;
      }
      return null;
    };
    // A box that scrolls sideways only where it is made to (a row of tabs); a window or
    // a page that does has been pushed wider than the screen by its words.
    for (const el of [top, ...top.querySelectorAll<HTMLElement>("*")]) {
      // A row of tabs and a segmented choice scroll by design, their ends faded.
      if (!shown(el) || el.closest('[data-tabs], [data-look="segmented"]'))
        continue;
      const x = getComputedStyle(el).overflowX;
      if (
        (x === "auto" || x === "scroll") &&
        el.scrollWidth > el.clientWidth + 1
      )
        found.push(`wider than its box: ${name(el)}`);
    }
    // Words over words: two boxes of words, neither inside the other, sharing more
    // than a sliver of the screen.
    const boxes = words.flatMap((el) => {
      const r = inSight(el);
      return r ? [{ el, r }] : [];
    });
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        if (!a || !b || a.el.contains(b.el) || b.el.contains(a.el)) continue;
        // Halves drawn into one place on purpose (a theme's preview cut in two).
        if (clipped(a.el) || clipped(b.el)) continue;
        // A bar held at the edge of what scrolls, on its own ground: what passes under it
        // is covered, not written over.
        if (bar(a.el) !== bar(b.el)) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > 2 && h > 2) found.push(`over: ${name(a.el)} / ${name(b.el)}`);
      }
    // A choice is 44 px to a finger at its middle, by hit test (touch-layout.spec.ts).
    const targets = top.querySelectorAll<HTMLElement>(
      '[data-look="segmented"] [data-part="plate-option"], [data-look="stepper"] > [data-step], [data-look="plate"], [role="option"], [role="tab"]',
    );
    // A phone's row of places is the screen's foot.
    const foot =
      document.querySelector('[data-part="bar"]')?.getBoundingClientRect()
        .top ?? innerHeight;
    for (const el of targets) {
      if (!shown(el)) continue;
      const r = el.getBoundingClientRect();
      // Only a choice whole on the screen: one the screen's or its list's edge cuts has no 44 px to test.
      const y = r.top + r.height / 2;
      const list = el
        .closest('[data-part="choice-list"]')
        ?.getBoundingClientRect();
      if (
        y - 22 < Math.max(0, list?.top ?? 0) ||
        y + 22 > Math.min(foot, list?.bottom ?? foot)
      )
        continue;
      const x = r.left + r.width / 2;
      const hit = document.elementFromPoint(x, y);
      if (!hit || !(hit === el || el.contains(hit))) continue;
      for (const dy of [-21, 21]) {
        const edge = document.elementFromPoint(x, y + dy);
        if (!edge || !(edge === el || el.contains(edge))) {
          found.push(`short: ${name(el)} ${Math.round(r.height)}px`);
          break;
        }
      }
    }
    return found;
  });
}

for (const [width, lang] of [
  [320, "ru"],
  [390, "en"],
] as const)
  test(`at ${width} px in ${lang}, with the largest text, the reading screens hold`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    for (const screen of screens) {
      await screen.open(page, lang);
      await expect(page.locator("html")).toHaveAttribute(
        "style",
        new RegExp(`--type: ?${TYPE}`),
      );
      expect.soft(await problems(page), screen.name).toEqual([]);
    }
  });

for (const [width, height, state] of [
  [320, 568, "db-busy"],
  [360, 740, "db-failed"],
  [390, 844, "db-failed"],
] as const)
  test(`at ${width}×${height}, with the largest text, the message of ${state} leaves the scramble's picture alone`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(at(state, "ru"));
    const message = page.locator('[data-part="db-state"]');
    await expect(message).toBeVisible();
    await expect(
      page.locator('[data-part="scramble-picture"] svg').first(),
    ).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const gap = await message.evaluate((element) => {
      const words = document.createRange();
      words.selectNodeContents(element);
      const picture = document.querySelector(
        '[data-part="scramble-picture"] svg',
      );
      return (
        words.getBoundingClientRect().top -
        (picture?.getBoundingClientRect().bottom ?? Number.POSITIVE_INFINITY)
      );
    });
    expect(gap).toBeGreaterThanOrEqual(0);
  });

test("at the default size nothing follows: no factor is written", async ({
  page,
}) => {
  await page.goto("/?state=settings&lang=ru#/settings/look");
  await expect(page.locator('main[data-part="settings"]')).toBeVisible();
  expect(
    await page.evaluate(() =>
      document.documentElement.style.getPropertyValue("--type"),
    ),
  ).toBe("");
});

// Phase 2 (2026-12-15): a segmented choice in a Settings row reads its values at the
// person's size too, and no row's choice is wider than its row or scrolls inside it.
// The wide face stands for Linux's wider glyphs (CI failed there, never on a Mac): every
// word in Verdana, put on by an adopted sheet, as the page's own policy refuses a style tag.
for (const face of [null, "Verdana"] as const)
  for (const [width, lang] of [
    [320, "ru"],
    // Where the theme's long Russian name first came out cut in a wide face.
    [380, "ru"],
    [390, "en"],
  ] as const)
    test(`at ${width} px in ${lang}${face ? ` in ${face}` : ""} a row's values grow with the text and fit`, async ({
      page,
    }) => {
      if (face)
        await page.addInitScript((family) => {
          const wide = () => {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(`* { font-family: ${family} !important; }`);
            document.adoptedStyleSheets = [
              ...document.adoptedStyleSheets,
              sheet,
            ];
          };
          if (document.readyState === "loading")
            document.addEventListener("DOMContentLoaded", wide);
          else wide();
        }, face);
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      const size = async (type: number) => {
        await page.goto(
          `/?state=settings&lang=${lang}&type=${type}#/settings/timer`,
        );
        const value = page
          .locator(
            '[data-part="settings"] [data-look="group"] > li :is([data-look="segmented"] [data-part="plate-option"], [data-look="menu"])',
          )
          .first();
        await expect(value).toBeVisible();
        return value.evaluate((node) =>
          Number.parseFloat(getComputedStyle(node).fontSize),
        );
      };
      const plain = await size(1);
      expect(await size(TYPE)).toBeGreaterThan(plain * 1.1);
      for (const section of [
        "session",
        "timer",
        "look",
        "keys",
        "data",
        "more",
      ]) {
        await page.goto(
          `/?state=settings&lang=${lang}&type=${TYPE}#/settings/${section}`,
        );
        await expect(page.locator('main[data-part="settings"]')).toBeVisible();
        // The faces are in, and the rows have measured themselves against them.
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          );
        });
        const wide = await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              '[data-part="settings"] [data-look="group"] > li :is([data-look="segmented"], [data-look="menu"])',
            ),
          ].flatMap((choice) => {
            const row = choice.closest("li");
            if (!row) return [];
            const box = choice.getBoundingClientRect();
            const room = row.getBoundingClientRect();
            const name = (row.textContent ?? "").slice(0, 24);
            if (box.right > room.right + 0.5 || box.left < room.left - 0.5)
              return [`${name}: wider than its row`];
            if (choice.scrollWidth > choice.clientWidth + 1)
              return [`${name}: scrolls`];
            return [];
          }),
        );
        // The theme's names under their pictures are whole too.
        const cut = await page.evaluate(() =>
          [...document.querySelectorAll('[data-part="theme-name"]')].flatMap(
            (name) =>
              name.scrollWidth > name.clientWidth + 1
                ? [`${name.textContent}: cut`]
                : [],
          ),
        );
        expect.soft([...wide, ...cut], section).toEqual([]);
      }
    });
