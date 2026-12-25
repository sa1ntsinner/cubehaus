import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { test as base, expect } from "./fixtures";
import {
  enableAlgorithms,
  keyboardSolve,
  openExercise,
  sessionButton,
} from "./helpers";

// The activity record (packages/core activity.ts): time counts only for what was done,
// it outlives a reload, it is in the backup file, and it can be stopped and deleted.
const test = base.extend({
  page: async ({ page }, use) => {
    await enableAlgorithms(page);
    await use(page);
  },
});

type Row = { id: string; section: string; active_ms: number; counts: string };

/** The activity rows of the backup file (Settings › Data), then back to `hash`. */
async function activity(page: Page, section: string, hash: string) {
  await page.evaluate(() => {
    location.hash = "#/settings/data";
  });
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.locator('[data-action="backup-save"]').click(),
  ]);
  const path = await file.path();
  const backup = JSON.parse(await readFile(path, "utf8"));
  await page.evaluate((to) => {
    location.hash = to;
  }, hash);
  return (backup.tables.activity as Row[]).filter(
    (row) => row.section === section,
  );
}

const pll = "#/trainers/pll/practice";
const task = (page: Page) =>
  page.locator('[data-part="tr-task"][data-trainer="pll"]');

async function openPll(page: Page) {
  await page.evaluate((hash) => {
    location.hash = hash;
  }, pll);
  await expect(task(page)).toHaveAttribute("data-phase", "ask");
  await page.locator('[data-action="rec-mode"][data-mode="all"]').click();
  await page.locator('[data-action="rec-mode"][data-mode="all"]').blur();
  await expect(task(page)).toHaveAttribute("data-phase", "ask");
}

async function answerRight(page: Page) {
  await expect(task(page)).toHaveAttribute("data-phase", "ask", {
    timeout: 5000,
  });
  const right = (await task(page).getAttribute("data-test-answer")) as string;
  await page.keyboard.type(right);
  await expect(page.locator('[data-part="tr-time"]')).toContainText(right);
}

test("trainer rounds count, sitting idle does not, and the stretch outlives a reload", async ({
  page,
}) => {
  await openPll(page);
  // On the trainer, the mouse moving, nothing answered: no time.
  for (let i = 0; i < 4; i++) {
    await page.mouse.move(100 + i * 40, 200);
    await page.waitForTimeout(300);
  }
  expect(await activity(page, "pll", pll)).toEqual([]);

  await openPll(page);
  await page.waitForTimeout(800);
  await answerRight(page);
  await answerRight(page);
  const [row] = await activity(page, "pll", pll);
  expect(JSON.parse(row?.counts ?? "{}")).toEqual({ right: 2 });
  expect(row?.active_ms).toBeGreaterThanOrEqual(800);
  expect(row?.active_ms).toBeLessThan(30_000);

  // Idle again on the trainer: the stretch does not grow.
  await expect(task(page)).toHaveAttribute("data-phase", "ask");
  await page.waitForTimeout(2_000);
  await page.reload();
  await expect(task(page)).toHaveAttribute("data-phase", "ask");
  const after = await activity(page, "pll", pll);
  expect(after).toEqual([row]);
});

test("Practice opens Cross, and it stands first among what was used last", async ({
  page,
}) => {
  await expect(sessionButton(page)).toBeEnabled();
  await page.locator('[data-action="trainers"]').click();
  await expect(page.locator('[data-part="practice"]')).toBeVisible();
  await openExercise(page, "cross-cross");
  const cross = page.locator('[data-part="tr-task"][data-trainer="cross"]');
  await expect(cross).toHaveAttribute("data-phase", "ready");
  for (const phase of ["inspect", "execute", "answer"]) {
    await page.locator('[data-action="tr-primary"]').click();
    await expect(cross).toHaveAttribute("data-phase", phase);
  }
  await page.locator('[data-action="tr-solved"]').click();
  await expect(cross).toHaveAttribute("data-phase", "revealed");
  const [row] = await activity(page, "cross", "#/trainers");
  expect(JSON.parse(row?.counts ?? "{}")).toEqual({ right: 1 });
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("cubehaus.practice.recent") ?? "[]"),
    ),
  ).toEqual(["#/trainers/cross/practice/cross"]);
});

test("the timer still records practice when reached through an unknown hash", async ({
  page,
}) => {
  await page.goto("/#/progress/missing");
  await expect(sessionButton(page)).toBeEnabled();
  await keyboardSolve(page);
  const [row] = await activity(page, "timer", "#/");
  expect(JSON.parse(row?.counts ?? "{}")).toEqual({ solves: 1 });
});

test("timer solves count with their time; the switch stops recording and deletes on request", async ({
  page,
}) => {
  await page.evaluate(() => {
    location.hash = "#/";
  });
  await keyboardSolve(page);
  await keyboardSolve(page);
  const [row] = await activity(page, "timer", "#/");
  expect(JSON.parse(row?.counts ?? "{}")).toEqual({ solves: 2 });
  expect(row?.active_ms).toBeGreaterThanOrEqual(200);

  await page.evaluate(() => {
    location.hash = "#/settings/data";
  });
  const record = page.getByRole("switch", { name: "Record practice" });
  await expect(record).toHaveAttribute("aria-checked", "true");
  await record.click();
  await expect(record).toHaveAttribute("aria-checked", "false");

  // Off: a solve adds nothing.
  await page.evaluate(() => {
    location.hash = "#/";
  });
  await keyboardSolve(page);
  expect(await activity(page, "timer", "#/settings/data")).toEqual([row]);

  await page.locator('[data-action="activity-delete"]').click();
  await page.locator('[data-action="activity-delete-confirm"]').click();
  await expect(page.locator('[data-from="activity"]')).toHaveText(
    "Practice record deleted.",
  );
  expect(await activity(page, "timer", "#/settings/data")).toEqual([]);
});
