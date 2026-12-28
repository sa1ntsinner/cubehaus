import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { type BrowserContext, chromium, type Page } from "@playwright/test";
import cstimer from "../../../packages/importers/src/fixtures/cstimer-small.json" with {
  type: "json",
};
import { appleTestKey, fakeProvider } from "../server/fake-provider";
import { clientKeyOf, localWorker } from "../server/local-fixture";
import { expect, test } from "./fixtures";
import {
  chooseDataFile,
  renameCurrentSession,
  sessionButton,
  sessionNames,
  tourSeen,
} from "./helpers";

const password = "browser-test-password";
const email = "browser-sync@example.invalid";
const synced = (page: Page) =>
  expect(page.locator('[data-sync="synced"]')).toHaveCount(1, {
    timeout: 15000,
  });
const solves = (page: Page) =>
  page.locator('[data-part="solves"] [data-solve-id]');

/** The account's address opened cold, as from a link: it stands on Settings. */
async function openAccount(page: Page) {
  await page.goto("about:blank");
  await page.goto("/#/settings/account");
}

async function signIn(page: Page, address = email) {
  await openAccount(page);
  await page.getByLabel("Email", { exact: true }).fill(address);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.locator('[data-sync="synced"]')).toHaveCount(1, {
    timeout: 15000,
  });
  await page.locator('main [data-action="settings-close"]').click();
  await page.locator('[data-place="timer"]').click();
}

async function timeSolve(page: Page) {
  const phase = page.locator("main[data-phase]");
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  // A comment's button keeps focus after saving; Space there would press it.
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.keyboard.press("Space");
  await expect(phase).toHaveAttribute("data-phase", "inspecting");
  await page.keyboard.down("Space");
  await expect(phase).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(phase).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(160);
  await page.keyboard.press("Space");
}

async function comment(page: Page, text: string) {
  await solves(page)
    .first()
    .locator('[data-action="solve-show"]')
    .press("Enter");
  const window = page.locator('dialog[data-part="solve-window"]');
  const input = window.locator("textarea");
  await input.fill(text);
  await input.press("Enter");
  await page.keyboard.press("Escape");
  await expect(window).toHaveCount(0);
  await expect(
    solves(page).first().locator('[data-part="solve-noted"]'),
  ).toHaveAttribute("title", `// ${text}`);
}

/** Each focus asks the recipient to sync; the source pushes after its 2 s debounce. */
async function sees(recipient: Page, text: string, count?: number) {
  await expect
    .poll(
      async () => {
        await recipient.evaluate(() =>
          window.dispatchEvent(new Event("focus")),
        );
        // A line carries its comment as the tip of its `//` mark.
        const lines = await solves(recipient).count();
        const notes = await solves(recipient)
          .locator('[data-part="solve-noted"]')
          .evaluateAll((marks) =>
            marks.map((mark) => mark.getAttribute("title") ?? ""),
          );
        return (
          (count === undefined || lines === count) &&
          notes.some((note) => note.includes(text))
        );
      },
      { timeout: 20000, intervals: [500, 1000, 2000] },
    )
    .toBe(true);
}

async function across(source: Page, recipient: Page, text: string) {
  await comment(source, text);
  await sees(recipient, text);
}

test("two signed-in browsers exchange solves, comments and offline session renames", async ({
  browser,
  browserName,
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  if (new URL(baseURL).hostname !== "127.0.0.1")
    throw new Error("Expected an isolated local origin");
  test.setTimeout(120000);
  const worker = await localWorker(Number(new URL(baseURL).port) + 2);
  try {
    expect(
      (
        await worker.request("auth/register", {
          email,
          key: await clientKeyOf(password, email),
        })
      ).status,
    ).toBe(202);
    expect(
      (
        await worker.request("auth/verify", {
          token: await worker.token("verify"),
          key: await clientKeyOf(password, email),
        })
      ).status,
    ).toBe(200);
    // A second WebKit profile on the same origin would share this Mac's OPFS.
    // In the WebKit project use Chromium for the other device.
    const peer =
      browserName === "webkit"
        ? await chromium.launch({
            ...(process.platform === "darwin" && { channel: "chromium" }),
            args: ["--use-angle=metal", "--enable-gpu"],
          })
        : browser;
    let second: BrowserContext | undefined;
    try {
      second = await peer.newContext({
        baseURL,
        ignoreHTTPSErrors: new URL(baseURL).protocol === "https:",
      });
      // A device after its first run: the tour would cover the timer.
      await tourSeen(second);
      const other = await second.newPage();
      await signIn(page);
      await timeSolve(page);
      await expect(solves(page)).toHaveCount(1);
      const firstId = await solves(page).first().getAttribute("data-solve-id");
      await across(page, page, "From the first browser");
      await signIn(other);
      await expect(solves(other)).toHaveAttribute(
        "data-solve-id",
        firstId ?? "",
      );
      await sees(other, "From the first browser");
      await across(other, page, "Edited on the second browser");
      await timeSolve(other);
      await expect(solves(other)).toHaveCount(2);
      await comment(other, "Second solve");
      await sees(page, "Second solve", 2);
      await across(page, other, "Edited on the first browser");

      const sessionId = await sessionButton(page).getAttribute("data-id");
      const originalName = await sessionButton(page).textContent();
      await expect(sessionButton(other)).toHaveAttribute(
        "data-id",
        sessionId ?? "",
      );
      const renameOffline = async (
        source: Page,
        recipient: Page,
        name: string,
        before: string,
      ) => {
        await source.context().setOffline(true);
        try {
          await renameCurrentSession(source, name);
          await expect(sessionButton(recipient)).toHaveText(before);
        } finally {
          await source.context().setOffline(false);
        }
        await expect
          .poll(
            async () => {
              await recipient.evaluate(() =>
                window.dispatchEvent(new Event("focus")),
              );
              return sessionButton(recipient).textContent();
            },
            { timeout: 20_000, intervals: [500, 1000, 2000] },
          )
          .toBe(name);
        await expect(sessionButton(recipient)).toHaveAttribute(
          "data-id",
          sessionId ?? "",
        );
      };
      await renameOffline(page, other, "PC", originalName ?? "");
      await renameOffline(other, page, "Mac", "PC");
    } finally {
      await second?.close();
      if (peer !== browser) await peer.close();
    }
  } finally {
    await worker.close();
  }
});

/** The timer's activity rows in this device's backup file (Settings › Data), back on the timer after. */
async function timerActivity(page: Page) {
  await page.evaluate(() => {
    location.hash = "#/settings/data";
  });
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.locator('[data-action="backup-save"]').click(),
  ]);
  const backup = JSON.parse(await readFile(await file.path(), "utf8"));
  await page.evaluate(() => {
    location.hash = "#/";
  });
  await expect(sessionButton(page)).toBeEnabled();
  return (backup.tables.activity as { id: string; section: string }[])
    .filter((row) => row.section === "timer")
    .map((row) => row.id)
    .sort();
}

