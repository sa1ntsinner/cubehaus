import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import fixture from "../../../packages/importers/src/fixtures/cstimer-small.json" with {
  type: "json",
};
import cubedesk from "../../../packages/importers/src/fixtures/cubedesk.json" with {
  type: "json",
};
import { expect, test } from "./fixtures";
import {
  chooseDataFile,
  renameCurrentSession,
  sessionButton,
  sessionNames,
  settledSheet,
  switchSession,
  tourSeen,
} from "./helpers";

const exportFile = {
  name: "synthetic.txt",
  mimeType: "text/plain",
  buffer: Buffer.from(JSON.stringify(fixture)),
};

const solveRows = (page: Page) =>
  page.locator('[data-part="solves"] [data-solve-id]');

/** Settings with the database open, and its import field. */
async function openImport(page: Page) {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto("/#/settings/data");
  const input = page.locator('[data-action="import-file"] input');
  await expect(input).toBeEnabled();
  return input;
}

test("a detected file imports once and retires the empty starter", async ({
  page,
}) => {
  await openImport(page);
  const result = page.locator('[data-part="data-result"]');
  // The file is read first: its sessions in its order, and nothing written yet.
  await page
    .locator('[data-action="import-file"] input')
    .setInputFiles(exportFile);
  const preview = page.locator('[data-part="import-preview"]');
  await expect(preview.locator('[data-part="import-sessions"] li')).toHaveText([
    "Practice3×36 solves",
    "OH practiceOH1 solve",
    "Two2×20 solves",
  ]);
  await expect(page.locator('[data-action="import-confirm"]')).toBeFocused();
  await expect(page.locator('[data-action="import-confirm"]')).toHaveText(
    "Import 7 solves",
  );
  await page.locator('[data-action="import-confirm"]').click();
  await expect(result).toHaveText("Added 7 solves in 3 new sessions.");
  await page.goto("/#/");
  expect(await sessionNames(page)).toEqual(["Practice", "OH practice", "Two"]);
  await switchSession(page, "Practice");
  await expect(solveRows(page)).toHaveCount(6);
  const before = await solveRows(page).evaluateAll((elements) =>
    elements.map((element) => element.getAttribute("data-solve-id")),
  );

  await page.goto("/#/settings/data");
  expect(await chooseDataFile(page, exportFile)).toBe(
    "All 7 solves are already here.",
  );
  await page.goto("/#/");
  expect(await sessionNames(page)).toHaveLength(3);
  await expect(sessionButton(page)).toHaveText("Practice");
  expect(
    await solveRows(page).evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-solve-id")),
    ),
  ).toEqual(before);
});

test("a bad file explains the failure and leaves existing solves alone", {
  tag: "@smoke",
}, async ({ page }) => {
  const input = await openImport(page);
  const result = page.locator('[data-part="data-result"]');
  await chooseDataFile(page, exportFile);
  await expect(result).toHaveText(/^Added 7 solves/);

  await input.setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from("{broken"),
  });
  await expect(result).toHaveText(
    "The file looks like JSON but can’t be read.",
  );
  await expect(input).toBeFocused();
  for (const [contents, said] of [
    ["", "The file is empty."],
    ["time,scramble\nfast,R U\n", "No solve times found."],
    [
      "lorem ipsum",
      "cubehaus can’t read this file. It reads its own backups and exports, files from csTimer, CubeTime, Twisty Timer and CubeDesk, and tables or lists of times.",
    ],
  ] as const) {
    await input.setInputFiles({
      name: "x.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(contents),
    });
    await expect(result).toHaveText(said);
  }
  await expect(page.locator('[data-part="import-preview"]')).toHaveCount(0);
  await expect(input).toBeEnabled();
  await page.goto("/#/");
  expect(await sessionNames(page)).toHaveLength(3);
  await switchSession(page, "Practice");
  await expect(solveRows(page)).toHaveCount(6);
});

