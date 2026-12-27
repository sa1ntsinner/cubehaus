import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CDPSession, Page } from "@playwright/test";
import { PLL_BOOK } from "../src/trainers/pll-book";
import { expect, test } from "./fixtures";
import { backToTheSolve, chooseExercise, stubClipboard } from "./helpers";

// The sweep (sweep.spec.ts) for a finger on a phone: every control of the timer's page
// tapped, and every control of what it opened, then left each way a finger leaves (the
// sheet's own way back, a tap beside it, the system's Back), and a finger put down on the
// time: the next attempt must begin. Chromium only (a held touch is sent over CDP). Off by
// default:
//   PW_SWEEP=1 pnpm exec playwright test e2e/sweep-touch.spec.ts --project chromium
// Findings go to test-results/sweep-touch/<name>.json; the test fails when there are any.
test.skip(!process.env.PW_SWEEP, "the sweep runs only when PW_SWEEP is set");
test.beforeEach(({ context }) => stubClipboard(context));
test.use({
  hasTouch: true,
  isMobile: ({ browserName }, use) => use(browserName !== "firefox"),
  viewport: { width: 390, height: 844 },
});

const starts = ["/?state=session", "/?seed=8", "/?state=one", "/?state=empty"];
const leaves = ["close", "beside", "back"] as const;
type Leave = (typeof leaves)[number];
// A sheet goes down on its spring (442 ms at most); a finger comes back no sooner than
// this after the tap that closed it.
const AFTER_LEAVE_MS = 150;

for (const trainer of ["xcross", "pair", "pll", "oll"]) {
  test(`tap through ${trainer} practice and guide back to the timer`, async ({
    page,
    browserName,
  }) => {
    await page.goto(
      `/?state=train-learn&test-seed=29#/trainers/${trainer}/practice`,
    );
    if (trainer !== "pll" || PLL_BOOK) {
      await chooseExercise(page, "guide");
      await expect(page.locator('[data-part="tr-guide"]')).toBeVisible();
      await page.goBack();
    }
    await expect(page.locator('[data-part="tr-task"]')).toHaveAttribute(
      "data-phase",
      /^(ready|plan|ask)$/,
    );
    await page.locator('[data-action="train-close"]:visible').tap();
    await expect(page.locator("main[data-phase]")).toHaveAttribute(
      "data-phase",
      "idle",
    );
    await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
    );
    if (browserName === "chromium") {
      const cdp = await page.context().newCDPSession(page);
      expect(await fingerStarts(page, cdp)).toBeNull();
      await cdp.detach();
    }
  });
}

// ponytail: the same list as sweep.spec.ts's `controls`, kept apart while that file is
// being changed elsewhere; one helper when both have settled.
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
  await page.goto(url);
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 15_000 },
  );
}

async function leave(page: Page, how: Leave) {
  if (how === "close") {
    // The way back the sheet shows: its ×, or the word that leads to the timer.
    const way = page
      .locator(
        '[data-action="dialog-close"], [data-action="settings-close"], [data-action="switch-close"]',
      )
      .last();
    if (await way.count()) await way.tap({ timeout: 1500 }).catch(() => {});
    else await page.goBack({ timeout: 2000 }).catch(() => {});
  } else if (how === "beside") {
    // Above the sheet on top: a tall one (an ao12 on a phone) reaches above y 60.
    const top = await page.evaluate(() => {
      const open = Array.from(document.querySelectorAll("dialog[open]")).at(-1);
      return open?.firstElementChild?.getBoundingClientRect().top ?? null;
    });
    await page.touchscreen.tap(
      6,
      top !== null && top < 70 ? Math.max(2, top - 10) : 60,
    );
  } else await page.goBack({ timeout: 2000 }).catch(() => {});
}

/**
 * A finger held on the time, right now: does an attempt begin? Says what stood in the way
 * if not; null when it began, or when a touch there is not the timer's (another screen, a
 * sheet still up, a typed result, an attempt under way).
 */
async function fingerStarts(
  page: Page,
  cdp: CDPSession,
): Promise<string | null> {
  const before = await page.evaluate(() => {
    const time = document.querySelector('main [data-part="time"]');
    const box = time?.getBoundingClientRect();
    const x = box ? box.left + box.width / 2 : 0;
    const y = box ? box.top + box.height / 2 : 0;
    const top = box ? document.elementFromPoint(x, y) : null;
    return {
      x,
      y,
      hash: location.hash,
      typing: !!document.querySelector('[data-part="entry-input"]'),
      phase: document.querySelector("main")?.getAttribute("data-phase"),
      covered:
        !top?.closest("main") ||
        !!document.querySelector(
          'dialog[open]:not([data-leaving]), [data-part="switch"], [data-part="screen-layer"]',
        ),
    };
  });
  if (before.typing || before.covered || !/^(#\/?)?$/.test(before.hash))
    return null;
  if (before.phase !== "idle" && before.phase !== "stopped") return null;
  const touch = (type: "touchStart" | "touchEnd") =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        type === "touchStart" ? [{ x: before.x, y: before.y, id: 1 }] : [],
    });
  const phase = () =>
    page.evaluate(
      () => document.querySelector("main")?.getAttribute("data-phase") ?? "",
    );
  await touch("touchStart");
  await page.waitForTimeout(700);
  const held = await phase();
  await touch("touchEnd");
  await page.waitForTimeout(150);
  const after = await phase();
  const began = /^(holding|ready|inspecting|running)$/;
  if (began.test(held) || began.test(after)) {
    // The clock is running: a tap stops it, so the next scenario starts clean.
    if (after === "running") await page.touchscreen.tap(before.x, before.y);
    return null;
  }
  const state = await page.evaluate(() => ({
    dialog:
      document.querySelector("dialog[open]")?.getAttribute("data-part") ?? null,
    focus:
      document.activeElement?.getAttribute("data-action") ??
      document.activeElement?.getAttribute("data-part") ??
      document.activeElement?.tagName ??
      null,
  }));
  return `a held finger did not start: phase ${after}, dialog ${state.dialog}, focus ${state.focus}`;
}

