import { ANALYSER_VERSION, BASE_STAMP } from "@cubehaus/coach/version";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

function records(page: Page, update?: "age" | "rebase" | "remove" | "mark") {
  return page.evaluate(async (action) => {
    if (
      !(await indexedDB.databases()).some((db) => db.name === "cubehaus-coach")
    )
      return [];
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("cubehaus-coach");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    if (!db.objectStoreNames.contains("records")) {
      db.close();
      return [];
    }
    const tx = db.transaction("records", "readwrite");
    const store = tx.objectStore("records");
    const read = store.getAll();
    read.onsuccess = () => {
      for (const row of read.result) {
        if (action === "age") store.put({ ...row, version: 0 });
        if (action === "rebase") store.put({ ...row, base: "older" });
        if (action === "mark") store.put({ ...row, mark: true });
        if (action === "remove") store.delete(row.solveId);
      }
    };
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return read.result;
  }, update);
}

test("reuses a local record, rebuilds stale or missing records and removes it with the solve", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const open = async () => {
    await page.goto("/?state=recon&lang=en&theme=dark&now=2026-11-22T12:00");
    await expect(page.locator('[data-part="solve-advice"]')).toHaveAttribute(
      "data-state",
      "review",
    );
  };
  await open();
  await expect.poll(async () => (await records(page)).length).toBe(1);
  const [row] = await records(page, "mark");
  expect(row).toMatchObject({
    version: ANALYSER_VERSION,
    base: BASE_STAMP,
    input: { source: "reconstruction" },
  });
  expect(
    row.steps.some((step: { caseId?: string }) =>
      step.caseId?.startsWith("pll-"),
    ),
  ).toBe(true);
  await open();
  expect((await records(page, "age"))[0]?.mark).toBe(true);
  await open();
  // The write follows the answer, so the window can show before the row is there.
  await expect
    .poll(async () => (await records(page))[0]?.version)
    .toBe(ANALYSER_VERSION);
  await records(page, "rebase");
  await open();
  await expect
    .poll(async () => (await records(page))[0]?.base)
    .toBe(BASE_STAMP);
  await records(page, "remove");
  await open();
  await expect.poll(async () => (await records(page)).length).toBe(1);
  expect((await records(page))[0]?.solveId).toBe(row.solveId);
  await page.locator('[data-action="solve-more"]').click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect.poll(() => records(page)).toEqual([]);
});

test("practice keeps turn timestamps locally for the lifetime of the solve", async ({
  page,
}) => {
  await page.goto("/#/rooms/practice");
  const trace = {
    scramble: "L' B' D' F' U' R' L' B' D' F' U' R'",
    moves: "R U F D B L R U F D B L".split(" "),
    ms: 1100,
    offsets: Array.from({ length: 12 }, (_, i) => i * 100),
  };
  await page
    .locator('[data-part="cube-way"] input[type="file"]')
    .setInputFiles({
      name: "practice.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({ format: "cubehaus-turns-v1", solves: [trace] }),
      ),
    });
  await expect
    .poll(async () => (await records(page))[0]?.input)
    .toMatchObject({ source: "smart-cube", timestamps: trace.offsets });
  await page.evaluate(() => {
    location.hash = "#/";
  });
  await expect.poll(() => records(page)).toEqual([]);
});

test("shows the advice when storage never answers", async ({ page }) => {
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name: string, version?: number) {
      if (name === "cubehaus-coach")
        return new EventTarget() as unknown as IDBOpenDBRequest;
      return version === undefined
        ? open.call(this, name)
        : open.call(this, name, version);
    };
  });
  await page.goto("/?state=recon&lang=en&theme=dark&now=2026-11-22T12:00");
  await expect(page.locator('[data-part="solve-advice"]')).toHaveAttribute(
    "data-state",
    "review",
  );
});
