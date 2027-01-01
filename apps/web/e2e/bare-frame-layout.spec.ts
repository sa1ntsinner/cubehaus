import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, expect, type Page } from "@playwright/test";
import { choose, unfold } from "./helpers";

// No screen, window or part of one is ever drawn before its styles, in any frame: not
// while its sheets are slow, not after one was lost, and not as the still copy that lies
// under a screen sliding in (feel/still-copy.ts). Every frame is read, in both engines.

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const DIST = fileURLToPath(new URL("../dist/assets/", import.meta.url));

type Way = {
  /** The page's query and address. */
  at: string;
  /** What is pressed there, if the address alone does not open it. */
  press?: string;
  tap?: string;
  /** What else opens it. */
  open?: (page: Page) => Promise<void>;
  /** What stands on the page once it is open. */
  shows: string;
};
/** How each part with a file of its own is opened. */
const WAYS: Record<string, Way> = {
  "competition/Competition.tsx": {
    at: "?state=session#/competition",
    shows: "main h1",
  },
  "competition/Results.tsx": {
    at: "?state=competition-rounds#/competition/results",
    shows: '[data-part="progress-comp-runs"]',
  },
  "gear/Gear.tsx": {
    at: "?state=gear-gan16#/settings/timer",
    tap: '[data-setting="myCube"] a',
    shows: '#gear-page[data-page="setup"]',
  },
  "goals/Today.tsx": {
    at: "?state=today#/today",
    shows: '[data-part="today"]',
  },
  "hardware/Capture.tsx": {
    at: "?state=session#/capture",
    shows: '[data-part="hardware-capture"]',
  },
  "hardware/HardwareLine.tsx": {
    at: "?state=session&hardware=sim#/settings/timer",
    open: async (page) => {
      await choose(page.getByLabel("Device", { exact: true }), "stackmat");
      await page.locator('[data-place="timer"]').click();
    },
    shows: '[data-part="notice"][data-kind="hardware"]',
  },
  "keys/Help.tsx": {
    at: "?state=session",
    press: "Shift+Slash",
    shows: '[data-part="keys-help"]',
  },
  "keys/Palette.tsx": {
    at: "?state=session",
    press: "ControlOrMeta+KeyK",
    shows: '[data-part="palette"]',
  },
  "learn/index.tsx": {
    at: "?state=learn-fast&algorithms=1#/trainers",
    shows: '[data-part="practice"]',
  },
  "pad/PadScreen.tsx": {
    at: "pad#ABCDEF",
    shows: '[data-part="phone-pad"]',
  },
  "paste/Paste.tsx": {
    at: "?state=session&algorithms=1#/train/paste",
    shows: "main h1",
  },
  "rooms/RoomScreen.tsx": {
    at: "?state=session#/rooms",
    shows: '[data-part="room"]',
  },
  "scramble/Training.tsx": {
    at: "?state=session",
    press: "KeyL",
    shows: '[data-part="training"]',
  },
  "screens/AverageWindow.tsx": {
    at: "?state=average-window",
    tap: '[data-part="stats-now"] [data-slot="ao5"]',
    shows: 'dialog[data-part="average-window"]',
  },
  "screens/F2lCases.tsx": {
    at: "?state=session&algorithms=1",
    press: "KeyK",
    shows: '[data-part="f2l-cases"]',
  },
  "screens/OwnRecon.tsx": {
    at: "?state=own",
    shows: '[data-part="own-scramble-field"]',
  },
  "screens/Progress.tsx": {
    at: "?state=session#/progress",
    shows: "main h1",
  },
  "screens/ScrambleReading.tsx": {
    at: "?state=event-777",
    tap: '[data-action="scramble-read"]',
    shows: 'dialog[data-part="scramble-reading"]',
  },
  "screens/SessionGrid.tsx": {
    at: "?state=switch",
    shows: '[data-part="switch"]',
  },
  "screens/Settings.tsx": {
    at: "?state=session#/settings",
    shows: '[data-part="settings"]',
  },
  "screens/SiteMoveReceiver.tsx": {
    at: "?state=session#/move",
    shows: '[data-part="settings"]',
  },
  "screens/SolveHistory.tsx": {
    at: "?state=session",
    press: "KeyH",
    shows: 'dialog[data-part="solve-history"]',
  },
  "screens/SolveWindow.tsx": {
    at: "?state=solve-window",
    shows: '[data-part="solve-window-comment"]',
  },
  "screens/Tour.tsx": { at: "#/tour", shows: '[data-part="tour"]' },
  "screens/Welcome.tsx": {
    at: "?state=session#/settings/timer",
    tap: '[data-action="settings-gestures"]',
    shows: '[data-part="welcome"]',
  },
  "social/Screens.tsx": {
    at: "?state=session#/people",
    shows: '[data-part="settings"]',
  },
  "trainers/Guide.tsx": {
    at: "?state=session&algorithms=1#/trainers/cross/guide",
    // The page and its way back stand before it, with the exercises' own sheets.
    shows: '[data-part="tr-guide"]',
  },
  "trainers/OnCube.tsx": {
    at: "?state=session&algorithms=1#/trainers/oll/practice/cube",
    shows: '[data-part="train-drill"]',
  },
  "trainers/Trainers.tsx": {
    at: "?state=session&algorithms=1#/trainers/cross/practice",
    shows: '[data-part="train"]',
  },
};

const sources = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((path) => /\.tsx?$/.test(path) && !/\.test\./.test(path))
  .map((path) => ({ path, code: readFileSync(join(SRC, path), "utf8") }));

/** The file a relative import means, however it is written. */
function fileOf(from: string, to: string): string | undefined {
  const file = join(SRC, dirname(from), to);
  return [
    file,
    `${file}.tsx`,
    `${file}.ts`,
    join(file, "index.tsx"),
    join(file, "index.ts"),
  ].find((each) => /\.tsx?$/.test(each) && existsSync(each));
}

/** A file with markup or a sheet of its own, or one that hands such a file on. */
function draws(file: string, seen = new Set<string>()): boolean {
  if (file.endsWith(".tsx")) return true;
  if (seen.has(file)) return false;
  seen.add(file);
  const code = readFileSync(file, "utf8");
  if (/^import\s+["'][^"']+\.css["']/m.test(code)) return true;
  return [
    ...code.matchAll(/^export\s[^;]*?\sfrom\s+["'](\.[^"']+)["']/gm),
  ].some(([, to = ""]) => {
    const next = fileOf(relative(SRC, file), to);
    return next !== undefined && draws(next, seen);
  });
}

/** Each dynamic import in the source: where it stands, what it asks for, what it takes. */
const lateImports = () =>
  sources.flatMap(({ path, code }) =>
    [
      ...code
        .replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, "")
        .matchAll(
          /(?<!typeof\s+|[:|<]\s*)\bimport\(\s*([^)]*?),?\s*\)([^;]{0,90})/g,
        ),
    ].map(([, asked = "", suffix = ""]) => ({ path, asked, suffix })),
  );

