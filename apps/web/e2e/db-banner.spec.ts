import { readFile } from "node:fs/promises";
import { expect, test } from "./fixtures";
import { keyboardSolve } from "./helpers";

test("the failure banner restores the newest desktop backup", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        async invoke(command: string, args?: { id: string }) {
          if (command === "db_open") throw new Error("File is damaged");
          if (command === "list_backups")
            return [{ id: "latest" }, { id: "older" }];
          if (command === "restore_backup") {
            sessionStorage.setItem("restored", args?.id ?? "");
            return;
          }
          throw new Error(command);
        },
      },
    });
  });
  await page.goto("/");
  const banner = page.locator('[data-part="db-state"][data-kind="failed"]');
  await Promise.all([
    page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame()),
    banner.getByRole("button", { name: "Restore the latest backup" }).click(),
  ]);
  await page.waitForLoadState("domcontentloaded");
  expect(await page.evaluate(() => sessionStorage.getItem("restored"))).toBe(
    "latest",
  );
});

test("a restore under way says so, and a failed one keeps the keyboard on its button", async ({
  page,
}) => {
  await page.addInitScript(() => {
    let release: (() => void) | null = null;
    Object.assign(window, {
      restoreAsked: () => release !== null,
      releaseRestore: () => release?.(),
      __TAURI_INTERNALS__: {
        async invoke(command: string) {
          if (command === "db_open") throw new Error("File is damaged");
          if (command === "list_backups") return [{ id: "latest" }];
          if (command === "restore_backup")
            return new Promise((_, reject) => {
              release = () => reject(new Error("disk full"));
            });
          throw new Error(command);
        },
      },
    });
  });
  await page.goto("/");
  const banner = page.locator('[data-part="db-state"][data-kind="failed"]');
  const restore = banner.getByRole("button", {
    name: "Restore the latest backup",
  });
  await restore.focus();
  await page.keyboard.press("Enter");
  await expect(banner.getByRole("alert")).toHaveText("Restoring…");
  await expect(restore).toHaveAttribute("aria-disabled", "true");
  await expect(restore).toBeFocused();
  // "Restoring…" shows before the restore itself is asked for: fail it only once it is.
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as { restoreAsked: () => boolean }).restoreAsked(),
      ),
    )
    .toBe(true);
  await page.evaluate(() =>
    (window as unknown as { releaseRestore: () => void }).releaseRestore(),
  );
  await expect(banner.getByRole("alert")).toHaveText(
    "The backup could not be restored.",
  );
  await expect(restore).not.toHaveAttribute("aria-disabled");
  await expect(restore).toBeFocused();
});

test("the desktop banner explains a newer backup", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        async invoke(command: string, args?: { id: string }) {
          if (command === "db_open") throw new Error("File is damaged");
          if (command === "list_backups") return [{ id: "latest" }];
          if (command === "restore_backup" && args?.id === "latest")
            throw "newer_backup_schema";
          throw new Error(command);
        },
      },
    });
  });
  await page.goto("/");
  const banner = page.locator('[data-part="db-state"][data-kind="failed"]');
  const restore = banner.locator('[data-action="restore-latest-backup"]');
  await restore.click();
  await expect(banner.getByRole("alert")).toHaveText(
    "Update cubehaus to restore this backup.",
  );
  await expect(restore).toBeEnabled();
});

test("a newer database offers an update message and no recovery actions", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        async invoke(command: string) {
          if (command === "db_open") return "synthetic.sqlite3";
          if (command === "db_all") return [{ user_version: 999 }];
          throw new Error(command);
        },
      },
    });
  });
  await page.goto("/");
  const banner = page.locator('[data-part="db-state"][data-kind="failed"]');
  await expect(banner).toHaveText("Update cubehaus to open your history.");
  await expect(banner.getByRole("button")).toHaveCount(0);
});

