import { expect, test } from "vitest";
import { caseByNumber, stepCase } from "./f2l-cases";

test("the arrows walk the grid of cases; Home and End go to its ends", () => {
  expect(stepCase(0, "ArrowRight", 41)).toBe(1);
  expect(stepCase(0, "ArrowLeft", 41)).toBe(0);
  expect(stepCase(40, "ArrowRight", 41)).toBe(40);
  expect(stepCase(17, "Home", 41)).toBe(0);
  expect(stepCase(17, "End", 41)).toBe(40);
  expect(stepCase(17, "Enter", 41)).toBeNull();
});

test("typing a case's number finds it, two digits within a moment", () => {
  const labels = Array.from({ length: 41 }, (_, i) => `F2L ${i + 1}`);
  expect(caseByNumber("7", labels)).toBe(6);
  expect(caseByNumber("41", labels)).toBe(40);
  expect(caseByNumber("42", labels)).toBeNull();
  expect(caseByNumber("0", labels)).toBeNull();
  expect(caseByNumber("", labels)).toBeNull();
});

test("vertical arrows follow rendered rows across headings and incomplete groups", async () => {
  const { verticalCase } = await import("./f2l-cases");
  const cells = [
    { left: 10, top: 0 },
    { left: 100, top: 0 },
    { left: 10, top: 144 },
    { left: 100, top: 144 },
    { left: 190, top: 144 },
    { left: 10, top: 245 },
  ];
  expect(verticalCase(cells, 0, 1)).toBe(2);
  expect(verticalCase(cells, 4, -1)).toBe(1);
  expect(verticalCase(cells, 3, 1)).toBe(5);
  expect(verticalCase(cells, 1, -1)).toBe(1);
  expect(verticalCase(cells, 5, 1)).toBe(5);
});