/** The page hidden for a moment (the app sent to the background) and shown again. */
async function background(page: Page) {
  for (const state of ["hidden", "visible"])
    await page.evaluate((state) => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => state,
      });
      Object.defineProperty(document, "hidden", {
        configurable: true,
        get: () => state === "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
}

/** Polls until the device's timer activity rows are `ids`, asking it to sync each time. */
async function timerActivityBecomes(page: Page, ids: string[]) {
  await expect
    .poll(
      async () => {
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        return timerActivity(page);
      },
      { timeout: 30_000, intervals: [1000, 2000, 3000] },
    )
    .toEqual([...ids].sort());
}

test("activity reaches the other device, and deleting it on every device holds against a late edit", async ({
  browser,
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  if (new URL(baseURL).hostname !== "127.0.0.1")
    throw new Error("Expected an isolated local origin");
  test.setTimeout(180_000);
  const worker = await localWorker(Number(new URL(baseURL).port) + 2);
  const address = "activity-sync@example.invalid";
  let second: BrowserContext | undefined;
  try {
    expect(
      (
        await worker.request("auth/register", {
          email: address,
          key: await clientKeyOf(password, address),
        })
      ).status,
    ).toBe(202);
    expect(
      (
        await worker.request("auth/verify", {
          token: await worker.token("verify"),
          key: await clientKeyOf(password, address),
        })
      ).status,
    ).toBe(200);
    second = await browser.newContext({ baseURL });
    await tourSeen(second);
    const other = await second.newPage();
    await signIn(page, address);
    await signIn(other, address);
    await expect(sessionButton(page)).toBeEnabled();
    await expect(sessionButton(other)).toBeEnabled();

    // A stretch timed on the first device appears on the second.
    await timeSolve(page);
    const [first] = await timerActivity(page);
    expect(first).toBeTruthy();
    await timerActivityBecomes(other, [first ?? ""]);

    // The second device times a stretch and sends it while it is still open.
    await timeSolve(other);
    await background(other);
    let open = "";
    await expect
      .poll(
        async () => {
          await page.evaluate(() => window.dispatchEvent(new Event("focus")));
          open = (await timerActivity(page)).find((id) => id !== first) ?? "";
          return open;
        },
        { timeout: 30_000, intervals: [1000, 2000, 3000] },
      )
      .not.toBe("");

    // From here the second device hears nothing from the server, but still sends.
    const pulls = (url: URL) => url.pathname.endsWith("/api/sync/pull");
    await other.route(pulls, async (route) => {
      const cursor = Number(
        new URL(route.request().url()).searchParams.get("cursor"),
      );
      await route.fulfill({
        contentType: "application/octet-stream",
        body: gzipSync(JSON.stringify({ cursor, more: false, changes: [] })),
      });
    });

    // The first device deletes all activity, on every device.
    await page.evaluate(() => {
      location.hash = "#/settings/data";
    });
    const record = page.getByRole("switch", { name: "Record practice" });
    await record.click();
    await expect(record).toHaveAttribute("aria-checked", "false");
    const deletion = page.waitForResponse(
      (response) => response.url().includes("/api/sync/push") && response.ok(),
      { timeout: 20_000 },
    );
    await page.locator('[data-action="activity-delete"]').click();
    await page.locator('[data-action="activity-delete-confirm"]').click();
    await expect(page.locator('[data-from="activity"]')).toHaveText(
      "Practice record deleted.",
    );
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await deletion;

    // The open stretch grows on the second device and its edit goes up after the deletion.
    await timeSolve(other);
    const late = other.waitForResponse(
      (response) => response.url().includes("/api/sync/push") && response.ok(),
      { timeout: 20_000 },
    );
    await background(other);
    await other.evaluate(() => window.dispatchEvent(new Event("focus")));
    await late;
    await other.unroute(pulls);

    // The second device hears of the deletion; what it times after is kept.
    await expect
      .poll(
        async () => {
          await other.evaluate(() => window.dispatchEvent(new Event("focus")));
          await background(other);
          return (await timerActivity(other)).includes(open);
        },
        { timeout: 30_000, intervals: [1000, 2000, 3000] },
      )
      .toBe(false);
    await timeSolve(other);
    const after = await timerActivity(other);
    expect(after).toHaveLength(1);
    expect(after).not.toContain(open);
    expect(after).not.toContain(first);

    // On the first device only the stretch from after the deletion is there.
    await page.evaluate(() => {
      location.hash = "#/";
    });
    await timerActivityBecomes(page, after);
    // And nothing old comes back to the second device later.
    await timerActivityBecomes(other, after);
  } finally {
    await second?.close();
    await worker.close();
  }
});

test("signing in to another account asks once, and starting clean leaves the other account's solves out", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.setTimeout(120000);
  const worker = await localWorker(Number(new URL(baseURL).port) + 2);
  // An algorithm and a word a page closed on, still waiting for their write.
  const wait = (id: string) =>
    page.evaluate((id) => {
      localStorage.setItem(
        `cubehaus.pending-own.trainer.personal.${id}`,
        JSON.stringify({
          set: "f2l",
          caseId: "f2l-0210",
          moves: "y U F U' F'",
          addedAt: 1,
        }),
      );
      localStorage.setItem("cubehaus.pending-know.f2l/f2l-0210", "learning 1");
    }, id);
  const waiting = () =>
    page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("cubehaus.pending"),
      ),
    );
  try {
    const accounts = [
      "first-account@example.invalid",
      "second-account@example.invalid",
    ];
    for (const address of accounts) {
      expect(
        (
          await worker.request("auth/register", {
            email: address,
            key: await clientKeyOf(password, address),
          })
        ).status,
      ).toBe(202);
      expect(
        (
          await worker.request("auth/verify", {
            token: await worker.token("verify"),
            key: await clientKeyOf(password, address),
          })
        ).status,
      ).toBe(200);
    }
    await signIn(page, accounts[0]);
    await timeSolve(page);
    await expect(solves(page)).toHaveCount(1);
    await openAccount(page);
    await expect(page.locator('[data-sync="synced"]')).toHaveCount(1, {
      timeout: 15000,
    });
    // The history stays after a sign-out, and what waits for it too …
    await wait("one");
    await page
      .getByRole("button", { name: "Sign out", exact: true })
      .last()
      .click();
    await page.getByLabel("Email", { exact: true }).fill(accounts[1] ?? "");
    expect(await waiting()).toHaveLength(2);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(
      page.getByText(
        "This browser has solves from another account. What would you like to do with them?",
      ),
    ).toBeVisible({ timeout: 15000 });
    // … until the next person has that history removed: nothing of it comes to theirs.
    expect(await waiting()).toHaveLength(2);
    await page
      .getByRole("button", { name: "Remove from browser", exact: true })
      .click();
    await expect(page.locator('[data-sync="synced"]')).toHaveCount(1, {
      timeout: 15000,
    });
    await page.locator('main [data-action="settings-close"]').click();
    await page.locator('[data-place="timer"]').click();
    await expect(solves(page)).toHaveCount(0);
    expect(await waiting()).toEqual([]);
    // What this account has waiting itself is left alone by its later rounds.
    await wait("two");
    const round = page.waitForResponse(/\/api\/.*pull/);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await round;
    expect(await waiting()).toHaveLength(2);
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage))
        if (key.startsWith("cubehaus.pending")) localStorage.removeItem(key);
    });
    await page.goto("/?algorithms=1&lang=en#/train/f2l/learn/c/f2l-0210");
    await expect(page.locator('[data-action="case-try"]')).toBeVisible({
      timeout: 15000,
    });
    await expect(
      page.locator('[data-action="train-alg"]').first(),
    ).toBeVisible();
    await expect(page.locator('[data-action="train-own-remove"]')).toHaveCount(
      0,
    );
  } finally {
    await worker.close();
  }
});