test("a damaged web database rejects a newer backup, then restores the chosen file", async ({
  page,
}) => {
  const banner = page.locator('[data-part="db-state"]');
  await page.goto("/");
  await expect(banner).toHaveCount(0, { timeout: 15_000 });
  await page.route("**/__db-test", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto("/__db-test");
  await page.evaluate(async () => {
    const code = `
      onmessage = async () => {
        try {
          await navigator.locks.request("cubehaus-db", async () => {
            const root = await navigator.storage.getDirectory();
            const pool = await root.getDirectoryHandle(".opfs-sahpool");
            const opaque = await pool.getDirectoryHandle(".opaque");
            for await (const entry of opaque.values()) {
              const file = await entry.getFile();
              const bytes = new Uint8Array(await file.arrayBuffer());
              const magic = new TextEncoder().encode("SQLite format 3");
              const offset = bytes.findIndex((byte, at) =>
                byte === magic[0] && magic.every((part, i) => bytes[at + i] === part)
              );
              if (offset < 0) continue;
              const handle = await entry.createSyncAccessHandle();
              try {
                handle.write(new Uint8Array(magic.length), { at: offset });
                handle.flush();
              } finally {
                handle.close();
              }
              return;
            }
            throw new Error("No SQLite file was found");
          });
          postMessage({ ok: true });
        } catch (error) {
          postMessage({ error: String(error) });
        }
      };
    `;
    const url = URL.createObjectURL(
      new Blob([code], { type: "text/javascript" }),
    );
    const worker = new Worker(url);
    try {
      await new Promise<void>((resolve, reject) => {
        worker.onmessage = ({ data }) =>
          data.ok ? resolve() : reject(new Error(data.error));
        worker.onerror = reject;
        worker.postMessage(null);
      });
    } finally {
      worker.terminate();
      URL.revokeObjectURL(url);
    }
  });
  await page.goto("/");
  await expect(banner).toHaveAttribute("data-kind", "failed");
  const saved = page.waitForEvent("download");
  await banner.getByRole("button", { name: "Save what can be read" }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toMatch(
    /cubehaus-recovered-.*\.sqlite3$/,
  );
  expect(
    (await readFile((await download.path()) as string)).length,
  ).toBeGreaterThan(4096);

  const picker = banner.locator('input[type="file"]');
  const backup = {
    format: "cubehaus",
    version: 1,
    exportedAt: 0,
    tables: {
      session: [
        {
          id: "synthetic",
          name: "Synthetic recovery",
          event: "333",
          order_key: "a0",
          folder_id: null,
          archived: 0,
          created_at: 0,
          updated_at: 0,
          deleted_at: null,
        },
      ],
    },
  };
  const choose = (schema: number) =>
    picker.setInputFiles({
      name: "synthetic.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ ...backup, schema })),
    });
  await choose(999);
  await expect(banner.getByRole("alert")).toHaveText(
    "Update cubehaus to restore this backup.",
  );
  await page.reload();
  await expect(banner).toHaveAttribute("data-kind", "failed");
  await choose(3);
  await expect(banner).toHaveCount(0, { timeout: 15_000 });
  await page.reload();
  await expect(banner).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator('[data-action="session-switch"]')).toHaveText(
    "Synthetic recovery",
  );
});

test("an integrity failure can save the tables still readable on desktop", async ({
  page,
}) => {
  await page.addInitScript(() => {
    type DownloadEvent = {
      event: string;
      id: number;
      payload: { url: string; success: boolean };
    };
    const callbacks = new Map<number, (event: DownloadEvent) => void>();
    let nextCallback = 0;
    let downloadListener: number | undefined;
    Object.assign(window, {
      finishDesktopDownload(url: string) {
        if (downloadListener === undefined)
          throw new Error("No desktop download listener");
        callbacks.get(downloadListener)?.({
          event: "download-finished",
          id: downloadListener,
          payload: { url, success: true },
        });
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: {
        unregisterListener(_event: string, id: number) {
          callbacks.delete(id);
        },
      },
      __TAURI_INTERNALS__: {
        transformCallback(callback: (event: DownloadEvent) => void) {
          callbacks.set(++nextCallback, callback);
          return nextCallback;
        },
        async invoke(
          command: string,
          args?: {
            sql?: string;
            event?: string;
            handler?: number;
            target?: { kind: string; label: string };
          },
        ) {
          if (
            command === "plugin:event|listen" &&
            args?.event === "download-finished" &&
            args.target?.kind === "AnyLabel" &&
            args.target.label === "main"
          ) {
            downloadListener = args.handler;
            return downloadListener;
          }
          if (command === "plugin:event|unlisten") {
            downloadListener = undefined;
            return;
          }
          if (command === "db_open") return "synthetic.sqlite3";
          if (command === "list_backups") return [];
          if (command === "db_all") {
            if (args?.sql === "PRAGMA user_version")
              return [{ user_version: 3 }];
            if (args?.sql?.includes("pragma_page_count"))
              return [{ bytes: 4096 }];
            if (args?.sql === "PRAGMA quick_check(1)")
              return [{ quick_check: "bad page" }];
            if (args?.sql?.includes("FROM setting"))
              return [{ key: "theme", value: '"dark"', updated_at: 0 }];
            if (args?.sql?.includes("FROM solve")) throw new Error("bad page");
            return [];
          }
          throw new Error(command);
        },
      },
    });
  });
  await page.goto("/");
  const banner = page.locator('[data-part="db-state"][data-kind="failed"]');
  await expect(
    banner.getByRole("button", { name: "Restore the latest backup" }),
  ).toHaveCount(0);
  const saved = page.waitForEvent("download");
  await banner.getByRole("button", { name: "Save what can be read" }).click();
  const download = await saved;
  const file = JSON.parse(
    await readFile((await download.path()) as string, "utf8"),
  );
  await page.evaluate((url) => {
    const desktop = window as unknown as {
      finishDesktopDownload(url: string): void;
    };
    desktop.finishDesktopDownload(url);
  }, download.url());
  // The solves did not read: it does not say that all is saved.
  await expect(banner.getByRole("alert")).toHaveText(
    "Part of the history could not be read. Keep the whole file too.",
  );
  expect(file).toMatchObject({
    format: "cubehaus",
    schema: 3,
    tables: { solve: [], setting: [{ key: "theme", updated_at: 0 }] },
  });
});

test("temporary storage offers a usable copy without leaving the timer", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.storage, "getDirectory", {
      value: undefined,
    });
  });
  await page.goto("/");
  const line = page.locator('[data-part="db-state"][data-kind="memory"]');
  await expect(line).toContainText("Reloading or closing");
  await keyboardSolve(page);
  const pending = page.waitForEvent("download");
  await line.getByRole("button", { name: "Save backup" }).click();
  const file = await pending;
  const backup = JSON.parse(
    await readFile((await file.path()) as string, "utf8"),
  );
  expect(backup.tables.solve).toHaveLength(1);
  await expect(line).toBeVisible();
});

