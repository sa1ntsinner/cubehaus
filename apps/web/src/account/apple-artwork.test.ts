import { describe, expect, it } from "vitest";
import { appleArtwork } from "./apple-artwork";

describe("Apple's artwork", () => {
  it("is absent without its files, as in the public tree", () => {
    expect(appleArtwork({})).toBeUndefined();
  });

  it("is absent with only some of its files", () => {
    expect(
      appleArtwork({ "./marks/apple-left-black-medium.svg": "/button.svg" }),
    ).toBeUndefined();
  });

  it("is there with all three files", () => {
    expect(
      appleArtwork({
        "./marks/apple-left-black-medium.svg": "/button.svg",
        "./marks/apple-logo-black.svg": "/black.svg",
        "./marks/apple-logo-white.svg": "/white.svg",
      }),
    ).toEqual({
      button: "/button.svg",
      light: "/black.svg",
      dark: "/white.svg",
    });
  });
});
