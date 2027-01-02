import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { textFor } from "../text";
import { ProgressTarget, targetTime } from "./ProgressTarget";

const said = (current: number, single: boolean) =>
  renderToStaticMarkup(
    createElement(ProgressTarget, {
      target: 10_000,
      onTarget: () => {},
      current,
      single,
      recent: [],
      today: "2026-12-26",
      dates: new Intl.DateTimeFormat("en-GB"),
      labels: textFor("en").progress.target,
    }),
  ).replace(/<[^>]*>/g, " ");

const { reasons, left } = textFor("en").progress.target;

test("a target is reached by an average, never by one lucky single", () => {
  expect(said(9_500, false)).toContain(reasons.already);
  expect(said(9_500, true)).not.toContain(reasons.already);
  // How far the last solve was from it is said all the same.
  expect(said(10_540, true)).toContain(left("0.54"));
});

test("a DNF has no distance to the target", () => {
  expect(said(Infinity, false)).not.toContain(left("DNF"));
  expect(said(Infinity, true)).not.toContain(left("DNF"));
});

test("the target counts at the field's precision", () => {
  expect(targetTime("14.009", 2)).toBe(14_000);
  expect(targetTime("14.009", 3)).toBe(14_009);
  expect(targetTime("10:00.9", 3)).toBe(600_000);
  expect(targetTime("0.001", 2)).toBeNull();
});
