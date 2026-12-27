import { expect, test } from "vitest";
import { digitOf, latinLetter, moveKey } from "./latin";

test("a key gives its Latin letter, and on another alphabet the one at its place", () => {
  expect(latinLetter({ key: "t", code: "KeyT" })).toBe("t");
  expect(latinLetter({ key: "е", code: "KeyT" })).toBe("t");
  expect(latinLetter({ key: "Е", code: "KeyT" })).toBe("T");
  // A Latin layout that moves its letters types what is printed.
  expect(latinLetter({ key: "z", code: "KeyY" })).toBe("z");
});

test("what is no letter, or stands where Latin has none, gives nothing", () => {
  expect(latinLetter({ key: "Enter", code: "Enter" })).toBeNull();
  expect(latinLetter({ key: "1", code: "Digit1" })).toBeNull();
  expect(latinLetter({ key: "ж", code: "Semicolon" })).toBeNull();
  expect(latinLetter({ key: "Dead", code: "KeyE" })).toBeNull();
});

test("a field of moves takes the inverse mark from the key the apostrophe is on", () => {
  expect(moveKey({ key: "э", code: "Quote" })).toBe("'");
  expect(moveKey({ key: "Э", code: "Quote" })).toBe("'");
  expect(moveKey({ key: "'", code: "Quote" })).toBeNull();
  expect(moveKey({ key: "к", code: "KeyR" })).toBe("r");
});

test("a digit answers from the row over the letters on a French layout too", () => {
  expect(digitOf({ key: "&", code: "Digit1", shiftKey: false })).toBe("1");
  expect(digitOf({ key: "1", code: "Digit1", shiftKey: true })).toBe("1");
  expect(digitOf({ key: "4", code: "Numpad4", shiftKey: false })).toBe("4");
  expect(digitOf({ key: "!", code: "Digit1", shiftKey: true })).toBeNull();
  expect(digitOf({ key: "t", code: "KeyT", shiftKey: false })).toBeNull();
});
