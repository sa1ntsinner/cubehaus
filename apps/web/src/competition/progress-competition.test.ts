import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { ProgressCompetition } from "./ProgressCompetition";
import { addScramble, begin, createRun, finish, type Run, record } from "./run";

// A phone's plot: without a page there is nothing to measure.
vi.mock("../screens/useProgressSize", () => ({
  useProgressSize: () => ({ ref: { current: null }, width: 358, height: 220 }),
}));

/** A run of one round in which every solve took the same time. */
function round(at: number, timeMs: number, event: Run["event"] = "333"): Run {
  let run = createRun(`r${at}`, event, at);
  for (let i = 0; i < 5; i++) run = addScramble(run, `S${i}`);
  for (let i = 0; i < 5; i++) {
    run = begin(run);
    run = record(run, {
      timeMs,
      plus2: 0,
      dnf: false,
      inspectionMs: 6000,
      startedAt: at,
    });
  }
  return finish(run, at);
}

const T0 = Date.UTC(2026, 11, 13, 10);
const DAY = 86_400_000;

function markup(runs: readonly Run[]) {
  return renderToStaticMarkup(
    createElement(ProgressCompetition, {
      runs,
      language: "en",
      locale: "en-GB",
      precision: 2,
      keymap: {} as never,
    }),
  );
}

/** The heights of the line's points on a plot of 172 px. */
const heights = (html: string) =>
  [...html.matchAll(/data-part="progress-dot"[^>]* cy="([\d.]+)"/g)].map(
    (dot) => Number(dot[1]),
  );

test("two rounds a hundredth apart are not drawn a plot apart; a real difference is", () => {
  const near = heights(markup([round(T0, 12_500), round(T0 + DAY, 12_510)]));
  expect(near).toHaveLength(2);
  expect(Math.abs((near[0] ?? 0) - (near[1] ?? 0))).toBeLessThan(10);
  const far = heights(markup([round(T0, 12_500), round(T0 + DAY, 14_000)]));
  expect(Math.abs((far[0] ?? 0) - (far[1] ?? 0))).toBeGreaterThan(100);
});

test("the line says its best, its slowest and its latest, and whose it is among several puzzles", () => {
  const runs = [12_500, 14_000, 13_000, 12_000, 12_700, 13_200].map((ms, day) =>
    round(T0 + day * DAY, ms),
  );
  const html = markup(runs);
  const chart = html.slice(0, html.indexOf("<ul"));
  for (const value of ["12.00", "14.00", "13.20"])
    expect(chart).toContain(`>${value}</text>`);
  expect(chart).not.toContain("3×3");
  const mixed = markup([...runs, round(T0 + 9 * DAY, 3000, "222")]);
  expect(mixed.slice(0, mixed.indexOf("<ul"))).toContain("<b>3×3</b>");
});
