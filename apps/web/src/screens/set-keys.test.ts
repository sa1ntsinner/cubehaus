import { expect, test } from "vitest";
import { cardAfter, cardTyped, typedKeys } from "./set-keys";

/** Two groups side by side over a third: 3 and 2 cards, then 4, the last row lower. */
const place = (left: number, top: number) => ({
  left,
  top,
  width: 90,
  height: 120,
});
const PLACES = [
  place(0, 0),
  place(100, 0),
  place(200, 0),
  place(340, 0),
  place(440, 0),
  place(0, 200),
  place(100, 200),
  place(200, 200),
  place(300, 200),
  place(0, 330),
];

test("arrows go by the picture", () => {
  expect(cardAfter("ArrowRight", 2, PLACES)).toBe(3);
  expect(cardAfter("ArrowLeft", 5, PLACES)).toBe(4);
  expect(cardAfter("ArrowDown", 1, PLACES)).toBe(6);
  expect(cardAfter("ArrowDown", 4, PLACES)).toBe(8);
  expect(cardAfter("ArrowUp", 9, PLACES)).toBe(5);
  expect(cardAfter("ArrowDown", 8, PLACES)).toBe(9);
});

test("an arrow at an edge stays, Home and End go to the ends", () => {
  expect(cardAfter("ArrowLeft", 0, PLACES)).toBe(0);
  expect(cardAfter("ArrowUp", 3, PLACES)).toBe(3);
  expect(cardAfter("ArrowDown", 9, PLACES)).toBe(9);
  expect(cardAfter("Home", 7, PLACES)).toBe(0);
  expect(cardAfter("End", 0, PLACES)).toBe(9);
  expect(cardAfter("a", 0, PLACES)).toBeNull();
  // Nothing in hand yet: the first card.
  expect(cardAfter("ArrowDown", -1, PLACES)).toBe(0);
});

const CARDS = [
  { name: "PLL", group: "3×3" },
  { name: "OLL", group: "3×3" },
  { name: "WV F' U F", group: "3×3 advanced" },
  { name: "OLLCP", group: "3×3 advanced" },
  { name: "Второй блок", group: "Roux" },
  { name: "OLL", group: "2×2" },
  { name: "PBL", group: "2×2" },
  { name: "L2C", group: "4×4" },
];

test("a word goes to the set or the puzzle it begins", () => {
  expect(cardTyped("ollc", CARDS, 0)).toBe(3);
  expect(cardTyped("wvf", CARDS, 0)).toBe(2);
  expect(cardTyped("4", CARDS, 0)).toBe(7);
  expect(cardTyped("2x2p", CARDS, 0)).toBe(6);
  expect(cardTyped("roux", CARDS, 0)).toBe(4);
  expect(cardTyped("вто", CARDS, 0)).toBe(4);
  expect(cardTyped("x", CARDS, 0)).toBe(-1);
});

test("a letter pressed again goes on to the next one", () => {
  expect(cardTyped("o", CARDS, 0)).toBe(1);
  expect(cardTyped("oo", CARDS, 1)).toBe(3);
  expect(cardTyped("ooo", CARDS, 3)).toBe(5);
  expect(cardTyped("o", CARDS, 5)).toBe(1);
  // A longer word stays on the card it already names.
  expect(cardTyped("oll", CARDS, 1)).toBe(1);
});

test("a key gives its letter and the Latin one under it", () => {
  expect(typedKeys("з", "KeyP")).toEqual({ word: "з", key: "p" });
  expect(typedKeys("4", "Digit4")).toEqual({ word: "4", key: "4" });
  expect(typedKeys("Enter", "Enter")).toBeNull();
  expect(typedKeys("Shift", "ShiftLeft")).toBeNull();
});