/** Every part of the app that a dynamic import brings. */
function lateParts(imports = lateImports()): string[] {
  const found = new Set<string>();
  for (const { path, asked, suffix } of imports) {
    const to = /^(["'`])(\.[^"'`$]+)\1$/.exec(asked)?.[2];
    if (!to || to.startsWith("./testing/")) continue;
    // Only the optional zoom sheet has a working layout without it.
    if (path === "feel/type-size.ts" && to === "../design/text-zoom.css")
      continue;
    const file = fileOf(path, to);
    if (!file)
      throw new Error(`${path} imports ${to}, which is no source file`);
    if (!draws(file)) continue;
    // A function taken out of it by name, and nothing with a capital, draws nothing.
    const taken = /^\s*\.then\(\s*\(\{([^}]*)\}\)/.exec(suffix)?.[1];
    if (taken && !/[A-Z]\w*\s*(?:,|:|$)/.test(taken.replace(/\b[a-z]\w*/g, "")))
      continue;
    found.add(relative(SRC, file));
  }
  return [...found].sort();
}

/** The sheets each part's file must wait for, as the build wrote them down. */
function sheetsOf(part: string): string[] {
  const name = part.replace(/\/index\.tsx$|\.tsx$/, "").replace(/^.*\//, "");
  for (const file of readdirSync(DIST).filter((each) => each.endsWith(".js"))) {
    const code = readFileSync(join(DIST, file), "utf8");
    const list = /m\.f\|\|\(m\.f=(\[.*?\])\)/.exec(code)?.[1];
    if (!list) continue;
    const all = JSON.parse(list) as string[];
    for (const [, to = "", which = ""] of code.matchAll(
      /import\(`\.\/([^`]+)`\).{0,120}?__vite__mapDeps\(\[([\d,]*)\]\)/g,
    ))
      if (to.replace(/-[\w-]{8}\.js$/, "") === name)
        return which
          .split(",")
          .map((i) => all[Number(i)]?.slice(2) ?? "")
          .filter((each) => each.endsWith(".css"));
  }
  return [];
}

/** The preview with its style sheets slow or lost. Playwright's own routes stop WebKit. */
const net = {
  slow: 0,
  /** Only these are slow; every one if empty. */
  only: "",
  lost: "",
  silent: "",
  other: false,
  /** When a slow one was first asked for. */
  asked: 0,
  /** Files of any kind whose address matches wait for `free`. */
  held: null as RegExp | null,
  free: Promise.resolve(),
  /** Files of any kind whose address matches are refused. */
  refused: null as RegExp | null,
};
/** Holds files back until what it returns is called. */
function hold(which: RegExp): () => void {
  let release = () => {};
  net.held = which;
  net.free = new Promise((done) => {
    release = done;
  });
  return release;
}
const test = base.extend<{ page: Page; computer: boolean }, { front: string }>({
  front: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the pattern.
    async ({}, use, info) => {
      const back = new URL(info.project.use.baseURL ?? "");
      const server: Server = createServer((asked, answer) => {
        const sheet = asked.url?.includes(".css");
        // Asked for, never answered.
        if (sheet && net.silent && asked.url?.includes(net.silent)) return;
        // Read as text it is another file, as from a network with a page of its own.
        if (sheet && net.other && asked.headers["sec-fetch-dest"] === "empty") {
          answer.writeHead(200, { "content-type": "text/html" });
          answer.end("<!doctype html><p>Sign in</p>");
          return;
        }
        if (sheet && net.lost && asked.url?.includes(net.lost)) {
          answer.writeHead(503).end();
          return;
        }
        if (net.refused?.test(asked.url ?? "")) {
          answer.writeHead(503).end();
          return;
        }
        const late = sheet && net.slow > 0 && asked.url?.includes(net.only);
        if (late) net.asked ||= Date.now();
        const free = net.held?.test(asked.url ?? "") ? net.free : undefined;
        setTimeout(
          async () => {
            await free;
            const on = request(
              new URL(asked.url ?? "/", back),
              { method: asked.method, headers: asked.headers },
              (got) => {
                answer.writeHead(got.statusCode ?? 502, {
                  ...got.headers,
                  "cache-control": "no-store",
                });
                got.pipe(answer);
              },
            );
            on.on("error", () => answer.destroy());
            asked.pipe(on);
          },
          late ? net.slow : 0,
        );
      });
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
      await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
      server.closeAllConnections();
      server.close();
    },
    { scope: "worker" },
  ],
  computer: [false, { option: true }],
  page: async ({ browser, front, computer }, use) => {
    net.slow = 0;
    net.lost = "";
    net.only = "";
    net.silent = "";
    net.other = false;
    net.asked = 0;
    net.held = null;
    net.refused = null;
    const context = await browser.newContext({
      baseURL: front,
      ...(computer
        ? { viewport: { width: 1280, height: 800 } }
        : {
            viewport: { width: 390, height: 844 },
            hasTouch: true,
            isMobile: true,
          }),
      locale: "en-US",
      serviceWorkers: "block",
    });
    await context.addInitScript(watch);
    const page = await context.newPage();
    await use(page);
    await context.close();
  },
});

type Seen = {
  bare: string[];
  copies: number;
  needs?: { shows: string; sheets: string[] };
};
declare global {
  interface Window {
    seen: Seen;
  }
}

/** Runs in the page: reads each frame as it is about to be drawn. */
function watch() {
  try {
    localStorage.setItem("cubehaus.welcome", "seen");
    localStorage.setItem(
      "cubehaus.account.invite",
      JSON.stringify({ shown: [], closed: true }),
    );
  } catch {}
  const seen: Seen = { bare: [], copies: 0 };
  window.seen = seen;
  const inside = new WeakMap<Element, ShadowRoot>();
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    const root = attach.call(this, init);
    inside.set(this, root);
    return root;
  };
  const say = (what: string) => {
    if (seen.bare.length < 5) seen.bare.push(`${location.hash}: ${what}`);
  };
  const drawn = (each: Element) =>
    each.checkVisibility({ visibilityProperty: true }) &&
    each.getBoundingClientRect().height > 0;
  const read = (where: string, root: Document | ShadowRoot) => {
    for (const each of root.querySelectorAll("li, a, button, svg")) {
      // Words for a screen reader are cut to nothing on purpose.
      if (each.closest("[data-heard]")) continue;
      const style = getComputedStyle(each);
      const what =
        each.localName === "li"
          ? style.display === "list-item" &&
            style.listStyleType === "disc" &&
            "a list point"
          : each.localName === "svg"
            ? // A glyph has no size of its own: without its style it fills the line.
              each.closest("a, button") &&
              each.getBoundingClientRect().width > innerWidth * 0.8 &&
              "a glyph as wide as the screen"
            : style.textDecorationLine.includes("underline") && "an underline";
      if (what && drawn(each))
        say(`${where}: ${what}, "${(each.textContent ?? "").slice(0, 30)}"`);
    }
  };
  const look = () => {
    read("the page", document);
    for (const copy of document.querySelectorAll("still-copy")) {
      const root = inside.get(copy);
      if (!root) continue;
      seen.copies++;
      read("the still copy", root);
      // Hidden, it would be an empty ground in place of the screen.
      const room = root.querySelector('[data-still="room"] main');
      if (room && !drawn(room)) say("the still copy: empty");
    }
    const { needs } = seen;
    const shown = needs && document.querySelector(needs.shows);
    if (needs && shown && drawn(shown)) {
      // One the server refused is there with nothing in it, one for print is not on yet.
      const here = [...document.styleSheets]
        .filter(
          (sheet) =>
            sheet.cssRules.length > 0 && sheet.media.mediaText !== "print",
        )
        .map(({ href }) => href ?? "");
      for (const sheet of needs.sheets)
        if (!here.some((href) => href.endsWith(sheet)))
          say(`${needs.shows} without ${sheet}`);
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

const bare = (page: Page) => page.evaluate(() => window.seen.bare);
/** The timer has all its code and the windows a key opens have theirs. */
const settled = (page: Page) => page.waitForLoadState("networkidle");

test("a new sheet imported on its own still needs review", () => {
  const path = "feel/type-size.ts";
  expect(() =>
    lateParts([{ path, asked: '"../design/type.css"', suffix: "" }]),
  ).toThrow("imports ../design/type.css");
});

test("every part that comes later is opened here", () => {
  expect(Object.keys(WAYS).sort()).toEqual(lateParts());
  // What cannot be read here cannot be walked: each names its file, as it stands.
  expect(
    lateImports()
      .map(({ path, asked }) => `${path}: ${asked}`)
      .filter((each) => !/: (["'`])[^"'`$]+\1$/.test(each)),
  ).toEqual([]);
  // One loader for them all (ready-lazy.ts): React's own is used nowhere else.
  const own = sources.filter(({ code }) =>
    /import[^;]*\blazy\b[^;]*from "react"|\bReact\w*\.lazy\b/.test(code),
  );
  expect(own.map(({ path }) => path)).toEqual(["ready-lazy.ts"]);
});

/** Opens a part and leaves it a moment, every frame read. */
async function open(page: Page, part: string, way: Way) {
  await page.addInitScript(
    (needs) => {
      window.seen.needs = needs;
    },
    { shows: way.shows, sheets: sheetsOf(part) },
  );
  const query = way.at.startsWith("?") ? "&lang=en&theme=dark" : "";
  // The page's own `load` waits for sheets that may never come.
  await page.goto(`/${way.at.replace(/(?=#)|$/, query)}`, {
    waitUntil: "commit",
  });
  if ((way.press || way.tap) && !way.at.includes("#"))
    await expect(
      page.locator('[data-part="scramble"][data-ready="true"]'),
    ).toBeVisible();
  if (way.press) await page.keyboard.press(way.press);
  if (way.tap) await page.locator(way.tap).tap();
  await way.open?.(page);
  await expect(page.locator(way.shows).first()).toBeVisible();
  await page.waitForTimeout(300);
}

for (const [part, way] of Object.entries(WAYS))
  test(`${part} waits for its slow style sheets`, async ({ page }) => {
    net.slow = 400;
    // Only the pad has all it needs from the first screen's own sheets.
    if (part !== "pad/PadScreen.tsx") expect(sheetsOf(part)).not.toEqual([]);
    await open(page, part, way);
    expect(await bare(page)).toEqual([]);
  });

/** Read ahead after the first paint (App.tsx), each for a window a key opens. */
const AHEAD = ["/SolveWindow-", "/Palette-", "/SessionGrid-"];

for (const [part, way] of Object.entries(WAYS)) {
  const sheets = sheetsOf(part);
  if (sheets.length === 0) continue;
  test(`${part} is drawn in its styles while another's are still on their way`, async ({
    page,
  }) => {
    // One this part has no use for never comes: WebKit puts no sheet to use beside one it
    // waits for, however long the part's own have been here.
    net.silent =
      AHEAD.find(
        (each) => !sheets.some((sheet) => `/${sheet}`.includes(each)),
      ) ?? "";
    expect(net.silent).not.toBe("");
    await open(page, part, way);
    expect(await bare(page)).toEqual([]);
  });
}

test("from screen to screen and back, what lies under the one that slides keeps its styles", async ({
  page,
}) => {
  await page.goto("/?state=learn-fast&algorithms=1&lang=en&theme=dark");
  await page.locator('[data-action="trainers"]').tap();
  const practice = page.locator('[data-part="practice"]');
  await expect(practice).toHaveAttribute("data-for", "expert");
  const still = () =>
    page.waitForFunction(
      () =>
        !document.documentElement.dataset.nav &&
        !document.querySelector("still-copy"),
    );
  await still();
  // The way the owner met it: Practice, then every exercise and set, which is Find.
  await practice.locator('[data-action="practice-find"]').tap();
  await expect(practice).toHaveCount(0);
  await still();
  expect(await page.evaluate(() => window.seen.copies)).toBeGreaterThan(0);
  expect(await bare(page)).toEqual([]);
  const walk = [
    "#/trainers/cross/practice",
    "#/train/pll/learn",
    // Sections of one place change without a slide: no two of Compete's in a row.
    "#/progress",
    "#/rooms",
    "#/today",
    "#/people",
    "#/settings",
    "#/competition",
    "#/train/paste",
    "#/trainers",
  ];
  for (const address of walk) {
    const before = await page.evaluate(() => window.seen.copies);
    await page.evaluate((to) => {
      location.hash = to;
    }, address);
    await expect
      .poll(() => page.evaluate(() => window.seen.copies), { message: address })
      .toBeGreaterThan(before);
    await still();
    expect(await bare(page), address).toEqual([]);
  }
  for (const address of walk.reverse().slice(1)) {
    await page
      .locator('[data-part="screen-layer"] a[data-back]:visible')
      .first()
      .tap();
    await expect
      .poll(() => page.evaluate(() => location.hash))
      .toContain(address);
    await still();
    expect(await bare(page), `back to ${address}`).toEqual([]);
  }
});

test("Progress opened first has its magnifier at its size, however late Settings' styles come", async ({
  page,
}) => {
  net.slow = 5000;
  net.only = "ettings-";
  await page.goto("?state=session#/progress");
  const glyph = page.locator('main [data-action="find"] svg');
  await expect(glyph).toBeVisible();
  const box = await glyph.boundingBox();
  expect([box?.width, box?.height]).toEqual([24, 24]);
});

test("a press on a slow network answers in its own frame, and the screen comes in its styles", async ({
  page,
}) => {
  await page.goto("/?state=session&algorithms=1&lang=en&theme=dark");
  const link = page.locator('[data-action="progress"]').first();
  await expect(link).toBeVisible();
  net.only = "/Progress-";
  net.slow = 1200;
  await page.evaluate(
    (needs) => {
      window.seen.needs = needs;
      addEventListener(
        "pointerdown",
        ({ target }) => {
          const pressed = (target as Element).closest("a") as Element;
          requestAnimationFrame(() => {
            document.documentElement.dataset.answered =
              getComputedStyle(pressed).scale;
          });
        },
        { capture: true, once: true },
      );
    },
    {
      shows: '[data-part="screen-layer"] main h1',
      sheets: sheetsOf("screens/Progress.tsx"),
    },
  );
  const box = await link.boundingBox();
  if (!box) throw new Error("the link has no box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(60);
  await page.mouse.up();
  await expect(page.locator("html")).toHaveAttribute("data-answered", "0.9");
  await expect(
    page.locator('[data-part="screen-layer"] main h1'),
  ).toBeVisible();
  await page.waitForTimeout(300);
  expect(await bare(page)).toEqual([]);
});

test("a style sheet lost once is asked for again by the next screen that needs it", async ({
  page,
}) => {
  // The windows a key opens are fetched after the first paint, and share it with Practice.
  net.lost = "/sheet-";
  await page.goto("/?state=session&algorithms=1&lang=en&theme=dark");
  await settled(page);
  net.lost = "";
  const sheets = sheetsOf("trainers/Trainers.tsx");
  expect(sheets.some((each) => each.startsWith("sheet-"))).toBe(true);
  await page.evaluate(
    (needs) => {
      window.seen.needs = needs;
      location.hash = "#/trainers/cross/practice";
    },
    { shows: '[data-part="train"]', sheets },
  );
  await expect(page.locator('[data-part="train"]')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await bare(page)).toEqual([]);
});

test("a screen whose style sheet does not come says so, and opens once it does", async ({
  page,
}) => {
  await page.goto("/?state=session&algorithms=1&lang=en&theme=dark");
  await settled(page);
  net.lost = "/Trainers-";
  await page.evaluate(
    (needs) => {
      window.seen.needs = needs;
      location.hash = "#/trainers/cross/practice";
    },
    {
      shows: '[data-part="train"]',
      sheets: sheetsOf("trainers/Trainers.tsx"),
    },
  );
  await expect(page.locator('[data-part="unloaded"]')).toBeVisible();
  net.lost = "";
  await page.locator('[data-action="unloaded-again"]').tap();
  await expect(page.locator('[data-part="train"]')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await bare(page)).toEqual([]);
});

/** What the page opens with is lost for good. */
const lostFirst = async (page: Page) => {
  net.lost = "/web-";
  await page.goto("/?state=session&lang=en&theme=dark&test-load=1000");
};

test("a first style sheet that is lost is said, and opens the timer once it comes", async ({
  page,
}) => {
  await lostFirst(page);
  await expect(page.getByRole("alert")).toHaveText(
    "Could not open this. Check the connection.",
  );
  await expect(page.locator("main[data-phase]")).toHaveCount(0);
  expect(await bare(page)).toEqual([]);
  net.lost = "";
  await expect(page.locator("main[data-phase]")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await bare(page)).toEqual([]);
});

/** Text against what is painted under it, by WCAG's ratio. */
const contrasts = (page: Page) =>
  page.evaluate(() => {
    const numbers = (colour: string) =>
      (colour.match(/[\d.]+/g) ?? []).map(Number);
    const light = (colour: string) => {
      const [r = 0, g = 0, b = 0] = numbers(colour).map((each) => {
        const part = each / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    return [
      ...document.querySelectorAll('[data-part="unloaded"] :is(p, button)'),
    ].map((each) => {
      let under: Element | null = each;
      while (under && numbers(getComputedStyle(under).backgroundColor)[3] === 0)
        under = under.parentElement;
      // Nothing painted under it is the browser's own white.
      const ground = under ? light(getComputedStyle(under).backgroundColor) : 1;
      const ink = light(getComputedStyle(each).color);
      return (Math.max(ground, ink) + 0.05) / (Math.min(ground, ink) + 0.05);
    });
  });

for (const [theme, system] of [
  ["dark", "light"],
  ["light", "dark"],
  ["system", "dark"],
  ["system", "light"],
] as const)
  for (const how of ["lost", "silent"] as const)
    test(`what is said for a ${how} first sheet can be read: ${theme} theme, a ${system} system`, async ({
      page,
      browserName,
    }, info) => {
      test.skip(
        how === "silent" && browserName !== "webkit",
        "Chromium runs no script of a page before its sheets have answered",
      );
      await page.emulateMedia({ colorScheme: system });
      await page.addInitScript((chosen) => {
        try {
          localStorage.setItem("cubehaus.theme", chosen);
        } catch {}
      }, theme);
      net[how] = "/web-";
      await page.goto("/?lang=en", { waitUntil: "commit" });
      const said = page.getByRole("alert");
      await expect(said).toBeVisible({ timeout: 10_000 });
      const all = await contrasts(page);
      expect(all).toHaveLength(2);
      for (const each of all) expect(each).toBeGreaterThan(7);
      const ground = await page
        .locator('[data-part="unloaded"]')
        .evaluate((each) => getComputedStyle(each).backgroundColor);
      expect(ground).toBe(
        (theme === "system" ? system : theme) === "dark"
          ? "rgb(0, 0, 0)"
          : "rgb(255, 255, 255)",
      );
      expect(await bare(page)).toEqual([]);
      // Frames go on being drawn under it. (Playwright's picture of a page in WebKit waits
      // for its last sheet, which never comes.)
      await page.evaluate(
        () => new Promise((drawn) => requestAnimationFrame(() => drawn(0))),
      );
      if (how === "lost")
        await page.screenshot({ path: info.outputPath("said.png") });
    });

/** The timer, in the styles of the first sheet: its ground, and no sheet left for print. */
const styled = async (page: Page) => {
  await expect(page.locator("main[data-phase]")).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole("alert")).toHaveCount(0);
  // Past the five seconds, and whatever still settles.
  await page.waitForTimeout(1500);
  expect(await bare(page)).toEqual([]);
  expect(
    await page.evaluate(() => ({
      ground: getComputedStyle(document.body).backgroundColor,
      print: [...document.styleSheets].filter(
        ({ media }) => media.mediaText === "print",
      ).length,
      own: document.documentElement.style.background,
    })),
  ).toEqual({ ground: "rgb(0, 0, 0)", print: 0, own: "" });
};

test("a silent first sheet that answers at last opens the timer in its styles", async ({
  page,
  browserName,
}) => {
  net.only = "/web-";
  net.slow = 7500;
  await page.goto("/?state=session&lang=en&theme=dark", {
    waitUntil: "commit",
  });
  if (browserName === "webkit")
    await expect(page.getByRole("alert")).toBeVisible({ timeout: 7000 });
  await styled(page);
});

for (const slow of [4000, 6000])
  test(`a lost first sheet asked for again counts once it comes, ${slow} ms later`, async ({
    page,
  }) => {
    net.lost = "/web-";
    net.only = "/web-";
    net.slow = slow;
    await page.goto("/?state=session&lang=en&theme=dark", {
      waitUntil: "commit",
    });
    // Refused as the page came and as it was asked for at once; the next is slow, and on
    // its way as the page's five seconds end.
    await page.waitForTimeout(1500);
    net.lost = "";
    await styled(page);
  });

test("before any style the page has the ground of its theme", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  net.lost = "/web-";
  await page.goto("/?lang=en", { waitUntil: "commit" });
  await page.waitForFunction(() => document.body !== null);
  expect(
    await page.evaluate(
      () => getComputedStyle(document.documentElement).backgroundColor,
    ),
  ).toBe("rgb(0, 0, 0)");
});

test("a first sheet taken off the page is asked for again", async ({
  page,
}) => {
  net.lost = "/web-";
  await page.goto("/?state=session&lang=en&theme=dark");
  await page.evaluate(() => {
    for (const each of document.querySelectorAll('link[href*="/web-"]'))
      each.remove();
  });
  net.lost = "";
  await expect(page.locator("main[data-phase]")).toBeVisible();
  expect(await bare(page)).toEqual([]);
});

test("a page whose first style sheet stays lost has a way to load it anew", async ({
  page,
}) => {
  await lostFirst(page);
  const again = page.getByRole("button", { name: "Try again" });
  await expect(again).toBeVisible();
  net.lost = "";
  await Promise.all([page.waitForEvent("load"), again.click()]);
  await expect(page.locator("main[data-phase]")).toBeVisible();
});

test("a style sheet of somebody else's never holds the timer back", async ({
  page,
  front,
}) => {
  // One that never answers, and one whose rules may not be read, there before the app.
  // The first is for print: WebKit itself waits for any other before it runs the app.
  await page.addInitScript((port) => {
    new MutationObserver((_, watching) => {
      if (!document.head) return;
      watching.disconnect();
      for (const href of [
        "/foreign-silent.css",
        `http://localhost:${port}/page.css`,
      ]) {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = href;
        if (href.includes("silent")) link.media = "print";
        document.head.append(link);
      }
    }).observe(document, { childList: true, subtree: true });
  }, new URL(front).port);
  net.silent = "/foreign-silent";
  await page.goto("/?state=session&lang=en&theme=dark", {
    waitUntil: "commit",
  });
  await expect(page.locator("main[data-phase]")).toBeVisible();
});

test("the timer waits for its slow style sheets, and opens with them", async ({
  page,
}) => {
  net.only = "/web-";
  net.slow = 2500;
  await page.goto("/?state=session&lang=en&theme=dark", {
    waitUntil: "commit",
  });
  await expect(page.locator("main[data-phase]")).toBeVisible();
  expect(await bare(page)).toEqual([]);
});

/** The iPhone app's bridge: every file is on the device, so what a key opens is read ahead. */
const kept = (page: Page) =>
  page.addInitScript(() => {
    Object.assign(window, {
      Capacitor: { isNativePlatform: () => true },
      CapacitorCustomPlatform: { name: "ios", plugins: {} },
    });
  });
/** The windows read ahead there: a sheet each needs, and how it is opened. */
const KEPT_AHEAD = [
  { part: "keys/Palette.tsx", sheet: "/Palette-", press: "ControlOrMeta+KeyK" },
  { part: "keys/Help.tsx", sheet: "/Help-", press: "Shift+Slash" },
  { part: "screens/SessionGrid.tsx", sheet: "/SessionGrid-", press: "KeyS" },
];

for (const { part, sheet, press } of KEPT_AHEAD) {
  test(`with its files kept, the timer is drawn and works before a slow sheet of ${part}`, async ({
    page,
  }) => {
    expect(sheetsOf(part).some((each) => `/${each}`.includes(sheet))).toBe(
      true,
    );
    await kept(page);
    net.only = sheet;
    net.slow = 1500;
    await page.goto("/?state=session&lang=en&theme=dark", {
      waitUntil: "commit",
    });
    const timer = page.locator("main[data-phase]");
    await expect(
      page.locator('[data-part="scramble"][data-ready="true"]'),
    ).toBeVisible();
    // A frame is drawn with it, and a press begins an attempt.
    await page.evaluate(
      () => new Promise((drawn) => requestAnimationFrame(() => drawn(0))),
    );
    await page.keyboard.press("Space");
    await expect(timer).toHaveAttribute("data-phase", "inspecting");
    const sheetHere = await page.evaluate(
      (name) =>
        performance
          .getEntriesByType("resource")
          .some((each) => each.name.includes(name)),
      sheet,
    );
    // Asked for by now, and still on its way.
    expect(net.asked).toBeGreaterThan(0);
    expect(sheetHere).toBe(false);
    expect(await bare(page)).toEqual([]);
  });

  test(`with its files kept, the timer opens though a sheet of ${part} is lost`, async ({
    page,
  }) => {
    const way = WAYS[part] as Way;
    await kept(page);
    await page.addInitScript(
      (needs) => {
        window.seen.needs = needs;
      },
      { shows: way.shows, sheets: sheetsOf(part) },
    );
    net.lost = sheet;
    await page.goto("/?state=session&lang=en&theme=dark&test-load=1000", {
      waitUntil: "commit",
    });
    const timer = page.locator("main[data-phase]");
    await expect(timer).toBeVisible();
    // Past the moment the page would say that it could not open.
    await page.waitForTimeout(1500);
    await expect(timer).toBeVisible();
    await page.keyboard.press(press);
    // Opened, the window is refused in the app's own words, never drawn bare.
    await expect(
      page.locator('[data-part="notice"]', {
        hasText: "Could not open this. Check the connection.",
      }),
    ).toBeVisible();
    await expect(page.locator('[data-part="unloaded"]')).toHaveCount(0);
    await expect(page.locator(way.shows)).toHaveCount(0);
    await expect(timer).toBeVisible();
    expect(await bare(page)).toEqual([]);
  });
}

test("a tour on its way leaves the timer in sight", async ({ page }) => {
  net.silent = "/Tour-";
  await page.goto("/?state=session&lang=en&theme=dark&test-load=4000#/tour");
  const timer = page.locator("main[data-phase]");
  await expect(timer).toBeVisible();
  // Still so while it is waited for, and once it is given up.
  await page.waitForTimeout(1500);
  await expect(timer).toBeVisible({ timeout: 1 });
  await expect
    .poll(() => page.evaluate(() => location.hash))
    .not.toBe("#/tour");
  await expect(timer).toBeVisible({ timeout: 1 });
  expect(await bare(page)).toEqual([]);
});

for (const how of ["a key", "a finger"] as const)
  test(`${how} while the tour is on its way ends it, and the timer works`, async ({
    page,
  }) => {
    net.silent = "/Tour-";
    await page.goto("/?state=session&lang=en&theme=dark#/tour");
    const timer = page.locator("main[data-phase]");
    await expect(timer).toBeVisible();
    await expect(
      page.locator('[data-part="scramble"][data-ready="true"]'),
    ).toBeVisible();
    if (how === "a key") await page.keyboard.press("Space");
    else await page.locator('main > output[data-part="time"]').tap();
    await expect(timer).toHaveAttribute("data-phase", "inspecting");
    await expect
      .poll(() => page.evaluate(() => location.hash))
      .not.toBe("#/tour");
  });

test("a new person's stray press while the tour is on its way costs neither the tour nor its plate", async ({
  page,
}) => {
  net.silent = "/Tour-";
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("new")) {
      localStorage.removeItem("cubehaus.welcome");
      sessionStorage.setItem("new", "1");
    } else if (localStorage.getItem("cubehaus.tour-entry") === null)
      localStorage.removeItem("cubehaus.welcome");
  });
  await page.goto("/?lang=en&theme=dark");
  const plate = page.locator('[data-action="tour-entry"]');
  const kept = () =>
    page.evaluate(() => localStorage.getItem("cubehaus.tour-entry"));
  await expect(page.locator("main[data-phase]")).toBeVisible();
  await expect(
    page.locator('[data-part="scramble"][data-ready="true"]'),
  ).toBeVisible();
  // Keys of the browser's, and one held since before the page, are no press.
  await page.evaluate(() => {
    for (const init of [
      { key: "r", code: "KeyR", metaKey: true },
      { key: "r", code: "KeyR", ctrlKey: true },
      { key: "Enter", code: "Enter", repeat: true },
      { key: "Shift", code: "ShiftLeft", shiftKey: true },
    ])
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { ...init, bubbles: true }),
      );
  });
  await page.waitForTimeout(300);
  await expect(plate).toHaveCount(0);
  expect(await kept()).toBe(null);
  // The timer takes the press: its inspection, let go again, gives the plate its place.
  const press = async () => {
    await expect(
      page.locator('[data-part="scramble"][data-ready="true"]'),
    ).toBeVisible();
    await page.locator('main > output[data-part="time"]').tap();
    await expect(page.locator("main[data-phase]")).toHaveAttribute(
      "data-phase",
      "inspecting",
    );
    await page.keyboard.press("Escape");
  };
  await press();
  await expect(plate).toBeVisible();
  // Taken from its plate, and pressed away while it loads once more.
  await page.reload();
  await expect(plate).toBeVisible();
  await plate.tap();
  await expect(plate).toHaveCount(0);
  await press();
  await expect(plate).toBeVisible();
  expect(await kept()).toBe("waiting");
  // Here at last, and closed by its own control, it is over.
  net.silent = "";
  await page.reload();
  await plate.tap();
  await expect(page.locator('[data-part="tour"]')).toBeVisible();
  expect(await kept()).toBe("waiting");
  await page.locator('[data-action="tour-skip"]').tap();
  await expect(page.locator('[data-part="tour"]')).toHaveCount(0);
  await expect(plate).toHaveCount(0);
  expect(await kept()).toBe("done");
});

