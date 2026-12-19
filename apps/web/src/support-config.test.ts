import { describe, expect, it } from "vitest";
import { SUPPORT_COFFEE_URL, supportLinks } from "./support-config";
import { textFor } from "./text";

describe("Support's links", () => {
  const words = textFor("en").settings;

  it("leave the star and the coffee out of the iPhone and iPad app", () => {
    expect(supportLinks(words, true)).toEqual([
      [
        "Report a problem or suggest a feature",
        "https://github.com/sa1ntsinner/cubehaus/issues/new",
      ],
    ]);
  });

  it("keep all three on the website and the desktop", () => {
    expect(supportLinks(words, false).map(([, url]) => url)).toEqual([
      "https://github.com/sa1ntsinner/cubehaus/issues/new",
      "https://github.com/sa1ntsinner/cubehaus",
      SUPPORT_COFFEE_URL,
    ]);
  });
});
