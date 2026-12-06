import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BrowserContext, chromium, type Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  createSession,
  inspectionOff,
  sessionButton,
  tourSeen,
} from "./helpers";

// A practice session run long, the release gate's soak in miniature (it does not replace
// the 14 days of real practice): solves of every length by real key presses, with and
// without inspection, +2 and DNF put on and taken off, deletes with and without Undo, the
// other session and back, reloads, and the browser killed now and then. At each check the
// history's own backup must hold exactly the solves the run made, with the penalties the
// screen showed for them, the deleted ones marked deleted and nothing else, every solve's
// time as first stored. Off by default; for 45 minutes:
//   PW_SOAK_MINUTES=45 pnpm exec playwright test e2e/soak.spec.ts --project chromium
const minutes = Number(process.env.PW_SOAK_MINUTES ?? 0);
test.skip(!(minutes > 0), "a soak runs only when PW_SOAK_MINUTES is set");
test.skip(({ browserName }) => browserName !== "chromium", "CDP crash");

type Expected = {
  session: string;
  penalty: string;
  plus2: string;
  deleted: boolean;
  timeMs?: number | undefined;
};

/** A small seeded generator, so a failing run can be repeated step for step. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const newest = (page: Page) =>
  page.locator('[data-part="solves"] li[data-newest]');
const newestId = (page: Page) =>
  page.evaluate(
    () =>
      document
        .querySelector('[data-part="solves"] li[data-newest]')
        ?.getAttribute("data-solve-id") ?? null,
  );

test("a long practice session loses no solve and changes none", async ({
  baseURL,
}, testInfo) => {
  test.setTimeout((minutes + 15) * 60_000);
  const next = random(Number(process.env.PW_SOAK_SEED ?? 1));
  const between = (low: number, high: number) =>
    Math.round(low + next() * (high - low));
  const profile = await mkdtemp(join(tmpdir(), "cubehaus-soak-"));
  const expected = new Map<string, Expected>();
  const errors: string[] = [];
  const heap: number[] = [];
  const counts = {
    solves: 0,
    inspected: 0,
    plus2: 0,
    dnf: 0,
    deletes: 0,
    undos: 0,
    switches: 0,
    reloads: 0,
    crashes: 0,
    checks: 0,
  };
  let context = null as BrowserContext | null;
  let page = null as unknown as Page;

  const open = async () => {
    context = await chromium.launchPersistentContext(profile, {
      ...(baseURL ? { baseURL } : {}),
      args: ["--use-angle=metal"],
      acceptDownloads: true,
      locale: "en-US",
    });
    await tourSeen(context);
    page = context.pages()[0] ?? (await context.newPage());
    page.on("pageerror", (error) => errors.push(`page: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`console: ${message.text()}`);
    });
    await page.goto("/");
    await expect(sessionButton(page)).toBeEnabled({ timeout: 15_000 });
    await expect(page.locator('[data-part="db-state"]')).toHaveCount(0);
  };

  /** The backup's rows against what the run saw; returns what does not match. */
  const check = async () => {
    counts.checks++;
    const used = await page.evaluate(
      () =>
        (performance as unknown as { memory?: { usedJSHeapSize: number } })
          .memory?.usedJSHeapSize ?? 0,
    );
    heap.push(Math.round(used / 1e6));
    await page.goto("/#/settings/data");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator('[data-action="backup-save"]').click(),
    ]);
    const backup = JSON.parse(
      await readFile((await download.path()) as string, "utf8"),
    );
    const rows = new Map<string, Record<string, unknown>>(
      (backup.tables.solve as Record<string, unknown>[]).map((row) => [
        row.id as string,
        row,
      ]),
    );
    const wrong: string[] = [];
    for (const [id, want] of expected) {
      const row = rows.get(id);
      if (!row) {
        wrong.push(`${id}: missing`);
        continue;
      }
      if ((row.deleted_at !== null) !== want.deleted)
        wrong.push(
          `${id}: deleted_at ${row.deleted_at}, expected deleted ${want.deleted}`,
        );
      if (!want.deleted) {
        const penalty = row.dnf
          ? "dnf"
          : Number(row.plus2) > 0
            ? "plus2"
            : "ok";
        if (penalty !== want.penalty || String(row.plus2) !== want.plus2)
          wrong.push(
            `${id}: plus2 ${row.plus2} dnf ${row.dnf}, the screen showed ${want.penalty} (${want.plus2})`,
          );
      }
      const time = Number(row.time_ms);
      if (want.timeMs === undefined) want.timeMs = time;
      else if (want.timeMs !== time)
        wrong.push(`${id}: time ${time}, first stored ${want.timeMs}`);
    }
    for (const id of rows.keys())
      if (!expected.has(id)) wrong.push(`${id}: a solve the run never made`);
    await page.goto("/");
    await expect(sessionButton(page)).toBeEnabled({ timeout: 15_000 });
    return wrong;
  };

  /** The state the newest row shows once it has the id. */
  const seen = async (id: string, session: string, deleted = false) => {
    const row = page.locator(`[data-part="solves"] li[data-solve-id="${id}"]`);
    const state = {
      session,
      penalty: (await row.getAttribute("data-penalty")) ?? "",
      plus2: (await row.getAttribute("data-plus2")) ?? "",
      deleted,
    };
    const before = expected.get(id);
    expected.set(id, { ...state, timeMs: before?.timeMs });
  };

  const solve = async () => {
    const timer = page.locator("main");
    await expect(timer).toHaveAttribute("data-phase", /^(idle|stopped)$/);
    await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
    );
    const before = await newestId(page);
    if ((await timer.getAttribute("data-inspection")) !== "off") {
      counts.inspected++;
      await page.keyboard.down("Space");
      await page.keyboard.up("Space");
      await expect(timer).toHaveAttribute("data-phase", "inspecting");
      await page.waitForTimeout(between(100, 1500));
    }
    await page.keyboard.down("Space");
    await expect(timer).toHaveAttribute("data-phase", "ready");
    await page.keyboard.up("Space");
    await expect(timer).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(between(80, 2500));
    await page.keyboard.down("Space");
    await expect(timer).toHaveAttribute("data-phase", "stopped");
    await page.keyboard.up("Space");
    await expect.poll(() => newestId(page)).not.toBe(before);
    const id = (await newestId(page)) as string;
    counts.solves++;
    await seen(id, (await sessionButton(page).textContent()) ?? "");
    return id;
  };

  /** A penalty key on the solve on show, the newest: its row must change. */
  const penalty = async (id: string, key: "Digit2" | "KeyD") => {
    const row = page.locator(`[data-part="solves"] li[data-solve-id="${id}"]`);
    const was = `${await row.getAttribute("data-penalty")}/${await row.getAttribute("data-plus2")}`;
    // Keys are ignored for 200 ms after a stop, so a bounce cannot act.
    await page.waitForTimeout(250);
    await page.keyboard.press(key);
    await expect
      .poll(
        async () =>
          `${await row.getAttribute("data-penalty")}/${await row.getAttribute("data-plus2")}`,
      )
      .not.toBe(was);
    if (key === "Digit2") counts.plus2++;
    else counts.dnf++;
    await seen(id, expected.get(id)?.session ?? "");
  };

  try {
    await open();
    const first = (await sessionButton(page).textContent()) ?? "";
    // Inspection follows the event: off for the first session's 3×3, on for the 2×2.
    await inspectionOff(page);
    await createSession(page, "Soak two", "222");
    const names = [first, "Soak two"];
    let forward = false;
    const started = Date.now();
    const deadline = started + minutes * 60_000;
    while (Date.now() < deadline) {
      const id = await solve();
      const roll = next();
      if (roll < 0.2) await penalty(id, "Digit2");
      else if (roll < 0.3) await penalty(id, "KeyD");
      else if (roll < 0.38) {
        await page.waitForTimeout(250);
        await page.keyboard.press("Backspace");
        await expect(newest(page)).not.toHaveAttribute("data-solve-id", id);
        counts.deletes++;
        const want = expected.get(id) as Expected;
        want.deleted = true;
        if (next() < 0.5) {
          await page.keyboard.press("ControlOrMeta+KeyZ");
          await expect(newest(page)).toHaveAttribute("data-solve-id", id);
          counts.undos++;
          want.deleted = false;
        }
      } else if (roll < 0.41) {
        await page.waitForTimeout(250);
        const name = (await sessionButton(page).textContent()) ?? "";
        // [ and ] stop at the ends of the row of sessions: two sessions, one way each.
        await page.keyboard.press(forward ? "BracketRight" : "BracketLeft");
        try {
          await expect(sessionButton(page)).not.toHaveText(name, {
            timeout: 1500,
          });
        } catch {
          forward = !forward;
          await page.keyboard.press(forward ? "BracketRight" : "BracketLeft");
          await expect(sessionButton(page)).not.toHaveText(name);
        }
        expect(names).toContain(await sessionButton(page).textContent());
        counts.switches++;
      }
      if (counts.solves % 150 === 0) {
        // Killed at once, as a phone's browser closed from the app switcher.
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Browser.crash").catch(() => {});
        await (context as BrowserContext).close().catch(() => {});
        counts.crashes++;
        await open();
      } else if (counts.solves % 60 === 0) {
        await page.reload();
        await expect(sessionButton(page)).toBeEnabled({ timeout: 15_000 });
        counts.reloads++;
      }
      if (counts.solves % 100 === 0) {
        const wrong = await check();
        expect(wrong, "the history against the run").toEqual([]);
      }
    }
    await page.reload();
    await expect(sessionButton(page)).toBeEnabled({ timeout: 15_000 });
    counts.reloads++;
    const wrong = await check();
    const summary = {
      minutes: Math.round((Date.now() - started) / 6000) / 10,
      ...counts,
      stored: expected.size,
      live: [...expected.values()].filter(({ deleted }) => !deleted).length,
      unexplained: wrong.length,
      errors,
      heapMB: heap,
    };
    await writeFile(
      testInfo.outputPath("soak.json"),
      JSON.stringify({ summary, wrong }, null, 2),
    );
    console.log(
      `soak: ${summary.minutes} min, ${counts.solves} solves (${counts.inspected} with inspection), ` +
        `${counts.plus2} +2 and ${counts.dnf} DNF keys, ${counts.deletes} deletes (${counts.undos} undone), ` +
        `${counts.switches} session switches, ${counts.reloads} reloads, ${counts.crashes} browser kills, ` +
        `${counts.checks} checks; ${summary.live} live of ${summary.stored}; ` +
        `${wrong.length} unexplained; ${errors.length} page errors; heap ${heap.join(" ")} MB`,
    );
    expect(wrong, "the history against the run").toEqual([]);
    expect(errors, "errors on the page").toEqual([]);
  } finally {
    await context?.close().catch(() => {});
    await rm(profile, { recursive: true, force: true });
  }
});