/** Two people with an account each, who share this browser. */
async function twoAccounts(
  worker: Awaited<ReturnType<typeof localWorker>>,
): Promise<[string, string]> {
  const people: [string, string] = [
    "shared-first@example.invalid",
    "shared-second@example.invalid",
  ];
  for (const address of people) {
    const key = await clientKeyOf(password, address);
    await worker.request("auth/register", { email: address, key });
    const token = await worker.token("verify");
    expect((await worker.request("auth/verify", { token, key })).status).toBe(
      200,
    );
  }
  return people;
}
/** Signs out and in as the next person, whose question about the solves here comes up. */
async function changePerson(page: Page, address: string, asks = true) {
  // On the page as it is: loaded anew it would leave the history to another open tab.
  await page.evaluate(() => {
    location.hash = "#/settings/account";
  });
  await page
    .getByRole("button", { name: "Sign out", exact: true })
    .last()
    .click();
  await page.getByLabel("Email", { exact: true }).fill(address);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  if (!asks) return synced(page);
  await expect(removeButton(page)).toBeVisible({ timeout: 15000 });
}
const removeButton = (page: Page) =>
  page.getByRole("button", { name: "Remove from browser", exact: true });
const idsOn = (page: Page) =>
  solves(page).evaluateAll((lines) =>
    lines.map((line) => line.getAttribute("data-solve-id")),
  );
