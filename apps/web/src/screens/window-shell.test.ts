import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { installFocusIntent, resetFocusIntent } from "../input/focus-intent";
import { dropDouble } from "./window-shell";

/** As much of an element as the last press is told by. */
class Target extends EventTarget {
  contains(other: unknown) {
    return other === this;
  }
  closest() {
    return null;
  }
  removeAttribute() {}
  toggleAttribute() {}
}

let page: EventTarget;
let off: (() => void)[] = [];
let handled = 0;

beforeEach(() => {
  page = new EventTarget();
  vi.stubGlobal("window", page);
  vi.stubGlobal("Element", Target);
  vi.spyOn(performance, "now").mockImplementation(() => handled);
  off = [
    installFocusIntent(
      Object.assign(new EventTarget(), {
        defaultView: page,
        documentElement: new Target(),
        addEventListener: page.addEventListener.bind(page),
        removeEventListener: page.removeEventListener.bind(page),
      }) as unknown as Document,
    ),
  ];
});
afterEach(() => {
  for (const end of off) end();
  resetFocusIntent();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A press made at `made` that the page comes to at `at`; true when it reaches the page. */
function press(made: number, at: number) {
  handled = at;
  const down = new Event("pointerdown", { cancelable: true });
  Object.defineProperties(down, {
    timeStamp: { value: made },
    target: { value: new Target() },
  });
  const click = new Event("click", { cancelable: true });
  const where = { clientX: 300, clientY: 200 };
  let heard = false;
  const hear = () => {
    heard = true;
  };
  page.addEventListener("pointerdown", hear);
  page.dispatchEvent(Object.assign(down, where));
  page.dispatchEvent(Object.assign(click, where, { detail: 1 }));
  page.removeEventListener("pointerdown", hear);
  return heard && !click.defaultPrevented;
}

test("the second press of a double is told by when it was made, though a busy page hears it late", () => {
  press(1000, 1010);
  off.push(dropDouble().end);
  // 180 ms after the first for the hand, 900 ms for the page.
  expect(press(1180, 1910)).toBe(false);
});

test("two presses a busy page hears at once are two when the hand took its time", () => {
  press(1000, 1890);
  off.push(dropDouble().end);
  expect(press(1700, 1900)).toBe(true);
});

/** A window opened long ago, closed by the press at 1000 or by a key after it. */
function closed(byKey = false) {
  press(0, 0);
  const { closing, end } = dropDouble();
  press(1000, 1000);
  if (byKey)
    page.dispatchEvent(
      Object.defineProperties(new Event("keydown"), {
        key: { value: "Escape" },
        target: { value: new Target() },
      }),
    );
  closing();
  return end;
}

test("the double of the press that closed a window reaches nothing, while it goes and after", () => {
  const end = closed();
  expect(press(1100, 1100)).toBe(false);
  end();
  expect(press(1400, 1900)).toBe(false);
  expect(press(1950, 1950)).toBe(true);
  // Heard no more.
  expect(press(2000, 2000)).toBe(true);
});

test("a press after the key that closed a window is a press of its own", () => {
  const end = closed(true);
  expect(press(1050, 1050)).toBe(true);
  end();
  expect(press(1100, 1100)).toBe(true);
});
