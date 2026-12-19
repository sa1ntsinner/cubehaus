import { EVENTS, type EventId } from "@cubehaus/core";
import type { Page } from "@playwright/test";
import { officialShape } from "../../../packages/scramble/src/shapes";
import { expect, test } from "./fixtures";
import { choose, openSwitch, sessionButton, switchSession } from "./helpers";

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const inspection = (page: Page) =>
  page.locator('[data-part="time"][data-phase="inspecting"]');

/** The line a screen reader hears and nobody sees (input/behavior.css). */
const heard = (page: Page) =>
  page.locator('main > [data-heard][role="status"]');

async function openTimer(page: Page) {
  const time = new Date("2026-11-18T12:00:00Z");
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 60_000));
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await expect(part(page, "scramble")).toHaveAttribute("data-ready", "true");
}

async function space(page: Page, type: "keydown" | "keyup") {
  // The reducer uses the event timestamp. Native keyboard input's timestamp
  // is independent of Playwright's mocked performance clock.
  await page.evaluate((type) => {
    const event = new KeyboardEvent(type, {
      key: " ",
      code: "Space",
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(event, "timeStamp", { value: performance.now() });
    (document.activeElement ?? document.body).dispatchEvent(event);
  }, type);
}

async function startInspection(page: Page) {
  await space(page, "keydown");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  await space(page, "keyup");
  await expect(inspection(page)).toBeVisible();
}

test("A3b2 A3b3 A3b4: release starts inspection; 7.9 s is clean, 8.0 s warn, 12.0 s late", async ({
  page,
}) => {
  await openTimer(page);
  await startInspection(page);

  // fastForward delivers the pending frame at each boundary.
  await page.clock.fastForward(7900);
  await expect(inspection(page)).toHaveText("7");
  await expect(inspection(page)).toHaveAttribute("data-band", "clean");
  await page.clock.fastForward(100);
  await expect(inspection(page)).toHaveAttribute("data-band", "warn");
  await page.clock.fastForward(4000);
  await expect(inspection(page)).toHaveAttribute("data-band", "late");
});

test("A3a1, A4d1+, A4d2+: a start at 14.99 s is clean, at 15.00 s a +2, at 17.00 s a DNF", async ({
  page,
}) => {
  await openTimer(page);
  const solve = part(page, "solves").locator("[data-solve-id]").first();
  for (const { at, penalty, plus2, armed } of [
    { at: 14990, penalty: "ok", plus2: "0", armed: "14" },
    { at: 15000, penalty: "plus2", plus2: "1", armed: "+2" },
    { at: 17000, penalty: "dnf", plus2: "0", armed: "DNF" },
  ]) {
    await startInspection(page);
    await page.clock.fastForward(at - 400);
    await space(page, "keydown");
    await expect(page.locator("main")).toHaveAttribute("data-phase", "holding");
    await page.clock.fastForward(400);
    await expect(page.locator("main")).toHaveAttribute("data-phase", "ready");
    await expect(inspection(page)).toHaveAttribute("data-penalty", penalty);
    // Armed, the count goes on and shows the press: sunk, and green while no price is due.
    await expect(inspection(page)).toHaveText(armed);
    await expect(inspection(page)).toHaveAttribute("data-armed", "true");
    await expect(inspection(page)).toHaveCSS("scale", "0.94");
    await space(page, "keyup");
    await expect(page.locator("main")).toHaveAttribute("data-phase", "running");

    await page.clock.fastForward(100);
    await space(page, "keydown");
    await expect(page.locator("main")).toHaveAttribute("data-phase", "stopped");
    await space(page, "keyup");
    await expect(solve, `${at}`).toHaveAttribute("data-penalty", penalty);
    await expect(solve).toHaveAttribute("data-plus2", plus2);
    // Keys rest for 200 ms after a stop, so a bounce cannot act.
    await page.clock.fastForward(300);
    await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  }
});

test("Review Focus 2: Escape and a hidden page cancel inspection without a solve", async ({
  page,
}) => {
  await openTimer(page);
  const scramble = await part(page, "scramble").textContent();
  for (const reason of ["Escape", "hidden page"] as const) {
    await startInspection(page);
    if (reason === "Escape") await page.keyboard.press("Escape");
    else await hide(page, true);
    await expect(page.locator("main"), reason).toHaveAttribute(
      "data-phase",
      "idle",
    );
    await expect(inspection(page)).toHaveCount(0);
    await expect(part(page, "scramble")).toHaveText(scramble ?? "");
    await expect(part(page, "solve-time")).toHaveCount(0);
    await hide(page, false);
  }
});

// Decision D6 (2026-12-15): another window taking the focus is no reason to lose the
// inspection; only a hidden page cancels it.
test("a window blur keeps inspection going", async ({ page }) => {
  await openTimer(page);
  await startInspection(page);
  // Held when the window loses the keys: the hold ends, the count goes on.
  await space(page, "keydown");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(inspection(page)).toBeVisible();
  await page.waitForTimeout(300);
  await expect(inspection(page)).toBeVisible();
  await expect(part(page, "solve-time")).toHaveCount(0);
});

/** Says the page is hidden (or shown again) as a browser does when another app is in front. */
async function hide(page: Page, hidden: boolean) {
  await page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hidden,
    });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => (hidden ? "hidden" : "visible"),
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

// Owner, 2026-12-02: the count and Cancel say it is inspection; no word says it again,
// when it starts or when it is cancelled. A screen reader still hears the cancel.
for (const [locale, cancelled] of [
  ["en-US", "Inspection cancelled"],
  ["ru-RU", "Инспекция отменена"],
] as const) {
  test.describe(`inspection has no words on screen (${locale})`, () => {
    test.use({ locale, viewport: { width: 1440, height: 900 } });

    test("Space starts it and Esc cancels it with no word drawn", async ({
      page,
    }) => {
      await openTimer(page);
      const word = /inspection|инспекци/i;
      const foot = page.locator('footer[data-part="status-line"]');
      const before = await foot.boundingBox();
      await startInspection(page);
      // The first solves' line says only what to do.
      await expect(part(page, "cue")).not.toHaveText(word);
      await expect(part(page, "notice")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
      await expect(heard(page)).toHaveText(cancelled);
      await expect(part(page, "notice")).toHaveCount(0);
      await expect(part(page, "cue")).not.toHaveText(word);
      // Nothing drawn: every text under the page that a person sees.
      const seen = await page.evaluate(() => {
        const out: string[] = [];
        const walk = document.createTreeWalker(
          document.querySelector("main") ?? document.body,
          NodeFilter.SHOW_TEXT,
        );
        while (walk.nextNode()) {
          const parent = walk.currentNode.parentElement;
          if (!parent || parent.closest("[data-heard]")) continue;
          if (!parent.checkVisibility()) continue;
          // checkVisibility includes the clipped screen-reader action.
          if (getComputedStyle(parent).clipPath === "inset(50%)") continue;
          out.push(walk.currentNode.textContent ?? "");
        }
        return out.join(" ");
      });
      expect(seen).not.toMatch(word);
      // The status line stands where it stood.
      expect(await foot.boundingBox()).toEqual(before);
    });
  });
}

test.describe("phone inspection", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 393, height: 852 },
  });

  test("inspection Cancel can be activated from the keyboard", async ({
    page,
  }) => {
    await openTimer(page);
    await startInspection(page);
    const button = page.getByRole("button", { name: "Cancel", exact: true });
    await expect(button).toBeVisible();
    await button.press("Enter");
    await expect(button).toHaveCount(0);
    // Said to a screen reader, drawn nowhere (owner, 2026-12-02).
    await expect(part(page, "notice")).toHaveCount(0);
    await expect(heard(page)).toHaveText("Inspection cancelled");
    await expect(part(page, "solve-time")).toHaveCount(0);
  });
});

