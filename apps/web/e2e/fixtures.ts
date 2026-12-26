import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, type Page, type Route, webkit } from "@playwright/test";
import { portOf } from "./ports";

// WebKit keeps an origin's file system outside the profile directory, so it
// outlives the profile. Empty it from a blank page of the same origin before
// the app opens its database. That page is the one the test then uses: a
// persistent context whose last page closes is closed with it, and under load
// WebKit had not always reported its first page by then ("Target page, context
// or browser has been closed" at the next call).
// Then a file is written there the way the database does it: an address whose files the
// browser is still putting away gives the app no place for its history, and a check of
// the app would fail for the browser's sake.
async function clearOriginStorage(page: Page, baseURL?: string) {
  const url = new URL("/__blank", baseURL).href;
  const blank = (route: Route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" });
  await page.route(url, blank);
  await page.goto(url);
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    for await (const name of (
      root as unknown as { keys(): AsyncIterable<string> }
    ).keys()) {
      await root.removeEntry(name, { recursive: true });
    }
    localStorage.clear();
    const code = `(async () => {
      const root = await navigator.storage.getDirectory();
      const file = await root.getFileHandle("probe", { create: true });
      const open = await file.createSyncAccessHandle();
      open.write(new Uint8Array(1));
      open.flush();
      open.close();
      await root.removeEntry("probe");
    })().then(() => postMessage(""), (error) => postMessage(String(error)))`;
    const source = URL.createObjectURL(new Blob([code]));
    for (let left = 20; ; left--) {
      const refused = await new Promise((done) => {
        const worker = new Worker(source);
        worker.onmessage = ({ data }) => {
          worker.terminate();
          done(data);
        };
        worker.onerror = ({ message }) => done(message);
      });
      if (!refused) break;
      if (left === 0)
        throw new Error(`WebKit gives this address no storage: ${refused}`);
      await new Promise((done) => setTimeout(done, 250));
    }
    URL.revokeObjectURL(source);
  });
  await page.unroute(url, blank);
}

// Playwright's WebKit gives ephemeral contexts no origin-private file system
// (getDirectory rejects with UnknownError), while Safari itself has one. A
// persistent profile per test makes WebKit exercise the real storage path.
export const test = base.extend<{ welcome: boolean }>({
  // The first-run tour covers the timer; a spec about it turns this on (e2e/tour.spec.ts).
  welcome: [false, { option: true }],
  // The same build at an address no other worker opens (ports.ts).
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructured fixture argument.
  baseURL: async ({}, use, testInfo) =>
    use(`http://127.0.0.1:${portOf(testInfo.parallelIndex)}`),
  context: async (
    {
      browserName,
      browser,
      baseURL,
      hasTouch,
      ignoreHTTPSErrors,
      locale,
      welcome,
    },
    use,
    testInfo,
  ) => {
    // English unless a spec names another locale: the first run takes the browser's
    // language (DESIGN.md 18d), and the machine's own may be anything.
    const options = {
      ...(baseURL ? { baseURL } : {}),
      hasTouch,
      ...(ignoreHTTPSErrors && { ignoreHTTPSErrors }),
      locale: locale ?? "en-US",
    };
    // The profile path is ASCII only: test titles carry "§" and "×", and WebKit's
    // launcher on Linux rejects a non-UTF-8-decodable argument under the C locale
    // ("Cannot parse arguments: Invalid byte sequence in conversion input").
    // It is unique per launch, not per test: a test's id is the same in every checkout
    // of the repository, so two runs on one machine (two worktrees) would otherwise open,
    // and delete, one profile.
    const profile =
      browserName === "webkit"
        ? await mkdtemp(
            join(tmpdir(), `cubehaus-webkit-${testInfo.testId.slice(0, 8)}-`),
          )
        : "";
    const context =
      browserName === "webkit"
        ? await webkit.launchPersistentContext(profile, options)
        : await browser.newContext(options);
    if (browserName === "webkit")
      await clearOriginStorage(
        context.pages()[0] ?? (await context.newPage()),
        baseURL,
      );
    if (!welcome)
      await context.addInitScript(() => {
        try {
          localStorage.setItem("cubehaus.welcome", "seen");
        } catch {}
      });
    // The account's plate at the top is its own test's to open: closed everywhere else.
    await context.addInitScript(() => {
      try {
        if (!localStorage.getItem("cubehaus.account.invite"))
          localStorage.setItem(
            "cubehaus.account.invite",
            JSON.stringify({ shown: [], closed: true }),
          );
      } catch {}
    });
    await use(context);
    await context.close();
    if (browserName === "webkit")
      await rm(profile, { recursive: true, force: true });
  },
  page: async ({ context, browserName }, use) => {
    const page = context.pages()[0] ?? (await context.newPage());
    // `PW_THROTTLE=4`: Chromium's CPU slowed that many times, to see here what a hosted
    // runner's two slow cores do to a test.
    const rate = Number(process.env.PW_THROTTLE ?? 1);
    if (browserName === "chromium" && rate > 1) {
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    }
    await use(page);
  },
});

export { expect } from "@playwright/test";
