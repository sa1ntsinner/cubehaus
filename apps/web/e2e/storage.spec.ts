import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  chooseDataFile,
  inspectionOff,
  keyboardSolve,
  sessionButton,
} from "./helpers";

const dbState = (page: Page) => page.locator('[data-part="db-state"]');
const solves = (page: Page) =>
  page.locator('[data-part="solves"] [data-solve-id]');
// After a reload WebKit opens the origin's file system again behind the old page's lock;
// on a busy machine that alone has taken over 5 s. The line goes once the database is
// open, which is what these specs wait for.
async function expectPersistent(page: Page) {
  await expect(sessionButton(page)).toBeEnabled({ timeout: 15_000 });
  await expect(dbState(page)).toHaveCount(0, { timeout: 15_000 });
}
async function reloadWithoutHooks(page: Page) {
  await page.evaluate(() => history.replaceState(null, "", "/"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await expectPersistent(page);
}

test("a keyboard solve survives reload", { tag: "@smoke" }, async ({
  page,
}) => {
  await page.goto("/");
  await expectPersistent(page);
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(1);
  const id = await solves(page).getAttribute("data-solve-id");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expectPersistent(page);
  await expect(solves(page)).toHaveCount(1);
  await expect(solves(page)).toHaveAttribute("data-solve-id", id as string);
});

test("the timer opens when randomUUID is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(Crypto.prototype, "randomUUID");
  });
  await page.goto("/?state=empty&lang=en");
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(1);
});

// The database's engine is compiled while it streams in; a load cut off (a page left at
// that moment, a dropped connection) makes it say `wasm streaming compile failed` and
// `falling back to ArrayBuffer instantiation`, and fetch it again whole (monkey seed
// 1001, 2026-12-05). The second way must open the same database.
test("a database engine whose first load is cut off still opens", async ({
  page,
  context,
}) => {
  const said: string[] = [];
  page.on("console", (message) => said.push(message.text()));
  page.on("worker", (worker) =>
    worker.on("console", (message) => said.push(message.text())),
  );
  let cut = 0;
  await context.route(/\/sqlite3-[\w-]+\.wasm$/, (route) => {
    if (cut++ === 0) return route.abort();
    return route.continue();
  });
  await page.goto("/");
  await expectPersistent(page);
  expect(cut).toBeGreaterThan(1);
  expect(said.some((text) => /falling back to ArrayBuffer/.test(text))).toBe(
    true,
  );
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(1);
  const id = await solves(page).getAttribute("data-solve-id");
  await context.unroute(/\/sqlite3-[\w-]+\.wasm$/);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expectPersistent(page);
  await expect(solves(page)).toHaveAttribute("data-solve-id", id as string);
});

// Cut off again on its second way (the whole file fetched after the stream failed), the
// engine's load gave up for good: "Exception loading sqlite3 module: RuntimeError:
// Aborted(NetworkError ...)", and the history stayed closed in that page until a reload
// (2026-12-06). A dropped connection on a first visit, before the engine is kept for
// offline use, does that. The engine is fetched again.
test("a database engine whose load fails twice over still opens", async ({
  page,
  context,
}) => {
  let requests = 0;
  await context.route(/\/sqlite3-[\w-]+\.wasm$/, (route) => {
    if (requests++ < 3) return route.abort();
    return route.continue();
  });
  await page.goto("/");
  await expectPersistent(page);
  expect(requests).toBeGreaterThan(3);
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(1);
  const id = await solves(page).getAttribute("data-solve-id");
  await context.unroute(/\/sqlite3-[\w-]+\.wasm$/);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expectPersistent(page);
  await expect(solves(page)).toHaveAttribute("data-solve-id", id as string);
});

// The SAH pool makes its slots one by one on its very first start, and only when it finds
// none: a page left in between (a reload 40-50 ms into the first visit, in WebKit) leaves
// one. The database took it and its journal found none ("SAH pool is full"), so the
// history never opened again in that browser (2026-12-06). One empty slot is what such a
// cut-off start leaves behind.
test("a history whose pool was cut off on the first visit still opens and keeps a solve", async ({
  page,
  baseURL,
}) => {
  const seed = new URL("/__seed", baseURL).href;
  await page.route(seed, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto(seed);
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const pool = await root.getDirectoryHandle(".opfs-sahpool", {
      create: true,
    });
    const opaque = await pool.getDirectoryHandle(".opaque", { create: true });
    const slot = await opaque.getFileHandle("cutoff", { create: true });
    const writable = await slot.createWritable();
    await writable.write(new Uint8Array(4096));
    await writable.close();
  });
  await page.goto("/");
  await expectPersistent(page);
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(1);
  const id = await solves(page).getAttribute("data-solve-id");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expectPersistent(page);
  await expect(solves(page)).toHaveAttribute("data-solve-id", id as string);
});

