import { expect, test } from "./fixtures";
import { keyboardSolve } from "./helpers";

const oldSolves = Array.from({ length: 100 }, (_, i) => ({
  id: `old-${i}`,
  session_id: "earlier",
  event: "333",
  time_ms: 12345 + i,
  plus2: i % 2,
  dnf: 0,
  scramble: "R U R'",
  started_at: 5000 + i,
  inspection_ms: null,
  comment: null,
  input: "keyboard",
  import_source: null,
  import_hash: null,
  moves: null,
  solution: null,
  cubes_solved: null,
  cubes_attempted: null,
  updated_at: 5000 + i,
  deleted_at: null,
}));

const original = JSON.stringify({
  format: "cubehaus",
  version: 1,
  schema: 3,
  exportedAt: 10000,
  tables: {
    session: [
      {
        id: "earlier",
        name: "Earlier",
        event: "333",
        order_key: "a0",
        folder_id: null,
        archived: 0,
        created_at: 0,
        updated_at: 0,
        deleted_at: null,
      },
    ],
    solve: oldSolves,
  },
});

test("iOS restores 100 protected solves alongside a new solve exactly once", async ({
  page,
}) => {
  // Only the Documents bridge is simulated. SQLite, the exporter and the
  // Settings preview and restore flow all run in the app.
  await page.addInitScript((initial) => {
    const file = "cubehaus-recovery-1.json";
    const methods = [
      "copyInfo",
      "keepProtectedCopy",
      "copySettled",
      "share",
    ].map((name) => ({ name, rtype: "promise" }));
    Object.assign(window, {
      CapacitorCustomPlatform: { name: "ios", plugins: {} },
      Capacitor: {
        isNativePlatform: () => true,
        PluginHeaders: [{ name: "Cubehaus", methods }],
        async nativePromise(
          plugin: string,
          method: string,
          args: { text: string; recoveryFile?: string; base64?: boolean },
        ) {
          if (plugin !== "Cubehaus") throw new Error(plugin);
          const live = sessionStorage.getItem("live") ?? initial;
          const previous = sessionStorage.getItem(file);
          if (method === "copyInfo") {
            if (args.recoveryFile) {
              if (args.recoveryFile !== file || !previous)
                throw new Error("Missing file");
              return { text: previous };
            }
            const data = JSON.parse(live);
            return {
              solves: data.tables.solve.length,
              exportedAt: data.exportedAt,
              recovery: previous ? [file] : [],
            };
          }
          if (method === "keepProtectedCopy") {
            if (!previous) sessionStorage.setItem(file, live);
            sessionStorage.setItem("live", args.text);
          }
          if (method === "copySettled")
            sessionStorage.setItem("settled", "yes");
          if (method === "share") {
            sessionStorage.setItem(
              "shared",
              args.base64 ? atob(args.text) : args.text,
            );
            return { completed: true };
          }
        },
      },
    });
  }, original);
  await page.goto("/");
  await expect(page.locator('[data-part="db-state"]')).toContainText(
    "A backup of your solves is on this device",
  );
  await keyboardSolve(page);
  const local = page.locator('[data-part="solves"] [data-solve-id]');
  await expect(local).toHaveCount(1);
  const id = await local.getAttribute("data-solve-id");
  expect(id).toBeTruthy();
  await page.evaluate(() => {
    // Said at the start too, that a copy is kept here: what counts is the one on leaving.
    sessionStorage.removeItem("settled");
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("settled")))
    .toBe("yes");
  const live = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem("live") ?? "null"),
  );
  expect(live.tables.solve).toMatchObject([{ id }]);
  await page.reload();
  await page.goto("/#/settings/data");
  const open = page
    .locator('[data-part="backup-stamp"]')
    .getByRole("button", { name: "Preview" });
  const confirm = page.locator('[data-action="import-confirm"]');
  const cancel = page.locator('[data-action="import-cancel"]');
  await expect(open).toBeVisible();
  // A row's plate is drawn 36 px tall and takes a finger over 44 (DESIGN.md, *A row's
  // action*): the points 3 px above and below it are the button's too.
  expect(
    await open.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const x = box.x + box.width / 2;
      return [box.top - 3, box.bottom + 3].every((y) =>
        element.contains(document.elementFromPoint(x, y)),
      );
    }),
  ).toBe(true);
  await open.click();
  await expect(confirm).toHaveText("Import 100 solves");
  await cancel.click();
  // Make Documents win the race on reload. Hold only the SQLite open request,
  // then let the real worker finish the preview and restore.
  await page.addInitScript(() => {
    if (sessionStorage.getItem("held-open")) return;
    sessionStorage.setItem("held-open", "yes");
    const resume = new Promise<void>((resolve) =>
      window.addEventListener("resume-db-open", () => resolve(), {
        once: true,
      }),
    );
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (
      this: Worker,
      ...args: Parameters<Worker["postMessage"]>
    ) {
      if (args[0]?.method !== "open") return send.apply(this, args);
      Worker.prototype.postMessage = send;
      void resume.then(() => send.apply(this, args));
    } as Worker["postMessage"];
  });
  await page.reload();
  await expect(open).toBeVisible();
  await expect(open).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new Event("resume-db-open")));
  await expect(open).toBeEnabled();
  await open.click();
  await expect(confirm).toHaveText("Import 100 solves");
  await confirm.click();
  await expect(page.locator('[data-part="data-result"]')).toHaveText(
    "Restored. Added 100 solves in 1 new session.",
  );
  await page.reload();
  await open.click();
  await expect(page.locator('[data-part="import-here"]')).toHaveText(
    "All 100 solves are already here.",
  );
  await expect(confirm).toHaveCount(0);
  await cancel.click();
  await page.locator('[data-action="backup-save"]').click();
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("shared")))
    .toBeTruthy();
  const ids = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem("shared") ?? "null").tables.solve.map(
      (row: { id: string }) => row.id,
    ),
  );
  expect(ids.sort()).toEqual([...oldSolves.map((row) => row.id), id].sort());
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem("cubehaus-recovery-1.json"),
    ),
  ).toBe(original);
});
