import { expect, test } from "vitest";
import { caseByNumber, stepCase } from "./f2l-cases";

test("the arrows walk the grid of cases; Home and End go to its ends", () => {
  // 41 cases, 6 to a row.
  expect(stepCase(0, "ArrowRight", 6, 41)).toBe(1);
  expect(stepCase(0, "ArrowLeft", 6, 41)).toBe(0);
  expect(stepCase(2, "ArrowDown", 6, 41)).toBe(8);
  expect(stepCase(8, "ArrowUp", 6, 41)).toBe(2);
  expect(stepCase(2, "ArrowUp", 6, 41)).toBe(2);
  // Down past the last full row stops on the last case.
  expect(stepCase(38, "ArrowDown", 6, 41)).toBe(40);
  expect(stepCase(40, "ArrowRight", 6, 41)).toBe(40);
  expect(stepCase(17, "Home", 6, 41)).toBe(0);
  expect(stepCase(17, "End", 6, 41)).toBe(40);
  expect(stepCase(17, "Enter", 6, 41)).toBeNull();
});

test("typing a case's number finds it, two digits within a moment", () => {
  const labels = Array.from({ length: 41 }, (_, i) => `F2L ${i + 1}`);
  expect(caseByNumber("7", labels)).toBe(6);
  expect(caseByNumber("41", labels)).toBe(40);
  expect(caseByNumber("42", labels)).toBeNull();
  expect(caseByNumber("0", labels)).toBeNull();
  expect(caseByNumber("", labels)).toBeNull();
});
