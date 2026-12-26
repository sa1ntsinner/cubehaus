import { expect, test, vi } from "vitest";
import { dateFormat, dayAndTime, numberFormat } from "./intl";
import { monthSpan } from "./progress-chart";
import { daysOf } from "./screens/AverageWindow";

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

test("a range of days keeps its short dash where the browser would write a long one", () => {
  const real = Intl.DateTimeFormat.prototype.formatRange;
  const spy = vi
    .spyOn(Intl.DateTimeFormat.prototype, "formatRange")
    .mockImplementation(function (this: Intl.DateTimeFormat, from, to) {
      return real.call(this, from, to).replaceAll("–", "—");
    });
  const at = (day: number) => new Date(2025, 10, day, 15).getTime();
  expect(daysOf(at(3), at(5), "ru")).toBe("3–5 нояб. 2025");
  spy.mockRestore();
});

test("a Russian date has one form: a short month with its point, the year bare", () => {
  const at = (year: number, month: number, day: number) =>
    new Date(year, month - 1, day, 15, 4).getTime();
  const old = new Date().getFullYear() - 1;
  expect(dayAndTime(at(old, 11, 3), "ru")).toBe(`3 нояб. ${old}, 15:04`);
  expect(dayAndTime(at(old + 1, 11, 3), "ru")).toBe("3 нояб., 15:04");
  expect(daysOf(at(old, 11, 3), at(old, 11, 5), "ru")).toBe(`3–5 нояб. ${old}`);
  expect(daysOf(at(old, 11, 3), at(old, 12, 5), "ru")).toBe(
    `3 нояб. – 5 дек. ${old}`,
  );
  expect(monthSpan("2026-07-01", "2026-11-22", "ru")).toBe("июль – нояб. 2026");
  expect(monthSpan("2025-11-01", "2026-02-22", "ru")).toBe(
    "нояб. 2025 – февр. 2026",
  );
  expect(monthSpan("2026-07-01", "2026-11-22", "en-GB")).toBe("Jul – Nov 2026");
});
