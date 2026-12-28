import { afterEach, expect, test, vi } from "vitest";
import { holdToAnchor, movedFrom, seenIn } from "./anchored";

const box = (left: number, top: number, width = 40, height = 20) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

/** A page of one scrolling frame with a control in it, and frames run by hand. */
function page() {
  const steps: ((at: number) => void)[] = [];
  vi.stubGlobal("innerWidth", 400);
  vi.stubGlobal("innerHeight", 800);
  vi.stubGlobal("document", { body: {}, documentElement: {} });
  vi.stubGlobal("requestAnimationFrame", (step: (at: number) => void) =>
    steps.push(step),
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    steps[id - 1] = () => {};
  });
  vi.stubGlobal(
    "getComputedStyle",
    (of: { overflow?: string; position?: string }) => ({
      overflowX: of.overflow ?? "visible",
      overflowY: of.overflow ?? "visible",
      position: of.position ?? "static",
    }),
  );
  /** A row held at the frame's head while the rest scrolls. */
  const head = {
    position: "sticky",
    clientWidth: 400,
    contains: () => false,
    getBoundingClientRect: () => box(0, 100, 400, 50),
  };
  const frame = {
    overflow: "auto",
    clientWidth: 400,
    children: [head],
    parentElement: null,
    getBoundingClientRect: () => box(0, 100, 400, 300),
  };
  const control = {
    at: box(10, 200),
    isConnected: true,
    parentElement: frame,
    getBoundingClientRect: () => control.at,
  };
  let run = 0;
  const next = () => {
    const step = steps[run++];
    step?.(0);
  };
  return { control, next };
}
afterEach(() => vi.unstubAllGlobals());

const hold = (find: () => unknown) => {
  const moved = vi.fn();
  const gone = vi.fn();
  const letGo = holdToAnchor(find as () => Element | null, { moved, gone });
  return { moved, gone, letGo };
};

test("a menu is placed again when its control moves, and only then", () => {
  const { control, next } = page();
  const { moved, gone } = hold(() => control);
  next();
  expect(moved).not.toHaveBeenCalled();
  // Pressed in, a control is where it was.
  control.at = box(11, 201, 38, 18);
  next();
  expect(moved).not.toHaveBeenCalled();
  control.at = box(10, 260);
  next();
  expect(moved).toHaveBeenCalledTimes(1);
  next();
  expect(moved).toHaveBeenCalledTimes(1);
  expect(gone).not.toHaveBeenCalled();
});

test("it closes when its control is scrolled away, folded away or taken out", () => {
  for (const change of [
    // Above the frame that scrolls, though still inside the window.
    (control: { at: object }) => {
      control.at = box(10, 70);
    },
    (control: { at: object }) => {
      control.at = box(10, 200, 0, 0);
    },
    (control: { isConnected: boolean }) => {
      control.isConnected = false;
    },
  ]) {
    const { control, next } = page();
    const { gone } = hold(() => control);
    change(control);
    next();
    next();
    expect(gone).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  }
});

test("a control made anew is the same control; let go, nothing is watched", () => {
  const { control, next } = page();
  let now: object | null = control;
  const { moved, gone, letGo } = hold(() => now);
  const again = { ...control, at: box(10, 230) };
  now = { ...again, getBoundingClientRect: () => again.at };
  next();
  expect(moved).toHaveBeenCalledTimes(1);
  letGo();
  now = null;
  next();
  expect(gone).not.toHaveBeenCalled();
});

test("the edge of a frame hides what is wholly past it", () => {
  const frames = [box(0, 100, 400, 300)];
  expect(seenIn(box(10, 79), frames)).toBe(false);
  expect(seenIn(box(10, 81), frames)).toBe(true);
  expect(seenIn(box(10, 400), frames)).toBe(false);
  expect(movedFrom(box(0, 0), box(0, 0.5))).toBe(false);
  expect(movedFrom(box(0, 0), box(0, 1))).toBe(true);
});

test("a control gone under a row held at the frame's head takes its menu with it", () => {
  const { control, next } = page();
  const { gone } = hold(() => control);
  // Its foot still under the row's edge: seen.
  control.at = box(10, 140);
  next();
  expect(gone).not.toHaveBeenCalled();
  control.at = box(10, 125);
  next();
  expect(gone).toHaveBeenCalledOnce();
});
