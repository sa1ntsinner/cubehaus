import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { HostPad } from "./host";
import { PadLine } from "./PadLine";

const said = (status: string) =>
  renderToStaticMarkup(
    createElement(PadLine, {
      host: { state: { status, code: "ABCDEF" } } as unknown as HostPad,
      language: "en",
    }),
  ).replace(/<[^>]+>/g, "");

it("says on the timer that the phone is gone, never that all is well", () => {
  expect(said("connected")).toBe("");
  expect(said("waiting")).toBe("");
  expect(said("away")).toBe("Phone as a button: The phone disconnected");
  expect(said("dropped")).toBe(
    "Phone as a button: Connection lost. Reconnecting…",
  );
});