/** Someone who has never been here, on a history that opens late. */
async function newcomer(page: Page, dbDelay: number) {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("new")) return;
    sessionStorage.setItem("new", "1");
    localStorage.removeItem("cubehaus.welcome");
  });
  await page.goto(`/?lang=en&theme=dark&dbDelay=${dbDelay}`);
  await expect(
    page.locator('[data-part="scramble"][data-ready="true"]'),
  ).toBeVisible();
  const timer = page.locator("main[data-phase]");
  await page.keyboard.press("Space");
  await expect(timer).toHaveAttribute("data-phase", "inspecting");
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer).toHaveAttribute("data-phase", "running");
  // The tour may never have come over it, not for a frame.
  await page.evaluate(() => {
    const told = { tour: false };
    Object.assign(window, { told });
    new MutationObserver(() => {
      if (document.querySelector('[data-part="tour"]')) told.tour = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  return {
    timer,
    opening: page.locator('[data-part="db-state"][data-kind="opening"]'),
    plate: page.locator('[data-action="tour-entry"]'),
    toured: () =>
      page.evaluate(
        () => (window as unknown as { told: { tour: boolean } }).told.tour,
      ),
  };
}

for (const [name, dbDelay, run] of [
  ["ended before the history opens", 6000, 300],
  ["running as the history opens", 5000, 6500],
] as const)
  test(`a new person's first solve, ${name}, keeps the timer to itself and the tour on its plate`, async ({
    page,
  }) => {
    const { timer, opening, plate, toured } = await newcomer(page, dbDelay);
    await page.waitForTimeout(run);
    await expect(timer).toHaveAttribute("data-phase", "running");
    await expect(opening).toHaveCount(run < dbDelay ? 1 : 0);
    await page.keyboard.press("Space");
    await expect(timer).not.toHaveAttribute("data-phase", "running");
    await expect(page.locator("[data-solve-id]").first()).toBeAttached();
    await expect(plate).toBeVisible({ timeout: 10_000 });
    expect(await toured()).toBe(false);
    // Whole still: it opens from there.
    await plate.tap();
    await expect(page.locator('[data-part="tour"]')).toBeVisible();
  });

test("the app's own keys work while the tour is on its way", async ({
  page,
}) => {
  net.silent = "/Tour-";
  await page.goto("/?state=session&lang=en&theme=dark#/tour");
  await expect(
    page.locator('[data-part="scramble"][data-ready="true"]'),
  ).toBeVisible();
  await page.keyboard.press("ControlOrMeta+KeyK");
  await expect(page.locator('[data-part="palette"]')).toBeVisible();
});

for (const back of ["before its file has come", "once its file has come"])
  test(`a slow screen left early opens afresh, ${back}`, async ({ page }) => {
    net.only = "/Trainers-";
    net.slow = back.startsWith("before") ? 8000 : 5000;
    await page.goto(
      "/?state=session&algorithms=1&lang=en&theme=dark&test-load=2000",
    );
    await expect(page.locator("main[data-phase]")).toBeVisible();
    const go = (to: string) =>
      page.evaluate((hash) => {
        location.hash = hash;
      }, to);
    await go("#/trainers/cross/practice");
    await expect.poll(() => net.asked).toBeGreaterThan(0);
    await page.waitForTimeout(600);
    await go("#/");
    // Its wait runs out with nobody there.
    await page.waitForTimeout(3000);
    if (back.startsWith("once"))
      await page.waitForTimeout(
        Math.max(0, net.asked + net.slow + 700 - Date.now()),
      );
    await page.evaluate(() => {
      const told = { any: false };
      Object.assign(window, { told });
      new MutationObserver(() => {
        if (document.querySelector('[data-part="unloaded"]')) told.any = true;
      }).observe(document.body, { childList: true, subtree: true });
    });
    await go("#/trainers/cross/practice");
    if (back.startsWith("once"))
      await expect(page.locator('[data-part="train"]')).toBeVisible();
    else await page.waitForTimeout(1000);
    expect(
      await page.evaluate(
        () => (window as unknown as { told: { any: boolean } }).told.any,
      ),
    ).toBe(false);
  });

test("a screen too slow says so from when it is asked for, and opens when it comes", async ({
  page,
}) => {
  net.only = "/Trainers-";
  net.slow = 4500;
  await page.goto(
    "/?state=session&algorithms=1&lang=en&theme=dark&test-load=1500",
  );
  await expect(page.locator("main[data-phase]")).toBeVisible();
  await page.evaluate(() => {
    location.hash = "#/trainers/cross/practice";
  });
  const said = page.locator('[data-part="unloaded"]');
  await page.waitForTimeout(700);
  await expect(said).toHaveCount(0);
  await expect(said).toBeVisible();
  // Nothing is pressed: it comes, and opens.
  await expect(page.locator('[data-part="train"]')).toBeVisible();
  await expect(said).toHaveCount(0);
  expect(await bare(page)).toEqual([]);
});

test("read ahead for longer than the wait, a screen still has its whole wait when asked for", async ({
  page,
}) => {
  net.only = "ettings-";
  net.slow = 6000;
  await page.goto("/?state=session&lang=en&theme=dark&test-load=3500");
  await expect(page.locator("main[data-phase]")).toBeVisible();
  // Read ahead as the pointer comes near, and opened well after.
  await page.locator('[data-action="settings"]').dispatchEvent("pointerdown");
  await expect.poll(() => net.asked).toBeGreaterThan(0);
  const since = (ms: number) =>
    page.waitForTimeout(Math.max(0, net.asked + ms - Date.now()));
  await since(3000);
  await page.evaluate(() => {
    location.hash = "#/settings";
  });
  const said = page.locator('[data-part="unloaded"]');
  await since(4500);
  await expect(said).toHaveCount(0);
  await expect(page.locator('[data-part="settings"]')).toBeVisible();
  await expect(said).toHaveCount(0);
});

test("a sheet that reads as another file leaves the copy under a screen its look", async ({
  page,
}) => {
  net.other = true;
  await page.goto("/?state=learn-fast&algorithms=1&lang=en&theme=dark");
  await settled(page);
  await page.locator('[data-action="trainers"]').tap();
  const practice = page.locator('[data-part="practice"]');
  await expect(practice).toHaveAttribute("data-for", "expert");
  await page.waitForFunction(() => !document.documentElement.dataset.nav);
  await page.waitForTimeout(500);
  await practice.locator('[data-action="practice-find"]').tap();
  await expect(practice).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.seen.copies))
    .toBeGreaterThan(0);
  expect(await bare(page)).toEqual([]);
});

/**
 * Runs in the page: in every frame, whether the screen or window on show has something
 * under its head. A screen that waits out of sight, or has no page of its own yet, is not
 * on show. An exercise that works out its first task has a line that says so: with that in
 * view it is not empty.
 */
function watchEmpty() {
  const seen = { empty: [] as string[], moving: 0 };
  Object.assign(window, { whole: seen });
  const shows = (each: Element) =>
    each.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    each.getBoundingClientRect().height > 0;
  const PARTS =
    "svg, img, canvas, button, a, input, textarea, select, p, h2, h3, li, output";
  const HEAD =
    'header, [data-back], [data-part="part-way"], main > [data-tabs]';
  const filled = (room: Element) =>
    [...room.querySelectorAll(PARTS)].some(
      (each) => !each.closest(HEAD) && shows(each),
    ) &&
    [...room.querySelectorAll('[data-phase="loading"]')].every((each) =>
      [...each.querySelectorAll(':scope > [data-part="tr-note"]')].some(shows),
    );
  const look = () => {
    const over = document.querySelector('[data-part="screen-layer"]');
    const left = over?.getBoundingClientRect().left ?? 0;
    // Its ground is drawn once it has a page, whether that is hidden or not.
    if (
      over?.querySelector("main") &&
      left < innerWidth - 1 &&
      getComputedStyle(over).opacity !== "0"
    ) {
      if (left > 1) seen.moving++;
      const rooms = [...over.querySelectorAll("main")].filter(shows);
      if (!rooms.some(filled) && seen.empty.length < 5)
        seen.empty.push(
          `${location.hash} ${Math.round(left)} px right: ${rooms.map((each) => each.textContent?.slice(0, 40)).join() || "nothing"}`,
        );
    }
    for (const each of document.querySelectorAll("dialog[open]"))
      if (shows(each) && !filled(each) && seen.empty.length < 5)
        seen.empty.push(`the window ${each.getAttribute("data-part")}`);
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}
const whole = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { whole: { empty: string[]; moving: number } })
        .whole,
  );
const ready = (page: Page) =>
  expect(page.locator('[data-part="scramble"][data-ready="true"]')).toBeVisible(
    { timeout: 30_000 },
  );

for (const ms of [300, 1500, 6000, 9500])
  test(`an exercise whose file comes ${ms} ms after the press never slides in empty over Practice`, async ({
    page,
  }) => {
    await page.addInitScript(watchEmpty);
    const release = hold(/\/Trainers-[\w-]{8}\.js/);
    await page.goto(
      "/?state=learn-fast&algorithms=1&lang=en&theme=dark#/trainers/exercises",
    );
    const tile = page.locator("a[data-exercise]").first();
    await expect(tile).toBeVisible();
    await page.evaluate(() => {
      const { whole } = window as unknown as {
        whole: { empty: string[]; moving: number };
      };
      whole.empty = [];
      whole.moving = 0;
    });
    await tile.tap();
    const pressed = Date.now();
    setTimeout(release, ms);
    // Until it comes Practice stands where it was, and what was pressed stays pressed.
    await page.waitForTimeout(Math.min(ms, 1200) - 150);
    await expect(tile).toBeInViewport();
    await expect(tile).toHaveAttribute("data-held", "");
    expect(await whole(page)).toEqual({ empty: [], moving: 0 });
    const said = page.locator('[data-part="unloaded"]');
    if (ms > 8000) {
      // Eight seconds from the press, not sooner.
      await page.waitForTimeout(Math.max(0, 7500 - (Date.now() - pressed)));
      await expect(said).toHaveCount(0);
      await expect(said).toBeInViewport({ timeout: 2000 });
      expect(Date.now() - pressed).toBeLessThan(ms);
    }
    await expect(page.locator('[data-part="train"]')).toBeInViewport({
      timeout: 15_000,
    });
    await expect(said).toHaveCount(0);
    await expect
      .poll(async () => (await whole(page)).moving)
      .toBeGreaterThan(0);
    expect((await whole(page)).empty).toEqual([]);
    await expect(page.locator("[data-held]")).toHaveCount(0);
  });

for (const app of [true, false])
  test(`Practice pressed at once after a cold start, its lists late, is never seen with its title and tabs alone${app ? ", in the iPhone app" : ""}`, async ({
    page,
    browserName,
  }) => {
    await page.addInitScript(watchEmpty);
    if (app) await kept(page);
    if (browserName === "chromium") {
      const session = await page.context().newCDPSession(page);
      await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    }
    const release = hold(/\/(oll|pll|coll)-[\w-]{8}\.js/);
    await page.goto("/?lang=en&theme=dark", {
      waitUntil: "commit",
    });
    await page.locator('[data-action="trainers"]').tap();
    setTimeout(release, 700);
    await expect(page.locator('[data-part="practice-puzzles"]')).toBeInViewport(
      {
        timeout: 20_000,
      },
    );
    await page.waitForTimeout(500);
    const seen = await whole(page);
    expect(seen.empty).toEqual([]);
    expect(seen.moving).toBeGreaterThan(0);
  });

test("with reduced motion the timer stays in view until Practice has its lists", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(watchEmpty);
  const release = hold(/\/(oll|pll)-[\w-]{8}\.js/);
  await page.goto("/?lang=en&theme=dark");
  await ready(page);
  await page.locator('[data-action="trainers"]').tap();
  await expect(page.locator('[data-part="practice"]')).toBeAttached();
  await page.waitForTimeout(800);
  release();
  await expect(page.locator('[data-part="practice-puzzles"]')).toBeInViewport();
  await expect(page.locator('[data-part="screen-layer"]')).toHaveCSS(
    "opacity",
    "1",
  );
  expect(await whole(page)).toEqual({ empty: [], moving: 0 });
});

test("Practice whose lists do not come says so, and opens at the next try", async ({
  page,
}) => {
  await page.addInitScript(watchEmpty);
  const release = hold(/\/(oll|pll)-[\w-]{8}\.js/);
  await page.goto("/?lang=en&theme=dark&test-load=1500");
  await ready(page);
  await page.locator('[data-action="trainers"]').tap();
  await expect(page.locator('[data-part="unloaded"]')).toBeInViewport();
  // Come after all they open it by themselves, so the button is pressed before that.
  await page.locator('[data-action="unloaded-again"]').tap();
  release();
  await expect(page.locator('[data-part="practice-puzzles"]')).toBeInViewport();
  await page.waitForTimeout(300);
  expect((await whole(page)).empty).toEqual([]);
});

test("Try again with the lists still late keeps the message, its button pressed, until Practice is whole", async ({
  page,
}) => {
  await page.addInitScript(watchEmpty);
  const release = hold(/\/(oll|pll)-[\w-]{8}\.js/);
  await page.goto("/?lang=en&theme=dark&test-load=1500");
  await ready(page);
  await page.locator('[data-action="trainers"]').tap();
  const said = page.locator('[data-part="unloaded"]');
  await expect(said).toBeInViewport();
  const again = page.locator('[data-action="unloaded-again"]');
  await again.tap();
  await page.waitForTimeout(800);
  await expect(said).toBeInViewport();
  await expect(again).toHaveAttribute("data-held", "");
  // This try took too long as well: the button can be pressed again.
  await expect(again).not.toHaveAttribute("data-held", "", { timeout: 3000 });
  await expect(said).toBeInViewport();
  release();
  await expect(page.locator('[data-part="practice-puzzles"]')).toBeInViewport();
  await expect(said).toHaveCount(0);
  expect((await whole(page)).empty).toEqual([]);
});

for (const [what, files, shows] of [
  ["file", /\/learn-[\w-]{8}\.js/, '[data-part="practice-puzzles"]'],
  ["lists", /\/(oll|pll)-[\w-]{8}\.js/, '[data-part="practice-puzzles"]'],
] as const)
  for (const stays of [true, false])
    test(`Practice whose ${what} came after the limit ${stays ? "takes the place of the message by itself, whole" : "does not open for a person who has left"}`, async ({
      page,
    }) => {
      await page.addInitScript(watchEmpty);
      const release = hold(files);
      await page.goto("/?lang=en&theme=dark&test-load=1000");
      await ready(page);
      await page.locator('[data-action="trainers"]').tap();
      const said = page.locator('[data-part="unloaded"]');
      await expect(said).toBeInViewport();
      if (!stays) {
        await page.keyboard.press("Escape");
        await expect(said).toHaveCount(0);
        await expect
          .poll(() => page.evaluate(() => location.hash))
          .not.toContain("trainers");
        await page.waitForFunction(() => !document.documentElement.dataset.nav);
      }
      release();
      if (stays) {
        await expect(page.locator(shows)).toBeInViewport();
        await expect(said).toHaveCount(0);
      } else {
        await page.waitForTimeout(1200);
        await expect(page.locator('[data-part="screen-layer"]')).toHaveCount(0);
        await expect(page.locator("main[data-phase]")).toBeInViewport();
      }
      expect((await whole(page)).empty).toEqual([]);
    });

for (const [address, files] of [
  ["#/trainers", /\/(oll|pll)-[\w-]{8}\.js/],
  ["#/train/oll/learn", /\/oll-[\w-]{8}\.js/],
  ["#/trainers", /\/learn-[\w-]{8}\.js/],
] as const)
  test(`${address} says at once that ${files.source.slice(2, 13)}… was refused, and opens at the next try`, async ({
    page,
  }) => {
    await page.addInitScript(watchEmpty);
    net.refused = files;
    await page.goto("/?lang=en&theme=dark");
    await ready(page);
    await page.evaluate((to) => {
      location.hash = to;
    }, address);
    const said = page.locator('[data-part="unloaded"]');
    await expect(said).toBeInViewport({ timeout: 2500 });
    await expect(said.getByRole("alert")).toHaveText(
      "Could not open this. Check the connection.",
    );
    net.refused = null;
    await page.locator('[data-action="unloaded-again"]').tap();
    await expect(said).toHaveCount(0);
    await expect(
      page.locator('[data-part="screen-layer"] main'),
    ).toBeInViewport();
    expect((await whole(page)).empty).toEqual([]);
  });

test("a new person whose tour takes seven seconds still gets the tour", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.removeItem("cubehaus.welcome"));
  const release = hold(/\/Tour-[\w-]{8}\.js/);
  setTimeout(release, 7500);
  await page.goto("/?lang=en&theme=dark");
  await ready(page);
  await expect(page.locator('[data-part="tour"]')).toBeVisible({
    timeout: 12_000,
  });
  await expect(page.locator('[data-action="tour-entry"]')).toHaveCount(0);
});

test("a window that takes seven seconds opens, and nothing says that it did not", async ({
  page,
}) => {
  const release = hold(/\/F2lCases-[\w-]{8}\.js/);
  await page.goto("/?state=session&algorithms=1&lang=en&theme=dark");
  await ready(page);
  await page.keyboard.press("KeyK");
  setTimeout(release, 7000);
  const said = page.getByText("Could not open this. Check the connection.");
  await page.waitForTimeout(6500);
  await expect(said).toHaveCount(0);
  await expect(page.locator('[data-part="f2l-cases"]')).toBeVisible();
  await expect(said).toHaveCount(0);
});

