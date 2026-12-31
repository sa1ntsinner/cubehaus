import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { PLL_BOOK } from "../src/trainers/pll-book";
import { expect, test } from "./fixtures";
import {
  backToTheSolve,
  chooseExercise,
  spaceStarts,
  stubClipboard,
} from "./helpers";

// Every control of the timer's page pressed, then left each way a person leaves (Esc, Esc
// twice, a press on the page beside it, Back), and Space pressed at once: the next attempt
// must start as if nothing had been opened. Then the same one level deeper, through each
// control of whatever the first one opened. Found by the owner on 2026-12-02: a solve's
// window closed with Esc, and Space picked a line instead of starting. Off by default:
//   PW_SWEEP=1 pnpm exec playwright test e2e/sweep.spec.ts --workers 2
// Findings go to test-results/sweep/<name>.json; the test fails when there are any.
test.skip(!process.env.PW_SWEEP, "the sweep runs only when PW_SWEEP is set");
test.beforeEach(({ context }) => stubClipboard(context));

const starts = ["/?state=session", "/?seed=8", "/?state=one", "/?state=empty"];
const leaves = ["esc", "esc-esc", "beside", "back"] as const;
// Out of the reconstruction editor (a solve's window turned into it): Esc goes back to the
// solve first, so it takes one more; its own × closes the window from inside the editor.
const editorLeaves = ["esc-esc-esc", "beside", "back", "close"] as const;
type Leave = (typeof leaves)[number] | (typeof editorLeaves)[number];
const EDITOR = '[data-action="recon-open"]';
const AVERAGE = '[data-action="solve-average"]';

test("the sweep copies a solve into its test clipboard", async ({ page }) => {
  await fresh(page, "/?state=one");
  expect(await page.evaluate(() => Object.hasOwn(navigator, "clipboard"))).toBe(
    true,
  );
  await page.locator('[data-action="solve-show"]').first().press("Enter");
  await page.locator('[data-action="solve-more"]').click();
  await page.locator('[data-action="solve-copy"]').click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .not.toBe("");
});

for (const [trainer, control] of [
  ["xcross", '[data-action="tr-primary"]'],
  ["pair", '[data-action="tr-place"]'],
  ["pll", '[data-action="rec-pick"]'],
  ["oll", '[data-action="rec-pick"]'],
] as const) {
  test(`Space starts after leaving ${trainer} practice and guide`, async ({
    page,
  }) => {
    await fresh(page, "/?state=train-learn&test-seed=29");
    await page.evaluate((id) => {
      location.hash = `#/trainers/${id}/practice`;
    }, trainer);
    await page.locator(control).first().click();
    if (trainer !== "pll" || PLL_BOOK) {
      await chooseExercise(page, "guide");
      await expect(page.locator('[data-part="tr-guide"]')).toBeVisible();
      await page.goBack();
    }
    await expect(page.locator('[data-part="tr-task"]')).toHaveAttribute(
      "data-trainer",
      trainer,
    );
    await leave(page, "esc");
    await expect(page.locator("main[data-phase]")).toHaveAttribute(
      "data-phase",
      "idle",
    );
    await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
    );
    expect(await spaceStarts(page)).toBeNull();
  });
}

/** The controls in view, each with a selector that finds it again after a reload. */
const controls = (page: Page, within: string) =>
  page.evaluate((within) => {
    const root = document.querySelector(within) ?? document.body;
    const seen = new Set<string>();
    const out: { selector: string; name: string }[] = [];
    for (const element of root.querySelectorAll<HTMLElement>(
      "button, a[href], [role='button'], [role='option'], [role='tab'], [data-action], summary",
    )) {
      if (
        element instanceof HTMLAnchorElement &&
        element.origin !== location.origin
      )
        continue;
      if (element.closest('input[type="file"], [data-action="import-file"]'))
        continue;
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (getComputedStyle(element).visibility === "hidden") continue;
      const action = element.getAttribute("data-action");
      const part = element.getAttribute("data-part");
      const base = action
        ? `[data-action="${action}"]`
        : part
          ? `[data-part="${part}"]`
          : null;
      if (!base) continue;
      // The nth of its kind in view: lists repeat one action per line.
      const same = [...root.querySelectorAll<HTMLElement>(base)].filter(
        (other) => {
          const b = other.getBoundingClientRect();
          return b.width > 0 && b.height > 0;
        },
      );
      const nth = same.indexOf(element);
      if (nth > 2) continue;
      const selector = `${within} ${base} >> nth=${nth}`;
      if (seen.has(selector)) continue;
      seen.add(selector);
      out.push({ selector, name: `${action ?? part}${nth ? `#${nth}` : ""}` });
    }
    return out;
  }, within);

async function fresh(page: Page, url: string) {
  await page.goto("about:blank");
  await page.goto(url).catch((error) => {
    // A Back that was still on its way lands here in Chromium. Ask for the page again.
    if (!/interrupted by another navigation/.test(String(error))) throw error;
    return page.goto(url);
  });
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 15_000 },
  );
  await page.locator("main").focus();
}

