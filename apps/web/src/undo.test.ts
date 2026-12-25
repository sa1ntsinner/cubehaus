import { expect, test, vi } from "vitest";
import { createUndoPress, createUndoStack } from "./undo";

test("undo is last in, first out and drops the oldest at the limit", async () => {
  const stack = createUndoStack(2);
  const undo = vi.fn(async (_label: string) => {});
  for (const label of ["one", "two", "three"]) {
    stack.push({ label, undo: () => undo(label) });
  }
  expect(stack.size).toBe(2);
  expect(await stack.undo()).toBe("three");
  expect(await stack.undo()).toBe("two");
  expect(await stack.undo()).toBeNull();
  expect(undo.mock.calls).toEqual([["three"], ["two"]]);
});

test("the newest edit's moment is known whatever it was, and goes with it", async () => {
  const stack = createUndoStack();
  expect(stack.newestAt).toBeUndefined();
  const before = performance.now();
  // A mistake, a comment or a move offers nothing on a phone, and is an edit all the same.
  stack.push({ label: "mistake", undo: async () => {} });
  expect(stack.offer).toBeUndefined();
  expect(stack.newestAt).toBeGreaterThanOrEqual(before);
  await stack.undo();
  expect(stack.newestAt).toBeUndefined();
});

test("a failed undo remains available to retry", async () => {
  const stack = createUndoStack();
  const undo = vi
    .fn<() => Promise<void>>()
    .mockRejectedValueOnce(new Error("write"));
  stack.push({ label: "edit", undo });
  await expect(stack.undo()).rejects.toThrow("write");
  expect(stack.size).toBe(1);
  expect(await stack.undo()).toBe("edit");
});

test("a second Undo pressed while the first is being written acts on what the first left", async () => {
  const stack = createUndoStack();
  const done: string[] = [];
  let written = () => {};
  const slow = new Promise<void>((resolve) => {
    written = resolve;
  });
  const edit = (label: string, wait?: Promise<void>) =>
    stack.push({
      label,
      async undo() {
        await wait;
        done.push(label);
      },
    });
  const now = vi.spyOn(performance, "now");
  now.mockReturnValue(1000);
  edit("+2 of A");
  const lost = { at: 2000 };
  now.mockReturnValue(3000);
  edit("mistake of A", slow);
  now.mockRestore();
  const press = createUndoPress(() => ({
    // The screen is not drawn in between: it still names the solve.
    lost,
    newestEditAt: stack.newestAt,
    bringBack: () => done.push("B is back"),
    undo: () => stack.undo(),
  }));
  press();
  press();
  expect(done).toEqual([]);
  written();
  await vi.waitFor(() => expect(done).toEqual(["mistake of A", "B is back"]));
  press();
  await vi.waitFor(() => expect(done.at(-1)).toBe("+2 of A"));
  expect(done).toHaveLength(3);
});
