import type { Solve } from "@cubehaus/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { createAppState } from "../app-state";
import { createPendingJournal, memoryStorage } from "../db/pending";
import { textFor } from "../text";
import { AverageWindow } from "./AverageWindow";

// Even with a saved sub-10 target, this card describes the finished window.
vi.mock("./ProgressTarget", () => ({ useTarget: () => [10_000] }));

test.each(["en", "ru"] as const)(
  "the latest ao5 only shows completed results in %s",
  (lang) => {
    const solves = Array.from(
      { length: 5 },
      (_, i): Solve => ({
        id: String(i),
        event: "333",
        sessionId: "main",
        startedAt: i,
        timeMs: 8450 + i * 100,
        plus2: i === 1 ? 1 : 0,
        dnf: i === 4,
        scramble: "F2 U' R",
        inspectionMs: null,
        comment: null,
        input: "touch",
      }),
    );
    const app = createAppState(
      createPendingJournal(memoryStorage([])),
      () => {},
    );
    const html = renderToStaticMarkup(
      createElement(AverageWindow, {
        app,
        view: app.view,
        words: textFor(lang),
        opener: null,
        onClose: () => {},
        request: {
          name: "ao5",
          best: false,
          next: true,
          solve: solves[4] as Solve,
          solves,
          endNo: 5,
        },
      }),
    );
    expect(html.match(/data-action="average-solve"/g)).toHaveLength(5);
    // Read as text: the brackets and the + are spans of their own (they hang outside).
    const read = html.replace(/<[^>]*>/g, "");
    expect(read).toContain("(DNF)");
    expect(read).toContain("10.55+");
    expect(html).not.toContain("data-possible");
  },
);
