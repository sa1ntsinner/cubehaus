import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { textFor } from "../text";
import { UndoImport } from "./Import";

it("takes an import back with one button and no words about it", () => {
  for (const [language, name] of [
    ["en", "Undo import"],
    ["ru", "Отменить импорт"],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(UndoImport, {
        words: textFor(language),
        disabled: false,
        onUndo: () => {},
      }),
    );
    expect(html.replace(/<[^>]+>/g, "")).toBe(name);
    expect(html.match(/<button/g)).toHaveLength(1);
  }
});
