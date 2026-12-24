import { readFile } from "node:fs/promises";
import { crossLengths, solveCross } from "@cubehaus/cube";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  action,
  choose,
  chooseDataFile,
  enableAlgorithms,
  inspectionOff,
  keyboardSolve,
  sessionButton,
  tourSeen,
} from "./helpers";

// Colour neutrality: the cross colour assigned per scramble, kept with the solve, the
// shortest cross of each colour after it, drills on the colour, choosing the cross, and
// F2L pictures on another cross colour.

const FACE = {
  white: "U",
  yellow: "D",
  green: "F",
  blue: "B",
  red: "R",
  orange: "L",
} as const;
type Colour = keyof typeof FACE;

const mark = (page: Page) => page.locator('[data-part="cross-mark"]');
const crossLine = (page: Page) =>
  page.locator('[data-part="time-cross"]:not([data-pending])');
const scramble = (page: Page) => page.locator('[data-part="scramble"]');
const sheet = (page: Page) => page.locator('dialog[data-part="training"]');

async function readyScramble(page: Page) {
  await expect(scramble(page)).toHaveAttribute("data-ready", "true", {
    timeout: 15_000,
  });
  return ((await scramble(page).textContent()) ?? "").trim();
}

async function assign(page: Page) {
  await page.goto("/#/settings");
  const select = page.locator("#setting-cross");
  await expect(select).toBeEnabled();
  await choose(select, "assigned");
  await expect(
    page.locator('[data-action="cross-colour"][aria-pressed="true"]'),
  ).toHaveCount(2);
  await page.goto("/#/");
  await expect(sessionButton(page)).toBeEnabled();
}

test("an assigned colour is shown, kept with the solve, and survives reload and a backup", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await inspectionOff(page);
  // Any, the default, shows nothing.
  await readyScramble(page);
  await expect(mark(page)).toHaveCount(0);

  await assign(page);
  await readyScramble(page);
  // Nothing known yet: the block starts on the person's own colour, white (yellow on top).
  await expect(mark(page)).toHaveAttribute("data-colour", "white");
  await expect(mark(page)).toHaveText("white cross");
  const timed = await readyScramble(page);
  await keyboardSolve(page);
  // The line after the solve: each colour's shortest cross, the solve's own marked.
  const lengths = crossLengths(timed, ["U", "D"]);
  await expect(crossLine(page)).toHaveText(
    `cross white ${lengths?.U} yellow ${lengths?.D}`,
  );
  await expect(crossLine(page).locator("[data-own]")).toHaveAttribute(
    "data-colour",
    "white",
  );

  await page.reload();
  await expect(sessionButton(page)).toBeEnabled();
  await expect(crossLine(page).locator("[data-own]")).toHaveAttribute(
    "data-colour",
    "white",
  );

  await page.goto("/#/settings/data");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator('[data-action="backup-save"]').click(),
  ]);
  const file = (await download.path()) as string;
  const backup = JSON.parse(await readFile(file, "utf8")) as {
    tables: { solve: { scramble: string; cross_colour: string | null }[] };
  };
  expect(backup.tables.solve.map((row) => row.cross_colour)).toEqual(["white"]);
  expect(backup.tables.solve[0]?.scramble).toBe(timed);

  const other = await browser.newContext(baseURL ? { baseURL } : {});
  await tourSeen(other);
  try {
    const fresh = await other.newPage();
    await fresh.goto("/");
    await expect(sessionButton(fresh)).toBeEnabled();
    await fresh.goto("/#/settings/data");
    await chooseDataFile(fresh, file);
    await expect(fresh.locator('[data-part="data-result"]')).toHaveText(
      /^Restored\. Added \d+ solve/,
    );
    await fresh.goto("/#/");
    await expect(sessionButton(fresh)).toBeEnabled();
    await expect(crossLine(fresh).locator("[data-own]")).toHaveAttribute(
      "data-colour",
      "white",
    );
    await expect(mark(fresh)).toHaveAttribute("data-colour", "white");
  } finally {
    await other.close();
  }
});