test("a native backup restores sessions, solves and order in a fresh profile", {
  tag: "@smoke",
}, async ({ page, browser, browserName, baseURL }) => {
  await openImport(page);
  await chooseDataFile(page, exportFile);
  await expect(page.locator('[data-part="data-result"]')).toHaveText(
    /^Added 7 solves/,
  );
  await page.goto("/#/");
  const rows = (p: typeof page) =>
    p.locator('[data-part="solves"] [data-solve-id]');
  const ids = (p: typeof page) =>
    rows(p).evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-solve-id")),
    );
  await switchSession(page, "Practice");
  await expect(rows(page)).toHaveCount(6);
  const labels = await sessionNames(page);
  const solveIds = await ids(page);

  await page.goto("/#/settings/data");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator('[data-action="backup-save"]').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(
    /^cubehaus-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/,
  );
  const file = (await download.path()) as string;

  // WebKit gives an ephemeral context no OPFS: the restore runs in memory there.
  const other = await browser.newContext(baseURL ? { baseURL } : {});
  await tourSeen(other);
  try {
    const fresh = await other.newPage();
    await fresh.goto("/");
    await expect(sessionButton(fresh)).toBeEnabled();
    await fresh.goto("/#/settings/data");
    const input = fresh.locator('[data-action="import-file"] input');
    const result = fresh.locator('[data-part="data-result"]');
    await input.setInputFiles({
      name: "broken.json",
      mimeType: "application/json",
      buffer: Buffer.from('{"format":"cstimer"}'),
    });
    await expect(result).toHaveText(/^cubehaus can’t read this file\./);
    // The backup chosen at the import says what it is, and restores.
    await fresh
      .locator('[data-action="import-file"] input')
      .setInputFiles(file);
    await expect(fresh.locator('[data-part="import-kind"]')).toHaveText(
      "This backup restores both solves and settings.",
    );
    await fresh.locator('[data-action="import-confirm"]').click();
    await expect(result).toHaveText(
      "Restored. Added 7 solves in 3 new sessions.",
    );
    await fresh.goto("/#/");
    expect(await sessionNames(fresh)).toEqual(labels);
    await switchSession(fresh, "Practice");
    await expect(rows(fresh)).toHaveCount(6);
    expect(await ids(fresh)).toEqual(solveIds);

    await fresh.goto("/#/settings/data");
    expect(await chooseDataFile(fresh, file)).toBe(
      "All 7 solves are already here.",
    );

    if (browserName === "chromium") {
      await fresh.goto("/");
      await fresh.reload();
      await switchSession(fresh, "Practice");
      expect(await ids(fresh)).toEqual(solveIds);
    }
  } finally {
    await other.close();
  }
});

test("three formats save from the keyboard and a csTimer file made here imports back as already here", async ({
  page,
}) => {
  await page.goto("/?state=session");
  await expect(sessionButton(page)).toBeEnabled();
  await page.evaluate(() => {
    location.hash = "#/settings/data";
  });
  const result = page.locator('[data-part="data-result"]');
  async function save(name: string) {
    const button = page.locator(`[data-action="${name}"]`);
    await expect(button).toBeEnabled();
    await button.focus();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.keyboard.press("Enter"),
    ]);
    return download;
  }

  const backup = await save("backup-save");
  expect(backup.suggestedFilename()).toMatch(
    /^cubehaus-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/,
  );

  const cstimer = await save("export-cstimer");
  expect(cstimer.suggestedFilename()).toMatch(
    /^cubehaus-all-sessions-\d{4}-\d{2}-\d{2}-\d{4}\.json$/,
  );
  await expect(result).toHaveText(
    "Saved. For 2 solves the file leaves out inspection times. A backup keeps everything.",
  );
  const cstimerPath = (await cstimer.path()) as string;
  const file = JSON.parse(await readFile(cstimerPath, "utf8")) as {
    session1: unknown[];
    properties: { sessionData: string };
  };
  expect(file.session1).toHaveLength(60);
  expect(JSON.parse(file.properties.sessionData)).toEqual({
    "1": {
      name: expect.any(String),
      opt: { scrType: "333" },
      cubehausEvent: "333",
    },
  });

  const csv = await save("export-csv");
  expect(csv.suggestedFilename()).toMatch(
    /^cubehaus-all-sessions-\d{4}-\d{2}-\d{2}-\d{4}\.csv$/,
  );
  await expect(result).toHaveText("Saved.");
  const table = await readFile((await csv.path()) as string, "utf8");
  expect(table.split("\r\n")[0]).toBe(
    "\uFEFFsession_id,session_name,event,id,time_ms,plus2,dnf,started_at_utc,scramble,comment,inspection_ms,moves,solution,cubes_solved,cubes_attempted,turn_stream,splits,drill,final_time",
  );
  expect(table.split("\r\n")).toHaveLength(62);

  expect(await chooseDataFile(page, cstimerPath)).toBe(
    "All 60 solves are already here.",
  );
  // The table made here reads back too, every solve already here.
  expect(await chooseDataFile(page, (await csv.path()) as string)).toBe(
    "All 60 solves are already here.",
  );
});

