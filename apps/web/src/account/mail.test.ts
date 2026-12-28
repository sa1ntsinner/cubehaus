import { expect, test } from "vitest";
import { linkMail, mailFrom, mailLanguage } from "../../server/mail";

const link = "https://cubehaus.app/?account=reset#token=0f0f";

test("a mail comes in the language the browser asks for", () => {
  expect(mailLanguage("ru-RU,ru;q=0.9,en-US;q=0.8")).toBe("ru");
  expect(mailLanguage("en-GB,en;q=0.9,ru;q=0.8")).toBe("en");
  expect(mailLanguage("de-DE,ru;q=0.5,en;q=0.7")).toBe("en");
  expect(mailLanguage("de")).toBe("en");
  expect(mailLanguage(null)).toBe("en");
});

test("the app's own language wins over the browser's, and anything else is ignored", () => {
  expect(mailLanguage("en-GB", "ru")).toBe("ru");
  expect(mailLanguage("ru-RU", "en")).toBe("en");
  expect(mailLanguage("ru-RU", "de")).toBe("ru");
  expect(mailLanguage("ru-RU", { ru: 1 })).toBe("ru");
});

test("a mailbox shows who a mail is from", () => {
  expect(mailFrom).toBe("cubehaus <no-reply@cubehaus.app>");
});

for (const language of ["en", "ru"] as const)
  for (const purpose of ["verify", "reset"] as const)
    test(`${language}, ${purpose}: both parts say the same, the link once in each`, () => {
      const mail = linkMail({ purpose, link, language, minutes: 30 });
      expect(mail.subject).toContain("cubehaus");
      expect(mail.text.split(link)).toHaveLength(2);
      // In the set part the link is what the button opens, never written out.
      const address = link.replaceAll("&", "&amp;");
      expect(mail.html.split(address)).toHaveLength(2);
      expect(mail.html).toContain(`href="${address}"`);
      // Each paragraph of the text stands in the set part too.
      const plain = mail.html.replaceAll(/<[^>]+>/g, "\n");
      for (const line of mail.text.split("\n\n").filter((l) => l !== link))
        expect(plain).toContain(line);
      // Nothing is fetched, and the ground and the words are the reader's own.
      expect(mail.html).not.toMatch(/<img|<link|url\(|http:\/\//);
      expect(mail.html.match(/background-color/g)).toHaveLength(1);
      expect(mail.text).toContain(
        language === "ru" ? "30 минут" : "30 minutes",
      );
    });

test("a day is said in hours, and what is added is escaped", () => {
  const mail = linkMail({
    purpose: "verify",
    link,
    language: "ru",
    minutes: 1440,
    more: ["<b>x</b>"],
  });
  expect(mail.text).toContain("в течение 24 часов");
  expect(mail.html).toContain("&lt;b&gt;x&lt;/b&gt;");
});
