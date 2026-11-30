import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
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
      `${data} › ${s.restore} › ${s.restoreChoose}`,
      `${data} › ${s.importFrom} › ${s.restoreChoose}`,
      `${data} › ${s.version}`,
    ])
      expect(part, language).toContain(path);
  }
});