test("solves the person deleted are not said to be cleared by the browser", async ({
  page,
}) => {
  await page.goto("/");
  await expectPersistent(page);
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(1);
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("cubehaus.safety.count")),
    )
    .toBe("1");
  // Deleted and reloaded at once, before the count is taken again.
  await page.waitForTimeout(250);
  await page.keyboard.press("Backspace");
  await expect(solves(page)).toHaveCount(0);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(sessionButton(page)).toBeEnabled({ timeout: 15_000 });
  await page.waitForTimeout(2500);
  await expect(
    page.locator('[data-part="db-state"][data-kind="wiped"]'),
  ).toHaveCount(0);
});

test("a solve before the delayed first worker answer survives reload", async ({
  page,
}) => {
  await page.goto("/?dbDelay=1500", { waitUntil: "domcontentloaded" });
  await expect(dbState(page)).toHaveAttribute("data-kind", "opening");
  await keyboardSolve(page);
  await expect(dbState(page)).toHaveAttribute("data-kind", "opening");
  // Reload while still pending: this tests the synchronous journal, not just
  // the eventual normal database write after a slow open.
  await reloadWithoutHooks(page);
  await expect(solves(page)).toHaveCount(1);
});

test("a keyboard hold survives the first session opening", async ({ page }) => {
  await page.goto("/?dbDelay=2500", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(dbState(page)).toHaveAttribute("data-kind", "opening");
  const timer = page.locator("main");

  await page.keyboard.press("Space");
  await expect(timer).toHaveAttribute("data-phase", "inspecting");
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await expect(dbState(page)).toHaveAttribute("data-kind", "opening");

  await expectPersistent(page);
  await page.keyboard.up("Space");
  await expect(timer).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(100);
  await page.keyboard.press("Space");
  await expect(solves(page)).toHaveCount(1);
  const id = await solves(page).getAttribute("data-solve-id");
  await reloadWithoutHooks(page);
  await expect(solves(page)).toHaveAttribute("data-solve-id", id ?? "");
});

test("a dropped insert is recovered exactly once", { tag: "@smoke" }, async ({
  page,
}) => {
  await page.goto("/?dbDrop=1");
  await expectPersistent(page);
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(1);
  const id = await solves(page).getAttribute("data-solve-id");
  await reloadWithoutHooks(page);
  await expect(solves(page)).toHaveCount(1);
  await expect(solves(page)).toHaveAttribute("data-solve-id", id as string);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expectPersistent(page);
  await expect(solves(page)).toHaveCount(1);
});

// One history for every tab (db/tabs.ts): a second tab works on it through the first,
// sees what the first times and is seen by it, and holds it once the first goes.
test("every tab shows the same solves, live, and the history stays when its holder goes", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expectPersistent(page);
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(1);
  const second = await context.newPage();
  const third = await context.newPage();
  try {
    await second.goto("/");
    await expectPersistent(second);
    await expect(solves(second)).toHaveCount(1);
    await keyboardSolve(second);
    await expect(solves(second)).toHaveCount(2);
    await expect(solves(page)).toHaveCount(2);

    // The holder reloads: it comes back working through the second tab.
    await page.reload({ waitUntil: "domcontentloaded" });
    await expectPersistent(page);
    await expect(solves(page)).toHaveCount(2);
    await third.goto("/");
    await expectPersistent(third);
    await keyboardSolve(third);
    for (const tab of [page, second, third])
      await expect(solves(tab)).toHaveCount(3);

    // The holder (the second tab now) closes during a solve timed in the third.
    const main = third.locator("main");
    if ((await main.getAttribute("data-inspection")) !== "off") {
      await third.keyboard.down("Space");
      await third.keyboard.up("Space");
      await expect(main).toHaveAttribute("data-phase", "inspecting");
    }
    await third.keyboard.down("Space");
    await expect(main).toHaveAttribute("data-phase", "ready");
    await third.keyboard.up("Space");
    await expect(main).toHaveAttribute("data-phase", "running");
    await second.close();
    await third.waitForTimeout(100);
    await third.keyboard.down("Space");
    await third.keyboard.up("Space");
    for (const tab of [page, third]) {
      await expect(solves(tab)).toHaveCount(4, { timeout: 15_000 });
      await expect(dbState(tab)).toHaveCount(0);
    }
    await third.reload({ waitUntil: "domcontentloaded" });
    await expectPersistent(third);
    await expect(solves(third)).toHaveCount(4);
    expect(
      await third.evaluate(
        () =>
          Object.keys(localStorage).filter((key) =>
            key.startsWith("cubehaus.pending"),
          ).length,
      ),
    ).toBe(0);
  } finally {
    await third.close();
    if (!second.isClosed()) await second.close();
  }
});

