import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { textFor } from "../text";
import { ProgressTarget } from "./ProgressTarget";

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