test("with Any, X asks for each colour's shortest cross after a solve", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await inspectionOff(page);
  const timed = await readyScramble(page);
  await keyboardSolve(page);
  await expect(page.locator('[data-part="time-cross"]')).toHaveCount(0);
  await page.waitForTimeout(250);
  await page.keyboard.press("KeyX");
  // Every colour: which would have been the shortest.
  const lengths = crossLengths(timed, ["U", "D", "F", "B", "R", "L"]);
  await expect(crossLine(page)).toHaveText(
    `cross white ${lengths?.U} yellow ${lengths?.D} green ${lengths?.F} blue ${lengths?.B} red ${lengths?.R} orange ${lengths?.L}`,
  );
  // The solve had no colour: none is marked as its own.
  await expect(crossLine(page).locator("[data-own]")).toHaveCount(0);
  await page.keyboard.press("KeyX");
  await expect(page.locator('[data-part="time-cross"]')).toHaveCount(0);
});

test("a scramble shows as ready only under the drill it was made for, not for one frame", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await inspectionOff(page);
  await readyScramble(page);
  // Every DOM state that would be painted: the drill's line and the scramble on show.
  await page.evaluate(() => {
    const seen: { line: string; scramble: string }[] = [];
    Object.assign(window, { shownScrambles: seen });
    const record = () => {
      const shown = document.querySelector('[data-part="scramble"]');
      if (shown?.getAttribute("data-ready") !== "true") return;
      const line = document.querySelector('[data-part="drill"]')?.textContent;
      seen.push({ line: line ?? "", scramble: shown.textContent ?? "" });
    };
    record();
    new MutationObserver(record).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  });
  await page.keyboard.press("KeyL");
  await expect(sheet(page)).toBeVisible();
  await sheet(page).locator('input[type="radio"][value="easy-cross"]').check();
  await choose(sheet(page).locator('[data-action="training-length"]'), "3");
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-part="drill"]')).toContainText(
    "Practice: white cross in 3 moves",
  );
  const made = await readyScramble(page);
  expect(solveCross(made, FACE.white).length).toBe(3);
  const seen = await page.evaluate(
    () =>
      (
        window as unknown as {
          shownScrambles: { line: string; scramble: string }[];
        }
      ).shownScrambles,
  );
  // Each scramble shown as ready was shown under one line only: the one it was made for.
  const lines = new Map<string, Set<string>>();
  for (const { line, scramble } of seen)
    lines.set(scramble, (lines.get(scramble) ?? new Set()).add(line));
  expect(
    [...lines]
      .filter(([, under]) => under.size > 1)
      .map(([scramble, under]) => ({
        scramble,
        under: [...under],
      })),
  ).toEqual([]);
});

test("a cross drill is made for the colour assigned to it", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await inspectionOff(page);
  await assign(page);
  await readyScramble(page);
  await page.keyboard.press("KeyL");
  await expect(sheet(page)).toBeVisible();
  await sheet(page).locator('input[type="radio"][value="easy-cross"]').check();
  // The colour is the assignment's, so the sheet offers none.
  await expect(
    sheet(page).locator('[data-action="training-face"]'),
  ).toHaveCount(0);
  await choose(sheet(page).locator('[data-action="training-length"]'), "3");
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(
    page.locator('[data-part="drill"] > span').first(),
  ).toBeVisible();
  for (let round = 0; round < 2; round++) {
    // The length chosen is saved, then the drill asks for its scramble: read it only
    // once the line names the new length, not the one made for the sheet's first.
    await expect(page.locator('[data-part="drill"]')).toContainText(
      "Practice: cross in 3 moves",
    );
    const made = await readyScramble(page);
    const colour = (await mark(page).getAttribute("data-colour")) as Colour;
    expect(Object.keys(FACE)).toContain(colour);
    expect(solveCross(made, FACE[colour]).length).toBe(3);
    // The solution is for the assigned colour's cross.
    await action(page, "drill-solution").click();
    await expect(
      page.locator('[data-part="drill-solution"][data-state="found"]'),
    ).toContainText("(3)");
    await keyboardSolve(page);
    await expect(crossLine(page).locator("[data-own]")).toHaveAttribute(
      "data-colour",
      colour,
    );
  }
});