// What a tab says of its build on the channel the tabs share (db/tabs.ts): no schema, as
// builds from before that check, or a later one, to which this build is the older.
async function sayBuild(page: Page, schema?: number) {
  await page.addInitScript((said) => {
    globalThis.BroadcastChannel = class extends BroadcastChannel {
      constructor(name: string) {
        super(name);
        if (said !== null)
          this.addEventListener("message", ({ data }) => delete data.schema);
      }
      override postMessage(message: { type?: string; schema?: number }) {
        const { schema: own, ...rest } = message;
        const schema = own === undefined ? null : said;
        super.postMessage(schema === null ? rest : { ...rest, schema });
      }
    };
  }, schema ?? null);
}

test("beside an older version's tab the timer works, and its solves are saved once that tab goes", async ({
  page,
  context,
}) => {
  await sayBuild(page);
  await page.goto("/");
  await expectPersistent(page);
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(1);
  const second = await context.newPage();
  try {
    await second.goto("/");
    await keyboardSolve(second);
    await expect(solves(second)).toHaveCount(1);
    // Nothing is said at first; then one plain line, never the failure.
    await expect(dbState(second)).toHaveAttribute("data-kind", "opening");
    await expect(dbState(second)).toHaveText("");
    await expect(dbState(second)).toHaveText(
      "An older version is open in another tab. Solves made here are saved once you reload or close it.",
      { timeout: 15_000 },
    );
    await page.close();
    await expectPersistent(second);
    await expect(solves(second)).toHaveCount(2);
    await second.reload({ waitUntil: "domcontentloaded" });
    await expectPersistent(second);
    await expect(solves(second)).toHaveCount(2);
  } finally {
    await second.close();
  }
});

test("a newer version's tab gets the history at once, and the older one says to update", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expectPersistent(page);
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(1);
  const second = await context.newPage();
  await sayBuild(second, 999);
  try {
    await second.goto("/");
    await expectPersistent(second);
    await expect(solves(second)).toHaveCount(1);
    await expect(dbState(page)).toHaveText(
      "Update cubehaus to open your history.",
    );
    // The timer there goes on, and what it times reaches the history on the next load.
    await keyboardSolve(page);
    await expect(solves(page)).toHaveCount(1);
    await second.close();
    await page.reload({ waitUntil: "domcontentloaded" });
    await expectPersistent(page);
    await expect(solves(page)).toHaveCount(2);
  } finally {
    if (!second.isClosed()) await second.close();
  }
});

