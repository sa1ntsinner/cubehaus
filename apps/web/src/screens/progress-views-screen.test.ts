import {
  formatAverage,
  formatMoves,
  formatTime,
  type ResultKind,
} from "@cubehaus/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { spreadOf } from "../progress-views";
import { textFor } from "../text";
import { ProgressHours, ProgressSpread } from "./ProgressViews";

// A phone's plot: without a page there is nothing to measure.
vi.mock("./useProgressSize", () => ({
  useProgressSize: () => ({ ref: { current: null }, width: 358, height: 240 }),
}));

function spreadMarkup(
  values: readonly number[],
  kind: ResultKind,
  language: "en" | "ru" = "en",
) {
  const spread = spreadOf(values, kind);
  if (!spread) throw new Error("No spread");
  const moves = kind === "moves";
  return renderToStaticMarkup(
    createElement(ProgressSpread, {
      spread,
      moves,
      format: moves ? formatMoves : formatTime,
      average: moves
        ? (value: number) => formatMoves(value, { mean: true })
        : formatAverage,
      keymap: {} as never,
      numbers: new Intl.NumberFormat("en"),
      labels: textFor(language).progress,
    }),
  );
}

test("the median and the mean are rounded as every average is, and keep half a move", () => {
  const times = [...Array(10).fill(12_340), ...Array(10).fill(12_350)];
  expect(spreadMarkup(times, "time")).toContain("median 12.35, mean 12.35.");
  const moves = [...Array(10).fill(27), ...Array(10).fill(28)];
  expect(spreadMarkup(moves, "moves")).toContain("median 27.50, mean 27.50.");
  expect(spreadMarkup([...moves, 28], "moves")).toContain("median 28, mean");
});

test("a plot cut at its slow end says so, wherever the median stands", () => {
  // The median far left, in the middle, and near the plot's end.
  for (const fast of [0, 20, 45]) {
    const times = [
      ...Array.from({ length: fast }, (_, i) => 6000 + i * 100),
      ...Array.from({ length: 60 }, (_, i) => 11_000 + i * 50),
      95_000,
    ];
    expect(spreadMarkup(times, "time")).toMatch(/>1 over \d+(\.\d+)?</);
  }
});

test("the fastest hour is named and ringed only where the solves bear it out", () => {
  const slots = Array.from({ length: 24 }, (_, hour) =>
    hour === 9
      ? { count: 40, mean: 12_000 }
      : hour === 19
        ? { count: 30, mean: 12_400 }
        : { count: 0, mean: null },
  );
  const markup = (fastest: number | null) =>
    renderToStaticMarkup(
      createElement(ProgressHours, {
        slots,
        fastest,
        format: formatAverage,
        keymap: {} as never,
        numbers: new Intl.NumberFormat("en"),
        labels: textFor("en").progress,
      }),
    );
  const named = markup(9);
  expect(named).toContain("progress-ring");
  expect(named).toContain("09:00–10:00</b><small> fastest");
  const unnamed = markup(null);
  expect(unnamed).not.toContain('data-part="progress-ring"');
  expect(unnamed.toLowerCase()).not.toContain("fastest");
  // Both ends say their value all the same.
  for (const value of [">12.00<", ">12.40<"]) expect(unnamed).toContain(value);
});

test("Fewest Moves are fewer and more, not faster and longer, and a bar holds whole counts", () => {
  const moves = [
    ...Array.from({ length: 40 }, (_, i) => 26 + (i % 6)),
    ...[33, 60],
  ];
  const ru = spreadMarkup(moves, "moves", "ru");
  expect(ru).toMatch(/>\d+% меньше 28</);
  expect(ru).toContain(">1 больше 33<");
  expect(ru).not.toMatch(/быстрее|медленнее/);
  const en = spreadMarkup(moves, "moves");
  expect(en).toContain(">1 over 33<");
  expect(en).toContain("<li>26: 7 solves</li>");
  // Times keep their words.
  expect(
    spreadMarkup(
      moves.map((n) => n * 1000),
      "time",
      "ru",
    ),
  ).toMatch(/быстрее 28<.*медленнее 34</);
});
