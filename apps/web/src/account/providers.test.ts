import { describe, expect, it } from "vitest";
import { offeredProviders, readAvailability } from "./providers";

describe("offeredProviders", () => {
  it("offers only what the server is set up for, Apple first, Google after it", () => {
    expect(offeredProviders(["wca", "google", "github", "apple"])).toEqual([
      "apple",
      "google",
      "github",
      "wca",
    ]);
    expect(offeredProviders(["wca", "google"])).toEqual(["google", "wca"]);
    expect(offeredProviders([])).toEqual([]);
  });

  it("before the server has answered, offers nothing it may not have", () => {
    expect(offeredProviders(null)).toEqual([]);
  });
});

describe("readAvailability", () => {
  it("keeps only known providers from an answer", () => {
    expect(
      readAvailability({ providers: ["google", "myspace", 3], email: true }),
    ).toEqual({ providers: ["google"], email: true });
    expect(readAvailability({ providers: "google" })).toBeNull();
    expect(readAvailability(null)).toBeNull();
  });
});
