import {
  installSyncJournal,
  migrate,
  restore,
  snapshot,
} from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { accountRows } from "@cubehaus/sync";
import { outbox } from "@cubehaus/sync/local";
import { expect, it } from "vitest";
import { accountBackup } from "./download";

it("turns what a device sent to the account into a backup that restores the same rows", async () => {
  const source = createNodeDb(":memory:");
  const target = createNodeDb(":memory:");
  try {
    await migrate(source);
    await installSyncJournal(source);
    await source.batch([
      {
        sql: `INSERT INTO folder (id, name, order_key, collapsed, created_at, updated_at)
          VALUES ('f', 'Main', 'a0', 0, 1, 1)`,
      },
      {
        sql: `INSERT INTO session (id, name, event, order_key, folder_id, created_at, updated_at)
          VALUES ('s', '3×3', '333', 'a0', 'f', 1, 1)`,
      },
      {
        sql: `INSERT INTO solve (id, session_id, event, time_ms, scramble, started_at, input, updated_at)
          VALUES ('a', 's', '333', 9876, 'R U', 2000, 'timer', 2000),
                 ('b', 's', '333', 12345, 'F2', 3000, 'timer', 3000)`,
      },
      { sql: "UPDATE solve SET comment = 'smooth', plus2 = 1 WHERE id = 'a'" },
      { sql: "UPDATE solve SET deleted_at = 4000 WHERE id = 'b'" },
      {
        sql: `INSERT INTO trainer_case (set_id, case_id, card, due_at, added_at, updated_at)
          VALUES ('pll', 'T', '{}', 5000, 5000, 5000)`,
      },
      {
        sql: `INSERT INTO setting (key, value, updated_at)
          VALUES ('settings.global', '{"language":"ru","theme":"dark"}', 6000),
                 ('view.sizes.v1', '{"file":3}', 6000)`,
      },
    ]);
    const account = {
      id: "account",
      email: "someone@example.invalid",
      devices: [{ id: "d", name: "Web", current: true }],
    };
    const file = accountBackup(
      accountRows(await outbox(source)),
      account,
      7000,
    );
    expect(file.account).toEqual(account);
    expect(file.exportedAt).toBe(7000);
    // The device's own settings never went to the account.
    expect(file.tables.setting).toEqual([
      expect.objectContaining({
        key: "settings.global",
        value: '{"language":"ru"}',
      }),
    ]);

    await migrate(target);
    await restore(target, JSON.parse(JSON.stringify(file)));
    const restored = (await snapshot(target)).tables;
    const original = (await snapshot(source)).tables;
    const strip = (rows: Record<string, unknown>[] = []) =>
      rows.map(({ updated_at: _, ...row }) => row);
    for (const table of ["folder", "session", "solve", "trainer_case"])
      expect(strip(restored[table])).toEqual(strip(original[table]));
    expect(restored.solve?.find((row) => row.id === "a")).toMatchObject({
      comment: "smooth",
      plus2: 1,
    });
    expect(restored.solve?.find((row) => row.id === "b")?.deleted_at).toBe(
      4000,
    );
  } finally {
    await source.close();
    await target.close();
  }
});
