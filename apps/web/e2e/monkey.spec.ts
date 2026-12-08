import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { test } from "./fixtures";
import { spaceStarts, stubClipboard } from "./helpers";

// Random hands on the app: seeded keys, presses, taps, typing, Back and Forward, reloads
// and resizes, on every size, theme and language, from several starting screens. After each
// step the page must still be an app: no uncaught error, no blank screen, no "undefined" or
// "NaN" in its words, no sideways scroll, and it must still answer. Findings are written to
// test-results/monkey/<seed>.json with the steps that led to each and a picture; the test
// itself fails when a run finds any. Off by default:
//   PW_MONKEY_STEPS=400 pnpm exec playwright test e2e/monkey.spec.ts --repeat-each 32
// A finding is repeated with PW_MONKEY_SEED=<its seed> and --repeat-each 1.
const steps = Number(process.env.PW_MONKEY_STEPS ?? 0);
test.skip(!(steps > 0), "the monkey runs only when PW_MONKEY_STEPS is set");
test.beforeEach(({ context }) => stubClipboard(context));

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

const sizes = [
  { name: "desktop", width: 1440, height: 900, touch: false },
  { name: "laptop", width: 1024, height: 640, touch: false },
  { name: "wide", width: 2560, height: 1440, touch: false },
  { name: "small", width: 320, height: 568, touch: true },
  { name: "narrow", width: 360, height: 800, touch: true },
  { name: "phone", width: 390, height: 844, touch: true },
  { name: "landscape", width: 844, height: 390, touch: true },
  { name: "tablet", width: 820, height: 1180, touch: true },
] as const;
const starts = [
  "session",
  "empty",
  "one",
  "settings",
  "progress",
  "train-learn",
  "switch",
  "stopped",
  "solve-window",
  "entry",
  "own",
  "fm",
  "mbld",
  "event-777",
  "event-minx",
  "event-clock",
  "event-sq1",
  "train-mastery",
  "xcross",
  "pair",
  "pll-look",
  "oll-look",
  "pll-guide",
  "slow",
  "oll-cube",
  "more-cube",
  "cross",
];
const routes: Record<string, string> = {
  "train-mastery": "#/train/pll/drill",
  xcross: "#/trainers/xcross/practice",
  pair: "#/trainers/pair/practice",
  "pll-look": "#/trainers/pll/practice",
  "oll-look": "#/trainers/oll/practice",
  "pll-guide": "#/trainers/pll/guide",
  slow: "#/trainers/slow/practice",
  "oll-cube": "#/trainers/oll/practice/cube",
  "more-cube": "#/trainers/two-pbl/practice",
  cross: "#/trainers/cross/practice",
};
const keys = [
  "Space",
  "Space",
  "Space",
  "Escape",
  "Escape",
  "Enter",
  "Tab",
  "Shift+Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Backspace",
  "Delete",
  "Home",
  "End",
  "PageDown",
  "PageUp",
  "Control+KeyK",
  "Meta+KeyK",
  "Control+KeyZ",
  "Control+KeyA",
  "Shift+Slash",
  "Shift+KeyE",
  "Slash",
  "Comma",
  "Period",
  "Digit1",
  "Digit2",
  "Digit9",
  ..."abcdefghijklmnopqrstuvwxyz".split("").map((c) => `Key${c.toUpperCase()}`),
];
const texts = [
  "12.34",
  "1:02.3",
  "x",
  "Имя сессии",
  "R U R' U'",
  "0",
  "99999999",
  "  ",
  "DNF",
  "é漢🙂",
  "-1",
  "1e9",
];

type Finding = {
  kind: string;
  detail: string;
  step: number;
  trail: string[];
  url: string;
  shot?: string;
};