// A page that has just gone (a reload, a closed tab) lets the Web Lock go before its
// worker has closed the pool's files; on a busy machine that has taken seconds. Here a
// worker of another page holds the files instead, with no lock, and lets go after a
// while: the timer waits for them, and does not settle for memory.
test("the database waits for files a page that just left still holds", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expectPersistent(page);
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(1);
  const id = await solves(page).getAttribute("data-solve-id");
  const holder = await context.newPage();
  const blank = new URL("/__hold", page.url()).href;
  await holder.route(blank, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.close();
  await holder.goto(blank);
  const held = await holder.evaluate(async () => {
    const source = `
      const handles = [];
      onmessage = async ({ data }) => {
        if (data === "hold") {
          const hold = async (directory) => {
            for await (const entry of directory.values())
              if (entry.kind === "file")
                handles.push(await entry.createSyncAccessHandle());
              else await hold(entry);
          };
          const root = await navigator.storage.getDirectory();
          const pool = await root.getDirectoryHandle(".opfs-sahpool");
          // The closed page's worker may itself still hold them: the race under test.
          for (;;) {
            try {
              await hold(pool);
              break;
            } catch {
              for (const handle of handles.splice(0)) handle.close();
              await new Promise((done) => setTimeout(done, 50));
            }
          }
          postMessage(handles.length);
        } else {
          for (const handle of handles) handle.close();
          postMessage(0);
        }
      };`;
    const worker = new Worker(
      URL.createObjectURL(new Blob([source], { type: "text/javascript" })),
    );
    (window as unknown as { holder: Worker }).holder = worker;
    return new Promise<number>((done) => {
      worker.onmessage = ({ data }) => done(data);
      worker.postMessage("hold");
    });
  });
  expect(held).toBeGreaterThan(0);
  const next = await context.newPage();
  try {
    await next.goto("/");
    // The files stay held for a while after the timer has started opening.
    await next.waitForTimeout(1500);
    await holder.evaluate(
      () =>
        new Promise<void>((done) => {
          const worker = (window as unknown as { holder: Worker }).holder;
          worker.onmessage = () => done();
          worker.postMessage("let go");
        }),
    );
    await expectPersistent(next);
    await expect(next.locator('[data-part="db-state"]')).toHaveCount(0);
    await expect(solves(next)).toHaveCount(1);
    await expect(solves(next)).toHaveAttribute("data-solve-id", id as string);
  } finally {
    await next.close();
    await holder.close();
  }
});

// The settings are in the database the first tab holds: a second tab changes them
// through it.
test("a second tab's settings work through the first", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expectPersistent(page);
  const second = await context.newPage();
  try {
    await second.goto("/#/settings/look");
    await expect(second.locator("#setting-language")).toBeEnabled({
      timeout: 15_000,
    });
    await expect(
      second.locator('[data-part="settings"] [data-part="db-state"]'),
    ).toHaveCount(0);
  } finally {
    await second.close();
  }
});

test("a solve the browser refuses to store is offered for download", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expectPersistent(page);
  const second = await context.newPage();
  // The second tab cannot reach the database (the first owns it and, with no
  // BroadcastChannel here, cannot answer it) and its storage refuses the pending journal,
  // as with a full quota.
  await second.addInitScript(() => {
    Reflect.deleteProperty(globalThis, "BroadcastChannel");
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith("cubehaus.pending."))
        throw new DOMException("full", "QuotaExceededError");
      return setItem.call(this, key, value);
    };
  });
  try {
    await second.goto("/");
    await expect(
      second.locator('[data-part="db-state"][data-kind="busy"]'),
    ).toBeVisible();
    await keyboardSolve(second);
    const alert = second.locator('[data-part="db-state"][data-kind="unsaved"]');
    await expect(alert).toBeVisible();
    const id = await solves(second).first().getAttribute("data-solve-id");
    const [download] = await Promise.all([
      second.waitForEvent("download"),
      alert.locator('[data-action="download-unsaved"]').click(),
    ]);
    const file = JSON.parse(
      await readFile((await download.path()) as string, "utf8"),
    ) as { format: string; solves: { id: string }[] };
    expect(file.format).toBe("cubehaus-pending");
    expect(file.solves.map((solve) => solve.id)).toEqual([id]);
  } finally {
    await second.close();
  }
});

test("without OPFS the timer and in-memory solve list work", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    // The method lives on the prototype in current engines.
    let object: object | null = navigator.storage;
    while (object) {
      if (Object.hasOwn(object, "getDirectory"))
        Reflect.deleteProperty(object, "getDirectory");
      object = Object.getPrototypeOf(object);
    }
  });
  await page.goto("/");
  await expect(dbState(page)).toHaveAttribute("data-kind", "memory");
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});