for (const stays of [true, false])
  for (const part of ["window", "tour"] as const)
    test(`a ${part} whose file came after the limit ${stays ? "opens by itself for whoever has only waited" : "stays away once something else was pressed"}`, async ({
      page,
    }) => {
      const release = hold(/\/(F2lCases|Tour)-[\w-]{8}\.js/);
      await page.goto(
        `/?state=session&algorithms=1&lang=en&theme=dark&test-load=1000`,
      );
      await ready(page);
      const said = page.getByText("Could not open this. Check the connection.");
      if (part === "window") {
        await page.keyboard.press("KeyK");
        await expect(said).toBeVisible();
      } else {
        await page.evaluate(() => {
          location.hash = "#/tour";
        });
        await expect
          .poll(() => page.evaluate(() => location.hash), { intervals: [50] })
          .toBe("#/tour");
        await expect
          .poll(() => page.evaluate(() => location.hash))
          .not.toBe("#/tour");
      }
      // Something of the person's own: nothing it asks for is on its way.
      if (!stays) await page.keyboard.press("ArrowRight");
      release();
      const shown = page.locator(
        `[data-part="${part === "window" ? "f2l-cases" : "tour"}"]`,
      );
      if (stays) {
        await expect(shown).toBeVisible();
        await expect(said).toHaveCount(0);
      } else {
        await page.waitForTimeout(1200);
        await expect(shown).toHaveCount(0);
      }
    });

/** Records every screen that came into view over the timer. */
function watchScreens() {
  const came: string[] = [];
  Object.assign(window, { came });
  const look = () => {
    const over = document.querySelector('[data-part="screen-layer"]');
    const main = over?.querySelector("main");
    if (
      over &&
      main &&
      over.getBoundingClientRect().left < innerWidth - 1 &&
      getComputedStyle(over).opacity !== "0"
    ) {
      const part = main.getAttribute("data-part") ?? "";
      if (came.at(-1) !== part) came.push(part);
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}
const came = (page: Page) =>
  page.evaluate(() => (window as unknown as { came: string[] }).came);

for (const [what, files] of [
  ["file", /\/learn-[\w-]{8}\.js/],
  ["lists", /\/(oll|pll)-[\w-]{8}\.js/],
] as const)
  for (const press of ["Settings", "the time", "Space", "Escape", "Back"])
    test(`${press} while Practice's ${what} is on its way works, and Practice does not come later`, async ({
      page,
    }) => {
      await page.addInitScript(watchScreens);
      const release = hold(files);
      await page.goto("/?algorithms=1&lang=en&theme=dark");
      await ready(page);
      const link = page.locator('footer [data-action="trainers"]');
      await link.tap();
      await page.waitForTimeout(600);
      // The same press again changes nothing.
      await expect(link).toHaveAttribute("data-held", "");
      const box = await link.boundingBox();
      if (!box) throw new Error("the picture has no box");
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(100);
      await expect(link).toHaveAttribute("data-held", "");
      const timer = page.locator("main[data-phase]");
      if (press === "Settings")
        await page
          .locator('footer [data-action="settings"]')
          .tap({ timeout: 2000 });
      else if (press === "the time")
        await page
          .locator('main > output[data-part="time"]')
          .tap({ timeout: 2000 });
      else if (press === "Back") await page.goBack();
      else await page.keyboard.press(press);
      if (press === "Settings")
        await expect(page.locator('[data-part="settings"]')).toBeInViewport();
      else if (press === "the time" || press === "Space")
        await expect(timer).toHaveAttribute("data-phase", "inspecting");
      await expect(link).not.toHaveAttribute("data-held", "");
      release();
      await page.waitForTimeout(1200);
      expect(await came(page)).toEqual(
        press === "Settings" ? ["settings"] : [],
      );
      expect(await page.evaluate(() => location.hash)).toMatch(
        press === "Settings" ? /^#\/settings/ : /^(#\/)?$/,
      );
      if (press === "the time" || press === "Space") {
        await expect(timer).toHaveAttribute("data-phase", "inspecting");
        return;
      }
      // The way back of what was opened instead leads to the timer, not to Practice.
      if (press === "Settings") {
        await page.locator('[data-place="timer"]:visible').tap();
        await expect(page.locator('[data-part="screen-layer"]')).toHaveCount(0);
      }
      // Asked for again, it opens.
      await link.tap();
      await expect(
        page.locator('[data-part="practice-puzzles"]'),
      ).toBeInViewport();
    });

for (const theme of ["dark", "light"])
  test(`what was pressed is seen to be pressed for the whole wait, ${theme}`, async ({
    page,
  }) => {
    const release = hold(/\/(oll|pll)-[\w-]{8}\.js/);
    await page.goto(`/?state=session&algorithms=1&lang=en&theme=${theme}`);
    await ready(page);
    const link = page.locator('footer [data-action="trainers"]');
    await link.tap();
    for (const at of [400, 2500]) {
      await page.waitForTimeout(at);
      // A fill a sixth of the ink deep, under a control drawn a tenth smaller.
      await expect(link).toHaveCSS(
        "background-image",
        theme === "dark" ? /1 1 1 \/ 0\.16/ : /0 0 0 \/ 0\.16/,
      );
      await expect(link).toHaveCSS("scale", "0.9");
    }
    release();
    await expect(
      page.locator('[data-part="practice-puzzles"]'),
    ).toBeInViewport();
    await expect(page.locator("[data-held], [data-held-long]")).toHaveCount(0);
  });

/** A finger from the left edge across the page, as the app itself takes it. */
const pullOff = (page: Page) =>
  page.evaluate(async () => {
    const target = document.elementFromPoint(8, 400) ?? document.body;
    const fire = (type: string, x: number) => {
      // Playwright's WebKit makes no `Touch`: the event carries what the app reads of it.
      const at = { identifier: 7, target, clientX: x, clientY: 400 };
      target.dispatchEvent(
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
          touches: type === "touchend" ? [] : [at],
          changedTouches: [at],
        }),
      );
    };
    // A finger is told of as a pointer first.
    target.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        pointerId: 7,
        pointerType: "touch",
        clientX: 8,
        clientY: 400,
      }),
    );
    fire("touchstart", 8);
    for (let x = 30; x <= 330; x += 30) {
      await new Promise((done) => setTimeout(done, 16));
      fire("touchmove", x);
    }
    fire("touchend", 330);
  });

for (const way of ["the way back", "a swipe", "Back", "another exercise"])
  test(`${way} in Practice while an exercise's file is late: there is one Practice, and the exercise does not come later`, async ({
    page,
  }) => {
    await kept(page);
    await page.addInitScript(watchScreens);
    const release = hold(/\/Trainers-[\w-]{8}\.js/);
    await page.goto("/?algorithms=1&lang=en&theme=dark");
    await ready(page);
    await page.locator('[data-action="trainers"]').tap();
    await expect(
      page.locator('[data-part="practice-puzzles"]'),
    ).toBeInViewport();
    await page.locator('[data-part="practice"] [role="tab"]').nth(1).tap();
    const tile = page.locator("a[data-exercise]").first();
    await expect(tile).toBeInViewport();
    await page.waitForFunction(() => !document.documentElement.dataset.nav);
    await tile.tap();
    await page.waitForTimeout(500);
    await expect(tile).toHaveAttribute("data-held", "");
    await page.evaluate(() => {
      window.seen.copies = 0;
    });
    const other = page.locator("a[data-exercise]").nth(1);
    if (way === "the way back")
      await page.locator('[data-action="train-close"][data-back]').tap();
    else if (way === "a swipe") await pullOff(page);
    else if (way === "Back") await page.goBack();
    else await other.tap();
    await page.waitForTimeout(700);
    // A copy of Practice beside Practice itself is what was seen twice.
    expect(await page.evaluate(() => window.seen.copies)).toBe(0);
    await expect(tile.and(page.locator("[data-held]"))).toHaveCount(0);
    const screens = page.locator('[data-part="screen-layer"]');
    if (way === "the way back" || way === "a swipe")
      await expect(screens).toHaveCount(0);
    else await expect(tile).toBeInViewport();
    release();
    if (way === "another exercise") {
      await expect(page.locator('[data-part="train"]')).toBeInViewport();
      await page.waitForFunction(() => !document.documentElement.dataset.nav);
      // One step back is Practice, not the exercise nobody saw.
      await page.locator('[data-part="train"] a[data-back]').first().tap();
      await expect(tile).toBeInViewport();
      expect(await came(page)).toEqual(["practice", "train", "practice"]);
    } else {
      await page.waitForTimeout(1200);
      expect(await came(page)).toEqual(["practice"]);
    }
    await expect(page.locator("still-copy")).toHaveCount(0);
  });

test("a press in Practice while a list it opened is on its way opens what was pressed", async ({
  page,
}) => {
  await page.addInitScript(watchScreens);
  await page.goto("/?algorithms=1&lang=en&theme=dark");
  await ready(page);
  await page.locator('[data-action="trainers"]').tap();
  await expect(page.locator('[data-part="practice-puzzles"]')).toBeInViewport();
  await page.waitForFunction(() => !document.documentElement.dataset.nav);
  const find = page.locator('[data-action="practice-find"]');
  const box = await find.boundingBox();
  if (!box) throw new Error("Find has no box");
  // A set nobody has opened: its list is read only now, and Practice is a copy meanwhile.
  const release = hold(/\/coll-[\w-]{8}\.js/);
  await page.evaluate(() => {
    location.hash = "#/train/coll/learn";
  });
  await expect(page.locator("still-copy")).toBeAttached();
  await page.waitForTimeout(400);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('[data-part="everything-field"]')).toBeInViewport();
  release();
  await page.waitForTimeout(1000);
  await expect(page.locator('[data-part="everything-field"]')).toBeInViewport();
  expect(await page.evaluate(() => location.hash)).not.toContain("coll");
  await expect(page.locator("still-copy")).toHaveCount(0);
});

/**
 * Runs in the page: in every frame, each of the app's screens in view, by its page and how
 * far right of its place it stands: the timer, the screen over it and the copy of one. One
 * page in view at two places at once is a screen seen twice.
 */
function watchTwice() {
  const seen = { twice: [] as string[], slides: 0 };
  Object.assign(window, { places: seen });
  const inside = new WeakMap<Element, ShadowRoot>();
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    const root = attach.call(this, init);
    inside.set(this, root);
    return root;
  };
  const look = () => {
    const at: [string, number][] = [];
    const add = (each: Element, main: Element | null | undefined) => {
      const { left, right } = each.getBoundingClientRect();
      if (!main || left > innerWidth - 1 || right < 1) return;
      if (getComputedStyle(each).opacity === "0") return;
      if (!main.checkVisibility({ visibilityProperty: true })) return;
      // The lists and the exercises are one kind of page: each has its title.
      const part = main.getAttribute("data-part") ?? "the timer";
      const title = part === "train" && main.querySelector("h1")?.textContent;
      at.push([title ? `${part} ${title}` : part, left]);
    };
    const timer = document.querySelector('[data-part="timer-layer"]');
    if (timer && !timer.hasAttribute("data-hidden"))
      add(timer, timer.querySelector("main"));
    const over = document.querySelector('[data-part="screen-layer"]');
    if (over) add(over, over.querySelector("main"));
    for (const copy of document.querySelectorAll("still-copy"))
      add(copy, inside.get(copy)?.querySelector('[data-still="room"] main'));
    for (const [i, [name, left]] of at.entries())
      for (const [other, place] of at.slice(i + 1))
        if (
          name === other &&
          Math.abs(left - place) > 1 &&
          seen.twice.length < 5
        )
          seen.twice.push(
            `${name} at ${Math.round(left)} and ${Math.round(place)}`,
          );
    const played = document
      .getAnimations()
      .some(({ effect }) =>
        (effect as KeyframeEffect | null)?.pseudoElement?.startsWith(
          "::view-transition",
        ),
      );
    if (played || at.some(([, left]) => Math.abs(left) > 1)) seen.slides++;
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}
type Places = { twice: string[]; slides: number };
const places = (page: Page) =>
  page.evaluate(() => (window as unknown as { places: Places }).places);
const nobodyMoved = (page: Page) =>
  page.evaluate(() => {
    const { places } = window as unknown as { places: Places };
    places.twice = [];
    places.slides = 0;
  });
/** What the workers are asked from now on waits this long (`window.late`, in ms). */
function lateWorkers() {
  const host = window as unknown as { late: number };
  host.late = 0;
  const Real = Worker;
  window.Worker = class extends Real {
    postMessage(
      message: unknown,
      options?: StructuredSerializeOptions | Transferable[],
    ) {
      const send = () =>
        super.postMessage(message, options as StructuredSerializeOptions);
      if (host.late > 0) setTimeout(send, host.late);
      else send();
    }
  } as typeof Worker;
}
const workersLate = (page: Page, ms: number) =>
  page.evaluate((late) => {
    Object.assign(window, { late });
  }, ms);
/** The timer is one entry of the history, with one of the same app before it. */
async function overAnother(page: Page, query: string) {
  await page.goto(`/?first=1&${query}`);
  await page.goto(`/?${query}`);
  await ready(page);
}
const rested = (page: Page) =>
  page.waitForFunction(() => !document.documentElement.dataset.nav);

/** What of a screen can be late, and what opens such a one from Practice. */
const LATE = {
  "its code": [/\/Trainers-[\w-]{8}\.js/, "#/trainers/cross/practice"],
  "its styles": [/\/Trainers-[\w-]{8}\.css/, "#/trainers/cross/practice"],
  "its list": [/\/coll-[\w-]{8}\.js/, "#/train/coll/learn"],
  "its first task": [null, "#/trainers/f2l/practice/first"],
} as const;
const WAYS_BACK = [
  "Back",
  "Escape",
  "the way back",
  "a swipe",
  "a key",
] as const;
async function goingBack(
  page: Page,
  way: (typeof WAYS_BACK)[number],
  key: string,
) {
  if (way === "Back") await page.evaluate(() => history.back());
  else if (way === "Escape") await page.keyboard.press("Escape");
  else if (way === "a key") await page.keyboard.press(key);
  else if (way === "a swipe") await pullOff(page);
  // Where the way back of the screen in view stands, on the page or in its copy.
  else await page.touchscreen.tap(40, 30);
}

for (const [what, [files, address]] of Object.entries(LATE))
  for (const way of WAYS_BACK)
    test(`${way} while a screen opened from Practice waits for ${what}: Practice is never seen twice, and the history is as it was`, async ({
      page,
    }) => {
      await kept(page);
      await page.addInitScript(lateWorkers);
      await page.addInitScript(watchTwice);
      await page.addInitScript(watchScreens);
      const release = files ? hold(files) : () => {};
      await overAnother(page, "algorithms=1&lang=en&theme=dark");
      await page.locator('[data-action="trainers"]').tap();
      const practice = page.locator('[data-part="practice-puzzles"]');
      await expect(practice).toBeInViewport();
      await rested(page);
      if (!files) {
        // Its code is here: only the task is not.
        await page.evaluate((to) => {
          location.hash = to;
        }, address);
        await expect(page.locator('[data-part="train"]')).toBeInViewport();
        await rested(page);
        await page.goBack();
        await expect(practice).toBeInViewport();
        await rested(page);
        await page.waitForTimeout(300);
        await workersLate(page, 3000);
      }
      await nobodyMoved(page);
      await page.evaluate((to) => {
        location.hash = to;
      }, address);
      // The task is waited for a quarter of a second; the others until they come.
      await page.waitForTimeout(files ? 600 : 60);
      expect((await places(page)).slides).toBe(0);
      // A waiting picture keeps the phone bar. While the exercise file is
      // still loading the live Practice header takes its place.
      if (way === "the way back" && (what === "its list" || !files))
        await page.locator(timerLink).tap();
      else await goingBack(page, way, "z");
      const leaves = way === "the way back" || way === "a swipe";
      await page.waitForTimeout(900);
      expect((await places(page)).twice).toEqual([]);
      if (!leaves) expect((await places(page)).slides).toBe(0);
      release();
      await page.waitForTimeout(leaves ? 1000 : 3200 - (files ? 2000 : 0));
      expect((await places(page)).twice).toEqual([]);
      await expect(page.locator("still-copy")).toHaveCount(0);
      const screens = page.locator('[data-part="screen-layer"]');
      if (!leaves) {
        await expect(practice).toBeInViewport();
        expect(await came(page)).toEqual(
          files ? ["practice"] : ["practice", "train", "practice"],
        );
        // One step back from Practice is the timer.
        await page.goBack();
      }
      await expect(screens).toHaveCount(0);
      await rested(page);
      await page.goBack();
      await expect(page).toHaveURL(/first=1/);
    });

for (const [what, files] of [
  ["its code", /\/learn-[\w-]{8}\.js/],
  ["its styles", /\/learn-[\w-]{8}\.css/],
  ["its lists", /\/(oll|pll)-[\w-]{8}\.js/],
] as const)
  for (const [way, key] of [
    ["Back", ""],
    ["Escape", ""],
    ["a key", "ArrowRight"],
  ] as const)
    test(`${way} while Practice waits for ${what} leaves the timer where it stands, and the history as it was`, async ({
      page,
    }) => {
      await page.addInitScript(watchTwice);
      await page.addInitScript(watchScreens);
      const release = hold(files);
      await overAnother(page, "algorithms=1&lang=en&theme=dark");
      await nobodyMoved(page);
      for (let turn = 0; turn < 3; turn++) {
        await page.locator('[data-action="trainers"]').tap();
        await page.waitForTimeout(500);
        await goingBack(page, way, key);
        await expect(page.locator("[data-held]")).toHaveCount(0);
        // Given up thrice at a stretch, and once with a pause.
        await page.waitForTimeout(turn === 1 ? 900 : 100);
      }
      await page.waitForTimeout(600);
      expect(await places(page)).toEqual({ twice: [], slides: 0 });
      release();
      await page.waitForTimeout(1000);
      expect(await came(page)).toEqual([]);
      await expect(page.locator("main[data-phase]")).toBeInViewport();
      await page.goBack();
      await expect(page).toHaveURL(/first=1/);
    });