test("9b, 4b3, 4b3a–f, 12c2, 12f (draft), E2 and H1: all 18 events show official notation or their entry form", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/");
  const scramble = part(page, "scramble");
  await expect(sessionButton(page)).toBeEnabled();

  // Each event opens from the switch's picker, as a new session named by its label.
  for (const { id, kind, label } of EVENTS) {
    if (id === "333") continue;
    await test.step(id, async () => {
      // + and the picker make the session, named by its label, and open it.
      await openSwitch(page);
      await part(page, "switch-grid")
        .locator('li[data-tile="add"] [data-action="switch-pick"]')
        .click();
      await part(page, "switch-grid")
        .locator(`li[data-tile="event"][data-event="${id}"]`)
        .locator('[data-action="switch-pick"]')
        .click();
      await expect(scramble).toHaveAttribute("data-event", id);
      await expect(sessionButton(page)).toHaveText(label);
      if (kind === "time") {
        // A puzzle's first scramble in a page builds its search first (4×4, Square-1:
        // a second or two, many on a busy machine); the app shows it is preparing one.
        await expect(scramble).toHaveAttribute("data-ready", "true", {
          timeout: 30_000,
        });
        await expect(scramble).toHaveText(officialShape[id]);
      } else {
        await expect(part(page, "entry")).toBeVisible();
        await expect(
          part(page, kind === "moves" ? "fm-clock" : "cubes-attempted"),
        ).toBeVisible();
      }
    });
  }

  await switchSession(page, "3×3");
  await expect(scramble).toHaveAttribute("data-event", "333");
  await expect(scramble).toHaveAttribute("data-ready", "true");
  await expect(scramble).toHaveText(officialShape["333"]);
});