test("CSV imports use the filename to infer the puzzle and keep offsets and quoted fields", async ({
  page,
}) => {
  await openImport(page);
  const result = page.locator('[data-part="data-result"]');
  const file = {
    name: "CubeTime - 2x2.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      'Time,Comment,Scramble,Date\n12.344999999999999,"first, ""line""\nsecond",R U,2026-01-02 01:00:00 +0100\n',
    ),
  };
  await chooseDataFile(page, file);
  await expect(result).toHaveText("Added 1 solve in 1 new session.");
  expect(await chooseDataFile(page, file)).toBe("This solve is already here.");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator('[data-action="backup-save"]').click(),
  ]);
  const backup = JSON.parse(
    await readFile((await download.path()) as string, "utf8"),
  );
  expect(backup.tables.session).toEqual([
    expect.objectContaining({ name: "2x2", event: "222" }),
  ]);
  expect(backup.tables.solve).toEqual([
    expect.objectContaining({
      event: "222",
      started_at: 1767312000000,
      time_ms: 12344,
      scramble: "R U",
      comment: 'first, "line"\nsecond',
      import_source: "cubetime",
    }),
  ]);
});

test("Twisty Timer backup keeps both attempts and the source category after a rename", async ({
  page,
}) => {
  await openImport(page);
  const result = page.locator('[data-part="data-result"]');
  const buffer = await readFile(
    new URL(
      "../../../packages/importers/src/fixtures/twisty-backup.txt",
      import.meta.url,
    ),
  );
  const file = { name: "Backup.txt", mimeType: "text/plain", buffer };

  await expect(page.locator('[data-action="import-file"]')).toHaveCount(1);
  await chooseDataFile(page, file);
  await expect(result).toHaveText("Added 2 solves in 1 new session.");

  await page.goto("/#/");
  expect(await sessionNames(page)).toEqual(["A"]);
  await expect(solveRows(page)).toHaveCount(2);
  await renameCurrentSession(page, "Renamed A");

  await page.goto("/#/settings/data");
  expect(await chooseDataFile(page, file)).toBe(
    "All 2 solves are already here.",
  );

  expect(
    await chooseDataFile(page, {
      ...file,
      buffer: Buffer.concat([
        buffer,
        Buffer.from('"333";"A";"12345";"";"R";"0";""\n'),
      ]),
    }),
  ).toBe("All 2 solves are already here.");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator('[data-action="backup-save"]').click(),
  ]);
  const backup = JSON.parse(
    await readFile((await download.path()) as string, "utf8"),
  ) as { tables: Record<string, Record<string, unknown>[]> };
  expect(backup.tables.session).toEqual([
    expect.objectContaining({ name: "Renamed A" }),
  ]);
  const sessionId = backup.tables.session?.[0]?.id;
  expect(backup.tables.solve).toHaveLength(2);
  for (const solve of backup.tables.solve ?? []) {
    expect(solve).toMatchObject({
      session_id: sessionId,
      comment: "a;b",
      time_ms: 12345,
      started_at: 1700000000001,
      plus2: 1,
      import_source: "twisty",
    });
  }
  expect(backup.tables.import_session).toEqual([
    expect.objectContaining({
      session_id: sessionId,
      source: "twisty",
      source_key: '["333","A"]',
    }),
  ]);
});

test("CubeDesk import keeps both sessions and solve provenance after a refused file", async ({
  page,
}) => {
  const input = await openImport(page);
  const result = page.locator('[data-part="data-result"]');
  const file = {
    name: "cubedesk.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(cubedesk)),
  };
  await chooseDataFile(page, file);
  await expect(result).toHaveText("Added 1 solve in 2 new sessions.");
  expect(await chooseDataFile(page, file)).toBe("This solve is already here.");

  async function backup() {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator('[data-action="backup-save"]').click(),
    ]);
    return JSON.parse(
      await readFile((await download.path()) as string, "utf8"),
    ) as { tables: Record<string, Record<string, unknown>[]> };
  }
  const before = await backup();
  expect(before.tables.session).toHaveLength(2);
  expect(before.tables.session).toEqual([
    expect.objectContaining({ name: "Practice", event: "333" }),
    expect.objectContaining({ name: "Practice", event: "333" }),
  ]);
  const binding = before.tables.import_session?.find(
    ({ source_key }) => source_key === '["B","333"]',
  );
  expect(
    before.tables.import_session?.map(({ source_key }) => source_key).sort(),
  ).toEqual(['["A","333"]', '["B","333"]']);
  expect(binding).toMatchObject({ source: "cubedesk" });
  expect(JSON.parse(String(binding?.source_meta))).toEqual(
    cubedesk.sessions[1],
  );
  expect(before.tables.solve).toEqual([
    expect.objectContaining({
      session_id: binding?.session_id,
      time_ms: 12345,
      plus2: 1,
      dnf: 0,
      started_at: 1700000000123,
      scramble: "R",
      comment: "r",
      import_source: "cubedesk",
    }),
  ]);
  expect(JSON.parse(String(before.tables.solve?.[0]?.import_extra))).toEqual({
    v: 1,
    cubedesk: cubedesk.solves[0],
  });

  await input.setInputFiles({
    ...file,
    buffer: Buffer.from(
      JSON.stringify({ sessions: cubedesk.sessions, solves: {} }),
    ),
  });
  await expect(result).toHaveText("This CubeDesk export can’t be read.");
  const after = await backup();
  expect(after.tables.session).toEqual(before.tables.session);
  expect(after.tables.solve).toEqual(before.tables.solve);
  expect(after.tables.import_session).toEqual(before.tables.import_session);
});