async function leave(page: Page, how: Leave) {
  if (how === "esc") await page.keyboard.press("Escape");
  else if (how === "esc-esc") {
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  } else if (how === "esc-esc-esc") {
    for (let press = 0; press < 3; press++) await page.keyboard.press("Escape");
  } else if (how === "close")
    await page
      .locator('dialog[open] [data-action="dialog-close"]')
      .last()
      .click({ timeout: 1500 })
      .catch(() => {});
  else if (how === "beside") await page.mouse.click(6, 6);
  else if (how === "back") await page.goBack({ timeout: 2000 }).catch(() => {});
}

async function leaveSolveAverage(page: Page, how: Leave) {
  if (how === "back") {
    await leave(page, how);
    return;
  }
  await expect(
    page.locator('dialog[data-part="average-window"]'),
  ).toBeVisible();
  const first = how === "beside" ? "beside" : "esc";
  await leave(page, first);
  // This exit returns to the solve. Wait for the handoff before trying its exit.
  await expect(page.locator('dialog[data-part="solve-window"]')).toBeVisible();
  if (how === "beside" || how === "esc-esc") await leave(page, first);
}

// The window for one's own scramble (Shift+E) is opened by a key, not by a control of the
// page, so the sweep above never reaches it: its controls, and the editor's inside it, with
// a draft kept from before that has every control showing.
const OWN = "dialog[data-own]";
const OWN_DRAFT = JSON.stringify({
  scramble: "R U R' U' F2 D L2 B",
  time: "9.87",
  text: "B' L2 D' F2 U R U' R'",
  size: null,
});
test("after any control of the own scramble's window and any way out, Space starts", async ({
  page,
}) => {
  test.setTimeout(30 * 60_000);
  // Back leaves the app for the blank page each start comes from, which has no storage.
  await page.addInitScript((draft) => {
    if (location.protocol.startsWith("http"))
      localStorage.setItem("cubehaus.recon.own", draft);
  }, OWN_DRAFT);
  const findings: { path: string; leave: Leave; problem: string }[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const open = async () => {
    await fresh(page, "/?state=session");
    await page.keyboard.press("Shift+KeyE");
    await expect(page.locator(OWN)).toBeVisible();
    await page.waitForTimeout(350);
  };
  const press = async (selector: string) =>
    page
      .locator(selector)
      .click({ timeout: 1500 })
      .then(
        () => true,
        () => false,
      );
  const check = async (label: string, how: Leave) => {
    errors.length = 0;
    await leave(page, how);
    await page.waitForTimeout(50);
    const problem = await spaceStarts(page);
    if (problem) findings.push({ path: label, leave: how, problem });
    for (const error of errors.splice(0))
      findings.push({ path: label, leave: how, problem: `error: ${error}` });
  };

  await open();
  const first = await controls(page, OWN);
  expect(first.length).toBeGreaterThan(4);
  for (const control of first)
    for (const how of leaves) {
      await open();
      if (!(await press(control.selector))) continue;
      await page.waitForTimeout(350);
      await check(control.name, how);
    }
  await open();
  await page.locator(EDITOR).click();
  await expect(page.locator(`${OWN} [data-part="recon-field"]`)).toBeVisible();
  const inner = (await controls(page, OWN)).slice(0, 20);
  for (const how of editorLeaves) {
    await open();
    await page.locator(EDITOR).click();
    await page.waitForTimeout(350);
    await check("recon-open", how);
  }
  for (const control of inner)
    for (const how of editorLeaves) {
      await open();
      await page.locator(EDITOR).click();
      await page.waitForTimeout(350);
      if (!(await press(control.selector))) continue;
      await page.waitForTimeout(350);
      await check(`recon-open > ${control.name}`, how);
    }
  expect(findings, JSON.stringify(findings, null, 1)).toEqual([]);
});

// Each start is cut into shares that run side by side: a share takes every sixth control.
const SHARES = 6;
test.describe.configure({ mode: "parallel" });
for (const start of starts)
  for (let share = 0; share < SHARES; share++)
    test(`after any control and any way out, Space starts: ${start} ${share}`, async ({
      page,
      baseURL,
    }, testInfo) => {
      test.setTimeout(120 * 60_000);
      const findings: { path: string; leave: Leave; problem: string }[] = [];
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("dialog", (dialog) => void dialog.dismiss().catch(() => {}));
      page.context().on("page", (other) => {
        if (other !== page) void other.close().catch(() => {});
      });
      const origin = new URL(baseURL ?? "").origin;
      await page.context().route(
        (url) => !url.href.startsWith(origin),
        (route) => route.abort(),
      );

      await fresh(page, start);
      const first = (await controls(page, "body")).filter(
        (_, index) => index % SHARES === share,
      );
      const tried = new Set<string>();
      const run = async (
        path: { selector: string; name: string }[],
        ways: readonly Leave[] = leaves,
      ) => {
        for (const how of ways) {
          const label = path.map((step) => step.name).join(" > ");
          if (tried.has(`${label}|${how}`)) continue;
          tried.add(`${label}|${how}`);
          await fresh(page, start);
          let pressed = true;
          for (const step of path) {
            const target = page.locator(step.selector);
            if (!(await target.count())) {
              pressed = false;
              break;
            }
            await target.click({ timeout: 1500 }).catch(() => {
              pressed = false;
            });
            if (!pressed) break;
            await page.waitForTimeout(350);
          }
          if (!pressed) continue;
          errors.length = 0;
          if (path.at(-1)?.selector.includes(AVERAGE))
            await leaveSolveAverage(page, how);
          else await leave(page, how);
          // A person's fastest: Space follows Esc within a few frames.
          await page.waitForTimeout(50);
          // Two Escapes close a window and the sheet it stood over.
          const left =
            how === "esc-esc" || how === "esc-esc-esc"
              ? await page.evaluate(
                  () =>
                    document
                      .querySelector("dialog[open]:not([data-leaving])")
                      ?.getAttribute("data-part") ?? null,
                )
              : null;
          const problem = left
            ? `Escapes left ${left} open`
            : await spaceStarts(page);
          if (
            problem &&
            !(
              (how === "esc" || how === "beside") &&
              (await backToTheSolve(page, label))
            )
          )
            findings.push({ path: label, leave: how, problem });
          for (const error of errors.splice(0))
            findings.push({
              path: label,
              leave: how,
              problem: `error: ${error}`,
            });
        }
      };

      const dir = join(testInfo.project.outputDir, "sweep");
      await mkdir(dir, { recursive: true });
      const save = () =>
        writeFile(
          join(
            dir,
            `${start.replace(/\W+/g, "-")}-${share}-${testInfo.project.name}.json`,
          ),
          JSON.stringify({ start, tried: tried.size, findings }, null, 1),
        );
      for (const control of first) {
        await save();
        await run([control]);
        // What it opened: a sheet, a menu, a window. Its controls, one level down.
        await fresh(page, start);
        const target = page.locator(control.selector);
        if (!(await target.count())) continue;
        if (
          !(await target.click({ timeout: 1500 }).then(
            () => true,
            () => false,
          ))
        )
          continue;
        await page.waitForTimeout(350);
        const opened = await page.evaluate(() => {
          const dialogs = [...document.querySelectorAll("dialog[open]")];
          const top = dialogs[dialogs.length - 1];
          if (top)
            return `dialog[data-part="${top.getAttribute("data-part")}"]`;
          return document.querySelector('[role="menu"], [role="listbox"]')
            ? '[role="menu"], [role="listbox"]'
            : null;
        });
        if (!opened || /^(#\/?)?$/.test(new URL(page.url()).hash) === false)
          continue;
        const inner = (await controls(page, opened)).slice(0, 14);
        for (const second of inner) await run([control, second]);
        // A solve's window has a third level: the reconstruction editor. The editor
        // itself, then each of its controls, left by every way out of it.
        const word = inner.find((second) => second.selector.includes(EDITOR));
        if (!word) continue;
        await run([control, word], editorLeaves);
        await fresh(page, start);
        await page.locator(control.selector).click({ timeout: 1500 });
        await page.waitForTimeout(350);
        if (
          !(await page
            .locator(word.selector)
            .click({ timeout: 1500 })
            .then(
              () => true,
              () => false,
            ))
        )
          continue;
        await page.waitForTimeout(350);
        const editor = (await controls(page, opened)).slice(0, 20);
        for (const third of editor)
          await run([control, word, third], editorLeaves);
      }

      await save();
      expect(findings, JSON.stringify(findings, null, 1)).toEqual([]);
    });
