import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { createAppState } from "../app-state";
import { createPendingJournal, memoryStorage } from "../db/pending";
import { textFor } from "../text";
import { SolveHistory } from "./SolveHistory";
import { SolveList } from "./SolveList";

test.each(["en", "ru"] as const)(
  "the %s list is cards under their days, said with their dates, and no averages",
  (lang) => {
    const day = (date: number, hour: number) =>
      new Date(2024, 11, date, hour).getTime();
    const solves = Array.from({ length: 14 }, (_, index) => ({
      id: String(index),
      event: "333",
      sessionId: "main",
      startedAt: index < 6 ? day(25, 10 + index) : day(26, 4 + index),
      timeMs: index === 0 ? 10000 : 12980,
      plus2: index === 12 ? 1 : 0,
      dnf: index === 11,
      scramble: "R U",
      inspectionMs: null,
      comment: index === 13 ? "Pair" : null,
      input: "touch",
    }));
    const app = createAppState(
      createPendingJournal(
        memoryStorage([["cubehaus.pending", JSON.stringify(solves)]]),
      ),
      () => {},
    );
    const props = { app, view: app.view, words: textFor(lang), phone: true };
    const row = renderToStaticMarkup(
      createElement(SolveList, {
        ...props,
        onMove: () => {},
        onHistory: () => {},
      }),
    );
    expect(row).toContain(
      `aria-label="${lang === "ru" ? "Все сборки" : "All solves"}"`,
    );
    expect(row.match(/data-card/g)).toHaveLength(3);
    const sheet = renderToStaticMarkup(
      createElement(SolveHistory, {
        ...props,
        onClose: () => {},
        onRepeat: () => {},
      }),
    );
    expect(sheet.match(/data-card/g)).toHaveLength(14);
    expect(sheet.match(/data-part="history-day"/g)).toHaveLength(2);
    expect(sheet).not.toMatch(/ao5|ao12/);
    const said = lang === "ru" ? "26 декабря 2024" : "26 December 2024";
    expect(sheet).toContain(`aria-label="12.98, ${said}, Pair"`);
    expect(sheet).toContain(`aria-label="14.98, +2, ${said}"`);
    expect(sheet).toContain('data-part="history-time">DNF<');
    expect(sheet).toContain('data-part="card-note">12.98<');
    expect(sheet).toContain('data-part="card-note">+2<');
  },
);
