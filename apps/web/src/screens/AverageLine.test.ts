import type { Solve } from "@cubehaus/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { texts } from "../text";
import { AverageLine, isFull, selectedIn } from "./AverageLine";

const scramble = "R U R' U' F2 D L2 B' R2 U2 F' D2";
const solveOf = (over: Partial<Solve> = {}): Solve => ({
  id: "s1",
  sessionId: "p",
  event: "333",
  timeMs: 9870,
  plus2: 0,
  dnf: false,
  scramble,
  startedAt: 1,
  inspectionMs: null,
  comment: null,
  input: "keyboard",
  ...over,
});

const line = (solve: Solve, language: "en" | "ru" = "en") =>
  renderToStaticMarkup(
    createElement(AverageLine, {
      solve,
      head: createElement(
        "button",
        { type: "button", "data-action": "average-solve" },
        "9.87",
      ),
      words: texts[language],
      attributes: { "data-solve-id": solve.id },
    }),
  );

test("an average lists each solve whole up to twelve, and the compact list past them", () => {
  expect([3, 5, 12].map(isFull)).toEqual([true, true, true]);
  expect([0, 13, 50, 100, 1000].map(isFull)).toEqual([
    false,
    false,
    false,
    false,
    false,
  ]);
});

test("a line holds the head, the whole scramble in its colours and the picture's place", () => {
  const markup = line(solveOf());
  expect(markup).toContain('data-action="average-solve"');
  expect(markup).toContain('data-part="average-line-scramble"');
  // Every move is its own word, coloured by kind, so the line breaks between moves only.
  const moves = [...markup.matchAll(/data-move="(\w+)"[^>]*>([^<]+)</g)].map(
    (m) => m[2]?.replaceAll("&#x27;", "'"),
  );
  expect(moves).toEqual(scramble.split(" "));
  expect(markup).toContain('data-move="prime"');
  // Drawn once the line is in view: the place stands from the start, empty.
  expect(markup).toContain('data-part="average-line-picture"');
});

test("a reconstruction adds nothing to its line: it is read in its own window", () => {
  for (const language of ["en", "ru"] as const) {
    const markup = line(solveOf({ solution: "U R" }), language);
    expect(markup).not.toContain("recon-totals");
    expect(markup).not.toContain(texts[language].recon.tps);
  }
});

test("a puzzle with no picture gives the scramble the width: no empty frame", () => {
  const markup = line(solveOf({ event: "333mbf", scramble: "R U F" }));
  expect(markup).not.toContain("average-line-picture");
  expect(markup).not.toContain("data-picture");
  expect(markup).toContain('data-part="average-line-scramble"');
});

test("a drag that selected text in a line does not open the solve", () => {
  const node = {} as Node;
  const selection = (isCollapsed: boolean, inside: boolean) => ({
    isCollapsed,
    containsNode: () => inside,
  });
  expect(selectedIn(null, node)).toBe(false);
  expect(selectedIn(selection(true, true), node)).toBe(false);
  expect(selectedIn(selection(false, false), node)).toBe(false);
  expect(selectedIn(selection(false, true), node)).toBe(true);
});