// WCA Russian locale names, research A2. FTO uses the app's abbreviation.
const russianNames: Record<EventId, string> = {
  "333": "Кубик 3×3×3",
  "222": "Кубик 2×2×2",
  "444": "Кубик 4×4×4",
  "555": "Кубик 5×5×5",
  "666": "Кубик 6×6×6",
  "777": "Кубик 7×7×7",
  "333bf": "3×3×3 вслепую",
  "333fm": "Сборка 3×3×3 на количество ходов",
  "333oh": "3×3×3 одной рукой",
  clock: "Clock",
  minx: "Мегаминкс",
  pyram: "Пираминкс",
  skewb: "Скьюб",
  sq1: "Square-1",
  "444bf": "4×4×4 вслепую",
  "555bf": "5×5×5 вслепую",
  "333mbf": "3×3×3 вслепую, несколько кубиков",
  fto: "FTO",
};

test("9b, WCA Russian locale (research A2): the event chooser shows Russian names", async ({
  page,
}) => {
  await page.goto("/#/settings/look");
  await choose(page.locator("#setting-language"), "ru");
  await expect(
    part(page, "settings").getByRole("heading", { level: 1 }),
  ).toHaveText("Настройки");
  await page.goto("/");
  await openSwitch(page);

  // The picker names every puzzle by its WCA name for a screen reader, beside the short
  // label on screen.
  await part(page, "switch-grid")
    .locator('li[data-tile="add"] [data-action="switch-pick"]')
    .click();
  const tiles = part(page, "switch-grid").locator('li[data-tile="event"]');
  await expect(tiles).toHaveCount(18);
  for (const [id, name] of Object.entries(russianNames))
    await expect(
      tiles
        .and(page.locator(`[data-event="${id}"]`))
        .locator('[data-action="switch-pick"]'),
    ).toHaveAttribute(
      "aria-label",
      new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    );
  await page.keyboard.press("Escape");
  // A search names a puzzle with no session by its WCA name, the matched letters marked.
  await page.keyboard.type("m");
  await part(page, "switch-query").fill("несколько");
  const multi = part(page, "switch-grid").locator(
    'li[data-tile="event"][data-event="333mbf"]',
  );
  await expect(multi).toHaveAttribute("data-selected");
  await expect(multi.locator('[data-part="switch-label"]')).toHaveText(
    "3×3×3 вслепую, несколько кубиков",
  );
  await expect(multi.locator("mark")).toHaveText("несколько");
});