test("choosing the cross: a colour key in inspection, then every colour's shortest cross", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  // Inspection off for the session: the choosing drill inspects anyway.
  await inspectionOff(page);
  await readyScramble(page);
  await page.keyboard.press("KeyL");
  await sheet(page)
    .locator('input[type="radio"][value="cross-choice"]')
    .check();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.locator('[data-part="drill"]')).toContainText(
    "Practice: choose the cross",
  );
  const shown = await readyScramble(page);
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await expect(page.locator("main")).toHaveAttribute(
    "data-phase",
    "inspecting",
  );
  const picks = page.locator('[data-action="cross-pick"]');
  await expect(picks).toHaveCount(2);
  await expect(picks.nth(0)).toHaveAttribute("data-colour", "white");
  await expect(picks.nth(1)).toHaveAttribute("data-colour", "yellow");
  await page.keyboard.press("KeyY");
  const lengths = crossLengths(shown, ["U", "D"]);
  const result = page.locator('[data-part="choice-result"]');
  await expect(result).toContainText(
    `white ${lengths?.U} yellow ${lengths?.D}`,
  );
  const over = (lengths?.D ?? 0) - Math.min(lengths?.U ?? 0, lengths?.D ?? 0);
  await expect(result.locator('[data-part="choice-over"]')).toHaveText(
    `+${over}`,
  );
  await expect(result.locator("[data-picked]")).toHaveAttribute(
    "data-colour",
    "yellow",
  );
  // The next scramble comes; no solve was kept, and no inspection is running.
  await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  await expect.poll(() => readyScramble(page)).not.toBe(shown);
  await expect(
    page.locator('[data-part="solves"] [data-solve-id]'),
  ).toHaveCount(0);
  await expect(page.locator('[data-part="notice"]')).toHaveCount(0);

  // By pointer too: the word of a colour picks it.
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await picks.nth(0).click();
  await expect(result.locator("[data-picked]")).toHaveAttribute(
    "data-colour",
    "white",
  );
});

test("F2L pictures turn to another cross colour, remembered", async ({
  page,
}) => {
  await enableAlgorithms(page);
  await page.goto("/#/train/f2l/learn", { waitUntil: "domcontentloaded" });
  const first = page.locator('[data-part="train-case-list"] li').first();
  // The colour is said and changed in the open case, under its name.
  await expect(page.locator('[data-action="train-cross"]')).toHaveCount(0);
  await first.locator("button").first().click();
  const word = page.locator(
    '[data-part="train-case"] [data-action="train-cross"]',
  );
  await expect(word).toHaveAttribute("data-colour", "white");
  await expect(word).toHaveText("White cross");
  // The case is new: its picture is drawn in lines of the stickers' colours.
  const fills = () =>
    first
      .locator('path[stroke^="var(--pz"]')
      .evaluateAll((items) => items.map((item) => item.getAttribute("stroke")));
  const white = await fills();
  expect(white.length).toBeGreaterThan(20);
  await choose(word, "yellow");
  await expect(word).toHaveAttribute("data-colour", "yellow");
  const yellow = await fills();
  expect(yellow).not.toEqual(white);
  // The same stickers stay grey, so the case and its slot are the same: only colours move.
  expect(yellow.map((fill) => fill === "var(--pz-grey)")).toEqual(
    white.map((fill) => fill === "var(--pz-grey)"),
  );
  await page.reload();
  await first.locator("button").first().click();
  await expect(word).toHaveAttribute("data-colour", "yellow");
});
