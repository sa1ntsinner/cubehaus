import { expect, test } from "vitest";
import { dateFormat, numberFormat } from "./intl";

test("a formatter is built once per locale and options, and formats as its own would", () => {
  const options = { day: "numeric", month: "short", timeZone: "UTC" } as const;
  const first = dateFormat("en-GB", options);
  expect(dateFormat("en-GB", { ...options })).toBe(first);
  expect(dateFormat("ru", options)).not.toBe(first);
  expect(dateFormat("en-GB", { ...options, year: "numeric" })).not.toBe(first);
  // An option left undefined is the option left out.
  expect(dateFormat("en-GB", { ...options, year: undefined })).toBe(first);
  const at = Date.UTC(2026, 10, 18);
  expect(first.format(at)).toBe(
    new Intl.DateTimeFormat("en-GB", options).format(at),
  );
  expect(numberFormat("en-GB")).toBe(numberFormat("en-GB"));
  expect(numberFormat("en-GB").format(100000)).toBe("100,000");
  expect(numberFormat("en", { useGrouping: false }).format(100000)).toBe(
    "100000",
  );
});
