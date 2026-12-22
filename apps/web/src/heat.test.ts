import { expect, test } from "vitest";
import { heatOf } from "./heat";

test("a value's colour: the fastest green, the slowest coral, between them two tokens mixed", () => {
  expect(heatOf(0)).toBe("var(--heat-1)");
  expect(heatOf(1)).toBe("var(--heat-5)");
  expect(heatOf(0.5)).toBe("var(--heat-3)");
  expect(heatOf(0.125)).toBe(
    "color-mix(in oklch, var(--heat-1) 50%, var(--heat-2))",
  );
  expect(heatOf(0.9)).toBe(
    "color-mix(in oklch, var(--heat-4) 40%, var(--heat-5))",
  );
  // Out of range, or no value: held at the ends.
  expect(heatOf(-1)).toBe("var(--heat-1)");
  expect(heatOf(2)).toBe("var(--heat-5)");
  expect(heatOf(Number.NaN)).toBe("var(--heat-1)");
});
