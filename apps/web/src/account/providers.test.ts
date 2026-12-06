import { describe, expect, it } from "vitest";
import { offeredProviders, readAvailability } from "./providers";

describe("offeredProviders", () => {
  it("offers only what the server is set up for, Google first on the web", () => {
    expect(offeredProviders(["apple", "wca", "google"], null)).toEqual([
      "google",
      "apple",
      "wca",
    ]);
    expect(offeredProviders([], null)).toEqual([]);
  });

  it("puts Apple first in the iPhone app, beside Google", () => {
    expect(offeredProviders(["google", "apple", "github"], "phone")).toEqual([
      "apple",
      "google",
      "github",
    ]);
  });

  it("before the server has answered, offers nothing it may not have", () => {
    expect(offeredProviders(null, null)).toEqual([]);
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
