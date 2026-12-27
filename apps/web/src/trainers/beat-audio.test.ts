import { expect, test, vi } from "vitest";
import { beat, readyByPress } from "./beat-audio";

function made(state = "suspended") {
  const heard = new Map<string, () => void>();
  const target = {
    addEventListener: (kind: string, run: () => void) => heard.set(kind, run),
    removeEventListener: (kind: string) => heard.delete(kind),
  } as unknown as Window;
  const context = {
    state,
    resume: vi.fn(async () => {}),
    suspend: vi.fn(async () => {}),
  };
  return { heard, target, context };
}

test("a press readies the sound only where a run may come without one, and it sleeps again", async () => {
  const { heard, target, context } = made();
  let wanted = false;
  readyByPress(
    () => wanted,
    target,
    () => context as unknown as AudioContext,
  );
  heard.get("keydown")?.();
  expect(context.resume).not.toHaveBeenCalled();
  wanted = true;
  heard.get("pointerup")?.();
  await vi.waitFor(() => expect(context.suspend).toHaveBeenCalledOnce());
  // Once is enough: no later press wakes it.
  expect(heard.size).toBe(0);
});

test("a press that begins a run leaves the sound awake for it", async () => {
  const { heard, target, context } = made();
  beat.busy = true;
  readyByPress(
    () => true,
    target,
    () => context as unknown as AudioContext,
  );
  heard.get("touchend")?.();
  await vi.waitFor(() => expect(heard.size).toBe(0));
  expect(context.suspend).not.toHaveBeenCalled();
  beat.busy = false;
});
