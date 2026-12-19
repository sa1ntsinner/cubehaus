import { describe, expect, test } from "vitest";
import { formatRunning, inspectionDisplay, nextDigit } from "./running";

describe("the running display", () => {
  test("tenths are truncated", () => {
    expect(formatRunning(12_678, "tenths")).toBe("12.6");
    expect(formatRunning(62_350, "tenths")).toBe("1:02.3");
  });
  test("hundredths, seconds and hidden", () => {
    expect(formatRunning(12_678, "hundredths")).toBe("12.67");
    expect(formatRunning(12_678, "seconds")).toBe("12");
    expect(formatRunning(12_678, "hidden")).toBe("…");
  });
  test("a long solve reads as a stopwatch, minutes then hours, in every mode", () => {
    expect(formatRunning(59_990, "seconds")).toBe("59");
    expect(formatRunning(60_000, "seconds")).toBe("1:00");
    expect(formatRunning(242_870, "seconds")).toBe("4:02");
    expect(formatRunning(242_870, "tenths")).toBe("4:02.8");
    expect(formatRunning(242_870, "hundredths")).toBe("4:02.87");
    expect(formatRunning(3_599_999, "tenths")).toBe("59:59");
    expect(formatRunning(3_600_000, "seconds")).toBe("1:00:00");
    expect(formatRunning(3_723_450, "hundredths")).toBe("1:02:03");
    expect(formatRunning(3_723_450, "hidden")).toBe("…");
  });
  test("Multi-Blind always shows whole seconds", () => {
    expect(formatRunning(242_870, "hundredths", "333mbf")).toBe("4:02");
    expect(formatRunning(42_870, "tenths", "333mbf")).toBe("42");
    expect(formatRunning(3_723_450, "tenths", "333mbf")).toBe("1:02:03");
    expect(formatRunning(42_870, "hidden", "333mbf")).toBe("…");
    expect(formatRunning(242_870, "hundredths", "777")).toBe("4:02.87");
  });
  test("from 10:00 every mode shows whole seconds", () => {
    expect(formatRunning(729_990, "tenths")).toBe("12:09");
    expect(formatRunning(729_990, "hundredths")).toBe("12:09");
  });
});

describe("C1: the inspection count", () => {
  test("whole seconds, bands at 8 and 12", () => {
    expect(inspectionDisplay(7_999)).toEqual({
      text: "7",
      band: "clean",
      penalty: "ok",
    });
    expect(inspectionDisplay(8_000)).toMatchObject({ text: "8", band: "warn" });
    expect(inspectionDisplay(11_999)).toMatchObject({ band: "warn" });
    expect(inspectionDisplay(12_000)).toMatchObject({
      text: "12",
      band: "late",
    });
  });
  test("A4d1: 14.999 is clean, 15.00 is +2, 16.999 is +2, 17.00 is DNF", () => {
    expect(inspectionDisplay(14_999)).toMatchObject({
      text: "14",
      penalty: "ok",
    });
    expect(inspectionDisplay(15_000)).toMatchObject({
      text: "+2",
      penalty: "plus2",
    });
    expect(inspectionDisplay(16_999)).toMatchObject({
      text: "+2",
      penalty: "plus2",
    });
    expect(inspectionDisplay(17_000)).toMatchObject({
      text: "DNF",
      penalty: "dnf",
    });
  });
});

test("the drill wakes only for a new digit, including after a delayed frame", () => {
  expect(nextDigit(2217.4, "seconds")).toBe(783);
  expect(nextDigit(2217.4, "tenths")).toBe(83);
  expect(nextDigit(2217.4, "hundredths")).toBe(3);
  expect(nextDigit(600000, "hundredths")).toBe(1000);
  expect(nextDigit(200, "hidden")).toBeNull();
});