/** Marks one visible control at random and says what it is; "" when none. */
const pick = (page: Page, roll: number) =>
  page.evaluate((roll) => {
    for (const old of document.querySelectorAll("[data-monkey]"))
      old.removeAttribute("data-monkey");
    const all = [
      ...document.querySelectorAll<HTMLElement>(
        'button, a[href], input, textarea, select, summary, [role="option"], [role="button"], [role="tab"], [role="menuitem"], [role="switch"], [tabindex], [data-action], li[data-solve-id]',
      ),
    ].filter((element) => {
      if (element instanceof HTMLInputElement && element.type === "file")
        return false;
      // Left alone, so that Space stays the timer's key and the check below means
      // something: the key bindings, and what the timer listens to (the start key: one
      // press on its segmented row sets two hands, and Space then rightly does not start).
      if (
        element.closest(
          '[data-setting="keymap"], [data-setting="keyboard-reset"], [data-setting="timerInput"], [data-setting="startMode"], [data-setting="hardware"], [data-setting="phone-pad"], [data-action^="binding-"]',
        )
      )
        return false;
      if (element instanceof HTMLAnchorElement) {
        if (element.target === "_blank") return false;
        if (element.origin !== location.origin) return false;
      }
      const box = element.getBoundingClientRect();
      return (
        box.width > 0 &&
        box.height > 0 &&
        box.bottom > 0 &&
        box.right > 0 &&
        box.top < innerHeight &&
        box.left < innerWidth &&
        getComputedStyle(element).visibility !== "hidden"
      );
    });
    const element = all[Math.floor(roll * all.length)];
    if (!element) return "";
    element.setAttribute("data-monkey", "");
    const name =
      element.getAttribute("data-action") ??
      element.getAttribute("data-part") ??
      element.getAttribute("aria-label") ??
      (element.textContent ?? "").trim().slice(0, 24);
    return `${element.tagName.toLowerCase()}[${name}]`;
  }, roll);

/** What a careful person would call broken at a glance, read from the page itself. */
const look = (page: Page) =>
  page.evaluate(() => {
    const problems: string[] = [];
    const root = document.getElementById("root");
    if (!root || root.childElementCount === 0)
      problems.push("blank: #root is empty");
    // biome-ignore lint/performance/useDomNodeTextContent: the words a person sees, hidden ones left out.
    const words = document.body.innerText;
    if (words.trim().length === 0) problems.push("blank: no text on the page");
    const bad = words.match(/\bundefined\b|\bNaN\b|\[object [A-Za-z]+\]/);
    if (bad) {
      const at = words.indexOf(bad[0]);
      problems.push(
        `words: "${words.slice(Math.max(0, at - 30), at + 30).replace(/\s+/g, " ")}"`,
      );
    }
    const scroller = document.scrollingElement;
    if (scroller && scroller.scrollWidth > innerWidth + 1)
      problems.push(
        `sideways: the page is ${scroller.scrollWidth} px wide in a ${innerWidth} px window`,
      );
    return problems;
  });