/** The solves the account signed in holds on the server. */
const held = (page: Page) =>
  page.evaluate(async () => {
    const { id } = JSON.parse(
      localStorage.getItem("cubehaus.account.v1") ?? "{}",
    );
    const answer = await fetch("/api/sync/pull?cursor=0", {
      headers: { "X-Cubehaus-Account": id },
    });
    const { changes } = await new Response(
      answer.body?.pipeThrough(new DecompressionStream("gzip")),
    ).json();
    const ids = changes
      .filter(({ table }: { table: string }) => table === "solve")
      .map(({ key }: { key: string[] }) => key[0]);
    return [...new Set(ids)];
  });
const closeSettings = async (page: Page) => {
  await page.locator('main [data-action="settings-close"]').click();
  await page.locator('[data-place="timer"]').click();
};

test("a solve only one tab holds, timed under one account, never goes up in the next one", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.setTimeout(120000);
  const worker = await localWorker(Number(new URL(baseURL).port) + 2);
  // The device is full: no solve is written, and what waits for its write is refused too.
  await page.context().addInitScript(() => {
    const full = () => localStorage.getItem("test.full") === "1";
    window.Worker = class extends Worker {
      override postMessage(message: unknown, transfer?: unknown) {
        const { id, method, args } = (message ?? {}) as {
          id?: number;
          method?: string;
          args?: unknown;
        };
        if (
          full() &&
          method === "batch" &&
          JSON.stringify(args).includes("INTO solve")
        ) {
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
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("cubehaus.pending.") && full())
        throw new DOMException("full", "QuotaExceededError");
      set.call(this, key, value);
    };
  });
  const full = (is: boolean) =>
    page.evaluate(
      (value) => localStorage.setItem("test.full", value),
      is ? "1" : "0",
    );
  try {
    const [first, second] = await twoAccounts(worker);
    await signIn(page, first);
    await timeSolve(page);
    await expect(solves(page)).toHaveCount(1);
    const tab = await page.context().newPage();
    await tab.goto("/?lang=en");
    await expect(solves(tab)).toHaveCount(1);
    await full(true);
    await timeSolve(tab);
    await expect(solves(tab)).toHaveCount(2);
    const unsaved = tab.locator('[data-part="db-state"][data-kind="unsaved"]');
    await expect(unsaved).toBeVisible();
    const [lost] = await idsOn(tab);
    // The other tab signs out, and the next person signs in and has the solves removed.
    await page.bringToFront();
    await changePerson(page, second);
    await full(false);
    // There is room again, while the solve still waits in the other tab alone.
    await removeButton(page).click();
    await synced(page);
    await closeSettings(page);
    await expect(solves(page)).toHaveCount(0);
    await tab.bringToFront();
    await expect(solves(tab)).toHaveCount(0);
    await timeSolve(tab);
    await expect(solves(tab)).toHaveCount(1);
    const [theirs] = await idsOn(tab);
    expect(theirs).not.toBe(lost);
    await page.bringToFront();
    await expect(solves(page)).toHaveCount(1);
    await expect.poll(() => held(page), { timeout: 20000 }).toEqual([theirs]);
    // The first account signs in again and gets it back.
    await changePerson(page, first);
    await removeButton(page).click();
    await synced(page);
    await closeSettings(page);
    await expect(solves(page)).toHaveCount(2);
    expect(await idsOn(page)).toContain(lost);
    await expect.poll(() => held(page), { timeout: 20000 }).toContain(lost);
    expect(await held(page)).not.toContain(theirs);
  } finally {
    await worker.close();
  }
});

test("what is timed while the question about another account's solves is open stays the new account's", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.setTimeout(150000);
  const worker = await localWorker(Number(new URL(baseURL).port) + 2);
  try {
    const [first, second] = await twoAccounts(worker);
    await signIn(page, first);
    await timeSolve(page);
    await expect(solves(page)).toHaveCount(1);
    const [old] = await idsOn(page);
    // Signed in as the next person, who times before answering, and signs out again.
    await changePerson(page, second);
    await closeSettings(page);
    await timeSolve(page);
    await expect(solves(page)).toHaveCount(2);
    const [early] = await idsOn(page);
    await changePerson(page, first, false);
    await closeSettings(page);
    await expect(solves(page)).toHaveCount(1);
    expect(await held(page)).toEqual([old]);

    // Back once more: the solves here are to go, while the server takes its time …
    await changePerson(page, second);
    const tab = await page.context().newPage();
    await tab.goto("/?lang=en");
    await expect(solves(tab)).toHaveCount(2);
    let answer = () => {};
    const gate = new Promise<void>((done) => {
      answer = done;
    });
    let asked = false;
    await page.route("**/api/auth/account", async (route) => {
      asked = true;
      await gate;
      await route.continue();
    });
    await page.bringToFront();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect.poll(() => asked).toBe(true);
    await removeButton(page).click();
    // … and a solve is finished in the other tab meanwhile.
    await tab.bringToFront();
    await timeSolve(tab);
    await expect(solves(tab)).toHaveCount(3);
    const [late] = await idsOn(tab);
    answer();
    await page.bringToFront();
    await synced(page);
    await closeSettings(page);
    await expect(solves(page)).toHaveCount(2);
    expect(await idsOn(page)).toEqual([late, early]);
    await tab.bringToFront();
    await expect(solves(tab)).toHaveCount(2);
    await expect
      .poll(async () => (await held(page)).sort(), { timeout: 20000 })
      .toEqual([early, late].sort());
  } finally {
    await worker.close();
  }
});

