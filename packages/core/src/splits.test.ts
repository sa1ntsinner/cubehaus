import { expect, test } from "vitest";
import { shownParts } from "./splits";

test("the parts of a solve add up to its time as shown", () => {
  const parts = [1859, 6248, 1621, 1851].map((durationMs) => ({ durationMs }));
  const total = parts.reduce((sum, part) => sum + part.durationMs, 0);
  const sum = (precision: 2 | 3) =>
    shownParts(parts, precision).reduce(
      (all, part) => all + part.durationMs,
      0,
    );
  expect(sum(2)).toBe(Math.floor(total / 10) * 10);
  expect(sum(3)).toBe(total);
  expect(shownParts(parts).every((part) => part.durationMs % 10 === 0)).toBe(
    true,
  );
});
