import type { Solve } from "@cubehaus/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { textFor } from "../text";
import { ReconTotals } from "./Reconstruction";

const said = (
  solution: string,
  language: "en" | "ru" = "en",
  event: Solve["event"] = "333",
) =>
  renderToStaticMarkup(
    createElement(ReconTotals, {
      solve: {
        id: "1",
        sessionId: "s",
        event,
        timeMs: 10_000,
        plus2: 0,
        dnf: false,
        scramble: "U'",
        startedAt: 0,
        inspectionMs: null,
        comment: null,
        input: "keyboard",
        solution,
      } as Solve,
      size: event === "444" ? 4 : 3,
      words: textFor(language),
      precision: 2,
    }),
  ).replace(/<[^>]*>/g, " ");

test("a word that is no move is named in place of the verdict on the solution", () => {
  expect(said("U")).toContain("Solved");
  expect(said("R")).not.toContain("is not a move");
  // The moves around it solve the cube, or not: the word is what is said.
  for (const moves of ["Ra U", "Ra R", "Ra"]) {
    const text = said(moves);
    expect(text).toContain("“Ra” is not a move of a 3×3.");
    expect(text).not.toContain("olved");
  }
  expect(said("Ra U", "ru")).toContain("Ra");
  expect(said("Ra U", "ru")).not.toContain("Не собрано");
  expect(said("Lq", "en", "444")).toContain("“Lq” is not a move of a 4×4.");
  expect(said("Ra Rb Ra Rc Rd")).toContain(
    "“Ra”, “Rb”, “Rc” are not moves of a 3×3.",
  );
});