test("what is timed before the question is answered is in Progress and in every open tab", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.setTimeout(150000);
  const worker = await localWorker(Number(new URL(baseURL).port) + 2);
  try {
    const [first, second] = await twoAccounts(worker);
    await signIn(page, first);
    await timeSolve(page);
    await expect(solves(page)).toHaveCount(1);
    await changePerson(page, second);
    await closeSettings(page);
    const tab = await page.context().newPage();
    await tab.goto("/?lang=en");
    await expect(solves(tab)).toHaveCount(1);
    await page.bringToFront();
    for (let n = 2; n <= 7; n++) {
      await timeSolve(page);
      await expect(solves(page)).toHaveCount(n);
    }
    await tab.bringToFront();
    await expect(solves(tab)).toHaveCount(7);
    expect(await idsOn(tab)).toEqual(await idsOn(page));
    for (const each of [tab, page]) {
      await each.bringToFront();
      await each.locator('[data-place="progress"]').click();
      const trend = each.locator('[data-part="progress-trend"]');
      await trend.press("End");
      await expect(
        each.locator('[data-part="progress-readout-solve"]'),
      ).toHaveText(/^Solve 7 /);
    }
    // Kept from the first person's history all the same.
    expect(await held(page)).toEqual([]);
  } finally {
    await worker.close();
  }
});

test("solves timed in another tab during a first sign-in are stored here, and stay when it is cancelled", async ({
  browser,
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.setTimeout(150000);
  const worker = await localWorker(Number(new URL(baseURL).port) + 2);
  try {
    const [first] = await twoAccounts(worker);
    const elsewhere = await browser.newContext({ baseURL });
    await tourSeen(elsewhere);
    const other = await elsewhere.newPage();
    await signIn(other, first);
    await timeSolve(other);
    await expect.poll(() => held(other), { timeout: 20000 }).toHaveLength(1);
    await elsewhere.close();

    await page.goto("/?lang=en");
    await timeSolve(page);
    await expect(solves(page)).toHaveCount(1);
    const tab = await page.context().newPage();
    await tab.goto("/?lang=en");
    await expect(solves(tab)).toHaveCount(1);
    await page.bringToFront();
    await page.evaluate(() => {
      location.hash = "#/settings/account";
    });
    await page.getByLabel("Email", { exact: true }).fill(first);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    const sheet = page.locator('[data-part="source-sheet"]');
    await expect(sheet).toBeVisible({ timeout: 15000 });
    await tab.bringToFront();
    await timeSolve(tab);
    await expect(solves(tab)).toHaveCount(2);
    await timeSolve(tab);
    await expect(solves(tab)).toHaveCount(3);
    const waiting = () =>
      tab.evaluate(
        () =>
          Object.keys(localStorage).filter((key) =>
            key.startsWith("cubehaus.pending."),
          ).length,
      );
    await expect.poll(waiting).toBe(0);
    await page.bringToFront();
    await sheet.locator('[data-action="source-cancel"]').click();
    await expect(sheet).toHaveCount(0);
    await closeSettings(page);
    await expect(solves(page)).toHaveCount(3);
    await page.reload();
    await expect(solves(page)).toHaveCount(3);
    expect(await waiting()).toBe(0);
  } finally {
    await worker.close();
  }
});

test("the account's data downloads as a backup file, and nothing is said while sync works", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.setTimeout(120000);
  const worker = await localWorker(Number(new URL(baseURL).port) + 2);
  try {
    const address = "download@example.invalid";
    expect(
      (
        await worker.request("auth/register", {
          email: address,
          key: await clientKeyOf(password, address),
        })
      ).status,
    ).toBe(202);
    expect(
      (
        await worker.request("auth/verify", {
          token: await worker.token("verify"),
          key: await clientKeyOf(password, address),
        })
      ).status,
    ).toBe(200);
    await page.goto("/");
    await timeSolve(page);
    await expect(solves(page)).toHaveCount(1);
    const id = await solves(page).first().getAttribute("data-solve-id");
    await signIn(page, address);
    await expect(page.locator('[data-part="notice"]')).toContainText(
      "Your account has 1 solve",
    );
    await page.goto("/#/settings/account");
    await synced(page);
    await expect(page.locator('[data-setting="sync-status"]')).toHaveCount(0);
    const saving = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download my data" }).click();
    const file = await saving;
    expect(file.suggestedFilename()).toMatch(
      /^cubehaus-account-\d{4}-\d{2}-\d{2}-\d{4}\.json$/,
    );
    const path = await file.path();
    const data = JSON.parse(await readFile(path, "utf8"));
    expect(data).toMatchObject({ format: "cubehaus", version: 1 });
    expect(data.account.email).toBe(address);
    expect(data.tables.solve.map((solve: { id: string }) => solve.id)).toEqual([
      id,
    ]);
    await page.context().setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.locator('[data-setting="sync-status"]')).toHaveText(
      "Offline. Syncs when back online",
    );
    await page.context().setOffline(false);
  } finally {
    await worker.close();
  }
});

