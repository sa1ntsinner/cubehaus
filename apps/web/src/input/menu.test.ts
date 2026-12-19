import { expect, test } from "vitest";
import { menuIndex, menuRoom } from "./menu";

test("actions share a keyboard loop, ignoring unhandled keys", () => {
  expect(menuIndex(0, "ArrowUp", 4)).toBe(3);
  expect(menuIndex(3, "ArrowDown", 4)).toBe(0);
  expect(menuIndex(1, "End", 4)).toBe(3);
  expect(menuIndex(2, "Home", 4)).toBe(0);
  expect(menuIndex(0, "Enter", 4)).toBeNull();
  expect(menuIndex(-1, "ArrowUp", 0)).toBeNull();
  expect(menuIndex(-1, "ArrowUp", 4)).toBe(3);
});
test("menus prefer the requested side and flip only when there is more usable room", () => {
  expect(menuRoom("below", 120, 180, 144)).toEqual({
    above: false,
    height: 168,
  });
  expect(menuRoom("above", 80, 220, 140)).toEqual({
    above: false,
    height: 208,
  });
  expect(menuRoom("below", 220, 90, 160)).toEqual({ above: true, height: 208 });
  expect(menuRoom("above", 95, 80, 330)).toEqual({ above: true, height: 83 });
});