test("random hands leave the app standing", async ({
  page,
  browserName,
}, testInfo) => {
  const seed =
    Number(process.env.PW_MONKEY_SEED ?? 1000) + testInfo.repeatEachIndex;
  const next = random(seed);
  const of = <T>(list: readonly T[]) =>
    list[Math.floor(next() * list.length)] as T;
  const size = of(sizes);
  const theme = of(["dark", "light"]);
  const lang = of(["en", "ru"]);
  const start = of(starts);
  test.setTimeout(steps * 1500 + 60_000);
  // A touch screen is a context option; the size alone decides here, and touch presses are
  // made with the mouse on engines whose page has no touch.
  await page.setViewportSize({ width: size.width, height: size.height });
  const run = `${seed} ${browserName} ${size.name} ${theme} ${lang} ${start}`;
  const trail: string[] = [];
  const findings: Finding[] = [];
  const seen = new Set<string>();
  const dir = join(testInfo.project.outputDir, "monkey");
  await mkdir(dir, { recursive: true });
  let step = 0;
  // Playwright's screenshot in WebKit appends `<style>body {}</style>` to the page to
  // settle its animations, and the page's Content-Security-Policy refuses it: that line is
  // the test's own, said while a finding's picture is taken (seed 1000, 2026-12-05).
  let shooting = false;
  // The database engine's streamed load cut off by a page left at that moment (Back,
  // reload): it says so in these two lines and loads again whole, and the database opens
  // (storage.spec.ts, "a database engine whose first load is cut off still opens").
  const wasmRetry = [
    "wasm streaming compile failed: TypeError: Load failed",
    "falling back to ArrayBuffer instantiation",
  ];
  // A page left while it loads (Back, Forward, reload) has its module requests cut off,
  // and WebKit says so in the page being left: these words are counted only when no
  // page was left in this step or the one before (seeds 1002 and 1003, 2026-12-06). The
  // database engine's load cut off on both its ways says the last three: the page being
  // left gives up on it, and a page that stays fetches it again (storage.spec.ts, "a
  // database engine whose load fails twice over still opens"; seed 1001).
  const cutOff =
    /due to access control checks|Cross-origin script load denied|Importing a module script (failed|is canceled)|^failed to asynchronously prepare wasm: NetworkError|^Aborted\(NetworkError|^Exception loading sqlite3 module: RuntimeError: Aborted\(NetworkError/;
  let left = -9;
  // The engine's note that a size it watched changed again inside its own callback, put
  // off to the next frame: nothing is lost and nothing is drawn wrong (seed 1001).
  const deferred =
    "ResizeObserver loop completed with undelivered notifications";
  const report = async (kind: string, detail: string) => {
    if (cutOff.test(detail) && step - left <= 1) return;
    if (detail.startsWith(deferred)) return;
    // One of each per run: the same broken thing shows at every later step.
    const key = `${kind}:${detail.replace(/\d+/g, "N").slice(0, 120)}`;
    if (seen.has(key)) return;
    seen.add(key);
    const shot = `${seed}-${browserName}-${findings.length}.png`;
    shooting = true;
    await page.screenshot({ path: join(dir, shot) }).catch(() => {});
    shooting = false;
    findings.push({
      kind,
      detail,
      step,
      trail: trail.slice(-25),
      url: page.url(),
      shot,
    });
  };
  const pending: [string, string][] = [];
  page.on("pageerror", (error) =>
    pending.push([
      "pageerror",
      `${error.message}\n${(error.stack ?? "").split("\n").slice(0, 4).join("\n")}`,
    ]),
  );
  page.on("console", (message) => {
    // A request refused by the stand-in server is the server's, not the page's.
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource") &&
      !(
        shooting && message.text().startsWith("Refused to apply a stylesheet")
      ) &&
      !wasmRetry.includes(message.text())
    )
      pending.push(["console", message.text()]);
  });
  // A page is left whenever a new document is asked for: by Back, Forward and reload, by
  // Backspace, which WebKit takes as Back when nothing on the page uses it (seed 1004,
  // steps 6 and 180: back to the blank page the test began on), and by this test's own
  // way home from a page that is not the app.
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame())
      left = step;
  });
  page.on("crash", () => pending.push(["crash", "the page's process died"]));
  page.on("dialog", (dialog) => void dialog.dismiss().catch(() => {}));
  // Nothing leaves the origin, and no second window stays open.
  await page.context().route(
    (url) =>
      !url.href.startsWith(
        new URL(testInfo.project.use.baseURL ?? "http://127.0.0.1:4173").origin,
      ),
    (route) => route.abort(),
  );
  page.context().on("page", (other) => {
    if (other !== page) void other.close().catch(() => {});
  });

  // A press that goes down on a control and comes up beside it without the pointer
  // having moved: the control changed under the press, and the press did nothing.
  await page.addInitScript(() => {
    const dead: string[] = [];
    (window as unknown as { deadPresses: string[] }).deadPresses = dead;
    let down: {
      control: Element;
      x: number;
      y: number;
      windowless: boolean;
    } | null = null;
    let passed: EventTarget | null = null;
    const name = (element: Element) =>
      `${element.tagName.toLowerCase()}[${element.getAttribute("data-action") ?? element.getAttribute("data-part") ?? ""}]`;
    document.addEventListener(
      "pointerdown",
      (event) => {
        const control =
          event.target instanceof Element
            ? event.target.closest("button, a[href], [role='button']")
            : null;
        // A press while a solve's or an average's window is on its way in closes the
        // window, and its click is kept from the page under it, as on a backdrop
        // (App.tsx, seed 1001 step 291): that press did its work.
        const arriving =
          document.querySelector("[data-window-box]") !== null &&
          !(control?.closest("[data-window-box]") ?? null);
        down =
          control && !arriving
            ? {
                control,
                x: event.clientX,
                y: event.clientY,
                // A sheet React hides while the next window's code loads is open but
                // not on show (App.tsx, seed 74210): no window.
                windowless: ![
                  ...document.querySelectorAll("dialog[open]"),
                ].some((dialog) => dialog.getClientRects().length > 0),
              }
            : null;
      },
      true,
    );
    document.addEventListener(
      "click",
      (event) => {
        // A click with no press of its own is the app passing a press on to the control
        // it went down on (window-shell.ts, a control that moved under the press).
        if (event.detail === 0) {
          passed = event.target;
          return;
        }
        const was = down;
        down = null;
        if (!was?.control.isConnected) return;
        // The second press of a double press lands on what the first one opened (a
        // link to a screen, the screen then over it): the first press did its work.
        if (event.detail > 1) return;
        if (Math.hypot(event.clientX - was.x, event.clientY - was.y) > 2)
          return;
        if (event.target instanceof Node && was.control.contains(event.target))
          return;
        const fell =
          event.target instanceof Element ? name(event.target) : "nothing";
        passed = null;
        // Judged once this click has gone through the page, which may pass it on.
        // A window still loading its code when the press went down has no box yet: App.tsx
        // closes what is coming on that press and keeps its click from the page, which
        // is what the box rule above stands for (seed 1001 step 291, Chromium).
        const swallowed = was.windowless;
        setTimeout(() => {
          if (passed === was.control) return;
          if (swallowed && event.defaultPrevented) return;
          dead.push(`${name(was.control)} pressed, the click fell on ${fell}`);
        });
      },
      true,
    );
  });

  const state =
    routes[start] && !start.startsWith("train-") ? "train-learn" : start;
  const home = `/?state=${state}&theme=${theme}&lang=${lang}&test-seed=${seed}${routes[start] ?? ""}`;
  await page.goto(home);
  await page.waitForTimeout(600);

  for (let index = 0; index < steps; index++) {
    step = index + 1;
    const roll = next();
    let did = "";
    try {
      if (roll < 0.34) {
        const what = await pick(page, next());
        if (what) {
          did = `press ${what}`;
          const target = page.locator("[data-monkey]").first();
          const how = next();
          // The time allowed covers the hold: a click given up between its down and its
          // up leaves the button down, the next press then drags what it went down on (a
          // link), and the browser takes no key or press until that drag ends (seed 1000,
          // step 80, 2026-12-07: "Space did not start", no keydown reaching the page).
          if (how < 0.1) await target.click({ timeout: 1400, delay: 600 });
          else if (how < 0.16) await target.dblclick({ timeout: 700 });
          else if (how < 0.22)
            await target.click({ timeout: 700, button: "right" });
          else await target.click({ timeout: 700 });
        }
      } else if (roll < 0.62) {
        const key = of(keys);
        if (key === "Space" && next() < 0.7) {
          const hold = Math.round(next() * next() * 900);
          did = `Space held ${hold}`;
          await page.keyboard.down("Space");
          await page.waitForTimeout(hold);
          await page.keyboard.up("Space");
        } else {
          did = `key ${key}`;
          await page.keyboard.press(key);
        }
      } else if (roll < 0.7) {
        const text = of(texts);
        did = `type ${JSON.stringify(text)}`;
        await page.keyboard.type(text);
        if (next() < 0.5) {
          did += " Enter";
          await page.keyboard.press("Enter");
        }
      } else if (roll < 0.8) {
        // A press on bare ground, and a drag across it: the timer's own surface.
        const x = Math.round(next() * (size.width - 2)) + 1;
        const y = Math.round(next() * (size.height - 2)) + 1;
        if (next() < 0.5) {
          const hold = Math.round(next() * next() * 800);
          did = `ground ${x},${y} held ${hold}`;
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.waitForTimeout(hold);
          await page.mouse.up();
        } else {
          const x2 = Math.round(next() * (size.width - 2)) + 1;
          const y2 = Math.round(next() * (size.height - 2)) + 1;
          did = `drag ${x},${y} to ${x2},${y2}`;
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x2, y2, { steps: 6 });
          await page.mouse.up();
        }
      } else if (roll < 0.84) {
        did = "wheel";
        await page.mouse.wheel(0, (next() - 0.4) * 1600);
      } else if (roll < 0.88) {
        did = "back";
        // A hash change has no response. Return home only if Back leaves the app.
        await page.goBack({ timeout: 3000 }).catch(() => {});
        if (!page.url().startsWith("http")) await page.goto(home);
      } else if (roll < 0.9) {
        did = "forward";
        await page.goForward({ timeout: 3000 }).catch(() => {});
      } else if (roll < 0.92) {
        did = "reload";
        await page.reload();
      } else if (roll < 0.94) {
        const other = of(sizes.filter((s) => s.touch === size.touch));
        did = `resize ${other.width}x${other.height}`;
        await page.setViewportSize({
          width: other.width,
          height: other.height,
        });
      } else if (roll < 0.96) {
        const hash = of([
          "#/",
          "#/settings",
          "#/settings/data",
          "#/settings/timer",
          "#/settings/look",
          "#/progress",
          "#/today",
          "#/train",
          "#/trainers/xcross/practice",
          "#/trainers/pll/practice",
          "#/trainers/oll/practice",
          "#/trainers/oll/guide",
          "#/trainers/oll/practice/cube",
          "#/trainers/coll/practice",
          "#/trainers/more/practice",
          "#/trainers/slow/practice",
          "#/settings/account",
          "#/nowhere",
          "#/settings/nowhere",
        ]);
        did = `hash ${hash}`;
        await page.evaluate((hash) => {
          location.hash = hash;
        }, hash);
      } else {
        const wait = Math.round(next() * 500);
        did = `wait ${wait}`;
        await page.waitForTimeout(wait);
      }
    } catch (error) {
      // A control that moved away or was covered is not a finding; a dead page is. An
      // action given up halfway may have left the button or Space down: let go of both,
      // as a hand would.
      await page.mouse.up().catch(() => {});
      await page.keyboard.up("Space").catch(() => {});
      const message = String(error);
      if (
        /Target page, context or browser has been closed|crash/i.test(message)
      ) {
        pending.push(["dead", message.slice(0, 200)]);
        break;
      }
    }
    if (did) trail.push(`${step} ${did}`);
    // A document restored from the back/forward cache is asked for from no server.
    if (did === "back" || did === "forward" || did === "reload") left = step;
    await page.waitForTimeout(30);
    // The plain pages (privacy, licences) are not the app: back to it.
    if (new URL(page.url()).pathname !== "/")
      await page.goto(home).catch(() => {});
    // A page on its way in (a reload, Back) is given time to draw before it is judged.
    await page
      .waitForFunction(
        () =>
          (document.getElementById("root")?.childElementCount ?? 0) > 0 &&
          // biome-ignore lint/performance/useDomNodeTextContent: the words a person sees.
          document.body.innerText.trim().length > 0,
        undefined,
        { timeout: 4000 },
      )
      .catch(() => {});
    const answered = await Promise.race([
      look(page).catch((error) => [
        `look failed: ${String(error).slice(0, 160)}`,
      ]),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
    ]);
    for (const [kind, detail] of pending.splice(0)) await report(kind, detail);
    if (answered === null) {
      await report("hang", "the page did not answer for 8 s");
      break;
    }
    for (const problem of answered)
      await report(problem.split(":")[0] ?? "look", problem);
    for (const press of (await page
      .evaluate(() =>
        (window as unknown as { deadPresses?: string[] }).deadPresses?.splice(
          0,
        ),
      )
      .catch(() => [])) ?? [])
      await report("dead press", press);
    if (!page.url().startsWith("http")) await page.goto(home);
    // Now and then, the way out a person takes and the question that matters most: with
    // everything closed, does Space still start an attempt?
    if (step % 40 === 0) {
      for (let times = 0; times < 3; times++) {
        await page.keyboard.press("Escape");
        await page.waitForTimeout(60);
      }
      // A page still loading (a reload or Back just before, a loaded machine) has no
      // timer to ask yet: Space pressed before it stands is not the app's to answer.
      await page
        .locator('[data-part="scramble"][data-ready="true"]')
        .waitFor({ timeout: 5000 })
        .catch(() => {});
      // A control the keys have put the focus on (Tab, as at seed 1001 step 160) takes
      // Space for itself: Space presses a focused button (sessions.spec.ts, "Space on a
      // focused button"), and Escape leaves the focus where the person put it.
      const keyed = await page
        .evaluate(() =>
          document.activeElement?.matches(
            ":focus-visible:is(button, a[href], [role='button'], [role='tab'], [role='switch'], summary, input, select, textarea)",
          ),
        )
        .catch(() => false);
      const problem = keyed ? null : await spaceStarts(page).catch(() => null);
      if (problem) await report("space", problem);
      trail.push(`${step} Esc x3, Space`);
      await page.waitForTimeout(150);
      await page.keyboard.press("Escape");
    }
  }

  await writeFile(
    join(dir, `${seed}-${browserName}.json`),
    JSON.stringify({ run, steps: step, findings }, null, 1),
  );
  if (findings.length)
    throw new Error(
      `${run}: ${findings.length} finding(s)\n${findings.map((f) => `- [${f.kind}] step ${f.step}: ${f.detail.split("\n")[0]}`).join("\n")}`,
    );
});
