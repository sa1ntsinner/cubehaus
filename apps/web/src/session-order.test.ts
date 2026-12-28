import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Folder, Session } from "@cubehaus/core";
import { createStore, type Db, migrate } from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { expect, test } from "vitest";
import { type AppView, createAppState } from "./app-state";
import { createPendingJournal, memoryStorage } from "./db/pending";
import { listed, tree } from "./session-order";

/** The top level as listed, a folder as `[name: its sessions]`. */
function shape(view: AppView): string[] {
  return tree(listed(view.sessions, view.current?.id), view.folders).map(
    (node) =>
      node.kind === "folder"
        ? `[${node.folder.name}${node.folder.collapsed ? " ▸" : ""}: ${node.sessions
            .map(({ name }) => name)
            .join(", ")}]`
        : node.session.name,
  );
}

test("group two sessions and undo their order", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cubehaus-order-"));
  const path = join(dir, "order.sqlite");
  let db: Db | undefined = createNodeDb(path);
  try {
    await migrate(db);
    let app = createAppState(createPendingJournal(memoryStorage()), () => {});
    await app.open({ kind: "persistent", store: createStore(db) });
    // The starter session is A; B and C follow.
    await app.renameSession(app.view.sessions[0]?.id ?? "", "A");
    await app.newSession("B", "222");
    await app.newSession("C", "444");
    const id = (name: string) =>
      app.view.sessions.find((session) => session.name === name)?.id ?? "";
    expect(shape(app.view)).toEqual(["A", "B", "C"]);

    // A dropped on B: one group holding B then A, after the sessions outside it.
    const folder = await app.groupSessions([id("B"), id("A")], "F");
    expect(folder).toEqual(expect.any(String));
    expect(shape(app.view)).toEqual(["C", "[F: B, A]"]);
    // [ ] and Alt+1–9 follow the list as shown.
    expect(app.view.sessions.map(({ name }) => name)).toEqual(["C", "B", "A"]);

    // A out of it, before C: the group keeps its name with B alone. Then past C.
    await app.placeItem(
      { kind: "session", id: id("A") },
      { parent: null, before: id("C") },
    );
    expect(shape(app.view)).toEqual(["A", "C", "[F: B]"]);
    await app.placeItem(
      { kind: "session", id: id("A") },
      { parent: null, before: null },
    );
    expect(shape(app.view)).toEqual(["C", "A", "[F: B]"]);
    // Its last session out, the group goes.
    await app.placeItem(
      { kind: "session", id: id("B") },
      { parent: null, before: id("C") },
    );
    expect(shape(app.view)).toEqual(["B", "C", "A"]);
    expect(app.view.folders).toEqual([]);
    await app.undo();
    expect(shape(app.view)).toEqual(["C", "A", "[F: B]"]);

    // Each change undoes on its own, newest first; the folder comes back whole.
    await app.undo();
    expect(shape(app.view)).toEqual(["A", "C", "[F: B]"]);
    await app.undo();
    expect(shape(app.view)).toEqual(["C", "[F: B, A]"]);
    await app.undo();
    expect(shape(app.view)).toEqual(["A", "B", "C"]);
    expect(app.view.folders).toEqual([]);

    // Again with all three, then A out of it and the folder renamed; it all survives
    // reopening.
    const again =
      (await app.groupSessions([id("B"), id("A"), id("C")], "F")) ?? "";
    await app.placeItem(
      { kind: "session", id: id("A") },
      { parent: null, before: null },
    );
    expect(shape(app.view)).toEqual(["A", "[F: B, C]"]);
    await app.renameFolder(again, "Two by two");
    expect(shape(app.view)).toEqual(["A", "[Two by two: B, C]"]);
    await db.close();
    db = createNodeDb(path);
    app = createAppState(createPendingJournal(memoryStorage()), () => {});
    await app.open({ kind: "persistent", store: createStore(db) });
    expect(shape(app.view)).toEqual(["A", "[Two by two: B, C]"]);

    // A folder placed into a folder is refused and changes nothing.
    const rows = await db.all("SELECT * FROM session ORDER BY id");
    await expect(
      createStore(db).folders.place({ kind: "folder", id: again }, again, null),
    ).rejects.toThrow(RangeError);
    expect(await db.all("SELECT * FROM session ORDER BY id")).toEqual(rows);
  } finally {
    await db?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

const session = (
  id: string,
  orderKey: string,
  folderId: string | null = null,
): Session => ({
  id,
  name: id,
  event: "333",
  orderKey,
  folderId,
  archived: false,
  createdAt: 1,
});
const folder = (id: string, orderKey: string, collapsed = false): Folder => ({
  id,
  name: id,
  orderKey,
  collapsed,
});

test("an empty folder is not shown", () => {
  expect(
    tree([session("a", "a0")], [folder("E", "a1")]).map(({ kind }) => kind),
  ).toEqual(["session"]);
});
