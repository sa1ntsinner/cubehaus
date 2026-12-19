import { expect, test } from "vitest";
import {
  followsDynamicType,
  forcedType,
  historyRowHeight,
  typeFactor,
} from "./type-size";

test("the system's body size becomes a factor of the default 17 px, held to 0.9–1.35", () => {
  expect(typeFactor(17)).toBe(1);
  expect(typeFactor(19)).toBe(1.12);
  expect(typeFactor(21)).toBe(1.24);
  expect(typeFactor(14)).toBe(0.9);
  expect(typeFactor(28)).toBe(1.35);
  expect(typeFactor(53)).toBe(1.35);
  expect(typeFactor(Number.NaN)).toBe(1);
  expect(typeFactor(0)).toBe(1);
});

test("a test build's ?type= is taken as the factor, held the same way", () => {
  expect(forcedType("?state=settings&type=1.35")).toBe(1.35);
  expect(forcedType("?type=2")).toBe(1.35);
  expect(forcedType("?type=0.5")).toBe(0.9);
  expect(forcedType("?type=big")).toBeNull();
  expect(forcedType("?state=settings")).toBeNull();
});

test("only an iPhone or iPad follows: a Mac's keyword is its own fixed size", () => {
  const iphone =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15";
  const mac =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
  expect(
    followsDynamicType({ userAgent: iphone, maxTouchPoints: 5 }, false),
  ).toBe(true);
  expect(followsDynamicType({ userAgent: mac, maxTouchPoints: 5 }, false)).toBe(
    true,
  );
  expect(followsDynamicType({ userAgent: mac, maxTouchPoints: 0 }, false)).toBe(
    false,
  );
  expect(
    followsDynamicType(
      { userAgent: "Android Chrome", maxTouchPoints: 5 },
      false,
    ),
  ).toBe(false);
  expect(followsDynamicType({ userAgent: mac, maxTouchPoints: 0 }, true)).toBe(
    true,
  );
});

test("history rows reserve extra space for text while preserving the thumb target", () => {
  expect([0.9, 1, 1.12, 1.35].map(historyRowHeight)).toEqual([44, 44, 50, 60]);
});