test("a reset link sets a new password in the browser, and deleting the account asks for it", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.setTimeout(120000);
  const worker = await localWorker(Number(new URL(baseURL).port) + 2);
  try {
    const address = "reset-delete@example.invalid";
    const replacement = "a-replacement-password";
    const key = await clientKeyOf(password, address);
    expect(
      (await worker.request("auth/register", { email: address, key })).status,
    ).toBe(202);
    expect(
      (
        await worker.request("auth/verify", {
          token: await worker.token("verify"),
          key,
        })
      ).status,
    ).toBe(200);
    expect(
      (await worker.request("auth/forgot", { email: address })).status,
    ).toBe(202);
    // The page learns the address from the link and derives the new key from it.
    await page.goto(`/#/settings/account/reset/${await worker.token("reset")}`);
    await page.getByLabel("New password", { exact: true }).fill(replacement);
    await page.getByRole("button", { name: "Set a new password" }).click();
    await expect(page.getByRole("heading")).toHaveText("Password changed");
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(
      address,
    );
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    // A wrong password gets the answer a new address gets: nobody learns which it was.
    await expect(page.getByRole("status")).toHaveText(
      `If ${address} is new here, we sent it a link to create your account. If you already have one, enter the password again.`,
    );
    await page.getByLabel("Password", { exact: true }).fill(replacement);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await synced(page);
    await page.getByRole("button", { name: "Delete account" }).click();
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page
      .locator("form")
      .getByRole("button", { name: "Delete account" })
      .click();
    await expect(page.getByRole("alert")).toHaveText(
      "Check your email and password",
    );
    expect(worker.query("SELECT count(*) AS n FROM account")).toEqual([
      { n: 1 },
    ]);
    await page.getByLabel("Password", { exact: true }).fill(replacement);
    await page
      .locator("form")
      .getByRole("button", { name: "Delete account" })
      .click();
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
    expect(worker.query("SELECT count(*) AS n FROM account")).toEqual([
      { n: 0 },
    ]);
  } finally {
    await worker.close();
  }
});

test("a provider sign-in asks before linking to the account with its email, links after the password, and signs in after", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.setTimeout(120000);
  const apple = appleTestKey();
  const fake = await fakeProvider({
    publicKey: apple.publicKey,
    teamId: "TEAM123456",
    keyId: "KEY1234567",
  });
  const worker = await localWorker(Number(new URL(baseURL).port) + 2, true, {
    OAUTH_TEST_BASE: fake.origin,
    // The browser sees the preview's origin; /api sits behind its proxy.
    SITE_ORIGIN: new URL(baseURL).origin,
    GOOGLE_CLIENT_ID: "google-id",
    GOOGLE_CLIENT_SECRET: "google-secret",
  });
  try {
    const address = "provider-link@example.invalid";
    expect(
      (
        await worker.request("auth/register", {
          email: address,
          key: await clientKeyOf(password, address),
        })
      ).status,
    ).toBe(202);
    expect(
      (
        await worker.request("auth/verify", {
          token: await worker.token("verify"),
          key: await clientKeyOf(password, address),
        })
      ).status,
    ).toBe(200);
    fake.as("google", {
      sub: "e2e-1",
      email: address,
      email_verified: true,
      hd: "example.invalid",
    });
    await page.goto("/#/settings/account");
    await page.locator('[data-provider="google"]').click();
    await expect(
      page.getByText(
        `${address} already has an account. Sign in to it to add Google.`,
      ),
    ).toBeVisible({ timeout: 15000 });
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(
      address,
    );
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    const google = page.locator('[data-method="google"]');
    await expect(google).toContainText(address, { timeout: 15000 });
    await expect(
      google.getByRole("button", { name: "Unlink Google" }),
    ).toBeVisible();
    await synced(page);

    await page
      .getByRole("button", { name: "Sign out", exact: true })
      .last()
      .click();
    await page.locator('[data-provider="google"]').click();
    await synced(page);
    await expect(page.locator('[data-method="email"]')).toContainText(
      "Email and password",
    );
    await expect(page).toHaveURL(/#\/settings\/account$/);
  } finally {
    await worker.close();
    await fake.close();
  }
});

// The local Worker sits on one port for the preview: this test shares the file, so it
// never runs beside the others.
const passkeyPassword = "passkey-test-password";
const passkeyEmail = "browser-passkey@example.invalid";

test("adds a passkey to a signed-in account and signs in with it", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.setTimeout(120000);
  const port = Number(new URL(baseURL).port);
  // A passkey needs a domain: the page opens on localhost, the preview's own address.
  const origin = `http://localhost:${port}`;
  const worker = await localWorker(port + 2, true, { WEBAUTHN_ORIGIN: origin });
  try {
    expect(
      (
        await worker.request("auth/register", {
          email: passkeyEmail,
          key: await clientKeyOf(passkeyPassword, passkeyEmail),
        })
      ).status,
    ).toBe(202);
    expect(
      (
        await worker.request("auth/verify", {
          token: await worker.token("verify"),
          key: await clientKeyOf(passkeyPassword, passkeyEmail),
        })
      ).status,
    ).toBe(200);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });

    await page.goto(`${origin}/#/settings/account`);
    await page.getByLabel("Email", { exact: true }).fill(passkeyEmail);
    await page.getByLabel("Password", { exact: true }).fill(passkeyPassword);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.locator('[data-sync="synced"]')).toHaveCount(1, {
      timeout: 15000,
    });
    await page.getByRole("button", { name: "Add Passkey" }).click();
    await expect(page.locator('li[data-method="passkey"]')).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "Remove Passkey" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page.locator('[data-part="account-providers"]')).toBeVisible();
    await page.locator('[data-provider="passkey"]').click();
    await expect(page.locator('[data-sync="synced"]')).toHaveCount(1, {
      timeout: 15000,
    });
    await expect(
      page.locator('[data-part="account-value"]').first(),
    ).toHaveText(passkeyEmail);
  } finally {
    await worker.close();
  }
});

