import { expect, it } from "vitest";
import { browserLanguage } from "./browser-language";

it("is Russian only when the browser's first language is", () => {
  expect(browserLanguage(["ru-RU", "en-US"])).toBe("ru");
  expect(browserLanguage(["ru"])).toBe("ru");
  expect(browserLanguage(["en-GB", "ru-RU"])).toBe("en");
  expect(browserLanguage(["de-DE", "ru"])).toBe("en");
  expect(browserLanguage([], "ru-RU")).toBe("ru");
  expect(browserLanguage(undefined, undefined)).toBe("en");
});
