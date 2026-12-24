import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dropDigits, heldDigit, holdDigits } from "./early-key";

const ROUTE = "#/trainers";
let win: Window & { location: { hash: string } };
/** The digits the timer underneath still heard. */
let timer: string[];

beforeEach(() => {
  vi.useFakeTimers();
  timer = [];
  win = Object.assign(new EventTarget(), {
    location: { hash: ROUTE },
    setTimeout,
    clearTimeout,
  }) as unknown as typeof win;
});
afterEach(() => {
  dropDigits();
  vi.useRealTimers();
});

function press(code: string, more: Record<string, unknown> = {}) {
  const event = Object.assign(new Event("keydown", { cancelable: true }), {
    key: code.replace("Digit", ""),
    code,
    repeat: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
  });
  for (const [name, value] of Object.entries(more))
    Object.defineProperty(event, name, { value });
  win.dispatchEvent(event);
  if (!event.defaultPrevented) timer.push(code);
}

test("every digit is kept from the timer, and the last that names a part is handed on", () => {
  holdDigits(ROUTE, win);
  for (const digit of [2, 3, 5, 6, 0]) press(`Digit${digit}`);
  expect(timer).toEqual([]);
  expect(heldDigit()).toBe("Digit3");
  press("Digit2");
  expect(timer).toEqual(["Digit2"]);
});

test("the wait has no two seconds, but it does have an end", () => {
  holdDigits(ROUTE, win);
  vi.advanceTimersByTime(10_000);
  press("Digit2");
  expect(timer).toEqual([]);
  vi.advanceTimersByTime(20_000);
  press("Digit2");
  expect(timer).toEqual(["Digit2"]);
  expect(heldDigit()).toBeNull();
});

test("another screen, or none, gives the keys back", () => {
  holdDigits(ROUTE, win);
  win.dispatchEvent(new Event("hashchange"));
  press("Digit1");
  expect(timer).toEqual([]);
  win.location.hash = "#/";
  win.dispatchEvent(new Event("hashchange"));
  press("Digit1");
  expect(timer).toEqual(["Digit1"]);
  holdDigits(ROUTE, win);
  dropDigits();
  press("Digit4");
  expect(timer).toEqual(["Digit1", "Digit4"]);
});

test("a field keeps what is typed into it", () => {
  holdDigits(ROUTE, win);
  press("Digit1", { target: { closest: () => ({}) } });
  expect(timer).toEqual(["Digit1"]);
  expect(heldDigit()).toBeNull();
});
