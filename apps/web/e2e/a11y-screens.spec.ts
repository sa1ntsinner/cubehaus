import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import { PLL_BOOK } from "../src/trainers/pll-book";
import { expect, test } from "./fixtures";
import { chooseDataFile, unfold } from "./helpers";

// axe-core (MPL-2.0) over every screen but the timer: Algorithms, Settings, Progress and
// the sheets. One size per screen, the light theme; serious and critical findings fail.
// Evaluated, not added as a <script>: the page's Content-Security-Policy refuses inline
// scripts, and the preview sends the live policy.
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

async function serious(page: Page): Promise<string[]> {
  await page.evaluate(axeSource);
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((animation) => animation.playState !== "running"),
  );
  return page.evaluate(async () => {
    const axe = (
      window as unknown as {
        axe: {
          run(
            context: unknown,
            options: unknown,
          ): Promise<{
            violations: {
              id: string;
              impact: string | null;
              nodes: { target: string[] }[];
            }[];
          }>;
        };
      }
    ).axe;
    const { violations } = await axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      },
    });
    return violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(" ")}`));
  });
}

const at = (state: string, hash = "") =>
  `/?state=${state}&lang=en&theme=light&now=2026-11-22T12:00${hash}`;
// A seed of its own for each: the same address again would not load the page anew.
let seed = 0;
const trainer = (id: string, mode = "practice") =>
  at("train-learn", `&test-seed=${++seed}#/trainers/${id}/${mode}`);
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`).first();
const phone = { width: 390, height: 844 };
const narrowest = { width: 340, height: 740 };

const csTimerFile = JSON.stringify({
  session1: [
    [[0, 12345], "R U R' U'", "", 1767225600],
    [[2000, 13345], "F R U", "", 1767225700],
  ],
  properties: {
    sessionData: JSON.stringify({ 1: { name: "Practice", opt: {} } }),
  },
});

type Screen = {
  name: string;
  size?: { width: number; height: number } | undefined;
  open(page: Page): Promise<void>;
};

const screens: Screen[] = [
  {
    name: "algorithms, a case open",
    open: async (page) => {
      await page.goto(at("train-learn", "#/train/pll/learn"));
      await page
        .locator('[data-part="train-case-list"] li button[aria-label^="T,"]')
        .click();
      await expect(page.locator('[data-part="train-case"] h2')).toContainText(
        "T",
      );
    },
  },
  {
    name: "algorithms, a drill's result",
    size: phone,
    open: async (page) => {
      await page.goto(
        at("train-drill", "&test-turn=0#/trainers/pll/practice/cube"),
      );
      await expect(part(page, "train-picture").locator("svg")).toBeVisible();
      await page.keyboard.down("Space");
      await page.waitForTimeout(400);
      await page.keyboard.up("Space");
      await page.waitForTimeout(200);
      await page.keyboard.press("Space");
      await expect(part(page, "train-result")).toBeVisible();
    },
  },
  {
    name: "algorithms, the drill's results",
    open: async (page) => {
      await page.goto(at("train-mastery", "#/trainers/pll/practice/cube"));
      await expect(part(page, "train-picture").locator("svg")).toBeVisible();
      await page.keyboard.press("KeyR");
      await expect(part(page, "results-table")).toBeVisible();
    },
  },
  {
    name: "algorithms, the drill's results with a reason open, on a phone",
    size: phone,
    open: async (page) => {
      await page.goto(
        at("train-mastery", "&phone#/trainers/pll/practice/cube"),
      );
      await expect(part(page, "train-picture").locator("svg")).toBeVisible();
      await page.locator('[data-action="tr-setup"]').click();
      await page.locator('[data-action="train-results"]').click();
      await page
        .locator('[data-verdict="learning"] [data-action="results-why"]')
        .first()
        .click();
      await expect(part(page, "results-detail")).toBeVisible();
    },
  },
  {
    name: "algorithms, a pool done for today",
    open: async (page) => {
      await page.goto(at("train-mastery-done", "#/trainers/pll/practice/cube"));
      await expect(
        page.locator('[data-part="train-empty"][data-done]'),
      ).toBeVisible();
    },
  },
  {
    name: "practice, the first day",
    size: phone,
    open: async (page) => {
      await page.goto(at("empty", "&algorithms=1#/trainers"));
      await expect(part(page, "practice-puzzles")).toBeVisible();
    },
  },
  {
    name: "practice, a fast solver's",
    open: async (page) => {
      await page.goto(at("learn-fast", "#/trainers/learn"));
      await expect(part(page, "practice-puzzles")).toBeVisible();
    },
  },
  {
    name: "practice, every group of sets open",
    open: async (page) => {
      await page.goto(at("learn-fast", "#/trainers/learn"));
      await unfold(page);
    },
  },
  {
    name: "practice, the exercises",
    size: narrowest,
    open: async (page) => {
      await page.goto(at("learn-fast", "#/trainers/exercises"));
      await expect(page.locator("[data-exercise]").first()).toBeVisible();
    },
  },
  {
    name: "practice, the slow cases of a set",
    size: phone,
    open: async (page) => {
      await page.goto(at("learn-fast", "#/train/pll/learn"));
      await page
        .locator('[data-part="know-filter"] [data-know="slow"]')
        .click();
      await expect(part(page, "tile-reason").first()).toBeVisible();
    },
  },
  {
    name: "practice, the cross",
    open: async (page) => {
      await page.goto(at("learn-ten", "#/train/cross/learn"));
      await expect(part(page, "steps")).toBeVisible();
    },
  },
  {
    name: "practice, F2L with its ideas",
    size: phone,
    open: async (page) => {
      await page.goto(at("learn-ten", "#/train/f2l/learn"));
      await expect(part(page, "ideas")).toBeVisible();
    },
  },
  {
    name: "practice, an idea of F2L",
    size: phone,
    open: async (page) => {
      await page.goto(at("learn-pairs", "#/train/f2l/learn/i/join"));
      await expect(part(page, "lesson")).toBeVisible();
    },
  },
  {
    name: "practice, a set: a try answered for",
    size: phone,
    open: async (page) => {
      await page.goto(at("learn-fast", "#/train/pll/drill"));
      await page.locator('[data-action="case-start"]').click();
      await page.waitForTimeout(150);
      await page.locator('[data-action="case-stop"]').click();
      await expect(page.locator('[data-action="case-worked"]')).toBeVisible();
    },
  },
  {
    name: "practice, everything",
    size: narrowest,
    open: async (page) => {
      await page.goto(at("learn-ten", "#/trainers/all"));
      await page.locator('[data-part="everything-field"]').fill("pll");
      await expect(page.locator("[data-entry]").first()).toBeVisible();
    },
  },
  ...(
    [
      "timer",
      "timer/device",
      "look",
      "look/shown",
      "look/sizes",
      "keys",
      "data",
      "data/about",
    ] as const
  ).map(
    (section): Screen => ({
      name: `settings, ${section}`,
      open: async (page) => {
        await page.goto(at("settings", `#/settings/${section}`));
        await expect(page.locator("h1")).toHaveText(
          section.includes("/") ? /./ : "Settings",
        );
      },
    }),
  ),
  {
    name: "settings, the theme editor",
    open: async (page) => {
      await page.goto(at("settings-theme", "#/settings/look"));
      await expect(page.locator("#theme-base")).toBeVisible();
    },
  },
  {
    name: "settings, a shortcut clash",
    open: async (page) => {
      await page.goto(at("keymap-conflict", "#/settings/keys"));
      await expect(part(page, "bindings")).toBeVisible();
    },
  },
  {
    name: "settings, an import result",
    size: phone,
    open: async (page) => {
      await page.goto(at("session", "#/settings/data"));
      await chooseDataFile(page, {
        name: "cstimer.txt",
        mimeType: "text/plain",
        buffer: Buffer.from(csTimerFile),
      });
      await expect(part(page, "data-result")).toHaveText(/^Added /);
    },
  },
  {
    name: "today, mid-day with weeks of days",
    open: async (page) => {
      await page.goto(
        "/?state=goals-history&lang=en&theme=light&now=2026-12-08T18:00#/today",
      );
      await expect(part(page, "today-days")).toBeVisible();
    },
  },
  {
    name: "today, editing",
    size: phone,
    open: async (page) => {
      await page.goto(
        "/?state=goals-mid&lang=en&theme=light&now=2026-12-08T18:00#/today",
      );
      await page.locator('[data-action="today-edit"]').click();
      await expect(part(page, "today-plan")).toBeVisible();
    },
  },
  {
    name: "a slow case with the reason on its page",
    size: phone,
    open: async (page) => {
      await page.goto(at("learn-fast", "#/train/pll/learn"));
      await page
        .locator('[data-part="know-filter"] [data-know="slow"]')
        .click();
      await page.locator("li[data-case-id] button").first().click();
      await expect(part(page, "case-why")).toBeVisible();
    },
  },
  {
    name: "settings, Cubes and lube with a chosen cube",
    size: phone,
    open: async (page) => {
      await page.goto(at("gear-gan16", "#/settings/timer"));
      await expect(
        page.locator('[data-setting="myCube"] a'),
      ).toHaveAccessibleName("Cubes and lube GAN 16 MagLev");
    },
  },
  ...(["buy", "setup", "pros", "mine"] as const).flatMap((page$) =>
    (["en", "ru"] as const).map((lang) => ({
      name: `the gear guide, ${page$}, ${lang}`,
      ...(lang === "ru" ? { size: phone } : {}),
      open: async (page: Page) => {
        await page.goto(
          `/?state=gear-gan16&lang=${lang}&theme=${lang === "ru" ? "light" : "dark"}#/gear/${page$}`,
        );
        await expect(
          page.locator(
            page$ === "mine"
              ? '[data-part="gear-mine"]'
              : `#gear-page[data-page="${page$}"]`,
          ),
        ).toBeVisible();
      },
    })),
  ),
  {
    name: "today, the first visit",
    open: async (page) => {
      await page.goto(
        "/?state=goals-empty&lang=en&theme=light&now=2026-12-08T18:00#/today",
      );
      await page.locator('[data-action="today-plans"]').click();
      await expect(part(page, "today-starters")).toBeVisible();
    },
  },
  {
    name: "progress",
    open: async (page) => {
      await page.goto(at("progress", "#/progress"));
      await expect(part(page, "progress-average")).toBeVisible();
    },
  },
  {
    name: "progress, days on a phone",
    size: phone,
    open: async (page) => {
      await page.goto(at("progress", "#/progress"));
      await page
        .locator('[data-part="progress-tabs"] [data-section="days"]')
        .click();
      await page
        .locator('[data-part="progress-calendar"]')
        .scrollIntoViewIfNeeded();
      await expect(page.locator("h1")).toHaveText("Progress");
    },
  },
  {
    name: "progress, a target",
    open: async (page) => {
      await page.goto(at("progress-target", "#/progress"));
      await expect(part(page, "progress-target")).toBeVisible();
    },
  },
  {
    name: "a solve in its window",
    open: async (page) => {
      await page.goto(at("solve-window"));
      await expect(part(page, "solve-window")).toBeVisible();
    },
  },
  {
    name: "a solve in its sheet on a phone",
    size: phone,
    open: async (page) => {
      await page.goto(at("solve-window"));
      await expect(part(page, "solve-window")).toBeVisible();
    },
  },
  {
    name: "a solve with its reconstruction",
    open: async (page) => {
      await page.goto(at("recon"));
      await expect(part(page, "solve-recon")).toBeVisible();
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
    name: "the reconstruction editor on a phone",
    size: phone,
    open: async (page) => {
      await page.goto(at("recon-edit"));
      await expect(part(page, "recon-field")).toBeVisible();
    },
  },
  {
    name: "the session grid",
    size: phone,
    open: async (page) => {
      await page.goto(at("switch"));
      await expect(part(page, "switch")).toBeVisible();
    },
  },
  {
    name: "the move sheet",
    open: async (page) => {
      await page.goto(at("move"));
      await expect(part(page, "switch")).toBeVisible();
    },
  },
  {
    name: "an average's window",
    open: async (page) => {
      await page.goto(at("average-window"));
      await expect(part(page, "solve-no")).toHaveText("6");
      await page.keyboard.press("ArrowUp");
      await page.locator('[data-part="stats-now"] [data-slot="ao5"]').click();
      await expect(part(page, "average-window")).toBeVisible();
    },
  },
  {
    name: "the command palette",
    open: async (page) => {
      await page.goto(at("palette"));
      await expect(part(page, "palette")).toBeVisible();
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
    name: "people, signed out",
    size: phone,
    open: async (page) => {
      await page.goto(at("long", "#/people"));
      await expect(page.locator('[data-view="people"]')).toBeVisible();
    },
  },
  {
    name: "the gesture list",
    size: phone,
    open: async (page) => {
      await page.goto(at("keys"));
      await expect(part(page, "keys-help")).toBeVisible();
    },
  },
  {
    name: "the cross trainer with its answers",
    open: async (page) => {
      await page.goto(trainer("cross"));
      for (let press = 0; press < 3; press++)
        await page.locator('[data-action="tr-primary"]').click();
      await page.locator('[data-action="tr-solved"]').click();
      await expect(part(page, "tr-solutions")).toBeVisible();
    },
  },
  {
    name: "the xcross trainer with its answers",
    open: async (page) => {
      await page.goto(trainer("xcross"));
      // The inspection, then its answers.
      for (let press = 0; press < 2; press++)
        await page.locator('[data-action="tr-primary"]').click();
      await expect(part(page, "tr-solutions")).toBeVisible();
    },
  },
  {
    name: "the xcross trainer's move keys on a phone",
    size: phone,
    open: async (page) => {
      await page.goto(trainer("xcross"));
      await page.locator('[data-action="tr-primary"]').click();
      await page.locator('[data-action="tr-enter"]').click();
      await expect(part(page, "tr-field")).toBeVisible();
    },
  },
  {
    name: "the first pair trainer",
    open: async (page) => {
      await page.goto(trainer("pair"));
      await page.locator('[data-action="tr-place"]').first().click();
      await expect(part(page, "tr-facing")).toBeVisible();
    },
  },
  {
    name: "PLL at one look after a wrong answer, on a phone",
    size: phone,
    open: async (page) => {
      await page.goto(trainer("pll"));
      const task = page.locator('[data-part="tr-task"][data-phase="ask"]');
      const right = await task.getAttribute("data-test-answer");
      // Among the look-alikes, a plate that is not the case.
      await page
        .locator(`[data-action="rec-pick"]:not([data-case="${right}"])`)
        .first()
        .click();
      await expect(part(page, "tr-verdict")).toBeVisible();
    },
  },
  {
    name: "PLL in a group after a wrong answer, with the way through the tree, on a phone",
    size: phone,
    open: async (page) => {
      await page.goto(trainer("pll"));
      await page.locator('[data-action="tr-setup"]').click();
      await page.locator('[data-action="tr-pll-group"]').click();
      await page.locator('[role="option"][data-value="block-outside"]').click();
      await page.keyboard.press("Escape");
      await expect(part(page, "tr-setup-panel")).toBeHidden();
      const task = page.locator(
        '[data-part="tr-task"][data-group="block-outside"][data-phase="ask"]',
      );
      const right = await task.getAttribute("data-test-answer");
      await page
        .locator(`[data-action="rec-pick"]:not([data-case="${right}"])`)
        .first()
        .click();
      await expect(part(page, "tr-path")).toBeVisible();
    },
  },
  {
    name: "OLL at one look",
    open: async (page) => {
      await page.goto(trainer("oll"));
      await expect(part(page, "rec-options")).toBeVisible();
    },
  },
  {
    name: "OLL on the cube, stopped with its answer, on a phone",
    size: phone,
    open: async (page) => {
      await page.goto(trainer("oll", "practice/cube"));
      const drill = page.locator('[data-part="train-drill"]');
      await expect(
        page.locator('[data-part="train-scramble"][data-ready="true"]'),
      ).toBeVisible({ timeout: 30_000 });
      await page.keyboard.down("Space");
      await page.waitForTimeout(400);
      await page.keyboard.up("Space");
      await expect(drill).toHaveAttribute("data-phase", "running");
      await page.keyboard.press("KeyJ");
      await expect(part(page, "train-answer")).toBeVisible();
    },
  },
  {
    name: "the cross trainer with no inspection limit, its menu open",
    open: async (page) => {
      await page.goto(trainer("cross"));
      await expect(
        page.locator('[data-part="tr-task"][data-phase="ready"]'),
      ).toBeVisible({ timeout: 60_000 });
      await page.locator('[data-action="tr-setup"]').click();
      await page.locator('[data-action="tr-limit"]').click();
      await expect(page.locator('[data-part="choice-list"]')).toBeVisible();
    },
  },
  {
    name: "the guide to PLL from two sides",
    open: async (page) => {
      await page.goto(trainer(PLL_BOOK ? "pll" : "oll", "guide"));
      await expect(
        part(page, PLL_BOOK ? "looks" : "tr-table").first(),
      ).toBeVisible();
    },
  },
  ...(PLL_BOOK
    ? [
        {
          name: "a shape of the lesson on PLL, on a phone",
          size: phone,
          open: async (page: Page) => {
            await page.goto(`${trainer("pll", "guide")}/lights-opposite`);
            await expect(
              part(page, "look-parts").locator("li").first(),
            ).toBeVisible();
          },
        },
      ]
    : []),
  {
    name: "the guide to the xcross on a phone",
    size: phone,
    open: async (page) => {
      await page.goto(trainer("xcross", "guide"));
      await expect(part(page, "tr-guide")).toBeVisible();
    },
  },
  ...[undefined, phone].map((size) => ({
    name: `a solve entered by confirming${size ? " on a phone" : ""}`,
    size,
    open: async (page: Page) => {
      await page.goto(at("solve-window", `&test-seed=${++seed}`));
      await page.locator('[data-action="advice-open"]').click();
      const ready = page.locator('[data-part="guide"]:not([aria-busy])');
      await expect(ready).toHaveAttribute("data-at", "0");
      await page.locator('[data-part="guide-way"][data-lit]').click();
      await expect(ready).toHaveAttribute("data-at", "1");
      await expect(page.locator("[data-verdict]")).toBeVisible();
    },
  })),
  {
    name: "a step slower than the level, and what to train",
    size: phone,
    open: async (page) => {
      await page.goto(at("recon", "&splits=steps&algorithms=1"));
      await expect(part(page, "solve-advice")).toHaveAttribute(
        "data-state",
        "review",
      );
      await part(page, "solve-advice").click();
      await expect(
        page.locator('[data-action="analysis-train"]'),
      ).toBeVisible();
      await page.locator("li:has([data-slow]) > button").click();
    },
  },
];

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "one engine is enough",
);

