import { expect, it } from "vitest";
import { letter, linkSeconds, mailLanguage } from "../../server/mails";

const from = (language?: string) =>
  new Request("https://cubehaus.app/api/auth/register", {
    headers: language ? { "accept-language": language } : {},
  });

it("writes in the app's language, else in the browser's first", () => {
  expect(mailLanguage(from("en-US,ru;q=0.8"), "ru")).toBe("ru");
  expect(mailLanguage(from("ru-RU,ru;q=0.9,en;q=0.8"), "en")).toBe("en");
  expect(mailLanguage(from("ru-RU,ru;q=0.9,en;q=0.8"), undefined)).toBe("ru");
  expect(mailLanguage(from("de,ru;q=0.5"), undefined)).toBe("en");
  expect(mailLanguage(from(), "<b>")).toBe("en");
});

it("says how long the link works, as long as it does", () => {
  const link = "https://cubehaus.app/?account=verify#token=0";
  expect(linkSeconds).toEqual({ verify: 24 * 3600, reset: 30 * 60 });
  expect(letter("verify", "ru", link).text).toContain("действует 24 часа");
  expect(letter("verify", "en", link).text).toContain("works for 24 hours");
  expect(letter("reset", "ru", link).text).toContain("действует 30 минут");
  expect(letter("reset", "en", link).text).toContain("works for 30 minutes");
  // Alone on its line, so a mail program takes the whole address and nothing more.
  expect(letter("reset", "ru", link).text.split("\n")).toContain(link);
});