test("a timer’s file is looked at first, and a plain list imports", async ({
  page,
}) => {
  await openImport(page);
  const result = page.locator('[data-part="data-result"]');
  await page
    .locator('[data-action="import-file"] input')
    .setInputFiles(exportFile);
  await expect(page.locator('[data-part="import-preview"]')).toBeVisible();
  await page.locator('[data-action="import-cancel"]').click();
  await expect(page.locator('[data-part="import-preview"]')).toHaveCount(0);
  await expect(page.locator('[data-action="import-file"] input')).toBeFocused();

  const list = {
    name: "times.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("\uFEFF12.34\n13,10+\nDNF(11.02)\n1:02.50\n"),
  };
  await page.locator('[data-action="import-file"] input').setInputFiles(list);
  await expect(page.locator('[data-part="import-named"]')).toHaveText(
    "The file names no session: its solves go into “times”, named after the file.",
  );
  await expect(page.locator('[data-part="import-undated"]')).toHaveText(
    "The file has no dates: 4 solves get today’s, in the file’s order.",
  );
  await page.locator('[data-action="import-confirm"]').click();
  await expect(result).toHaveText("Added 4 solves in 1 new session.");
  expect(await chooseDataFile(page, list)).toBe(
    "All 4 solves are already here.",
  );
});

test("a csTimer file's ordinary 3×3 sessions come without a warning, and the pressed button says it is importing", async ({
  page,
}) => {
  const rows = (count: number) =>
    Array.from({ length: count }, (_, i) => [
      [0, 10_000 + (i % 900)],
      "R U R' U'",
      "",
      1_700_000_000 + i * 60,
    ]);
  await openImport(page);
  await page.locator('[data-action="import-file"] input').setInputFiles({
    name: "cstimer.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      JSON.stringify({
        session1: rows(3000),
        session2: rows(3),
        session3: rows(4),
        properties: {
          sessionData: JSON.stringify({
            1: { name: "Main", opt: {} },
            2: { name: 2, opt: {} },
            3: { name: "OH", opt: {} },
          }),
        },
      }),
    ),
  });
  const preview = page.locator('[data-part="import-preview"]');
  await expect(preview.locator('[data-part="import-sessions"] li')).toHaveCount(
    3,
  );
  // Only the name that speaks of another puzzle is worth a word.
  await expect(preview.locator('[data-part="import-issue"]')).toHaveText([
    "“OH” becomes a 3×3 session: the file gives it no puzzle.",
  ]);
  // The list has arrived and stands still.
  await settledSheet(page, preview);
  const confirm = page.locator('[data-action="import-confirm"]');
  await confirm.evaluate((button) => {
    const row = document.querySelector('[data-action="import-file"]');
    const under = () =>
      Math.round(
        button.getBoundingClientRect().top -
          (row?.getBoundingClientRect().top ?? 0),
      );
    const at = under();
    const seen: [string, number][] = [];
    Object.assign(window, { seen });
    new MutationObserver(() =>
      seen.push([button.textContent ?? "", under() - at]),
    ).observe(button, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
  });
  await confirm.click();
  await expect(page.locator('[data-part="data-result"]')).toHaveText(
    "Added 3,007 solves in 3 new sessions.",
  );
  const seen = await page.evaluate(
    () => (window as unknown as { seen: [string, number][] }).seen,
  );
  // It says so, and does not move under the finger.
  expect(seen[0]).toEqual(["Importing…", 0]);
});