test("Back pressed right after a screen was given up is a step back from the one in view", async ({
  page,
}) => {
  hold(/\/Trainers-[\w-]{8}\.js/);
  await overAnother(page, "algorithms=1&lang=en&theme=dark");
  await page.locator('[data-action="trainers"]').tap();
  const practice = page.locator('[data-part="practice-puzzles"]');
  await expect(practice).toBeInViewport();
  await rested(page);
  await page.evaluate(() => {
    location.hash = "#/trainers/cross/practice";
  });
  await page.waitForTimeout(400);
  await page.keyboard.press("z");
  await page.evaluate(() => history.back());
  await expect(page.locator('[data-part="screen-layer"]')).toHaveCount(0);
  expect(await page.evaluate(() => location.hash)).toMatch(/^(#\/)?$/);
});

test("a screen opened right after one was given up goes back to the one it was opened from, once", async ({
  page,
}) => {
  const release = hold(/\/learn-[\w-]{8}\.js/);
  await overAnother(page, "algorithms=1&lang=en&theme=dark");
  await page.locator('[data-action="trainers"]').tap();
  await page.waitForTimeout(400);
  await page.locator('[data-action="settings"]').tap();
  await expect(page.locator('[data-part="settings"]')).toBeInViewport();
  release();
  await rested(page);
  // Longer than the step off is put off: it is not taken from under another screen.
  await page.waitForTimeout(800);
  await expect(page.locator('[data-part="settings"]')).toBeInViewport();
  await page.goBack();
  await expect(page.locator('[data-part="screen-layer"]')).toHaveCount(0);
  await page.waitForTimeout(1000);
  await expect(page.locator("main[data-phase]")).toBeInViewport();
  await page.goBack();
  await expect(page).toHaveURL(/first=1/);
});

for (const way of ["Back", "Escape"] as const)
  test(`with reduced motion ${way} from a list on its way leaves Practice where it stands`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(watchTwice);
    const release = hold(/\/coll-[\w-]{8}\.js/);
    await page.goto("/?algorithms=1&lang=en&theme=dark");
    await ready(page);
    await page.locator('[data-action="trainers"]').tap();
    const practice = page.locator('[data-part="practice-puzzles"]');
    await expect(practice).toBeInViewport();
    await page.evaluate(() => {
      location.hash = "#/train/coll/learn";
    });
    await page.waitForTimeout(500);
    await goingBack(page, way, "");
    await page.waitForTimeout(900);
    release();
    await page.waitForTimeout(500);
    expect(await places(page)).toEqual({ twice: [], slides: 0 });
    await expect(practice).toBeInViewport();
    await expect(page.locator('[data-part="screen-layer"]')).toHaveCSS(
      "opacity",
      "1",
    );
    await expect(page.locator("still-copy")).toHaveCount(0);
  });

/** The words of what matches against the fill they stand on, all its layers counted. */
const readable = (page: Page, which: string) =>
  page.evaluate((selector) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    if (!pen) throw new Error("no canvas");
    const light = () => {
      const [r = 0, g = 0, b = 0] = [...pen.getImageData(0, 0, 1, 1).data].map(
        (each) => {
          const part = each / 255;
          return part <= 0.04045
            ? part / 12.92
            : ((part + 0.055) / 1.055) ** 2.4;
        },
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const paint = (colour: string) => {
      pen.fillStyle = colour;
      pen.fillRect(0, 0, 1, 1);
    };
    return [...document.querySelectorAll(selector)]
      .filter(
        (each) =>
          each.checkVisibility({ visibilityProperty: true }) &&
          each.textContent?.trim() &&
          each.getBoundingClientRect().height > 0,
      )
      .map((each) => {
        const layers: string[] = [];
        for (
          let under: Element | null = each;
          under;
          under = under.parentElement
        ) {
          const style = getComputedStyle(under);
          // The fill laid over a control's own: one colour from end to end.
          const over = /^linear-gradient\((.+?\)), /.exec(
            style.backgroundImage,
          )?.[1];
          if (over) layers.push(over);
          layers.push(style.backgroundColor);
        }
        paint("white");
        for (const layer of layers.reverse()) paint(layer);
        const ground = light();
        const words = [...each.querySelectorAll("*"), each].find((part) =>
          [...part.childNodes].some(
            (node) => node.nodeType === 3 && node.textContent?.trim(),
          ),
        );
        paint(getComputedStyle(words ?? each).color);
        const ink = light();
        return {
          name: (each.textContent ?? "").trim().slice(0, 30),
          ratio:
            (Math.max(ground, ink) + 0.05) / (Math.min(ground, ink) + 0.05),
        };
      });
  }, which);

for (const theme of ["dark", "light"]) {
  test(`a green button keeps its colour and its words while what it opens is on its way, ${theme}`, async ({
    page,
  }, info) => {
    const release = hold(/\/Trainers-[\w-]{8}\.js/);
    await page.goto(
      `/?state=learn-fast&algorithms=1&lang=en&theme=${theme}#/train/f2l/learn`,
    );
    const button = page.getByRole("link", { name: "Practise F2L" });
    await expect(button).toBeInViewport();
    await rested(page);
    const own = await button.evaluate(
      (each) => getComputedStyle(each).backgroundColor,
    );
    await button.tap();
    await page.waitForTimeout(500);
    const seen = page.locator("a[data-held-long]").first();
    await expect(seen).toHaveCSS("background-color", own);
    // It is seen to be pressed all the same.
    await expect(seen).not.toHaveCSS("background-image", "none");
    const [words] = await readable(page, "a[data-held-long]");
    expect(words?.ratio).toBeGreaterThan(4.5);
    await page.screenshot({ path: info.outputPath("green-pressed.png") });
    release();
    await expect(page.locator('[data-part="train"]')).toBeInViewport();
    await expect(page.locator("[data-held], [data-held-long]")).toHaveCount(0);
  });

  test(`the words of every control that opens a screen can be read while it is pressed, ${theme}`, async ({
    page,
  }) => {
    await page.goto(`/?state=learn-fast&algorithms=1&lang=en&theme=${theme}`);
    await ready(page);
    let read = 0;
    for (const at of [
      "#/",
      "#/trainers/learn",
      "#/trainers/exercises",
      "#/trainers/all/pll",
      "#/train/f2l/learn",
      "#/today",
      "#/settings",
      "#/competition",
    ]) {
      await page.evaluate((to) => {
        location.hash = to;
      }, at);
      await page.waitForTimeout(700);
      const controls = `${at === "#/" ? "" : '[data-part="screen-layer"] '}a[href^="#/"]`;
      const before = await readable(page, controls);
      await page.evaluate((selector) => {
        for (const each of document.querySelectorAll(selector)) {
          each.setAttribute("data-held", "");
          each.setAttribute("data-held-long", "");
        }
      }, controls);
      await page.waitForTimeout(250);
      const pressed = await readable(page, controls);
      expect(pressed).toHaveLength(before.length);
      read += pressed.length;
      // Words that are quieter than that at rest lose next to nothing.
      for (const [i, { name, ratio }] of pressed.entries())
        expect(ratio, `${at} ${name}`).toBeGreaterThan(
          Math.min(4.5, (before[i]?.ratio ?? 21) * 0.7),
        );
      await page.evaluate(() => {
        for (const each of document.querySelectorAll("[data-held-long]")) {
          each.removeAttribute("data-held");
          each.removeAttribute("data-held-long");
        }
      });
    }
    expect(read).toBeGreaterThan(20);
  });
}

for (const part of ["hardware/Capture.tsx", "screens/SiteMoveReceiver.tsx"])
  for (const how of ["late", "refused"])
    test(`${part} ${how} takes the place of the message once it is here`, async ({
      page,
    }) => {
      const way = WAYS[part] as Way;
      const name = part.replace(/\.tsx$/, "").replace(/^.*\//, "");
      const files = new RegExp(`/${name}-[\\w-]{8}\\.js`);
      const release = how === "late" ? hold(files) : () => {};
      if (how === "refused") net.refused = files;
      await page.goto("/?state=session&lang=en&theme=dark&test-load=1000");
      await ready(page);
      await page.evaluate((to) => {
        location.hash = to;
      }, way.at.split("#")[1] ?? "");
      const said = page.locator('[data-part="unloaded"]');
      await expect(said).toBeInViewport();
      net.refused = null;
      if (how === "refused")
        await page.locator('[data-action="unloaded-again"]').tap();
      release();
      await expect(page.locator(way.shows)).toBeInViewport();
      await expect(said).toHaveCount(0);
      await expect(page.locator("main")).toHaveCount(1);
    });

for (const address of [
  "#/trainers/f2l/practice/first",
  "#/trainers/f2l/practice/free",
  "#/trainers/f2l/practice/keyhole",
  "#/trainers/f2l/practice/cases",
  "#/trainers/slow/practice",
  "#/trainers/cross/practice",
  "#/trainers/pair/practice",
])
  test(`${address} comes in at once with its line while its first task is worked out`, async ({
    page,
  }) => {
    await page.addInitScript(lateWorkers);
    await page.addInitScript(watchEmpty);
    await page.goto(
      "/?state=session&algorithms=1&lang=en&theme=dark#/trainers/exercises",
    );
    await expect(page.locator("a[data-exercise]").first()).toBeVisible();
    await settled(page);
    await workersLate(page, 4000);
    await page.evaluate((to) => {
      location.hash = to;
    }, address);
    const train = page.locator(
      '[data-part="screen-layer"] [data-part="train"]',
    );
    await expect(train).toBeInViewport({ timeout: 1000 });
    // There from the first frame, in words, until the task takes its place.
    const line = train.locator(
      '[data-phase="loading"] > [data-part="tr-note"]',
    );
    await expect(line).toHaveText(/…$/, { timeout: 500 });
    // What it asks for one after another waits once.
    await workersLate(page, 0);
    await expect(line).toHaveCount(0, { timeout: 10_000 });
    expect((await whole(page)).empty).toEqual([]);
  });

for (const late of ["its lists", "its history"])
  test(`a digit pressed while Practice waits for ${late} opens its part only once Practice is in view`, async ({
    page,
  }) => {
    await page.addInitScript(lateWorkers);
    await page.addInitScript(watchScreens);
    const release =
      late === "its lists" ? hold(/\/(oll|pll)-[\w-]{8}\.js/) : () => {};
    await page.goto("/?state=one&algorithms=1&lang=en&theme=dark");
    await ready(page);
    if (late === "its history") {
      await settled(page);
      await workersLate(page, 2500);
    }
    await page.locator('[data-action="trainers"]').tap();
    await expect(page.locator('[data-part="practice"]')).toBeAttached();
    await page.waitForTimeout(400);
    await page.keyboard.press("2");
    // Nor any key of its own.
    await page.keyboard.press("Enter");
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => location.hash)).toBe("#/trainers");
    expect(await came(page)).toEqual([]);
    release();
    await workersLate(page, 0);
    await expect(page.locator('[data-part="part-title"] h1')).toHaveText("F2L");
    expect((await came(page))[0]).toBe("practice");
    await expect(page.locator('[data-part="time"]').first()).toHaveText(
      "10.00",
    );
  });

test("on Practice a one-handed set can be pressed while another is on its way", async ({
  page,
}) => {
  await page.goto("/?algorithms=1&lang=en&theme=dark#/trainers/learn");
  const sets = page.locator('[data-part="practice-puzzles"]');
  await expect(sets).toBeInViewport();
  await unfold(page);
  const hand = sets
    .locator('a:has([data-part="set-picture"][data-held])')
    .first();
  await hand.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const box = await hand.boundingBox();
  if (!box) throw new Error("the set has no box");
  const to = await hand.getAttribute("href");
  hold(/\/coll-[\w-]{8}\.js/);
  await page.evaluate(() => {
    location.hash = "#/train/coll/learn";
  });
  await page.waitForTimeout(500);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(to);
});

for (const part of ["hardware/Capture.tsx", "screens/SiteMoveReceiver.tsx"])
  test(`${part} leaves the timer in sight while its file is late, and no frame is bare`, async ({
    page,
  }) => {
    const way = WAYS[part] as Way;
    const name = part.replace(/\.tsx$/, "").replace(/^.*\//, "");
    await page.goto("/?state=session&lang=en&theme=dark");
    await ready(page);
    const release = hold(new RegExp(`/${name}-[\\w-]{8}\\.js`));
    await page.evaluate((to) => {
      const told = { bare: 0 };
      Object.assign(window, { told });
      const look = () => {
        const any = [...document.querySelectorAll("main *")].some(
          (each) =>
            each.checkVisibility({ visibilityProperty: true }) &&
            each.getBoundingClientRect().height > 0,
        );
        if (!any) told.bare++;
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
      location.hash = to;
    }, way.at.split("#")[1] ?? "");
    await page.waitForTimeout(1200);
    await expect(page.locator("main[data-phase]")).toBeInViewport();
    release();
    await expect(page.locator(way.shows)).toBeInViewport();
    await expect(page.locator("main[data-phase]")).toHaveCount(0);
    expect(
      await page.evaluate(
        () => (window as unknown as { told: { bare: number } }).told.bare,
      ),
    ).toBe(0);
  });

/** A page of its own in another window, and what is no screen and no window. */
const APART = [
  "pad/PadScreen.tsx",
  "hardware/Capture.tsx",
  "hardware/HardwareLine.tsx",
  "screens/SiteMoveReceiver.tsx",
];
for (const [part, way] of Object.entries(WAYS)) {
  if (APART.includes(part)) continue;
  // From the timer, and over another screen where it is one itself.
  const screen =
    way.at.includes("#") &&
    !way.open &&
    !way.tap &&
    !["learn/index.tsx", "screens/Tour.tsx"].includes(part);
  for (const under of screen ? ["the timer", "Practice"] : ["the timer"])
    test(`${part} never comes into view empty over ${under} while its file is late`, async ({
      page,
    }) => {
      await page.addInitScript(watchEmpty);
      const name = part
        .replace(/\/index\.tsx$|\.tsx$/, "")
        .replace(/^.*\//, "");
      const release = hold(new RegExp(`/${name}-[\\w-]{8}\\.js`));
      const [from = "", address] = way.at.split("#");
      await page.goto(
        `/${from}${from ? "&" : "?state=session&"}${from.includes("algorithms") ? "" : "algorithms=1&"}lang=en&theme=dark`,
      );
      await ready(page);
      if (under === "Practice") {
        await page.evaluate(() => {
          location.hash = "#/trainers";
        });
        await expect(
          page.locator('[data-part="practice-puzzles"]'),
        ).toBeInViewport();
        await page.waitForFunction(() => !document.documentElement.dataset.nav);
      }
      if (address !== undefined)
        await page.evaluate((to) => {
          location.hash = to;
        }, address);
      if (way.press) await page.keyboard.press(way.press);
      const opens = way.tap && page.locator(way.tap).tap();
      setTimeout(release, 1500);
      await opens;
      await way.open?.(page);
      await expect(page.locator(way.shows).first()).toBeInViewport({
        timeout: 15_000,
      });
      await page.waitForTimeout(600);
      expect((await whole(page)).empty).toEqual([]);
    });
}

/** Settings left on its third level, the timer in view, and Settings' file held till let go. */
async function deepAndSlow(page: Page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?state=session&lang=en#/settings/look/shown");
  await expect(page.locator("main h1")).toBeVisible();
  await page.locator('[data-place="timer"]').click();
  await expect(page).toHaveURL(TIMER);
  const release = hold(/\/Settings-[\w-]{8}\.js/);
  await page.reload();
  await expect(page.locator('[data-place="settings"]')).toBeVisible();
  await ready(page);
  return release;
}
const TIMER = /#\/$|\/[^#]*$/;

for (const [how, leave] of [
  ["Escape", (page: Page) => page.keyboard.press("Escape")],
  ["Back", (page: Page) => page.goBack()],
  ["a press on the timer", (page: Page) => page.mouse.click(640, 640)],
] as const)
  test(`a place left deeper and asked for on a slow network is given up by ${how}, and nothing of it is left under the timer`, async ({
    page,
  }) => {
    const release = await deepAndSlow(page);
    await page.locator('[data-place="settings"]').click();
    await expect(page).toHaveURL(/#\/settings\/look\/shown$/);
    await leave(page);
    await expect(page).toHaveURL(TIMER);
    release();
    await page.waitForTimeout(1200);
    await expect(page.locator('[data-part="screen-layer"]')).toHaveCount(0);
    await expect(page).toHaveURL(TIMER);
    // Under it is no screen nobody has seen: Back leaves the app, or changes nothing.
    await page.goBack();
    await page.waitForTimeout(300);
    expect(page.url()).not.toContain("settings/look");
  });

test("a place come to at last stands on its own levels, where it was left", async ({
  page,
}) => {
  const release = await deepAndSlow(page);
  await page.locator('[data-place="settings"]').click();
  await expect(page).toHaveURL(/#\/settings\/look\/shown$/);
  release();
  await expect(page.locator('[data-part="screen-layer"] h1')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/settings\/look$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/settings$|#\/$|\/[^#]*$/);
});

test("from place to place on a slow network the one in view stays in use, and a press there gives the other up", async ({
  page,
}) => {
  const release = await deepAndSlow(page);
  await page.locator('[data-place="progress"]').click();
  const progress = page.locator('main[data-part="progress"]');
  await expect(progress).toBeVisible();
  const link = page.locator('[data-place="settings"]');
  await link.click();
  await expect(page).toHaveURL(/#\/settings\/look\/shown$/);
  await expect(link).toHaveAttribute("data-held");
  await expect(progress).toBeVisible();
  await page
    .locator('[data-part="progress-tabs"] [data-section="days"]')
    .click();
  await expect(page).toHaveURL(/#\/progress\/days$/);
  await expect(link).not.toHaveAttribute("data-held");
  release();
  await page.waitForTimeout(1200);
  await expect(progress).toBeVisible();
  await expect(page).toHaveURL(/#\/progress\/days$/);
  // Progress is over the timer still, with nothing of Settings between.
  await page.goBack();
  await expect(page).toHaveURL(TIMER);
});

test("Results on its way leaves the round in view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?state=session&lang=en#/competition");
  const round = page.locator('main[data-compete="round"]');
  await expect(round).toBeVisible();
  net.only = "/Results-";
  net.slow = 1500;
  await page.locator('[data-section="results"]').click();
  await page.waitForTimeout(400);
  await expect(round).toBeVisible();
  await expect(page.locator('main[data-compete="results"]')).toBeVisible();
});

/** Runs in the page: `ms` into the next slide in, one step back is asked for. */
const backInSlide = (page: Page, to: string, ms: number, way: string) =>
  page.evaluate(
    ({ to, ms, way }) =>
      new Promise<number>((done) => {
        const over = () => document.querySelector('[data-part="screen-layer"]');
        const look = () => {
          const moves =
            document.documentElement.dataset.nav === "forward" &&
            over()
              ?.getAnimations()
              .some(({ playState }) => playState === "running");
          if (!moves) {
            requestAnimationFrame(look);
            return;
          }
          setTimeout(() => {
            const left = over()?.getBoundingClientRect().left ?? 0;
            if (way === "Back") history.back();
            else
              (document.activeElement ?? document.body).dispatchEvent(
                new KeyboardEvent("keydown", {
                  key: "Escape",
                  code: "Escape",
                  bubbles: true,
                  cancelable: true,
                }),
              );
            done(left);
          }, ms);
        };
        location.hash = to;
        look();
      }),
    { to, ms, way },
  );
/** Each screen, what of it stands in view, and the ones that are opened from it. */
const FROM = {
  "the timer": [
    "",
    "main[data-phase]",
    [
      "#/trainers",
      "#/trainers/exercises",
      "#/settings",
      "#/progress",
      "#/today",
      "#/train/oll/learn",
    ],
  ],
  Practice: [
    "#/trainers",
    '[data-part="screen-layer"] [data-part="practice"]',
    [
      "#/trainers/cross/practice",
      "#/trainers/pair/practice",
      "#/trainers/f2l/practice/first",
      "#/train/oll/learn",
      "#/trainers/all",
      "#/progress",
      "#/settings",
    ],
  ],
  "a list": [
    "#/train/oll/learn",
    '[data-part="screen-layer"] [data-part="train"]',
    ["#/settings", "#/trainers/cross/practice", "#/progress"],
  ],
} as const;
for (const [name, [under, shows, opened]] of Object.entries(FROM))
  for (const to of opened)
    for (const way of ["Back", "Escape"] as const)
      test(`${way} while ${to} slides in over ${name}: no screen is seen twice, and ${name} stands`, async ({
        page,
      }) => {
        await page.addInitScript(watchTwice);
        await overAnother(page, "algorithms=1&lang=en&theme=dark");
        if (under)
          await page.evaluate((hash) => {
            location.hash = hash;
          }, under);
        const there = page.locator(shows).first();
        await expect(there).toBeInViewport();
        await rested(page);
        // Once whole, so that nothing is waited for.
        await page.evaluate((hash) => {
          location.hash = hash;
        }, to);
        await page.waitForFunction(
          () => document.documentElement.dataset.nav === "forward",
        );
        await rested(page);
        await page.waitForTimeout(300);
        await page.goBack();
        await rested(page);
        await expect(page.locator("still-copy")).toHaveCount(0);
        for (const ms of [50, 150, 250, 350]) {
          await page.waitForTimeout(150);
          await nobodyMoved(page);
          await backInSlide(page, to, ms, way);
          await page.waitForTimeout(100);
          await rested(page);
          await expect(page.locator("still-copy")).toHaveCount(0);
          expect((await places(page)).twice, `${ms} ms`).toEqual([]);
          await expect(there).toBeInViewport();
          expect(
            (await page.evaluate(() => location.hash)).replace(/^#\/$/, ""),
          ).toBe(under);
        }
        // It is in use, and what lies before it is what lay there.
        if (under) {
          await expect(page.locator('[data-part="screen-layer"]')).toHaveCSS(
            "pointer-events",
            "auto",
          );
          await page.goBack();
          await expect(page.locator('[data-part="screen-layer"]')).toHaveCount(
            0,
          );
          await rested(page);
        }
        await page.goBack();
        await expect(page).toHaveURL(/first=1/);
      });

test("Back while a screen slides off is that same step, and nothing is seen twice", async ({
  page,
}) => {
  await kept(page);
  await page.addInitScript(watchTwice);
  await overAnother(page, "algorithms=1&lang=en&theme=dark");
  await page.locator('[data-action="trainers"]').tap();
  const practice = page.locator('[data-part="practice-puzzles"]');
  await expect(practice).toBeInViewport();
  await rested(page);
  for (const ms of [50, 150, 250]) {
    await page.evaluate(() => {
      location.hash = "#/trainers/cross/practice";
    });
    await expect(page.locator('[data-part="train"]')).toBeInViewport();
    await rested(page);
    await nobodyMoved(page);
    await page.evaluate((after) => {
      const look = () => {
        if (document.documentElement.dataset.nav === "back")
          setTimeout(() => history.back(), after);
        else requestAnimationFrame(look);
      };
      look();
    }, ms);
    await page.locator('[data-part="train"] a[data-back]').first().tap();
    await page.waitForTimeout(900);
    await rested(page);
    expect((await places(page)).twice, `${ms} ms`).toEqual([]);
    await expect(practice).toBeInViewport();
    await expect(page.locator("still-copy")).toHaveCount(0);
  }
});

/** An exercise pressed in Practice whose file does not come. */
async function lateExercise(page: Page) {
  hold(/\/Trainers-[\w-]{8}\.js/);
  await overAnother(page, "algorithms=1&lang=en&theme=dark&test-load=90000");
  await page.locator('[data-action="trainers"]').tap();
  await expect(page.locator('[data-part="practice-puzzles"]')).toBeInViewport();
  await rested(page);
}
const pressLate = async (page: Page) => {
  await page.locator('[data-part="practice"] [role="tab"]').nth(1).tap();
  const tile = page.locator("a[data-exercise]").first();
  await expect(tile).toBeInViewport();
  await tile.tap();
  await expect(tile).toHaveAttribute("data-held", "");
};

test("the way back tapped while an exercise is on its way leaves a timer that works, however long the slide", async ({
  page,
}) => {
  test.slow();
  await page.addInitScript(() => {
    const host = window as unknown as { slideMs: number };
    host.slideMs = 0;
    const { animate } = Element.prototype;
    Element.prototype.animate = function (frames, options) {
      return animate.call(
        this,
        frames,
        host.slideMs && typeof options === "object" && "easing" in options
          ? { ...options, duration: host.slideMs }
          : options,
      );
    };
  });
  await lateExercise(page);
  for (let ms = 380; ms <= 560; ms += 12) {
    await pressLate(page);
    await page.evaluate((slideMs) => {
      Object.assign(window, { slideMs });
    }, ms);
    await page.locator('[data-action="train-close"]').tap();
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      Object.assign(window, { slideMs: 0 });
    });
    await expect(
      page.locator('[data-part="screen-layer"]'),
      `${ms} ms`,
    ).toHaveCount(0);
    await page.locator('[data-action="trainers"]').tap({ timeout: 2000 });
    await expect(page.locator('[data-part="practice"]')).toBeInViewport();
    await rested(page);
  }
});

test("a tab pressed while an exercise is on its way stays", async ({
  page,
}) => {
  await lateExercise(page);
  await pressLate(page);
  await page.locator('[data-part="practice"] [role="tab"]').first().tap();
  await expect(page.locator('[data-part="practice-puzzles"]')).toBeInViewport();
  await page.waitForTimeout(1500);
  await expect(page.locator('[data-part="practice-puzzles"]')).toBeInViewport();
  // Back is the step it was before the exercise was pressed.
  await page.goBack();
  await expect(page.locator('[data-part="screen-layer"]')).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/first=1/);
});

test("the browser's own swipe back while Practice is on its way stays on the timer, and a tap at the edge gives Practice up", async ({
  page,
}) => {
  await page.addInitScript(watchScreens);
  const release = hold(/\/learn-[\w-]{8}\.js/);
  await overAnother(page, "algorithms=1&lang=en&theme=dark&test-load=90000");
  const link = page.locator('[data-action="trainers"]');
  const edge = (type: string) =>
    page.evaluate((type) => {
      const target = document.elementFromPoint(8, 400) ?? document.body;
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 7,
          pointerType: "touch",
          clientX: 8,
          clientY: 400,
        }),
      );
    }, type);
  await link.tap();
  await page.waitForTimeout(400);
  await edge("pointerdown");
  await edge("pointercancel");
  await page.evaluate(() => history.back());
  await page.waitForTimeout(900);
  await expect(page).not.toHaveURL(/first=1/);
  await expect(page.locator("main[data-phase]")).toBeInViewport();
  await expect(page.locator("[data-held]")).toHaveCount(0);
  await link.tap();
  await page.waitForTimeout(400);
  await edge("pointerdown");
  await edge("pointerup");
  await expect(page.locator("[data-held]")).toHaveCount(0);
  release();
  await page.waitForTimeout(800);
  expect(await came(page)).toEqual([]);
});

test("Settings opened at any moment after Practice was given up stays open", async ({
  page,
}) => {
  test.slow();
  hold(/\/learn-[\w-]{8}\.js/);
  await overAnother(page, "algorithms=1&lang=en&theme=dark&test-load=90000");
  const settings = page.locator('[data-part="settings"]');
  for (const ms of [0, 100, 300, 480, 488, 492, 495, 497, 499, 502, 520, 800]) {
    await page.locator('[data-action="trainers"]').tap();
    await page.waitForTimeout(200);
    await page.evaluate((after) => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", code: "ArrowRight" }),
      );
      const from = performance.now();
      // A timer may come late by some milliseconds: the moment itself is waited for.
      const press = () => {
        while (performance.now() - from < after);
        document
          .querySelector<HTMLElement>('[data-action="settings"]')
          ?.click();
      };
      if (after > 20) setTimeout(press, after - 12);
      else press();
    }, ms);
    await page.waitForTimeout(ms + 700);
    await expect(settings, `${ms} ms`).toBeInViewport();
    await page.goBack();
    await expect(page.locator('[data-part="screen-layer"]')).toHaveCount(0);
    await rested(page);
  }
  await page.goBack();
  await expect(page).toHaveURL(/first=1/);
});

for (const under of ["the timer", "Practice"])
  test(`a screen given up over ${under} never moves the history later by itself`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const steps: number[] = [];
      Object.assign(window, { steps });
      const { go } = history;
      history.go = (by) => {
        steps.push(by ?? 0);
        go.call(history, by);
      };
      history.back = () => history.go(-1);
    });
    if (under === "Practice") {
      await lateExercise(page);
      await pressLate(page);
    } else {
      hold(/\/learn-[\w-]{8}\.js/);
      await overAnother(page, "algorithms=1&lang=en&theme=dark");
      await page.locator('[data-action="trainers"]').tap();
    }
    await page.waitForTimeout(300);
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(1500);
    // Whatever is pressed next can meet no step of the app's own.
    expect(
      await page.evaluate(
        () => (window as unknown as { steps: number[] }).steps,
      ),
    ).toEqual([]);
  });

