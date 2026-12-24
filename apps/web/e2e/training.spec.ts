import { readFile } from "node:fs/promises";
import { solveCross, solveXCross } from "@cubehaus/cube";
import { kpuzzle333 } from "@cubehaus/scramble/cubing";
import { classifyLL, lastLayerCases } from "@cubehaus/scramble/last-layer";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  action,
  choose,
  createSession,
  inspectionOff,
  keyboardSolve,
  sessionButton,
  switchSession,
} from "./helpers";

// Drill scrambles on the ordinary timer: the sheet, the line under the
// scramble, the cross solution, and the scramble saved with the solve.

const sheet = (page: Page) => page.locator('dialog[data-part="training"]');
const line = (page: Page) => page.locator('[data-part="drill"]');
const scramble = (page: Page) => page.locator('[data-part="scramble"]');
const solution = (page: Page) => page.locator('[data-part="drill-solution"]');
const caseButton = (page: Page, name: string) =>
  sheet(page)
    .locator('[data-part="training-case-list"] button')
    .filter({
      has: page.locator("span", { hasText: new RegExp(`^${name}$`) }),
    });

async function readyScramble(page: Page) {
  await expect(scramble(page)).toHaveAttribute("data-ready", "true", {
    timeout: 15_000,
  });
  return ((await scramble(page).textContent()) ?? "").trim();
}

async function pickDrill(page: Page, value: string) {
  await sheet(page).locator(`input[type="radio"][value="${value}"]`).check();
}

async function closeSheet(page: Page) {
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await inspectionOff(page);
});

test("a late PLL scramble never replaces the OLL case picked after it", async ({
  page,
}) => {
  const { oll, pll } = lastLayerCases();
  const oll27 = oll.find((c) => c.label === "OLL 27")?.id;
  const h = pll.find((c) => c.label === "H")?.id;
  await readyScramble(page);

  await page.keyboard.press("KeyL");
  await expect(sheet(page)).toBeVisible();
  // PLL with nothing picked: no scramble, and the timer does not start.
  await pickDrill(page, "pll");
  await expect(sheet(page).locator('[data-part="training-empty"]')).toHaveText(
    "Pick at least one case.",
  );
  // H alone is asked for, then OLL 27 at once, before H's scramble can arrive.
  await caseButton(page, "H").click();
  await expect(caseButton(page, "H")).toHaveAttribute("aria-pressed", "true");
  await pickDrill(page, "oll");
  // Every OLL case has its number; the search also knows the edges' shape.
  const listed = sheet(page).locator(
    '[data-part="training-case-list"] button span',
  );
  await expect(listed).toHaveCount(57);
  await expect(listed.first()).toHaveText("OLL 1");
  await sheet(page).locator('[data-part="training-query"]').fill("dot");
  await expect(listed).toHaveText([
    "OLL 1",
    "OLL 2",
    "OLL 3",
    "OLL 4",
    "OLL 17",
    "OLL 18",
    "OLL 19",
    "OLL 20",
  ]);
  await sheet(page).locator('[data-part="training-query"]').fill("27");
  await caseButton(page, "OLL 27").click();
  await expect(caseButton(page, "OLL 27")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await closeSheet(page);

  // One case picked: the line names it.
  await expect(line(page)).toContainText("Practice: OLL 27");
  const shown = await readyScramble(page);
  const puzzle = await kpuzzle333();
  // Written for the cube as held while solving: the case is on the top as scrambled.
  const held = shown;
  expect(classifyLL(puzzle.defaultPattern().applyAlg(held)).oll).toBe(oll27);
  expect(classifyLL(puzzle.defaultPattern().applyAlg(held)).pll).not.toBe(h);
  // The picture shows that hold (yellow on top, green in front by default): the bottom
  // is white and whole, the top layer is the one mixed.
  const picture = page.locator(
    '[data-part="scramble-picture"] [data-part="picture-drawing"]',
  );
  await expect(picture.locator('[data-tile="U-4"]')).toHaveAttribute(
    "data-sticker",
    "D",
  );
  await expect(picture.locator('[data-tile="F-4"]')).toHaveAttribute(
    "data-sticker",
    "F",
  );
  const bottom = await picture
    .locator('[data-tile^="D-"]')
    .evaluateAll((tiles) =>
      tiles.map((tile) => tile.getAttribute("data-sticker")),
    );
  expect(bottom).toEqual(Array(9).fill("U"));

  await keyboardSolve(page);
  await expect(page.locator("[data-solve-id]")).toHaveCount(1);
  await page.goto("/#/settings/data");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator('[data-action="backup-save"]').click(),
  ]);
  const backup = JSON.parse(
    await readFile((await download.path()) as string, "utf8"),
  ) as { tables: { solve: { scramble: string; import_extra: string }[] } };
  const stored = backup.tables.solve[0]?.scramble ?? "";
  expect(stored).toBe(shown);
  // The solve says which drill it was made on.
  expect(JSON.parse(backup.tables.solve[0]?.import_extra ?? "{}")).toEqual({
    v: 1,
    drill: "oll",
  });
  // Replayed on a solved cube, the stored scramble makes OLL 27.
  expect(classifyLL(puzzle.defaultPattern().applyAlg(stored)).oll).toBe(oll27);
  // The setting row names the drill and leads back to the sheet.
  await page
    .locator('[data-part="settings-sections"] [data-section="timer"]')
    .click();
  await expect(page.locator('[data-part="training-current"]')).toHaveText(
    "OLL, 1 case",
  );
});

