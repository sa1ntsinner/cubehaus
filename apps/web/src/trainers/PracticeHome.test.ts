import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { PracticeHome } from "./PracticeHome";
import { trainerWords } from "./words";

test.each(["ru", "en"] as const)(
  "practice menu in %s respects hidden trainers and last choice",
  (language) => {
    const ru = language === "ru";
    const element = createElement(PracticeHome, {
      ru,
      t: trainerWords[language],
      hidden: ["pll", "oll", "today"],
      routeOf: (id) => `#/trainers/${id}/practice`,
      weak: "Weak",
      library: "Learn",
      plan: "Plan",
    });
    try {
      vi.stubGlobal("localStorage", {
        getItem: () => "#/trainers/f2l/practice/keyhole",
      });
      const html = renderToStaticMarkup(element);
      expect(html).toContain(ru ? "Продолжить" : "Continue");
      expect(html).toContain(ru ? "F2L · Кейхол" : "F2L · Keyhole");
      expect(html).not.toMatch(/#\/trainers\/(pll|oll)|#\/today/);
      vi.stubGlobal("localStorage", {
        getItem: () => "#/trainers/pll/practice",
      });
      expect(renderToStaticMarkup(element)).not.toContain("practice-resume");
    } finally {
      vi.unstubAllGlobals();
    }
  },
);