test("the computer app's About says that it has ended, and the website's does not", async ({
  page,
  context,
}) => {
  const row = page.locator('[data-setting="desktop-end"]');
  await page.goto("/#/settings/data/about");
  await expect(page.locator('[data-setting="version"]')).toBeVisible();
  await expect(row).toHaveCount(0);

  // The window's bridge alone, its history closed: the words do not wait for it.
  const desktop = await context.newPage();
  await desktop.addInitScript(() => {
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        async invoke(command: string) {
          if (command === "list_backups") return [];
          throw new Error(command);
        },
      },
    });
  });
  await desktop.goto("/#/settings/data/about");
  const said = desktop.locator('[data-setting="desktop-end"]');
  await expect(said).toContainText("The computer app is no longer updated.");
  await expect(said.getByRole("button", { name: "Save backup" })).toBeVisible();
  await expect(
    said.getByRole("link", { name: "Open cubehaus.app" }),
  ).toHaveAttribute("href", "https://cubehaus.app/#/settings/data");
});

test("a history of which only a part reads says so, and the whole file can be kept too", async ({
  page,
}) => {
  await page.goto("/?state=db-failed-partly&lang=en");
  const banner = page.locator('[data-part="db-state"][data-kind="failed"]');
  const save = banner.locator('[data-action="save-readable"]');
  const first = page.waitForEvent("download");
  await save.click();
  expect((await first).suggestedFilename()).toMatch(/\.json$/);
  await expect(banner.getByRole("alert")).toHaveText(
    "Part of the history could not be read. Keep the whole file too.",
  );
  await expect(save).toHaveText("Save the whole file");
  const second = page.waitForEvent("download");
  await save.click();
  const file = await second;
  expect(file.suggestedFilename()).toMatch(/\.sqlite3$/);
  expect(await readFile(await file.path(), "utf8")).toBe("the file as it is");
});