test("a drill with no case picked keeps the timer from starting", async ({
  page,
}) => {
  await readyScramble(page);
  await page.keyboard.press("KeyL");
  await pickDrill(page, "pll");
  await closeSheet(page);
  await expect(scramble(page)).toHaveText("Pick at least one case.");
  // Words in the scramble's place keep their spaces (the moves' gaps are tightened).
  await expect(scramble(page)).toHaveCSS("word-spacing", "0px");
  await expect(line(page)).toContainText("PLL, no case picked");
  await page.keyboard.down("Space");
  await page.waitForTimeout(400);
  await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  await page.keyboard.up("Space");
});

test("PLL cases start from what is being learnt, and empty words open the picker", async ({
  page,
}) => {
  // T is being learnt.
  await page.goto("/#/train/pll/learn");
  await page
    .locator('[data-part="train-case-list"] li button[aria-label^="T,"]')
    .first()
    .click();
  const learning = page.locator(
    '[data-part="train-case"] [data-action="know"][data-know="learning"]',
  );
  await learning.click();
  await expect(learning).toHaveAttribute("aria-checked", "true");
  // Back on the timer at once, as a new page: L waits for the history to open, not lost.
  await page.goto("/");
  await readyScramble(page);
  await page.keyboard.press("KeyL");
  await expect(sheet(page)).toBeVisible();
  await pickDrill(page, "pll");
  await expect(caseButton(page, "T")).toHaveAttribute("aria-pressed", "true");
  await closeSheet(page);
  await expect(line(page)).toContainText("Practice: PLL T");
  // Nothing picked: the line is still the plate that opens the picker.
  await page.keyboard.press("KeyL");
  await expect(sheet(page)).toBeVisible();
  await sheet(page).locator('[data-action="training-none"]').click();
  await closeSheet(page);
  await action(page, "drill-change").click();
  await expect(sheet(page)).toBeVisible();
});