// WebKit ran the database worker's entry a second time once a chunk the worker loads
// imported it back, and the copy, with no database open, answered first whenever the real
// one read a file before it touched the database (2026-11-27, the iPhone app). Progress
// and an export use the same services an import does.
test("a file imports after Progress has read the history", async ({ page }) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await keyboardSolve(page);
  await page.goto("/#/progress");
  await expect(page.locator('[data-part="progress"] h1')).toBeVisible();
  await page.goto("/#/settings/data");
  const input = page.locator('[data-action="import-file"] input');
  await expect(input).toBeEnabled();
  for (const times of ["12.34\n13.50\n", "11.11\n10.10\n9.99\n"]) {
    await input.setInputFiles({
      name: "times.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(times),
    });
    await expect(page.locator('[data-action="import-confirm"]')).toBeVisible();
    await page.locator('[data-action="import-confirm"]').click();
    await expect(page.locator('[data-action="import-confirm"]')).toHaveCount(0);
  }
});

test("the line about where solves are kept leaves after three more solves", async ({
  page,
}) => {
  await page.goto("/#/settings/data");
  await chooseDataFile(page, {
    name: "times.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      Array.from({ length: 120 }, (_, i) => `${10 + (i % 7)}.21`).join("\n"),
    ),
  });
  await page.goto("/#/");
  const line = page.locator('[data-part="db-state"][data-kind="copy"]');
  // Settings slides away first.
  await expect(page.locator("main")).toHaveCount(1);
  await inspectionOff(page);
  await expect(line).toBeVisible();
  for (let solve = 1; solve <= 3; solve++) {
    await page.waitForTimeout(250);
    await keyboardSolve(page);
    if (solve < 3) await expect(line).toBeVisible();
  }
  await expect(line).toHaveCount(0);
  // Not over the next solve, and not after the count that follows it.
  await page.waitForTimeout(1300);
  await keyboardSolve(page);
  await page.waitForTimeout(1300);
  await expect(line).toHaveCount(0);
});

/** The device has no room for one more write while \`noRoom\` is set on the page. */
async function crowd(page: Page) {
  await page.addInitScript(() => {
    const host = window as unknown as { noRoom?: boolean };
    host.noRoom = sessionStorage.getItem("noRoom") === "1";
    window.Worker = class extends Worker {
      override postMessage(message: unknown, transfer?: unknown) {
        const { id, method } = (message ?? {}) as {
          id?: number;
          method?: string;
        };
        if (host.noRoom && method === "batch") {
          setTimeout(() =>
            this.dispatchEvent(
              new MessageEvent("message", {
                data: { id, error: "SQLITE_FULL: database or disk is full" },
              }),
            ),
          );
          return;
        }
        super.postMessage(message, transfer as Transferable[]);
      }
    };
  });
  return (full: boolean) =>
    page.evaluate((now) => {
      (window as unknown as { noRoom?: boolean }).noRoom = now;
      sessionStorage.setItem("noRoom", now ? "1" : "0");
    }, full);
}

test("the line about no room goes once the page is looked at with room again", async ({
  page,
}) => {
  const room = await crowd(page);
  await page.goto("/?lang=en");
  await expectPersistent(page);
  await inspectionOff(page);
  await room(true);
  await keyboardSolve(page);
  await expect(dbState(page)).toHaveText(
    "No room left on this device. New solves wait here.",
  );
  await room(false);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(dbState(page)).toHaveCount(0);
  await expect(solves(page)).toHaveCount(1);
});

test("with no room left the history stays, new solves wait on show, and are written once there is room", async ({
  page,
}) => {
  const room = await crowd(page);
  await page.goto("/?lang=en");
  await expectPersistent(page);
  await inspectionOff(page);
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(1);
  await room(true);
  await keyboardSolve(page);
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(3);
  const line = dbState(page);
  await expect(line).toHaveText(
    "No room left on this device. New solves wait here.",
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(solves(page)).toHaveCount(3, { timeout: 15_000 });
  await expect(line).toHaveText(
    "No room left on this device. New solves wait here.",
  );
  await room(false);
  await keyboardSolve(page);
  await expect(solves(page)).toHaveCount(4);
  await expect(line).toHaveCount(0);
  await reloadWithoutHooks(page);
  await expect(solves(page)).toHaveCount(4);
});

test("an opening that takes long is told of, and still ends well", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/?lang=en&dbDelay=6000", { waitUntil: "domcontentloaded" });
  await expect(page.locator("main[data-timer-surface]")).toBeVisible();
  await page.clock.fastForward(21_000);
  await expect(dbState(page)).toHaveText(
    "Your solve history is not answering. New solves wait here.",
  );
  await expect(dbState(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(sessionButton(page)).toBeEnabled();
});
