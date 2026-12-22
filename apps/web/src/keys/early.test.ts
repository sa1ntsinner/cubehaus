import { expect, test } from "vitest";
import { addEarlyKey, type EarlyKeys } from "./early";

test("letters typed before the sheet is there are kept, up to the Enter that ends them", () => {
  const early: EarlyKeys = { text: "", entered: false };
  const press = (key: string, more = {}) =>
    addEarlyKey(early, {
      key,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      ...more,
    });
  expect(press("Enter")).toBe(true);
  expect(early.entered).toBe(false);
  for (const key of ["T", "o", "x", "Backspace", "u", "r"]) press(key);
  // The way out and a shortcut are not text.
  expect(press("Escape")).toBe(false);
  expect(press("k", { metaKey: true })).toBe(false);
  press("Enter");
  expect(press("a")).toBe(false);
  expect(early).toEqual({ text: "Tour", entered: true });
});