test("a sign-in where both sides hold solves asks which devices to keep, and the choice can be undone later", async ({
  browser,
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.setTimeout(150000);
  const worker = await localWorker(Number(new URL(baseURL).port) + 2);
  const address = "choice@example.invalid";
  try {
    expect(
      (
        await worker.request("auth/register", {
          email: address,
          key: await clientKeyOf(password, address),
        })
      ).status,
    ).toBe(202);
    expect(
      (
        await worker.request("auth/verify", {
          token: await worker.token("verify"),
          key: await clientKeyOf(password, address),
        })
      ).status,
    ).toBe(200);
    // The first browser brings one solve into an empty account: nothing to choose.
    await page.goto("/");
    await timeSolve(page);
    await expect(solves(page)).toHaveCount(1);
    await signIn(page, address);
    await expect(page.locator('[data-part="source-sheet"]')).toHaveCount(0);

    const second = await browser.newContext({ baseURL });
    // A device after its first run: the tour would cover the timer.
    await tourSeen(second);
    try {
      const other = await second.newPage();
      await other.goto("/");
      await timeSolve(other);
      await expect(solves(other)).toHaveCount(1);
      await timeSolve(other);
      await expect(solves(other)).toHaveCount(2);
      const sheet = other.locator('[data-part="source-sheet"]');
      const rows = sheet.locator('[data-part="source-row"]');
      const outcome = sheet.locator('[data-part="source-live"]');
      async function signInHere() {
        await other.goto("/#/settings/account");
        await other.getByLabel("Email", { exact: true }).fill(address);
        await other.getByLabel("Password", { exact: true }).fill(password);
        await other
          .getByRole("button", { name: "Continue", exact: true })
          .click();
        await expect(sheet).toBeVisible({ timeout: 15000 });
      }
      await signInHere();
      await expect(sheet.getByRole("heading")).toHaveText(
        "Which solves to keep?",
      );
      await expect(rows).toHaveCount(2);
      // The row names the machine the test runs on: "This Mac", or "This computer" where
      // the browser's platform has no name of its own in the sheet.
      await expect(rows.nth(0)).toContainText(/This (Mac|computer)/);
      await expect(rows.nth(0)).toContainText("2");
      await expect(rows.nth(1)).toContainText("1");
      await expect(outcome).toHaveText("3 solves");
      // Escape cancels: signed out again, the solves here as they were.
      await other.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
      await expect(
        other.getByRole("button", { name: "Continue", exact: true }),
      ).toBeVisible();
      await other.goto("/");
      await expect(solves(other)).toHaveCount(2);

      await signInHere();
      // Space unticks the first browser's line; the outcome says where its solve goes.
      await rows.nth(1).locator("input").focus();
      await other.keyboard.press("Space");
      await expect(rows.nth(1).locator("input")).not.toBeChecked();
      await expect(outcome).toHaveText(
        "2 solves. 1 goes to the trash for 30 days",
      );
      await expect(sheet.locator('[data-action="source-confirm"]')).toHaveText(
        "Keep",
      );
      await other.keyboard.press("Enter");
      await expect(sheet).toHaveCount(0);
      await expect(other.locator('[data-sync="synced"]')).toHaveCount(1, {
        timeout: 15000,
      });

      // The first browser sees its solve go to the trash through sync.
      const choice = page.locator('[data-part="source-sheet"]');
      await expect
        .poll(
          async () => {
            await page.goto("/#/settings/account");
            await synced(page);
            await page.locator('[data-action="devices-and-solves"]').click();
            await expect(choice).toBeVisible();
            const text = await choice
              .locator('[data-part="source-row"]')
              .first()
              .textContent();
            await choice.locator('[data-action="source-cancel"]').click();
            await expect(choice).toHaveCount(0);
            return text;
          },
          { timeout: 30000, intervals: [1000, 2000] },
        )
        .toContain("1 in the trash");

      // Later, the second browser brings it back from the trash.
      await other.goto("/#/settings/account");
      await synced(other);
      await other.locator('[data-action="devices-and-solves"]').click();
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(1)).toContainText("1 in the trash");
      await rows.nth(1).click();
      await expect(outcome).toHaveText("3 solves. 1 comes back from the trash");
      await sheet.locator('[data-action="source-confirm"]').click();
      await expect(sheet).toHaveCount(0);
      await other.locator('[data-action="devices-and-solves"]').click();
      await expect(rows.nth(1).locator("input")).toBeChecked();
      await expect(outcome).toHaveText("3 solves");
    } finally {
      await second.close();
    }
  } finally {
    await worker.close();
  }
});

