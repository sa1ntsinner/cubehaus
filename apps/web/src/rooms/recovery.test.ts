import { segments } from "@cubehaus/coach/segments";
import { expect, test } from "vitest";
import { roomMemory } from "./recovery";

test("returning to a room restores a stopped attempt but never another seat's attempt", () => {
  const data = new Map<string, string>();
  const store = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  };
  const open = (identity: string) => roomMemory(identity, () => store);
  const id = "a".repeat(32);
  open("me").remember(id);
  expect(open("me").last()).toBe(id);
  expect(open("other").last()).toBeUndefined();
  const draft = { ms: 12345, penalty: true };
  open("me").save(id, 0, 1, draft);
  expect(open("me").read(id, 1, 1)).toBeUndefined();
  expect(open("me").read(id, 0, 1)).toEqual(draft);
  expect(open("me").read(id, 0, 2)).toBeUndefined();
  open("me").forget(id);
  expect(open("me").last()).toBeUndefined();
});
test("local analysis accounts for every move once and does not invent time", () => {
  const moves = ["U", "R", "U'", "L'", "U", "R'", "U'", "L"];
  const parts = segments(
    "L' U R U' L U R' U'",
    moves,
    [0, 100, 300, 400, 700, 800, 900, 1200],
  );
  expect(parts.flatMap((p) => p.moves)).toEqual(moves);
  expect(parts.reduce((sum, p) => sum + p.ms, 0)).toBe(1200);
  expect(segments("R U", ["U'", "R'"], [0])).toEqual([]);
});
test("opening the lobby drops abandoned expired attempts without touching other storage", async () => {
  const { clearExpired } = await import("./recovery");
  const data = new Map([
    ["cubehaus.room.pending.x", JSON.stringify({ expires: 1 })],
    ["cubehaus.room.draft.y", JSON.stringify({ expires: 1 })],
    ["cubehaus.room.guest", "guest"],
    ["cubehaus.room.draft.xyz", "corrupt"],
    ["cubehaus.room.last.a", JSON.stringify({ expires: Date.now() + 5000 })],
    ["other", "{}"],
  ]);
  clearExpired({
    length: data.size,
    key: (i) => Array.from(data.keys())[i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    removeItem: (k) => data.delete(k),
  });
  expect([...data.keys()]).toEqual([
    "cubehaus.room.guest",
    "cubehaus.room.last.a",
    "other",
  ]);
});
test("an unsent result remains exportable in the active view even without storage", () => {
  const memory = roomMemory("guest", () => {
    throw Error("blocked");
  });
  memory.save("a", 1, 2, { ms: 1000 }, Date.now() + 1000);
  expect(memory.read("a", 1, 2)).toEqual({ ms: 1000 });
  memory.save("a", 1, 2, { ms: 2000 }, Date.now() - 1);
  expect(memory.read("a", 1, 2, true)).toEqual({ ms: 2000 });
  expect(memory.read("a", 1, 2)).toBeUndefined();
  memory.clear("a", 1);
  expect(memory.read("a", 1, 2, true)).toBeUndefined();
});
