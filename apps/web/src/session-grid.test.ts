import type { Folder, Session } from "@cubehaus/core";
import { expect, test } from "vitest";
import {
  cleanName,
  gridMove,
  layoutRows,
  moveTo,
  placeAt,
  rowStep,
} from "./session-grid";
import { tree } from "./session-order";

let key = 0;
const session = (
  id: string,
  folderId: string | null = null,
  event: Session["event"] = "333",
): Session => ({
  id,
  name: id,
  event,
  orderKey: `a${String(key++).padStart(3, "0")}`,
  folderId,
  archived: false,
  createdAt: 0,
});
const folder = (id: string, orderKey: string): Folder => ({
  id,
  name: id,
  orderKey,
  collapsed: false,
});

/** A and D, then [F: B, C] and [G: E], whatever their keys say of A and D's place. */
function sample() {
  key = 0;
  const a = session("A");
  const b = session("B", "F");
  const c = session("C", "F");
  const d = session("D");
  const e = session("E", "G");
  a.orderKey = "a0001";
  d.orderKey = "a0009";
  return tree([a, b, c, d, e], [folder("G", "a0007"), folder("F", "a0005")]);
}
const one = (id: string) => ({ kind: "session" as const, id });
const group = (id: string) => ({ kind: "folder" as const, id });

test("sessions outside any group come first, then the groups, each in its key order", () => {
  expect(
    sample().map((node) =>
      node.kind === "folder"
        ? [node.folder.id, ...node.sessions.map(({ id }) => id)]
        : node.session.id,
    ),
  ).toEqual(["A", "D", ["F", "B", "C"], ["G", "E"]]);
});

test("a place by index counts its home without the item", () => {
  const nodes = sample();
  expect(placeAt(nodes, one("A"), null, 1)).toEqual({
    parent: null,
    before: null,
  });
  expect(placeAt(nodes, one("D"), null, 0)).toEqual({
    parent: null,
    before: "A",
  });
  // Into a group, first and last.
  expect(placeAt(nodes, one("D"), "F", 0)).toEqual({
    parent: "F",
    before: "B",
  });
  expect(placeAt(nodes, one("D"), "F", 2)).toEqual({
    parent: "F",
    before: null,
  });
  // A group goes among the groups alone.
  expect(placeAt(nodes, group("G"), null, 0)).toEqual({
    parent: null,
    before: "F",
  });
  // Where it already stands: nothing to do.
  expect(placeAt(nodes, one("A"), null, 0)).toBeNull();
  expect(placeAt(nodes, one("C"), "F", 1)).toBeNull();
  expect(placeAt(nodes, group("F"), null, 0)).toBeNull();
  // Groups do not nest.
  expect(placeAt(nodes, group("F"), "F", 0)).toBeNull();
});

test("Alt with an arrow moves a session through the list as it is seen, from group to group", () => {
  const nodes = sample();
  const move = (id: string, way: Parameters<typeof gridMove>[2]) =>
    gridMove(nodes, one(id), way, 2);
  expect(move("A", "right")).toEqual({ parent: null, before: null });
  expect(move("A", "left")).toBeNull();
  // Past the end of its own: into the next group, first; past the start: the end of the
  // one before.
  expect(move("D", "right")).toEqual({ parent: "F", before: "B" });
  expect(move("B", "left")).toEqual({ parent: null, before: null });
  expect(move("C", "right")).toEqual({ parent: "G", before: "E" });
  expect(move("E", "left")).toEqual({ parent: "F", before: null });
  expect(move("E", "right")).toBeNull();
  // A row: the same column of the row it comes to.
  expect(move("D", "down")).toEqual({ parent: "F", before: "C" });
  expect(move("C", "up")).toEqual({ parent: null, before: "D" });
  expect(move("A", "up")).toBeNull();
  expect(move("E", "down")).toBeNull();
  // One a row, a row and a place are the same.
  expect(gridMove(nodes, one("A"), "down", 1)).toEqual({
    parent: null,
    before: null,
  });
});

test("a shorter row takes the session at its end before the next group does", () => {
  key = 0;
  const nodes = tree(
    [session("1"), session("2"), session("3"), session("4", "F")],
    [folder("F", "a0100")],
  );
  expect(gridMove(nodes, one("2"), "down", 2)).toEqual({
    parent: null,
    before: null,
  });
  expect(gridMove(nodes, one("3"), "down", 2)).toEqual({
    parent: "F",
    before: "4",
  });
});

test("Alt with an arrow moves a group among the groups", () => {
  const nodes = sample();
  for (const way of ["down", "right"] as const)
    expect(gridMove(nodes, group("F"), way, 2)).toEqual({
      parent: null,
      before: null,
    });
  expect(gridMove(nodes, group("G"), "up", 2)).toEqual({
    parent: null,
    before: "F",
  });
  expect(gridMove(nodes, group("F"), "up", 2)).toBeNull();
  expect(gridMove(nodes, group("G"), "down", 2)).toBeNull();
});

test("a name is trimmed, its spaces joined, cut at 64 characters; empty keeps the old one", () => {
  expect(cleanName("  Home   3×3 ")).toBe("Home 3×3");
  expect(cleanName("   ")).toBeNull();
  expect(cleanName("\n\t")).toBeNull();
  expect(cleanName("x".repeat(80))).toBe("x".repeat(64));
  expect(cleanName("Same", "Same")).toBeNull();
});

test("Move to… lists a new group or the way out, then the other groups", () => {
  const nodes = sample();
  expect(moveTo(nodes, one("A"))).toEqual([
    { kind: "new" },
    { kind: "folder", id: "F", name: "F" },
    { kind: "folder", id: "G", name: "G" },
  ]);
  expect(moveTo(nodes, one("B"))).toEqual([
    { kind: "out", place: { parent: null, before: null } },
    { kind: "folder", id: "G", name: "G" },
  ]);
});

test("a group's title is a row of its own over its sessions", () => {
  const rows = layoutRows(
    [{ keys: ["a", "b", "c"] }, { title: "f", keys: ["x", "y"] }],
    2,
  );
  expect(rows).toEqual([["a", "b"], ["c"], ["f"], ["x", "y"]]);
  expect(rowStep(rows, "b", "down")).toBe("c");
  expect(rowStep(rows, "c", "down")).toBe("f");
  expect(rowStep(rows, "f", "down")).toBe("x");
  expect(rowStep(rows, "y", "up")).toBe("f");
  expect(rowStep(rows, "f", "right")).toBe("x");
  expect(rowStep(rows, "x", "left")).toBe("f");
  expect(rowStep(rows, "y", "right")).toBe("y");
  expect(rowStep(rows, "a", "end")).toBe("y");
  expect(rowStep(rows, "zz", "down")).toBe("a");
  expect(layoutRows([], 3)).toEqual([]);
});