test("a Mac and a PC signed in with one Google account share one 3×3, every session, and both names", async ({
  browser,
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.setTimeout(150000);
  const apple = appleTestKey();
  const fake = await fakeProvider({
    publicKey: apple.publicKey,
    teamId: "TEAM123456",
    keyId: "KEY1234567",
  });
  const worker = await localWorker(Number(new URL(baseURL).port) + 2, true, {
    OAUTH_TEST_BASE: fake.origin,
    SITE_ORIGIN: new URL(baseURL).origin,
    GOOGLE_CLIENT_ID: "google-id",
    GOOGLE_CLIENT_SECRET: "google-secret",
  });
  const devices = (target: Page) =>
    target.locator(
      '[data-group="account-devices"] > ul[data-look="group"] > li',
    );
  async function google(target: Page) {
    await target.goto("/#/settings/account");
    await target.locator('[data-provider="google"]').click();
  }
  try {
    fake.as("google", {
      sub: "owner",
      email: "owner@example.invalid",
      email_verified: true,
    });
    // The Mac: two solves in the starter 3×3, and three sessions from a file.
    await page.goto("/");
    await timeSolve(page);
    await expect(solves(page)).toHaveCount(1);
    await timeSolve(page);
    await expect(solves(page)).toHaveCount(2);
    await page.goto("/#/settings/data");
    const input = page.locator('[data-action="import-file"] input');
    await expect(input).toBeEnabled();
    await chooseDataFile(page, {
      name: "cstimer.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(JSON.stringify(cstimer)),
    });
    await expect(
      page.locator('[data-part="data-result"][data-from="import"]'),
    ).toHaveText(/^Added 7 solves/);
    await google(page);
    await synced(page);
    // A name an older client gave corrects itself on the next request.
    await page.evaluate(async () => {
      const account = await (await fetch("/api/auth/account")).json();
      const own = account.devices.find(
        (device: { current: boolean }) => device.current,
      );
      await fetch("/api/auth/rename", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // As the app names a device itself, so not a name its owner typed.
        body: JSON.stringify({ id: own.id, name: "PC", auto: true }),
      });
    });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    // The first device is the machine the test runs on.
    await expect(devices(page)).toHaveText([
      /^(Mac|Linux) · ChromeThis deviceRename$/,
      "Devices and solves",
    ]);

    // Set once on this page: still there at the end, so nothing reloaded it.
    await page.evaluate(() => {
      (window as unknown as { kept?: number }).kept = 1;
    });
    const second = await browser.newContext({
      baseURL,
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    });
    // A device after its first run: the tour would cover the timer.
    await tourSeen(second);
    try {
      const other = await second.newPage();
      await other.goto("/");
      await timeSolve(other);
      await expect(solves(other)).toHaveCount(1);
      await timeSolve(other);
      await expect(solves(other)).toHaveCount(2);
      await google(other);
      const sheet = other.locator('[data-part="source-sheet"]');
      await expect(sheet).toBeVisible({ timeout: 15000 });
      await expect(
        sheet.locator('[data-part="source-row"]').first(),
      ).toContainText("This PC");
      await sheet.locator('[data-action="source-confirm"]').click();
      await synced(other);
      // The choice was made on the sheet: no line repeats it. This device comes first.
      await expect(devices(other)).toContainText([
        "Windows PC · ChromeThis device",
        /^(Mac|Linux) · Chrome/,
      ]);
      // No reload: one 3×3 holding both devices' solves, and the Mac's other sessions.
      await other.goto("/#/");
      await expect(sessionButton(other)).toHaveText("3×3");
      await expect(solves(other)).toHaveCount(4);
      expect(await sessionNames(other)).toEqual([
        "3×3",
        "Practice",
        "OH practice",
        "Two",
      ]);

      // The Mac, also without a reload: the PC's solves in its 3×3, both devices named.
      await page.goto("/#/");
      await expect
        .poll(
          async () => {
            await page.evaluate(() => window.dispatchEvent(new Event("focus")));
            return solves(page).count();
          },
          { timeout: 20000, intervals: [500, 1000, 2000] },
        )
        .toBe(4);
      expect(await sessionNames(page)).toEqual([
        "3×3",
        "Practice",
        "OH practice",
        "Two",
      ]);
      expect(
        await page.evaluate(
          () => (window as unknown as { kept?: number }).kept,
        ),
      ).toBe(1);
      await page.goto("/#/settings/account");
      await expect(devices(page)).toContainText([
        /^(Mac|Linux) · ChromeThis device/,
        "Windows PC · Chrome",
      ]);
    } finally {
      await second.close();
    }
  } finally {
    await worker.close();
    await fake.close();
  }
});

test("offline, the sign-in form's fields and links are disabled with its buttons", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  const worker = await localWorker(Number(new URL(baseURL).port) + 2);
  try {
    await page.goto("/#/settings/account");
    const email = page.getByLabel("Email", { exact: true });
    const forgot = page.getByRole("button", { name: "Forgot password?" });
    await expect(email).toBeEnabled();
    await expect(forgot).toBeEnabled();
    await page.context().setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.locator('[data-part="account-submit"]')).toBeDisabled();
    await expect(email).toBeDisabled();
    await expect(page.getByLabel("Password", { exact: true })).toBeDisabled();
    await expect(forgot).toBeDisabled();
    await page.context().setOffline(false);
  } finally {
    await worker.close();
  }
});