for (const under of ["the timer", "Practice"])
  test(`ten screens given up over ${under}, then Back: it goes where it went before them`, async ({
    page,
  }) => {
    if (under === "Practice") await lateExercise(page);
    else {
      hold(/\/learn-[\w-]{8}\.js/);
      await overAnother(
        page,
        "algorithms=1&lang=en&theme=dark&test-load=90000",
      );
    }
    for (let turn = 0; turn < 10; turn++) {
      if (under === "Practice")
        await page.evaluate(() => {
          location.hash = "#/trainers/cross/practice";
        });
      else await page.locator('[data-action="trainers"]').tap();
      await page.waitForTimeout(150);
      await page.keyboard.press(turn % 2 ? "Escape" : "ArrowRight");
      await expect(page.locator("[data-held], still-copy")).toHaveCount(0);
    }
    await page.goBack();
    if (under === "Practice") {
      await expect(page.locator('[data-part="screen-layer"]')).toHaveCount(0);
      await page.waitForTimeout(600);
      await expect(page).not.toHaveURL(/first=1/);
      await rested(page);
      await page.goBack();
    }
    await expect(page).toHaveURL(/first=1/);
  });

for (const address of [
  "#/trainers/cross/practice",
  "#/trainers/pair/practice",
  "#/trainers/xcross/practice",
  "#/trainers/f2l/practice/first",
  "#/trainers/f2l/practice/cases",
  "#/trainers/slow/practice",
  "#/trainers/pll/practice/predict",
  "#/trainers/pll/practice/attack",
  "#/trainers/pll/practice/recognise",
  "#/trainers/oll/practice/recognise",
  "#/trainers/pll/practice/cube",
])
  test(`the line that says ${address} prepares its task never blinks`, async ({
    page,
  }) => {
    await page.addInitScript(lateWorkers);
    await page.addInitScript(() => {
      const seen: number[] = [];
      Object.assign(window, { lines: seen });
      let since = 0;
      const look = () => {
        const over = document.querySelector('[data-part="screen-layer"]');
        const line = over?.querySelector(
          'main [data-phase="loading"] > [data-part="tr-note"]',
        );
        const now = performance.now();
        const shows =
          over &&
          line?.checkVisibility({ visibilityProperty: true }) &&
          over.getBoundingClientRect().left < innerWidth - 1 &&
          getComputedStyle(over).opacity !== "0";
        if (shows) since ||= now;
        else if (since) {
          seen.push(Math.round(now - since));
          since = 0;
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await page.goto(
      "/?state=session&algorithms=1&lang=en&theme=dark#/trainers/exercises",
    );
    const tile = page.locator("a[data-exercise]").first();
    await expect(tile).toBeVisible();
    await settled(page);
    for (const ms of [0, 0, 120, 180, 230, 280, 400]) {
      await workersLate(page, ms);
      await page.evaluate((to) => {
        location.hash = to;
        // Only the first of what it asks for one after another is late.
        setTimeout(() => Object.assign(window, { late: 0 }), 60);
      }, address);
      await expect(page.locator('[data-part="train"]')).toBeInViewport();
      await expect(
        page.locator('[data-part="train"] [data-phase="loading"]'),
      ).toHaveCount(0);
      await rested(page);
      await page.goBack();
      await expect(tile).toBeInViewport();
      await rested(page);
      await page.waitForTimeout(200);
    }
    const lines = await page.evaluate(
      () => (window as unknown as { lines: number[] }).lines,
    );
    // Counted in frames: one more or less.
    expect(lines.filter((ms) => ms < 270)).toEqual([]);
  });
/** The screen each address names, as it stands on the page. */
const NAMED: Record<string, string> = {
  "#/competition": 'main[data-part="competition"]',
  "": 'main:is([data-phase="idle"], [data-phase="stopped"])',
  "#/trainers": '[data-part="practice"]',
  "#/trainers/learn": '[data-part="practice"]',
  "#/trainers/all": 'main[data-part="everything"]',
  "#/train/oll/learn": '[data-part="train"]:not([data-trainers])',
  "#/trainers/cross/practice": '[data-trainers="cross"]',
  "#/progress": '[data-part="progress"]',
  "#/settings": '[data-part="settings"]',
  "#/today": '[data-part="today"]',
};
/** Runs in the page: the address, and every screen that stands in view whole. */
const standsNow = (page: Page) =>
  page.evaluate((named) => {
    const at = location.hash.replace(/^#\/$/, "");
    const inView = [
      ...document.querySelectorAll(
        '[data-part="timer-layer"]:not([data-hidden]), [data-part="screen-layer"], still-copy',
      ),
    ].filter((each) => {
      const { left, right } = (
        each.querySelector("main") ?? each
      ).getBoundingClientRect();
      return (
        left < innerWidth - 1 &&
        right > 1 &&
        getComputedStyle(each).opacity !== "0"
      );
    });
    const [only] = inView;
    const middle = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    return {
      screens: inView.length,
      named: !!only?.querySelector(named[at] ?? "none"),
      // What is under a finger is of that screen.
      pressed: only?.contains(middle) ?? false,
      at,
    };
  }, NAMED);
type Press = "Back" | "Forward" | "G" | "tap";
const timerLink = '[data-part="bar"] a[data-place="timer"]';
const backControl = (page: Page, at: string, phone: boolean) =>
  page
    .locator(
      phone && ["#/trainers", "#/progress", "#/settings"].includes(at)
        ? timerLink
        : '[data-part="screen-layer"] a[data-back]',
    )
    .first();
const BURSTS: Press[][] = [
  ["Back", "Forward"],
  ["Back", "Forward", "Back"],
  ["Back", "G"],
  ["Forward"],
  ["Back", "tap"],
];
const PAIRS = {
  "the timer and Practice": ["", "#/trainers", '[data-action="trainers"]'],
  "Practice and a set": ["#/trainers", "#/train/oll/learn", ""],
  "Practice and an exercise": ["#/trainers", "#/trainers/cross/practice", ""],
  "the timer and Progress": ["", "#/progress", '[data-action="progress"]'],
  "the timer and Settings": ["", "#/settings", '[data-action="settings"]'],
} as const;
for (const device of ["phone", "computer"] as const)
  test.describe(device, () => {
    test.use({ computer: device === "computer" });
    for (const [name, [under, to, opener]] of Object.entries(PAIRS))
      test(`whatever is asked for while a screen slides between ${name} on a ${device}, the one the address names stands and takes presses`, async ({
        page,
      }) => {
        test.slow();
        const query = "algorithms=1&lang=en&theme=dark";
        await page.goto(`/?first=1&${query}`);
        const move = async (go: Promise<unknown>, at: string) => {
          await go;
          await expect(page.locator(NAMED[at] as string)).toBeVisible();
          await rested(page);
          await expect(page.locator("still-copy")).toHaveCount(0);
        };
        const open = (to: string) =>
          move(
            page.evaluate((hash) => {
              location.hash = hash;
            }, to),
            to,
          );
        const here = async () =>
          (await page.evaluate(() => location.hash)).replace(/^#\/$/, "");
        /** On the screen the slide starts from, wherever the last turn ended. */
        const stand = async () => {
          for (let at = await here(); at !== under; at = await here())
            if (at) {
              await page.goBack();
              await page.waitForTimeout(100);
              await rested(page);
            } else await open(under);
          await expect(page.locator(NAMED[under] as string)).toBeVisible();
          await expect(page.locator("still-copy")).toHaveCount(0);
          await page.waitForTimeout(100);
        };
        // From a page of its own at first and after a fault, which must not bring the next.
        let stood = false;
        let turn = 0;
        const start = async () => {
          await page.goto(`/?turn=${++turn}&${query}`);
          await ready(page);
          await stand();
          // Its code is here, so that it slides at once.
          await open(to);
        };
        const wrong: string[] = [];
        for (const burst of BURSTS)
          for (const ms of [60, 120, 180, 260]) {
            const step = `${burst.join(", ")} at ${ms} ms`;
            if (!stood) await start();
            stood = false;
            await stand();
            const spot = opener
              ? await page.locator(opener).first().boundingBox()
              : null;
            await page.evaluate(
              ({ burst, ms, to, spot }) =>
                new Promise<void>((done) => {
                  const press = (what: string) => {
                    if (what === "Back") history.back();
                    else if (what === "Forward") history.forward();
                    else if (what === "G")
                      (document.activeElement ?? document.body).dispatchEvent(
                        new KeyboardEvent("keydown", {
                          key: "g",
                          code: "KeyG",
                          bubbles: true,
                          cancelable: true,
                        }),
                      );
                    else {
                      const at = spot
                        ? document.elementFromPoint(
                            spot.x + spot.width / 2,
                            spot.y + spot.height / 2,
                          )
                        : document.querySelector(
                            `[data-part="screen-layer"] a[href="${to}"]`,
                          );
                      at?.dispatchEvent(
                        new MouseEvent("click", {
                          bubbles: true,
                          cancelable: true,
                          detail: 1,
                        }),
                      );
                    }
                  };
                  const start = performance.now();
                  const look = () => {
                    const slides = document
                      .querySelector('[data-part="screen-layer"]')
                      ?.getAnimations()
                      .some(({ playState }) => playState === "running");
                    // Without a slide (a computer) the change itself is the start.
                    if (!slides && performance.now() - start < 250) {
                      requestAnimationFrame(look);
                      return;
                    }
                    for (const [i, what] of burst.entries())
                      setTimeout(press, ms + i * 60, what);
                    setTimeout(done, ms + (burst.length - 1) * 60);
                  };
                  location.hash = to;
                  look();
                }),
              { burst, ms, to, spot },
            );
            // A slide still under way then (off, and the next one in) has its end first.
            await page.waitForTimeout(600);
            await rested(page);
            expect(new URL(page.url()).searchParams.get("turn"), step).toBe(
              String(turn),
            );
            const stands = await standsNow(page);
            const { at } = stands;
            if (stands.screens !== 1 || !stands.named || !stands.pressed) {
              wrong.push(`${step}: ${JSON.stringify(stands)}`);
              continue;
            }
            // And a press there does what it says.
            const control = at
              ? backControl(page, at, device === "phone")
              : page.locator('[data-action="trainers"]').first();
            const press = device === "phone" ? "tap" : "click";
            const went = await control[press]({ timeout: 2000 })
              .then(() =>
                page.waitForFunction(
                  (was) => location.hash.replace(/^#\/$/, "") !== was,
                  at,
                  { timeout: 2000 },
                ),
              )
              .then(() => page.waitForTimeout(600))
              .then(() => rested(page))
              .then(() => standsNow(page))
              .catch(() => null);
            if (went?.screens !== 1 || !went.named)
              wrong.push(`${step}, then a press: ${JSON.stringify(went)}`);
            else stood = true;
          }
        expect(wrong).toEqual([]);
      });
  });

test("Back from Practice standing still and Forward at once: Practice stands, and nothing waits", async ({
  page,
}) => {
  await overAnother(page, "algorithms=1&lang=en&theme=dark");
  await page.locator('[data-action="trainers"]').tap();
  const practice = page.locator('[data-part="practice-puzzles"]');
  await expect(practice).toBeInViewport();
  for (const ms of [0, 5, 10, 20, 40, 80]) {
    await rested(page);
    await page.waitForTimeout(100);
    await page.evaluate((after) => {
      const back = () => {
        window.removeEventListener("hashchange", back);
        setTimeout(() => history.forward(), after);
      };
      window.addEventListener("hashchange", back);
      history.back();
    }, ms);
    await page.waitForTimeout(600);
    await rested(page);
    const stands = await standsNow(page);
    expect(stands, `${ms} ms`).toEqual({
      screens: 1,
      named: true,
      pressed: true,
      at: "#/trainers",
    });
  }
});

const practiceSpot = (page: Page) =>
  page
    .locator('[data-action="trainers"]')
    .first()
    .evaluate((link) => {
      const box = link.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    });

for (const to of ["#/settings", "#/trainers", "#/progress"])
  for (const press of ["Practice", "ground"])
    test(`a real touch on ${press} while leaving ${to} cannot time a solve`, async ({
      page,
    }) => {
      await page.addInitScript(() => {
        window.addEventListener(
          "pointerdown",
          (event) => {
            const edge = document
              .querySelector('[data-part="screen-layer"]')
              ?.getBoundingClientRect().left;
            Object.assign(window, { edge, tapX: event.clientX });
          },
          { capture: true, once: true },
        );
      });
      await page.goto("/?algorithms=1&lang=en&theme=dark");
      await ready(page);
      const { x, y } = await practiceSpot(page);
      await backInSlide(page, to, 60, "Back");
      await page.waitForTimeout(60);
      await expect(page.locator("html")).toHaveAttribute("data-nav", "back");
      await page.touchscreen.tap(
        press === "Practice" ? x : 60,
        press === "Practice" ? y : 400,
      );
      await page.waitForTimeout(1500);
      await expect(
        page.locator('[data-part="timer-layer"] main'),
      ).toHaveAttribute("data-phase", "idle");
      const { edge, tapX } = await page.evaluate(() => {
        const { edge, tapX } = window as unknown as {
          edge: number;
          tapX: number;
        };
        return { edge, tapX };
      });
      expect(edge).toBeGreaterThan(0);
      // On a slow frame the outgoing screen can still cover the icon at contact.
      if (press === "ground" || tapX >= edge) {
        expect(new URL(page.url()).hash.replace(/^#\/$/, "")).toBe("");
        await page.touchscreen.tap(x, y);
      }
      await expect(page.locator('[data-part="practice"]')).toBeInViewport();
      await expect(page).toHaveURL(/#\/trainers$/);
    });

for (const input of ["mouse", "keyboard"])
  test(`a ${input} press held past the slide is never a timing contact`, async ({
    page,
  }) => {
    await page.goto("/?algorithms=1&lang=en&theme=dark");
    await ready(page);
    await page.mouse.move(80, 400);
    await backInSlide(page, "#/settings", 60, "Back");
    await page.waitForTimeout(60);
    if (input === "mouse") await page.mouse.down();
    else await page.keyboard.down("Space");
    await page.waitForTimeout(700);
    const timer = page.locator('[data-part="timer-layer"] main');
    expect(await timer.getAttribute("data-phase")).toBe("idle");
    if (input === "mouse") await page.mouse.up();
    else await page.keyboard.up("Space");
    await expect(timer).toHaveAttribute("data-phase", "idle");
  });

for (const fault of ["late", "throw", "detach", "nested", "cancel", "pause"])
  test(`the slide ends with a live screen after ${fault}`, async ({ page }) => {
    const free = fault === "late" ? hold(/\/assets\/Today-.*\.js/) : undefined;
    try {
      await page.goto("/?algorithms=1&lang=en&theme=dark");
      await ready(page);
      const { x, y } = await practiceSpot(page);
      await page.evaluate(async (fault) => {
        const sleep = (ms: number) =>
          new Promise((resolve) => setTimeout(resolve, ms));
        location.hash = "#/settings";
        const layer = () =>
          document.querySelector<HTMLElement>('[data-part="screen-layer"]');
        const moving = () =>
          layer()
            ?.getAnimations()
            .find((a) => a.playState === "running");
        while (!moving()) await new Promise(requestAnimationFrame);
        await sleep(100);
        const over = layer();
        if (!over) throw Error("missing layer");
        if (fault === "cancel") return moving()?.cancel();
        if (fault === "nested") {
          location.hash = "#/progress";
          return;
        }
        if (fault === "throw")
          over.animate = () => {
            throw Error("failed to start");
          };
        history.back();
        if (fault === "throw") return;
        while (document.documentElement.dataset.nav !== "back" || !moving())
          await new Promise(requestAnimationFrame);
        if (fault === "late") return void (await sleep(65));
        history.forward();
        await sleep(60);
        if (fault === "pause") moving()?.pause();
        if (fault === "detach") {
          const parent = over.parentNode;
          const next = over.nextSibling;
          over.remove();
          await sleep(570);
          parent?.insertBefore(over, next);
        }
      }, fault);
      if (free) {
        await page.keyboard.press("g");
        await page.waitForTimeout(630);
        expect(new URL(page.url()).hash).toBe("#/today");
        await page.touchscreen.tap(x, y);
        await expect(page).toHaveURL(/#\/trainers$/);
        free();
      }
      await page.waitForTimeout(1500);
      const at =
        fault === "throw"
          ? ""
          : fault === "nested"
            ? "#/progress"
            : free
              ? "#/trainers"
              : "#/settings";
      expect(await standsNow(page)).toEqual({
        screens: 1,
        named: true,
        pressed: true,
        at,
      });
      expect(
        await page.evaluate(() => ({
          nav: document.documentElement.dataset.nav ?? "",
          bad: [
            ...document.querySelectorAll<HTMLElement>(
              '[data-part="timer-layer"], [data-part="screen-layer"]',
            ),
          ]
            .filter((layer) => {
              const css = getComputedStyle(layer);
              return (
                css.translate !== "none" ||
                (!layer.hasAttribute("data-hidden") &&
                  (layer.inert || css.pointerEvents === "none"))
              );
            })
            .map((layer) => layer.dataset.part),
        })),
      ).toEqual({ nav: "", bad: [] });
      if (at) await backControl(page, at, true).tap();
      else await page.touchscreen.tap(x, y);
      await expect
        .poll(() => new URL(page.url()).hash.replace(/^#\/$/, ""))
        .not.toBe(at);
    } finally {
      free?.();
    }
  });

/** Sample the words themselves, including any second status in the drill. */
const preparation = (page: Page, route: string, ms: number, setting = "") =>
  page.evaluate(
    async ({ route, ms, setting }) => {
      sessionStorage.clear();
      if (setting.startsWith("trainers.f2l.")) {
        for (const [key, choice] of Object.entries({
          slots: "FR FL BR BL",
          reach: "wins",
          open: "3",
        }))
          localStorage.setItem(
            `cubehaus.pending-setting.trainers.f2l.${key}`,
            choice,
          );
      }
      const post = Worker.prototype.postMessage;
      let held = 0;
      Worker.prototype.postMessage = function (message, ...args: unknown[]) {
        const send = () => Reflect.apply(post, this, [message, ...args]);
        if (setting ? message?.args?.[1]?.[0] !== setting : message?.method)
          return send();
        held ||= performance.now();
        const left = held + ms - performance.now();
        if (left > 0) setTimeout(send, left);
        else send();
      };
      const start = performance.now();
      const labels = new Set<string>();
      const players = new Set<Element>();
      let appeared = 0,
        ended = 0,
        task = 0,
        extra = false;
      location.hash = route;
      while (performance.now() - start < 5000) {
        await new Promise(requestAnimationFrame);
        const now = performance.now() - start;
        const main = document.querySelector("main[data-trainers]");
        if (!main) continue;
        const line = main.querySelector(
          '[data-phase="loading"] > [data-part="tr-note"]',
        );
        const range = document.createRange();
        if (line) range.selectNodeContents(line);
        const box = range.getBoundingClientRect();
        if (
          line?.checkVisibility({
            visibilityProperty: true,
            opacityProperty: true,
          }) &&
          box.left < innerWidth &&
          box.right > 0 &&
          box.top < innerHeight &&
          box.bottom > 0
        ) {
          appeared ||= now;
          labels.add(line.textContent);
        } else if (appeared) ended ||= now;
        if (
          main.querySelector(
            '[data-part="train-scramble"][data-ready="false"]',
          ) ||
          main
            .querySelector('[data-part="tr-actions"]')
            ?.textContent?.includes("Preparing a scramble")
        )
          extra = true;
        const player = main.querySelector('[data-part="f2l-picture"] > *');
        if (player) players.add(player);
        if (
          player ||
          main.querySelector(
            '[data-part="train-scramble"][data-ready="true"], [data-part="train-picture"], [data-part="tr-task"]:not([data-phase="loading"])',
          )
        )
          task ||= now;
        if (task && now > ms + 300 && !document.documentElement.dataset.nav)
          break;
      }
      Worker.prototype.postMessage = post;
      return {
        labels: [...labels],
        appeared,
        elapsed: ended - appeared,
        task,
        extra,
        players: players.size,
        held: held ? held - start : null,
      };
    },
    { route, ms, setting },
  );

for (const computer of [false, true])
  test.describe(computer ? "desktop task" : "touch task", () => {
    test.use({ computer });
    for (const set of ["pll", "oll"])
      test(`one readable wait before the first ${set} scramble`, async ({
        page,
      }) => {
        await page.goto(
          "/?algorithms=1&lang=en&theme=dark#/trainers/exercises",
        );
        const tile = page.locator("a[data-exercise]").first();
        await expect(tile).toBeVisible();
        for (const ms of [0, 100, 260, 400, 900]) {
          const result = await preparation(
            page,
            `#/trainers/${set}/practice/cube`,
            ms,
          );
          const why = JSON.stringify({ ms, ...result });
          expect.soft(result.extra, why).toBe(false);
          expect.soft(result.task, why).toBeGreaterThan(0);
          if (ms === 900) expect.soft(result.appeared, why).toBeGreaterThan(0);
          if (result.appeared) {
            expect.soft(result.labels, why).toHaveLength(1);
            expect.soft(result.appeared, why).toBeGreaterThanOrEqual(250);
            expect.soft(result.elapsed, why).toBeGreaterThanOrEqual(300);
          }
          await page.goBack();
          await expect(tile).toBeInViewport();
          await rested(page);
        }
      });
    test("one readable wait across late settings and task setup", async ({
      page,
    }) => {
      await page.goto("/?algorithms=1&lang=en&theme=dark#/trainers/exercises");
      const tile = page.locator("a[data-exercise]").first();
      await expect(tile).toBeVisible();
      for (const [name, setting, ms] of [
        ["more", "trainers.cube.more", 900],
        ["cross", "trainers.cross.inspection", 260],
        ["cross", "trainers.cross.inspection", 400],
        ["cross", "trainers.cross.inspection", 900],
      ] as const) {
        const result = await preparation(
          page,
          `#/trainers/${name}/practice`,
          ms,
          setting,
        );
        const why = JSON.stringify({ name, ms, ...result });
        expect.soft(result.held, why).not.toBeNull();
        expect.soft(result.extra, why).toBe(false);
        expect
          .soft(result.task, why)
          .toBeGreaterThanOrEqual(ms + (result.held ?? 0));
        expect.soft(result.labels, why).toHaveLength(1);
        expect.soft(result.appeared, why).toBeGreaterThanOrEqual(250);
        expect.soft(result.elapsed, why).toBeGreaterThanOrEqual(300);
        await page.goBack();
        await expect(tile).toBeInViewport();
        await rested(page);
      }
    });
    test("a saved F2L hand and the Order clock precede the only question", async ({
      page,
    }) => {
      await page.goto("/?algorithms=1&lang=en&theme=dark#/trainers/exercises");
      const tile = page.locator("a[data-exercise]").first();
      await expect(tile).toBeVisible();
      await page.evaluate(() => {
        localStorage.setItem(
          "cubehaus.pending-setting.trainers.f2l.hand",
          "oh-left",
        );
        location.hash = "#/trainers/f2l/practice/first";
      });
      await expect(
        page.locator('[data-f2l="first"][data-phase="asking"]'),
      ).toBeInViewport();
      await rested(page);
      for (const [part, key] of [
        ["first", "hand"],
        ["free", "hand"],
        ["keyhole", "hand"],
        ["first", "clock"],
      ] as const) {
        await page.goBack();
        await expect(tile).toBeInViewport();
        await rested(page);
        const result = await preparation(
          page,
          `#/trainers/f2l/practice/${part}`,
          900,
          `trainers.f2l.${key}`,
        );
        const why = JSON.stringify({ part, key, ...result });
        expect.soft(result.held, why).not.toBeNull();
        expect
          .soft(result.task, why)
          .toBeGreaterThanOrEqual(900 + (result.held ?? 0));
        expect.soft(result.elapsed, why).toBeGreaterThanOrEqual(300);
        expect.soft(result.players, why).toBe(1);
      }
    });
  });

for (const way of ["Back", "Escape"] as const)
  for (const reducedMotion of ["reduce", "no-preference"] as const)
    test(`${way} gives a cancelled list's focus back to its Practice row with ${reducedMotion}`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion });
      const release = hold(/\/f2l-[\w-]{8}\.js/);
      await page.goto("/?algorithms=1&lang=en&theme=dark");
      await ready(page);
      await page.locator('[data-action="trainers"]').tap();
      const row = page.locator('[data-solve-part="f2l"]');
      await expect(row).toBeInViewport();
      await rested(page);
      const request = page.waitForRequest(/\/f2l-[\w-]{8}\.js/);
      await row.tap();
      await request;
      await expect(page.locator("still-copy")).toBeAttached();
      await goingBack(page, way, "");
      await expect(page.locator("still-copy")).toHaveCount(0);
      release();
      await expect(row).toBeFocused();
    });

for (const way of ["Back", "Escape"] as const)
  test(`${way} restores the focused Practice row when a list opened by address is cancelled`, async ({
    page,
  }) => {
    // A set of a folded group: no row on the page leads to it, so the one left has the keyboard.
    const release = hold(/\/two-cll-[\w-]{8}\.js/);
    await page.goto("/?algorithms=1&lang=en&theme=dark");
    await ready(page);
    await page.locator('[data-action="trainers"]').tap();
    const row = page.locator('[data-solve-part="oll"]');
    await expect(row).toBeInViewport();
    await rested(page);
    await row.focus();
    await page.evaluate(() => {
      location.hash = "#/train/two-cll/learn";
    });
    await expect(page.locator("still-copy")).toBeAttached();
    await goingBack(page, way, "");
    await expect(page.locator("still-copy")).toHaveCount(0);
    release();
    await expect(row).toBeFocused();
  });

test("a tap on a set while Practice leaves opens the set", async ({ page }) => {
  await page.goto("/?algorithms=1&lang=en&theme=dark");
  await ready(page);
  await backInSlide(page, "#/trainers", 180, "Back");
  await expect(page.locator("html")).toHaveAttribute("data-nav", "back");
  // Keep the row under the same point until the browser delivers the touch.
  const row = page.locator('main a[href="#/train/coll/learn"]');
  const { x, y } = await row.evaluate(async (link) => {
    const layer = link.closest('[data-part="screen-layer"]');
    for (const move of layer?.getAnimations() ?? []) {
      move.pause();
      // It stands from the next frame on, as much as a whole row further.
      await move.ready;
    }
    const box = link.getBoundingClientRect();
    return {
      x: (box.left + Math.min(box.right, innerWidth)) / 2,
      y: box.top + box.height / 2,
    };
  });
  await page.touchscreen.tap(x, y);
  await page.locator('[data-part="screen-layer"]').evaluate((layer) => {
    for (const move of layer.getAnimations()) move.play();
  });
  await expect(page).toHaveURL(/#\/train\/coll\/learn$/);
  await expect(
    page.locator('main[data-part="train"][data-mode="learn"]'),
  ).toBeInViewport();
  await rested(page);
  expect(await standsNow(page)).toEqual({
    screens: 1,
    named: true,
    pressed: true,
    at: "#/train/coll/learn",
  });
  await page.locator('main[data-part="train"] a[data-back]').first().tap();
  await expect(page).not.toHaveURL(/#\/train\/coll\/learn$/);
});

test("a finger on a set of the leaving Practice opens it in every frame, however late it is heard", async ({
  page,
}) => {
  await page.goto("/?algorithms=1&lang=en&theme=dark");
  await ready(page);
  let taken = 0;
  for (const into of [0, 20, 40, 60, 80, 100, 120, 140]) {
    await backInSlide(page, "#/trainers", 180, "Back");
    const href = await page.evaluate(async (into) => {
      const frame = () => new Promise(requestAnimationFrame);
      while (document.documentElement.dataset.nav !== "back") await frame();
      const from = performance.now();
      while (performance.now() - from < into) await frame();
      // The set nearest the left edge, by its own left edge: it moves from under the finger.
      const [first] = [
        ...document.querySelectorAll(
          'main a[href^="#/train/"][href$="/learn"]',
        ),
      ]
        .map((link) => ({ link, box: link.getBoundingClientRect() }))
        .filter(({ box }) => box.top > 60 && box.bottom < innerHeight - 90)
        .sort((a, b) => a.box.left - b.box.left);
      if (!first || first.box.left > innerWidth - 12) return null;
      const { link, box } = first;
      const at = {
        bubbles: true,
        cancelable: true,
        pointerId: 7,
        pointerType: "touch",
        isPrimary: true,
        clientX: box.left + 6,
        clientY: box.top + box.height / 2,
      };
      // The finger lands now. The page is busy, and hears of it after the next frame.
      const down = new PointerEvent("pointerdown", at);
      while (performance.now() - down.timeStamp < 24);
      await frame();
      if (document.documentElement.dataset.nav !== "back") return null;
      const under =
        document.elementFromPoint(at.clientX, at.clientY) ?? document.body;
      under.dispatchEvent(down);
      under.dispatchEvent(new PointerEvent("pointerup", at));
      return link.getAttribute("href");
    }, into);
    if (href) {
      taken += 1;
      await expect
        .poll(() => new URL(page.url()).hash, {
          message: `${into} ms into the way back`,
        })
        .toBe(href);
      await rested(page);
      await page.goBack();
      await expect(page).not.toHaveURL(/learn$/);
      await rested(page);
    }
    if (page.url().includes("#/trainers")) await page.goBack();
    await standingAt(page, "");
  }
  expect(taken).toBeGreaterThanOrEqual(4);
});

for (const set of ["pll", "coll", "oll"])
  NAMED[`#/train/${set}/learn`] = 'main[data-part="train"][data-mode="learn"]';
for (const set of ["pll", "coll", "cross", "oll"])
  NAMED[`#/train/${set}/drill`] = 'main[data-part="run"]';

const slideQuery = "algorithms=1&lang=en&theme=dark";
const wayOut = '[data-part="screen-layer"] a[data-back]';

async function standingAt(page: Page, at: string) {
  await expect
    .poll(() => standsNow(page))
    .toEqual({
      screens: 1,
      named: true,
      pressed: true,
      at,
    });
  await rested(page);
}

// Hold the target still until the browser delivers the touch. The Back
// control starts the spring on click.
async function holdBack(page: Page, ms: number, bar = false, tablet = false) {
  await page.evaluate((ms) => {
    window.addEventListener(
      "click",
      () => {
        if (document.documentElement.dataset.nav !== "back") return;
        const layer = document.querySelector('[data-part="screen-layer"]');
        for (const move of layer?.getAnimations() ?? []) {
          move.pause();
          move.currentTime = ms;
        }
      },
      { once: true },
    );
  }, ms);
  if (bar) await page.locator(timerLink).tap();
  else if (tablet) await page.locator(wayOut).first().tap();
  else await page.touchscreen.tap(40, 26);
}
async function touchInSlide(page: Page, x: number, y: number) {
  await page.touchscreen.tap(x, y);
  await page.evaluate(() => {
    const layer = document.querySelector('[data-part="screen-layer"]');
    for (const move of layer?.getAnimations() ?? []) move.play();
  });
}

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [430, 932],
] as const)
  test.describe(`slide taps at ${width}x${height}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(`/?${slideQuery}`);
      await ready(page);
    });

    for (const action of ["trainers", "progress", "settings"]) {
      test(`a double tap opens ${action} once`, async ({ page }) => {
        const icon = page.locator(`[data-action="${action}"]`).first();
        const start = await page.evaluate(() => history.length);
        const route = `#/${action}`;
        // Warm its files before measuring the gap between touches.
        await icon.tap();
        await standingAt(page, route);
        await page.goBack();
        await standingAt(page, "");
        for (const ms of [200, 300, 420]) {
          const { x, y } = await icon.evaluate((el) => {
            const box = el.getBoundingClientRect();
            return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
          });
          const before = Date.now();
          await page.touchscreen.tap(x, y);
          await page.waitForTimeout(Math.max(0, ms - (Date.now() - before)));
          await page.touchscreen.tap(x, y);
          await rested(page);
          expect(await page.evaluate(() => history.length), `${ms} ms`).toBe(
            start + 1,
          );
          await standingAt(page, route);
          await page.goBack();
          await standingAt(page, "");
        }
      });
    }

    test("a set under the sticky head of Practice stays closed", async ({
      page,
    }) => {
      await page.evaluate(() => {
        location.hash = "#/trainers/learn";
      });
      await unfold(page);
      const covered = page.locator('main a[href="#/train/coll/learn"]');
      await expect(covered).toBeAttached();
      await standingAt(page, "#/trainers/learn");
      await covered.evaluate((el) =>
        window.scrollBy(0, el.getBoundingClientRect().top + 20),
      );
      // The head goes on the way down, and stands again on the way up.
      await page.waitForTimeout(100);
      await page.evaluate(() => window.scrollBy(0, -40));
      await expect(page.locator('[data-look="top-row"]').last()).toBeInViewport(
        {
          ratio: 1,
        },
      );
      await holdBack(page, 45, true);
      const point = await page.evaluate(() => {
        const el = document.querySelector('main a[href="#/train/coll/learn"]');
        if (!el) throw Error("No COLL tile");
        const box = el.getBoundingClientRect();
        const head = document
          .querySelector('[data-look="top-row"]')
          ?.getBoundingClientRect();
        const x = box.left + box.width / 2;
        const y = (box.top + Math.min(box.bottom, head?.bottom ?? 0)) / 2;
        const hit = document.elementFromPoint(x, y);
        return {
          x,
          y,
          covered:
            document.documentElement.dataset.nav === "back" &&
            scrollY > 0 &&
            y > box.top &&
            !!hit?.closest('[data-look="top-row"]') &&
            !hit.closest("a, button"),
        };
      });
      expect(point.covered).toBe(true);
      await touchInSlide(page, point.x, point.y);
      await standingAt(page, "");
    });

    test("the visible foot opens its drill over Paste algorithms", async ({
      page,
    }) => {
      await page.evaluate(() => {
        location.hash = "#/train/oll/learn";
      });
      const paste = page.locator('[data-action="train-paste"]');
      await expect(paste).toBeAttached();
      await standingAt(page, "#/train/oll/learn");
      // The foot keeps its place over the row as the screen leaves (2026-12-31): the link
      // goes under it there.
      await paste.evaluate((el) => {
        const foot = document.querySelector('[data-action="part-go"]');
        if (!foot) throw Error("No foot");
        const box = el.getBoundingClientRect();
        const over = foot.getBoundingClientRect();
        window.scrollBy(
          0,
          box.top + box.height / 2 - (over.top + over.height / 2),
        );
      });
      await holdBack(page, 45);
      const point = await page.evaluate(() => {
        const el = document.querySelector('[data-action="train-paste"]');
        if (!el) throw Error("No Paste link");
        const box = el.getBoundingClientRect();
        const x = box.left + box.width / 2;
        const y = box.top + box.height / 2;
        return {
          x,
          y,
          covered:
            document.documentElement.dataset.nav === "back" &&
            scrollY > 0 &&
            !!document
              .elementFromPoint(x, y)
              ?.closest('[data-action="part-go"]'),
        };
      });
      expect(point.covered).toBe(true);
      await touchInSlide(page, point.x, point.y);
      await standingAt(page, "#/train/oll/drill");
      await page.goBack();
      await standingAt(page, "#/train/oll/learn");
    });

    // Where a screen's own button stands at rest it takes a tap while it leaves; the names
    // under it, on their way off with it, take none, and nor does what they cover.
    for (const [route, button] of [
      ["#/train/oll/learn", "part-go"],
      ["#/trainers", "practice-go"],
    ] as const)
      test(`the button at the foot of ${route} takes its tap as the screen leaves, the names under it none`, async ({
        page,
      }) => {
        const open = async () => {
          await page.evaluate((hash) => {
            location.hash = hash;
          }, route);
          await standingAt(page, route);
        };
        const spot = (selector: string) =>
          page.locator(selector).evaluate((el) => {
            const box = el.getBoundingClientRect();
            return {
              x: (Math.max(0, box.left) + Math.min(innerWidth, box.right)) / 2,
              y: box.top + box.height / 2,
            };
          });
        /** Back begins, and the screen and its bar stand still 45 ms into it. */
        const leaveHeld = async () => {
          await holdBack(page, 45, route === "#/trainers");
          await page.locator('[data-part="bar"]').evaluate((bar) => {
            for (const move of bar.getAnimations())
              if (!(move instanceof CSSTransition)) {
                move.pause();
                move.currentTime = 45;
              }
          });
        };
        await open();
        const rest = await spot(`[data-action="${button}"]`);
        await leaveHeld();
        const moved = await spot(`[data-action="${button}"]`);
        expect(moved.y).toBe(rest.y);
        const href = await page
          .locator(`[data-action="${button}"]`)
          .getAttribute("href");
        await touchInSlide(page, moved.x, moved.y);
        await expect.poll(() => new URL(page.url()).hash).toBe(href);
        await rested(page);
        await page.goto("about:blank");
        await page.goto(`/?${slideQuery}`);
        await ready(page);
        for (const place of ["practice", "progress"]) {
          await open();
          await leaveHeld();
          const name = await spot(`[data-part="bar"] [data-place="${place}"]`);
          expect(
            await page.evaluate(
              ({ x, y }) =>
                document
                  .elementFromPoint(x, y)
                  ?.closest<HTMLElement>("[data-place]")?.dataset.place,
              name,
            ),
          ).toBe(place);
          // A click with no press before it, as a screen reader sends one, opens nothing too.
          await page
            .locator(`[data-part="bar"] [data-place="${place}"]`)
            .dispatchEvent("click");
          await touchInSlide(page, name.x, name.y);
          await standingAt(page, "");
        }
      });

    test("tapping the arriving PLL list cannot put the lesson back in history", async ({
      page,
    }) => {
      await page.evaluate(() => {
        location.hash = "#/train/pll/learn";
      });
      const go = page.locator('[data-action="part-go"]');
      await expect(go).toBeInViewport();
      await standingAt(page, "#/train/pll/learn");
      const { x, y } = await go.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return { x: box.left + 40, y: box.top + box.height / 2 };
      });
      await page.locator('[data-action="lesson"]').tap();
      await expect(page.locator('[data-action="run-all"]')).toBeInViewport();
      await rested(page);
      await holdBack(page, 180);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.dataset.nav === "back" &&
            !!document.querySelector("still-copy"),
        ),
      ).toBe(true);
      await touchInSlide(page, x, y);
      await standingAt(page, "#/train/pll/learn");
      await page.goBack();
      await standingAt(page, "");
    });

    for (const ms of [120, 180, 260])
      test(`a set tapped on leaving Practice after Back at ${ms} ms returns to Practice`, async ({
        page,
      }) => {
        await page.evaluate(() => {
          window.addEventListener("popstate", () => {
            window.addEventListener(
              "hashchange",
              () => {
                if (document.documentElement.dataset.nav !== "back") return;
                for (const move of document
                  .querySelector('[data-part="screen-layer"]')
                  ?.getAnimations() ?? [])
                  move.pause();
              },
              { once: true },
            );
          });
        });
        await backInSlide(page, "#/trainers", ms, "Back");
        await page.waitForFunction(
          () => document.documentElement.dataset.nav === "back",
        );
        const { x, y, hit } = await page.evaluate(() => {
          const el = document.querySelector(
            'main a[href="#/train/coll/learn"]',
          );
          if (!el) throw Error("No COLL tile");
          for (const move of el
            .closest('[data-part="screen-layer"]')
            ?.getAnimations() ?? [])
            move.pause();
          const box = el.getBoundingClientRect();
          const x = (box.left + Math.min(box.right, innerWidth)) / 2;
          const y = box.top + box.height / 2;
          return { x, y, hit: el.contains(document.elementFromPoint(x, y)) };
        });
        expect(hit).toBe(true);
        await touchInSlide(page, x, y);
        await standingAt(page, "#/train/coll/learn");
        await page.locator(wayOut).first().tap();
        await standingAt(page, "#/trainers");
        await page.goBack();
        await standingAt(page, "");
      });
  });

test.describe("computer", () => {
  test.use({ computer: true });
  test("a mouse double click on Practice follows the visible links without a slide", async ({
    page,
  }) => {
    await page.goto(`/?${slideQuery}`);
    await ready(page);
    const { x, y } = await practiceSpot(page);
    const start = await page.evaluate(() => {
      const links: string[] = [];
      Object.assign(window, { links });
      window.addEventListener(
        "pointerdown",
        (event) => {
          const hit = document.elementFromPoint(event.clientX, event.clientY);
          links.push(hit?.closest("a")?.getAttribute("href") ?? "");
        },
        true,
      );
      return history.length;
    });
    await page.mouse.dblclick(x, y, { delay: 75 });
    const links = await page.evaluate(
      () => (window as unknown as { links: string[] }).links,
    );
    expect(links).toEqual(["#/trainers", expect.any(String)]);
    const target = links[1] || "#/trainers";
    await standingAt(page, target);
    if (target !== "#/trainers") {
      await page.goBack();
      await standingAt(page, "#/trainers");
    }
    expect(await page.evaluate(() => history.length)).toBe(
      start + (target === "#/trainers" ? 1 : 2),
    );
    await page.goBack();
    await standingAt(page, "");
  });
});

async function openSetFromFind(page: Page, tablet = false) {
  await page.setViewportSize(
    tablet ? { width: 1180, height: 820 } : { width: 390, height: 844 },
  );
  await page.goto(`/?${slideQuery}`);
  await ready(page);
  await page.locator('[data-action="trainers"]').first().tap();
  await standingAt(page, "#/trainers");
  await page.locator('[data-action="practice-find"]').tap();
  await standingAt(page, "#/trainers/all");
  await page.locator('[data-part="everything-field"]').fill("oll");
  await page.locator('main a[href="#/train/oll/learn"]').first().tap();
  await standingAt(page, "#/train/oll/learn");
}

test("a second tap on Back as a practice set leaves goes no further", async ({
  page,
}) => {
  await openSetFromFind(page);
  await holdBack(page, 180);
  await expect(page.locator("html")).toHaveAttribute("data-nav", "back");
  await touchInSlide(page, 40, 26);
  await standingAt(page, "#/trainers/all");
});

test("the timer icon takes a tap just after the app's Back", async ({
  page,
}) => {
  await openSetFromFind(page);
  await holdBack(page, 90);
  await expect(page.locator("html")).toHaveAttribute("data-nav", "back");
  const { x, y } = await page.locator(timerLink).evaluate((link) => {
    const box = link.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    if (!link.contains(document.elementFromPoint(x, y)))
      throw Error("Timer is covered");
    return { x, y };
  });
  await touchInSlide(page, x, y);
  await standingAt(page, "");
});

for (const part of ["rail", "bar"]) {
  for (const [place, route] of [
    ["timer", ""],
    ["progress", "#/progress"],
    ["settings", "#/settings"],
    ["compete", "#/competition"],
    ["practice", "#/trainers"],
  ] as const) {
    test(`the ${part} honours ${place} during Back from a set`, async ({
      page,
    }) => {
      await openSetFromFind(page, part === "rail");
      await holdBack(page, 40, false, part === "rail");
      await expect(page.locator("html")).toHaveAttribute("data-nav", "back");
      const icon = page.locator(
        `[data-part="${part}"] a[data-place="${place}"]`,
      );
      const { x, y } = await icon.evaluate((link) => {
        const box = link.getBoundingClientRect();
        const x = box.left + box.width / 2;
        const y = box.top + box.height / 2;
        if (!link.contains(document.elementFromPoint(x, y)))
          throw Error("Icon is covered");
        return { x, y };
      });
      await touchInSlide(page, x, y);
      await standingAt(page, route);
    });
  }
}
