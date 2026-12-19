import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { createAppState } from "../app-state";
import { createPendingJournal, memoryStorage } from "../db/pending";
import { textFor } from "../text";
import { historyColumns, historyValues } from "./history-columns";
import { SolveHistory } from "./SolveHistory";
import { SolveList } from "./SolveList";

test("the session sets the columns, even while filtering to one solve", () => {
  expect(historyColumns("333", 4)).toBe("clock");
  expect(historyColumns("333", 5)).toBe("five");
  expect(historyColumns("333", 12)).toBe("both");
  for (const event of ["333fm", "333mbf"] as const)
    expect(historyColumns(event, 100)).toBe("clock");
});
test("distinguish an unavailable window from a DNF, preserving precision", () => {
  expect(historyValues("both", NaN, Infinity, 3)).toEqual(["—", "DNF"]);
  expect(historyValues("five", 12876.6, 15000, 3)).toEqual(["12.877"]);
  expect(historyValues("clock", 12000, 13000, 2)).toEqual([]);
});

test.each(["en", "ru"] as const)(
  "the %s phone sheet keeps annotations and both rolling averages",
  (lang) => {
    const solves = Array.from({ length: 14 }, (_, index) => ({
      id: String(index),
      event: "333",
      sessionId: "main",
      startedAt: index,
      timeMs: 12980,
      plus2: 0,
      dnf: false,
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
    const props = { app, view: app.view, words: textFor(lang) };
    const list = renderToStaticMarkup(
      createElement(SolveList, {
        ...props,
        onMove: () => {},
        onSplit: () => {},
        onHistory: () => {},
      }),
    );
    expect(list).toContain(lang === "ru" ? "Все<svg" : "All<svg");
    const sheet = renderToStaticMarkup(
      createElement(SolveHistory, {
        ...props,
        detents: "half",
        onClose: () => {},
        onRepeat: () => {},
      }),
    );
    expect(sheet).toContain('data-part="history-handle" aria-expanded="false"');
    expect(sheet).toContain('data-columns="both"');
    expect(sheet).toContain('data-part="history-ao12">12.98');
    expect(sheet).toContain('data-part="history-ao5">12.98');
    expect(sheet).toContain('data-part="history-comment">Pair');
    expect(sheet).toContain(lang === "ru" ? "Время" : "Time");
  },
);