test("the screens beside the timer have no serious axe findings", async ({
  page,
}) => {
  test.setTimeout(180_000);
  for (const screen of screens) {
    await page.setViewportSize(screen.size ?? { width: 1280, height: 800 });
    await screen.open(page);
    expect(await serious(page), screen.name).toEqual([]);
  }
});

test("the keyboard stays on the page after controls change or go", async ({
  page,
}) => {
  const focused = (selector: string) =>
    expect(page.locator(selector)).toBeFocused();
  // A drill's result: Enter on Missed marks it missed instead of going on.
  await page.goto(
    at("train-drill", "&test-turn=0#/trainers/pll/practice/cube"),
  );
  await expect(part(page, "train-picture").locator("svg")).toBeVisible();
  await page.keyboard.down("Space");
  await page.waitForTimeout(400);
  await page.keyboard.up("Space");
  await page.waitForTimeout(200);
  await page.keyboard.press("Space");
  const missed = page.locator('[data-action="train-missed"]');
  await missed.focus();
  await page.keyboard.press("Enter");
  await expect(missed).toHaveAttribute("aria-pressed", "true");
  await focused('[data-action="train-missed"]');
  // Next goes with the result: the keyboard is on the next case.
  await page.locator('[data-action="train-next"]').focus();
  await page.keyboard.press("Enter");
  await focused('[data-part="train-stage"]');

  // Unbind leaves the keys beside it; Reset keeps the keyboard.
  await page.goto(at("keymap", "#/settings/keys"));
  const row = page.locator('[data-part="bindings"] li').filter({
    has: page.locator('[data-action="binding-remove"]:not([disabled])'),
  });
  const id = await row.first().getAttribute("data-binding");
  await row.first().locator('[data-action="binding-remove"]').focus();
  await page.keyboard.press("Enter");
  await focused(`[data-binding="${id}"] [data-action="binding-change"]`);
  await page.locator('[data-action="keyboard-reset"]').focus();
  await page.keyboard.press("Enter");
  await focused('[data-action="keyboard-reset"]');

  // Resetting a custom theme's colours takes the word away: focus goes to Based on.
  await page.goto(at("settings-theme", "#/settings/look"));
  await page.locator('[data-action="theme-reset-colours"]').focus();
  await page.keyboard.press("Enter");
  await focused("#theme-base");
});
