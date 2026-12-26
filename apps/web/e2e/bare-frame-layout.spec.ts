import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, expect, type Page } from "@playwright/test";
import { choose } from "./helpers";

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
      await page.locator('[data-action="settings-close"]').click();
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
  "screens/SessionSwitch.tsx": {
    at: "?state=move",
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
    shows: '[data-part="train"]',
  },
  "trainers/OnCube.tsx": {
    at: "?state=session&algorithms=1#/trainers/oll/practice/cube",
    shows: '[data-part="train-drill"]',
  },
  "trainers/Trainers.tsx": {
    at: "?state=session&algorithms=1#/trainers/cross/practice",
    shows: '[data-part="train"]',
  },
  "weak/Weak.tsx": {
    at: "?state=session&algorithms=1#/weak",
    shows: '[data-part="weak"]',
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
    ].map(([, asked = "", then = ""]) => ({ path, asked, then })),
  );

/** Every part of the app that a dynamic import brings. */
function lateParts(): string[] {
  const found = new Set<string>();
  for (const { path, asked, then } of lateImports()) {
    const to = /^(["'`])(\.[^"'`$]+)\1$/.exec(asked)?.[2];
    if (!to || to.startsWith("./testing/")) continue;
    const file = fileOf(path, to);
    if (!file)
      throw new Error(`${path} imports ${to}, which is no source file`);
    if (!draws(file)) continue;
    // A function taken out of it by name, and nothing with a capital, draws nothing.
    const taken = /^\s*\.then\(\s*\(\{([^}]*)\}\)/.exec(then)?.[1];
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
};
const test = base.extend<{ page: Page }, { front: string }>({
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
        const late = sheet && net.slow > 0 && asked.url?.includes(net.only);
        if (late) net.asked ||= Date.now();
        setTimeout(
          () => {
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
  page: async ({ browser, front }, use) => {
    net.slow = 0;
    net.lost = "";
    net.only = "";
    net.silent = "";
    net.other = false;
    net.asked = 0;
    const context = await browser.newContext({
      baseURL: front,
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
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
  // The way the owner met it: Practice, then its Exercises.
  await practice.getByRole("link", { name: "Exercises" }).tap();
  await expect(practice).toHaveCount(0);
  await still();
  expect(await page.evaluate(() => window.seen.copies)).toBeGreaterThan(0);
  expect(await bare(page)).toEqual([]);
  const walk = [
    "#/trainers/cross/practice",
    "#/train/pll/learn",
    "#/progress",
    "#/today",
    "#/weak",
    "#/settings",
    "#/people",
    "#/competition",
    "#/rooms",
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
  net.only = "/Settings-";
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
  await practice.getByRole("link", { name: "Exercises" }).tap();
  await expect(practice).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.seen.copies))
    .toBeGreaterThan(0);
  expect(await bare(page)).toEqual([]);
});
