import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { hardwareWords } from "./hardware/words";
import { casesNamed, loadNamed } from "./learn/find-cases";
import { learnWords } from "./learn/words";
import { lessonOf } from "./pair-lesson";
import { textFor } from "./text";

// The support page names the app's rows; a renamed row must not leave it pointing nowhere.
it("the support page names Settings rows as the app does, in both languages", () => {
  const page = readFileSync(
    new URL("../public/support.html", import.meta.url),
    "utf8",
  );
  const ru = page.indexOf('<div id="ru"');
  for (const [language, part] of [
    ["en", page.slice(0, ru)],
    ["ru", page.slice(ru)],
  ] as const) {
    const s = textFor(language).settings;
    const data = `${s.title} › ${s.sections.data}`;
    for (const path of [
      `${data} › ${s.backup} › ${s.backupSave}`,
      `${data} › ${s.importFrom} › ${s.restoreChoose}`,
      `${data} › ${s.pages.about} › ${s.version}`,
      `${s.title} › ${s.sections.timer} › ${hardwareWords(language).input}`,
      `${s.title} › ${s.sections.timer} › ${s.pages.device} › ${s.smartCube}`,
      `${textFor(language).sessions} › ${textFor(language).switcher.trashView}`,
    ])
      expect(part, language).toContain(path);
  }
});

it("what the support page says to type in Find opens the pair it links to", async () => {
  const page = readFileSync(
    new URL("../public/support.html", import.meta.url),
    "utf8",
  );
  const ru = page.indexOf('<div id="ru"');
  for (const [language, part] of [
    ["en", page.slice(0, ru)],
    ["ru", page.slice(ru)],
  ] as const) {
    const from = part.indexOf('id="lessons');
    const lessons = part.slice(from, part.indexOf("<h", from));
    expect(lessons, language).toContain(learnWords[language].title);
    expect(lessons, language).toContain(learnWords[language].find);
    const link = /href="\.\/(#[^"]+)"/.exec(lessons)?.[1] ?? "";
    const pair = lessonOf(link);
    const all = await loadNamed(textFor(language));
    const typed = [...lessons.matchAll(/<b>([^<]+)<\/b>/g)].map((m) => m[1]);
    expect(typed).toEqual(["F2L 1", "F2L 1 BL"]);
    const [first, slot] = typed.map((name) => casesNamed(all, name as string));
    expect(first?.map((found) => found.c.id)).toContain(pair?.id);
    expect(slot).toHaveLength(1);
    expect(slot?.[0]?.name).toBe("F2L 1 BL");
  }
});