// The window for one's own scramble opens from the session's held menu, which a tap never
// reaches: each of its controls tapped, with a draft kept from before that shows them all,
// then left each way a finger leaves.
test("after any tap in the own scramble's window and any way out, a finger starts", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "a held touch is sent over CDP");
  test.setTimeout(30 * 60_000);
  // Back leaves the app for the blank page each start comes from, which has no storage.
  await page.addInitScript(() => {
    if (!location.protocol.startsWith("http")) return;
    localStorage.setItem(
      "cubehaus.recon.own",
      JSON.stringify({
        scramble: "R U R' U' F2 D L2 B",
        time: "9.87",
        text: "B' L2 D' F2 U R U' R'",
        size: null,
      }),
    );
  });
  const own = "dialog[data-own]";
  const cdp = await page.context().newCDPSession(page);
  const findings: { path: string; leave: Leave; problem: string }[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const open = async () => {
    await fresh(page, "/?state=session");
    await page
      .locator('[data-part="sessions"] > button')
      .first()
      .dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: true });
    await page.locator('[data-action="session-own"]').tap();
    await expect(page.locator(own)).toBeVisible();
    await page.waitForTimeout(600);
  };
  await open();
  const all = await controls(page, own);
  expect(all.length).toBeGreaterThan(4);
  for (const control of all)
    for (const how of leaves) {
      await open();
      const tapped = await page
        .locator(control.selector)
        .tap({ timeout: 1500 })
        .then(
          () => true,
          () => false,
        );
      if (!tapped) continue;
      await page.waitForTimeout(600);
      errors.length = 0;
      await leave(page, how);
      await page.waitForTimeout(AFTER_LEAVE_MS);
      const problem = await fingerStarts(page, cdp);
      if (problem) findings.push({ path: control.name, leave: how, problem });
      for (const error of errors.splice(0))
        findings.push({
          path: control.name,
          leave: how,
          problem: `error: ${error}`,
        });
    }
  await cdp.detach();
  expect(findings, JSON.stringify(findings, null, 1)).toEqual([]);
});

const SHARES = 6;
test.describe.configure({ mode: "parallel" });
for (const start of starts)
  for (let share = 0; share < SHARES; share++)
    test(`after any tap and any way out, a finger starts: ${start} ${share}`, async ({
      page,
      baseURL,
      browserName,
    }, testInfo) => {
      test.skip(browserName !== "chromium", "held touch uses CDP");
      test.setTimeout(120 * 60_000);
      const cdp = await page.context().newCDPSession(page);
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
      const run = async (path: { selector: string; name: string }[]) => {
        for (const how of leaves) {
          const label = path.map((step) => step.name).join(" > ");
          if (tried.has(`${label}|${how}`)) continue;
          tried.add(`${label}|${how}`);
          await fresh(page, start);
          let tapped = true;
          for (const step of path) {
            const target = page.locator(step.selector);
            if (!(await target.count())) {
              tapped = false;
              break;
            }
            await target.tap({ timeout: 1500 }).catch(() => {
              tapped = false;
            });
            if (!tapped) break;
            // A sheet has risen and stands still.
            await page.waitForTimeout(600);
          }
          if (!tapped) continue;
          errors.length = 0;
          const average =
            how === "beside" &&
            path.at(-1)?.selector.includes('[data-action="solve-average"]');
          if (average)
            await expect(
              page.locator('dialog[data-part="average-window"]'),
            ).toBeVisible();
          await leave(page, how);
          if (average) {
            // The first backdrop tap returns to the solve, which has its own exit.
            await expect(
              page.locator('dialog[data-part="solve-window"]'),
            ).toBeVisible();
            await leave(page, how);
          }
          await page.waitForTimeout(AFTER_LEAVE_MS);
          const problem = await fingerStarts(page, cdp);
          if (
            problem &&
            !(how === "beside" && (await backToTheSolve(page, label)))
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

      const dir = join(testInfo.project.outputDir, "sweep-touch");
      await mkdir(dir, { recursive: true });
      const save = () =>
        writeFile(
          join(dir, `${start.replace(/\W+/g, "-")}-${share}.json`),
          JSON.stringify({ start, tried: tried.size, findings }, null, 1),
        );
      for (const control of first) {
        await save();
        await run([control]);
        await fresh(page, start);
        const target = page.locator(control.selector);
        if (!(await target.count())) continue;
        if (
          !(await target.tap({ timeout: 1500 }).then(
            () => true,
            () => false,
          ))
        )
          continue;
        await page.waitForTimeout(600);
        const opened = await page.evaluate(() => {
          const dialogs = [...document.querySelectorAll("dialog[open]")];
          const top = dialogs[dialogs.length - 1];
          return top
            ? `dialog[data-part="${top.getAttribute("data-part")}"]`
            : null;
        });
        if (!opened || /^(#\/?)?$/.test(new URL(page.url()).hash) === false)
          continue;
        for (const second of (await controls(page, opened)).slice(0, 14))
          await run([control, second]);
      }
      await save();
      expect(findings, JSON.stringify(findings, null, 1)).toEqual([]);
    });