test("the cross and xcross solutions follow the scramble, back and forth", async ({
  page,
}) => {
  await readyScramble(page);
  await page.keyboard.press("KeyL");
  await pickDrill(page, "easy-cross");
  await choose(sheet(page).locator('[data-action="training-length"]'), "5");
  await choose(sheet(page).locator('[data-action="training-face"]'), "D");
  await closeSheet(page);
  await expect(line(page)).toContainText("Practice: yellow cross in 5 moves");

  const first = await readyScramble(page);
  expect(solveCross(first, "D").length).toBe(5);
  await page.keyboard.press("KeyV");
  await expect(solution(page)).toHaveAttribute("data-state", "found");
  await expect(solution(page)).toHaveText(/ \(5\)$/);
  await page.keyboard.press("KeyV");
  await expect(solution(page)).toHaveCount(0);

  // A new scramble hides it; a step back finds the first again.
  // The old scramble stays on show until the new one is made.
  await page.keyboard.press("ArrowRight");
  await expect(scramble(page)).not.toHaveText(first);
  const second = await readyScramble(page);
  expect(solveCross(second, "D").length).toBe(5);
  await page.keyboard.press("ArrowLeft");
  await expect(scramble(page)).toHaveText(first);
  await action(page, "drill-solution").click();
  await expect(solution(page)).toHaveText(/ \(5\)$/);

  // Xcross in three on the same face: the slot is named by its two faces.
  await action(page, "drill-change").click();
  await pickDrill(page, "easy-xcross");
  await choose(sheet(page).locator('[data-action="training-length"]'), "3");
  await closeSheet(page);
  await expect(line(page)).toContainText("Practice: yellow x-cross in 3 moves");
  const xcross = await readyScramble(page);
  expect(solveXCross(xcross, "D")?.length).toBe(3);
  await page.keyboard.press("KeyV");
  await expect(solution(page)).toHaveText(/ \(3\)\s·\s[UDFBRL]{2}\sslot$/);

  // Another puzzle has official scrambles and no drill; back, the drill waits as left.
  await createSession(page, "Two", "222");
  await expect(line(page)).toHaveCount(0);
  await readyScramble(page);
  await switchSession(page, "3×3");
  await expect(line(page)).toContainText("Practice: yellow x-cross in 3 moves");
  await expect(scramble(page)).toHaveText(xcross);
  await page.reload();
  await expect(line(page)).toContainText("Practice: yellow x-cross in 3 moves");
});

test("a search that runs too long ends and leaves the timer working", async ({
  page,
}) => {
  await page.goto("/?solver-timeout=1");
  // A scramble made ahead by the page before shows at once; the drills wait for the store.
  await expect(sessionButton(page)).toBeEnabled();
  await readyScramble(page);
  await page.keyboard.press("KeyL");
  await pickDrill(page, "cross-solved");
  await closeSheet(page);
  await expect(line(page)).toContainText("Practice: white cross solved");
  await readyScramble(page);
  await page.keyboard.press("KeyV");
  await expect(solution(page)).toHaveAttribute("data-state", "failed");
  await expect(solution(page)).toContainText("Not found.");
  await expect(action(page, "drill-retry")).toBeVisible();
  await keyboardSolve(page);
  await expect(page.locator("[data-solve-id]")).toHaveCount(1);
});

test.describe("on a phone", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("the drill is picked from Settings by touch", async ({ page }) => {
    await page.goto("/#/settings");
    await expect(page.locator('[data-part="training-current"]')).toHaveText(
      "WCA",
    );
    await page.locator('[data-action="training-open"]').tap();
    await expect(sheet(page)).toBeVisible();
    await sheet(page).locator('input[value="pll"]').tap();
    await caseButton(page, "T").tap();
    await expect(caseButton(page, "T")).toHaveAttribute("aria-pressed", "true");
    await sheet(page).locator('[data-action="dialog-close"]').tap();
    await expect(sheet(page)).toHaveCount(0);
    await expect(line(page)).toContainText("Practice: PLL T");
    const shown = await readyScramble(page);
    const puzzle = await kpuzzle333();
    const t = lastLayerCases().pll.find((c) => c.label === "T")?.id;
    expect(classifyLL(puzzle.defaultPattern().applyAlg(shown)).pll).toBe(t);
    const box = await line(page).boundingBox();
    expect(box?.width ?? 0).toBeLessThanOrEqual(390);
  });
});
